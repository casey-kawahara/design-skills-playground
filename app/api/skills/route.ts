import { CUSTOM_SKILL_ID } from "@/lib/catalog";
import { SkillFetchError, fetchSkill } from "@/lib/customSkill";
import { clientIp } from "@/lib/limits";
import { store } from "@/lib/store";

export const runtime = "nodejs";

const ADDS_PER_IP_PER_DAY = 40;

// POST /api/skills { url }  -> downloads a skill from a GitHub link and saves it
// GET  /api/skills?id=...   -> metadata for a saved skill (no text)
export async function POST(req: Request) {
  let url = "";
  try {
    url = String((await req.json()).url ?? "");
  } catch {
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const s = store();
  const n = await s.incr(`limit:skilladd:${clientIp(req)}:${new Date().toISOString().slice(0, 10)}`, 60 * 60 * 26);
  if (n > ADDS_PER_IP_PER_DAY) return Response.json({ error: "Too many skills added today. Try again tomorrow." }, { status: 429 });

  try {
    const skill = await fetchSkill(url);
    await s.putSkill(skill);
    const { content: _c, ...meta } = skill;
    return Response.json({ skill: meta });
  } catch (err) {
    const message = err instanceof SkillFetchError ? err.message : "Couldn't add that skill.";
    return Response.json({ error: message }, { status: 400 });
  }
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const skill = CUSTOM_SKILL_ID.test(id) ? await store().getSkill(id) : null;
  if (!skill) return Response.json({ error: "Not found." }, { status: 404 });
  const { content: _c, ...meta } = skill;
  return Response.json({ skill: meta });
}
