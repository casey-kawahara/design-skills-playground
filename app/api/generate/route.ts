import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import { BRIEFS, CUSTOM_BRIEF_MAX, CUSTOM_SKILL_ID, CUSTOM_SKILL_MAX_PER_RUN, SKILLS, SKILL_IDS } from "@/lib/catalog";
import { MAX_TOKENS, PROMPT_VERSION, type SkillText, buildSystem, buildUserMessage, bundledSkill, extractHtml } from "@/lib/prompt";
import { clientIp, reserveFreeRun } from "@/lib/limits";
import { store, type RunRecord } from "@/lib/store";
import { allowedModels } from "@/lib/models";

export const runtime = "nodejs";
export const maxDuration = 300;

type Body = { briefId?: string; customBrief?: string; skills?: string[]; model?: string; peek?: boolean };

const SKILL_ORDER = new Map(SKILLS.map((s, i) => [s.id, i]));
// Models that support server-side refusal fallbacks.
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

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
  const key = createHash("sha256")
    .update(JSON.stringify([PROMPT_VERSION, model, brief, skills]))
    .digest("hex")
    .slice(0, 32);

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

  const mock = process.env.MOCK_GENERATION === "1";
  const apiKey = userKey || process.env.ANTHROPIC_API_KEY;
  if (!apiKey && !mock) {
    await release?.();
    return json({ error: "The server has no ANTHROPIC_API_KEY set. Add your own key in Settings." }, 500);
  }

  const client = new Anthropic({ apiKey: apiKey || "mock" });
  const encoder = new TextEncoder();
  const send = (c: ReadableStreamDefaultController, obj: unknown) =>
    c.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));

  const stream = new ReadableStream({
    async start(controller) {
      send(controller, { type: "start", key, remaining });
      try {
        if (mock) {
          // Local development without an API key: fake a streamed page.
          const html = mockHtml(brief, skills);
          for (let i = 0; i < html.length; i += 400) {
            send(controller, { type: "delta", text: html.slice(i, i + 400) });
            await new Promise((r) => setTimeout(r, 60));
          }
          const run: RunRecord = { key, briefId, brief, skills, model, html, createdAt: Date.now() };
          await s.putRun(run);
          send(controller, { type: "done", run });
          return;
        }
        const useFallbacks = FALLBACK_MODELS.has(model);
        const msgStream = client.beta.messages.stream(
          {
            model,
            max_tokens: MAX_TOKENS,
            // Low effort keeps thinking short: we want a quick visual, not deep reasoning.
            output_config: { effort: "low" },
            system: buildSystem(skillTexts),
            messages: [{ role: "user", content: buildUserMessage(brief) }],
            ...(useFallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
          },
          { signal: req.signal },
        );

        let text = "";
        for await (const event of msgStream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            text += event.delta.text;
            send(controller, { type: "delta", text: event.delta.text });
          }
        }
        const final = await msgStream.finalMessage();

        if (final.stop_reason === "refusal") {
          throw new Error("Claude declined this request. Try a different brief.");
        }
        const html = extractHtml(text);
        if (!/<\/(body|html)>/i.test(html)) {
          throw new Error(
            final.stop_reason === "max_tokens"
              ? "The design ran past the length limit. Try again or pick fewer skills."
              : "Claude didn't return a complete HTML page. Try again.",
          );
        }

        const run: RunRecord = {
          key,
          briefId,
          brief,
          skills,
          model,
          html,
          createdAt: Date.now(),
          usage: {
            input: final.usage.input_tokens,
            output: final.usage.output_tokens,
            cacheRead: final.usage.cache_read_input_tokens ?? 0,
            cacheWrite: final.usage.cache_creation_input_tokens ?? 0,
          },
        };
        await s.putRun(run);
        send(controller, { type: "done", run });
      } catch (err) {
        await release?.();
        let message = err instanceof Error ? err.message : "Something went wrong.";
        if (err instanceof Anthropic.AuthenticationError) message = "That API key was rejected.";
        else if (err instanceof Anthropic.RateLimitError) message = "Anthropic is rate limiting this key. Wait a moment and try again.";
        else if (err instanceof Anthropic.APIError) message = `Anthropic API error (${err.status ?? "network"}). Try again.`;
        send(controller, { type: "error", message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}

function mockHtml(brief: string, skills: string[]): string {
  const hue = [...skills.join()].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 210);
  const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
  return `<!doctype html><html><head><style>
body{margin:0;font:18px/1.5 system-ui;background:hsl(${hue} 40% 96%);color:hsl(${hue} 30% 15%)}
header{padding:80px 64px;background:hsl(${hue} 60% 45%);color:#fff}h1{font-size:56px;margin:0 0 12px}
section{padding:48px 64px;display:grid;grid-template-columns:repeat(3,1fr);gap:24px}
.c{background:#fff;border-radius:12px;padding:24px;min-height:160px}
</style></head><body><header><h1>Mock design</h1><p>${esc(brief)}</p></header>
<section>${(skills.length ? skills : ["no skills"]).map((x) => `<div class="c"><b>${esc(x)}</b></div>`).join("")}</section>
</body></html>`;
}
