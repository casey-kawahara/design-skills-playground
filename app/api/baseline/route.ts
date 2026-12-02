import { after } from "next/server";
import { BRIEFS } from "@/lib/catalog";
import { errorMessage, generateRun, isMock, runKey } from "@/lib/generate";
import { allowedModels } from "@/lib/models";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const maxDuration = 300;

const LOCK_TTL = 60 * 5; // one generation at a time per baseline
const MAX_FAILS_PER_DAY = 3;

// GET /api/baseline?brief=clinical&model=claude-opus-5-5
// The no-skills baseline for a preset brief, shared by everyone. If it isn't
// cached yet, the first visitor to ask starts it on the site's own key (it
// doesn't count against anyone's free runs), and later calls return it.
//   { run }                      ready
//   { status: "generating" }     poll again in a few seconds
//   { status: "unavailable", error }
export async function GET(req: Request) {
  const url = new URL(req.url);
  const preset = BRIEFS.find((b) => b.id === url.searchParams.get("brief"));
  if (!preset) return Response.json({ status: "unavailable", error: "Unknown brief." }, { status: 400 });
  const models = allowedModels();
  const m = url.searchParams.get("model") ?? "";
  const model = models.includes(m) ? m : models[0];

  const s = store();
  const key = runKey(model, preset.text, []);
  const cached = await s.getRun(key);
  if (cached) return Response.json({ run: cached }, { headers: { "cache-control": "no-store" } });

  const apiKey = process.env.ANTHROPIC_API_KEY ?? "";
  if (!apiKey && !isMock()) {
    return Response.json({ status: "unavailable", error: "The server has no API key, so baselines can't be made." });
  }

  const failKey = `limit:baselinefail:${key}:${new Date().toISOString().slice(0, 10)}`;
  if ((await s.incr(failKey, 60 * 60 * 26)) > MAX_FAILS_PER_DAY) {
    await s.decr(failKey);
    return Response.json({ status: "unavailable", error: "The baseline couldn't be made today. Try again tomorrow." });
  }
  await s.decr(failKey); // only failures count

  // Only the first caller starts a generation; everyone else waits for it.
  const lockKey = `lock:baseline:${key}`;
  if ((await s.incr(lockKey, LOCK_TTL)) === 1) {
    after(async () => {
      try {
        const run = await generateRun({ key, model, briefId: preset.id, brief: preset.text, skills: [], apiKey });
        await s.putRun(run);
      } catch (err) {
        console.error("baseline failed", preset.id, model, errorMessage(err));
        await s.incr(failKey, 60 * 60 * 26);
      } finally {
        await s.decr(lockKey);
      }
    });
  }
  return Response.json({ status: "generating" }, { headers: { "cache-control": "no-store" } });
}
