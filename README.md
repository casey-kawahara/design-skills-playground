# Design Skills Playground

It's hard to tell what a design skill actually does once it's loaded into Claude, or how two skills interact. This playground makes that visible. Pick a brief, switch skills on and off, generate, and compare the results side by side, including a no-skills baseline.

## What's inside

- **The 10 most-installed design skills** (by skills.sh installs), bundled with their licenses: Frontend Design, Web Interface Guidelines, Taste Skill, Emil Design Eng, UI/UX Pro Max, Impeccable, Find Animation Opportunities, Tailwind Design System, Accessibility (Web Quality), and Design System (UI/UX Pro Max). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- **8 more skills** under "Show more": the next most-installed, then four popular skills with no public install count (Hallmark, Huashu Design, Interface Design and Canvas Design), ordered by GitHub stars.
- **Add your own skill** by pasting a GitHub link to any SKILL.md (up to ~10k tokens, 3 per run). Runs that use one are cached but not listed in Browse existing.
- **3 preset briefs** that pull in very different directions: an information-dense internal hospital tool, a storytelling brand site, and an engaging consumer app. Plus custom briefs.
- **A comparison board** with 1, 2 or 3 columns and a full-size view.
- **Automatic baselines**: each preset brief's no-skills result is made once on the site's key, the first time anyone opens that brief, and then shown to everyone for free.
- **Browse existing**: every result for a preset brief is saved and can be added to your board at no cost.

## How it keeps token use down

- **Skill notes.** Claude tags the elements a skill shaped (`data-skill` and `data-skill-note` attributes). The sparkle button on a card, or "Skill notes" in the full-size view, outlines them in each skill's color; hover for the note. An "overall changes" line per skill above the design covers page-wide choices (palette, type, spacing). These are Claude's own account of what it did, not a measured diff.
- **Results are cached.** The cache key is the model, brief, skill set and prompt version, so the same combination is only ever generated once. After that it's free for everyone.
- **Prompt caching.** The selected skills go in a cached system block.
- **Low effort with an output cap.** Each run produces one self-contained HTML mock-up, not production code.
- **Free-tier limits.** Visitors without their own key get `FREE_RUNS_PER_IP_PER_DAY` generations per IP (default 5). A global `FREE_RUNS_PER_DAY` cap (default 200) acts as a backstop. Visitors can paste their own Anthropic API key for unlimited runs on their own bill. The key stays in their browser and passes through the server per request without being stored.
- **Owner token.** Set `OWNER_TOKEN` and paste it under Settings to skip the limits yourself.

Rough cost: the skills are 2k to 8k input tokens each, and an output page is a few thousand tokens. Switch the default model with `MODELS` (the first entry is the default). Claude Haiku 5.5 is far cheaper than Opus for a public free tier.

## Run it locally

```bash
npm install
cp .env.example .env.local   # add ANTHROPIC_API_KEY, or set MOCK_GENERATION=1 to try it without a key
npm run dev
```

Without Redis, results and limits are held in memory and reset when the server restarts.

## Deploy to Vercel

1. Import the repo into Vercel.
2. Add **Upstash Redis** from the Vercel Marketplace. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` automatically.
3. Set `ANTHROPIC_API_KEY`, plus any of `MODELS`, `FREE_RUNS_PER_IP_PER_DAY`, `FREE_RUNS_PER_DAY` and `OWNER_TOKEN`.
4. Optionally set a spend limit on the API key in the Anthropic Console, as a hard ceiling.

## Add or update a skill

1. Put the skill's `SKILL.md` and `LICENSE` in `skills/<id>/`. The license must allow redistribution.
2. Add an entry to `skills/manifest.json` with the source repo, path and commit. Set `tier` to `top` or `more`. Append new entries at the end: the manifest order is part of the cache key.
3. Run `npm run skills` to regenerate `lib/skills.generated.json` and `lib/skills.meta.json`.

Skills are written for interactive coding agents, so the system prompt (`lib/prompt.ts`) tells Claude to apply their visual guidance and ignore instructions about tools, files and asking questions. Every run, the baseline included, gets the same system prompt and brief wording; only the attached skill text differs. If you change the prompt, bump `PROMPT_VERSION` in `lib/version.ts`: old cached results, public lists and saved boards are then left behind and everything regenerates.

## Prefill the cache (owner only)

`npm run prefill` generates results on your own machine with Claude Code (`claude -p`) and writes them into the site's Redis store, under the same keys the site uses, so visitors see them without spending API credits. It sends the site's exact system prompt and brief, with all tools, MCP servers, skills and settings turned off, and saves a result only if it came from the requested model. Saved records carry `source: "claude-code"` and never expire (visitor results keep the 90-day expiry). Each run also removes the expiry from prefilled results saved earlier; `npm run prefill -- --persist-only` does only that.

1. Sign in to Claude Code (`claude`), and pull the Redis credentials: `vercel env pull .env.prefill.local` (or copy `KV_REST_API_URL` and `KV_REST_API_TOKEN` from the Upstash integration into `.env.prefill.local`). The file is gitignored. Any `ANTHROPIC_API_KEY` is removed before Claude Code starts, so it uses your sign-in.
2. See what's missing: `npm run prefill -- --dry-run`
3. Run a batch: `npm run prefill -- --limit 20`

By default it makes the no-skill baseline and then each skill on its own, most popular first, for every preset brief (57 runs per model). Add `--sets baseline,singles,pairs` to also make pairs of the ten most installed skills. It skips anything already cached, waits 30 seconds between generations, and stops at `--limit` or when you hit your usage limit, so run it again later to continue. `npm run prefill -- --help` lists the options (models, briefs, sets, delay).

Results made this way aren't byte-for-byte what the API route would return: Claude Code may add a line of its own to the system prompt, and its thinking settings can differ.

## How it works

- `app/api/generate/route.ts` validates the request, checks the cache, applies limits, and streams the generation from the Anthropic API as newline-delimited JSON.
- `app/api/runs/route.ts` lists saved results for a brief and returns single results.
- `app/api/baseline/route.ts` serves each preset brief's shared baseline, starting it in the background (with a lock) if it isn't cached yet.
- `app/page.tsx` is the UI. Results render in sandboxed iframes (`sandbox="allow-scripts"`, opaque origin).

## License

MIT for the app code. Bundled skills keep their own licenses (MIT or Apache-2.0).
