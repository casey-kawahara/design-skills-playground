import { BRIEFS, CUSTOM_BRIEF_MAX, CUSTOM_SKILL_ID, CUSTOM_SKILL_MAX_PER_RUN, SKILLS, SKILL_IDS } from "@/lib/catalog";
import { type SkillText, bundledSkill } from "@/lib/prompt";
import { errorMessage, generateRun, isMock, runKey } from "@/lib/generate";
import { clientIp, reserveFreeRun } from "@/lib/limits";
import { store } from "@/lib/store";
import { allowedModels } from "@/lib/models";

export const runtime = "nodejs";
export const maxDuration = 300;

type Body = { briefId?: string; customBrief?: string; skills?: string[]; model?: string; peek?: boolean };

const SKILL_ORDER = new Map(SKILLS.map((s, i) => [s.id, i]));

const json = (data: unknown, status = 200) => Response.json(data, { status });

export async function POST(req: Request) {
  let body: Body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }

  // Validate the request.
  const models = allowedModels();
  const model = body.model && models.includes(body.model) ? body.model : models[0];
  const requested = [...new Set(body.skills ?? [])];
  const bundledIds = requested.filter((id) => SKILL_IDS.has(id)).sort((a, b) => SKILL_ORDER.get(a)! - SKILL_ORDER.get(b)!);
  // Pasted skills come after the bundled ones, in a fixed order.
  const customIds = requested.filter((id) => CUSTOM_SKILL_ID.test(id)).sort();
  if (customIds.length > CUSTOM_SKILL_MAX_PER_RUN) {
    return json({ error: `Use at most ${CUSTOM_SKILL_MAX_PER_RUN} added skills at a time.` }, 400);
  }
  const skills = [...bundledIds, ...customIds];

  let briefId: string;
  let brief: string;
  if (body.briefId === "custom") {
    brief = (body.customBrief ?? "").trim().replace(/\s+/g, " ");
    if (!brief) return json({ error: "Write a brief first." }, 400);
    if (brief.length > CUSTOM_BRIEF_MAX) return json({ error: `Keep the brief under ${CUSTOM_BRIEF_MAX} characters.` }, 400);
    briefId = "custom";
  } else {
    const preset = BRIEFS.find((b) => b.id === body.briefId);
    if (!preset) return json({ error: "Unknown brief." }, 400);
    briefId = preset.id;
    brief = preset.text;
  }

  // Identical requests share one cached result, so repeats cost nothing.
  const key = runKey(model, brief, skills);

  const s = store();
  const cached = await s.getRun(key);
  if (cached) return json({ cached: true, run: cached });
  if (body.peek) return json({ cached: false });

  const skillTexts: SkillText[] = bundledIds.map((id) => bundledSkill(id)!);
  for (const id of customIds) {
    const c = await s.getSkill(id);
    if (!c) return json({ error: "An added skill has expired. Remove it and paste its link again." }, 400);
    skillTexts.push({ id: c.id, name: c.name, content: c.content });
  }

  // Who pays: the visitor's own key, the owner (no limits), or the free tier.
  const userKey = req.headers.get("x-user-api-key")?.trim() || "";
  const ownerToken = process.env.OWNER_TOKEN;
  const isOwner = !!ownerToken && req.headers.get("x-owner-token") === ownerToken;

  let release: (() => Promise<void>) | undefined;
  let remaining: number | undefined;
  if (!userKey && !isOwner) {
    const r = await reserveFreeRun(clientIp(req));
    if (!r.ok) return json({ error: r.reason, limited: true }, 429);
    release = r.release;
    remaining = r.remaining;
  }

  const apiKey = userKey || process.env.ANTHROPIC_API_KEY || "";
  if (!apiKey && !isMock()) {
    await release?.();
    return json({ error: "The server has no ANTHROPIC_API_KEY set. Add your own key in Settings." }, 500);
  }

  const encoder = new TextEncoder();
  const send = (c: ReadableStreamDefaultController, obj: unknown) =>
    c.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));

  const stream = new ReadableStream({
    async start(controller) {
      send(controller, { type: "start", key, remaining });
      try {
        const run = await generateRun({
          key,
          model,
          briefId,
          brief,
          skills: skillTexts,
          apiKey,
          signal: req.signal,
          onDelta: (text) => send(controller, { type: "delta", text }),
        });
        await s.putRun(run);
        send(controller, { type: "done", run });
      } catch (err) {
        await release?.();
        send(controller, { type: "error", message: errorMessage(err) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}
