import { BRIEFS } from "@/lib/catalog";
import { store } from "@/lib/store";
import { allowedModels } from "@/lib/models";
import { limits } from "@/lib/limits";

export const runtime = "nodejs";

// GET /api/runs?brief=clinical       -> recent results for a brief (no HTML)
// GET /api/runs?key=<key>            -> one result with HTML
// GET /api/runs?config=1             -> models and free-tier limits
export async function GET(req: Request) {
  const url = new URL(req.url);
  const s = store();

  if (url.searchParams.get("config")) {
    return Response.json({ models: allowedModels(), limits: limits() });
  }

  const key = url.searchParams.get("key");
  if (key) {
    const run = /^[a-f0-9]{32}$/.test(key) ? await s.getRun(key) : null;
    return run ? Response.json({ run }) : Response.json({ error: "Not found." }, { status: 404 });
  }

  const preset = BRIEFS.find((b) => b.id === url.searchParams.get("brief"));
  if (!preset) return Response.json({ runs: [] });
  // Only runs made with the brief's current wording, so editing a brief hides results made from the old text.
  const runs = (await s.listRuns(preset.id, 200)).filter((r) => r.brief === preset.text);
  return Response.json({ runs });
}
