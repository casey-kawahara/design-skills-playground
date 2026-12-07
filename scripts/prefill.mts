// Fill the site's shared result cache from your own machine, through Claude Code.
//
//   npm run prefill -- --dry-run          see what's cached and what would run
//   npm run prefill -- --limit 20         generate up to 20 missing results
//
// Every result is written to the same Redis store, under the same key, that the
// live site reads, so visitors get it for free. Run it again to pick up where
// it left off: anything already cached is skipped. Prefilled results never
// expire; each run also removes the expiry from prefilled results saved before
// that rule existed (--persist-only does just that, with no generation).
//
// Setup: put KV_REST_API_URL and KV_REST_API_TOKEN (from the Vercel project's
// Upstash integration) in .env.prefill.local. That file is gitignored. See
// "Prefill the cache" in the README.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { BRIEFS, SKILLS, SKILLS_BY_POPULARITY, TOP_SKILLS } from "../lib/catalog.ts";
import { runKey } from "../lib/generate.ts";
import { bundledSkill, buildSystem, buildUserMessage, extractHtml } from "../lib/prompt.ts";
import type { RunRecord } from "../lib/store.ts";

const HELP = `Usage: npm run prefill -- [options]

  --models <ids>     Comma-separated model ids (default: claude-opus-5-5)
  --briefs <ids>     Comma-separated brief ids (default: all: ${BRIEFS.map((b) => b.id).join(", ")})
  --sets <list>      Which runs, in this order (default: baseline,singles)
                       baseline  no skills
                       singles   each skill alone
                       pairs     two skills together, from --pair-pool (off unless named)
  --pair-pool <p>    top (the ten most installed, default) or all
  --limit <n>        Stop after n new generations this session (default: 25)
  --delay <s>        Seconds to wait between generations (default: 30)
  --dry-run          Only count what's cached and what would run
  --persist-only     Only remove the expiry from prefilled results already cached
  --env <file>       Env file with the Redis credentials (default: .env.prefill.local)
  --help`;

class LimitError extends Error {}

const { values: opt } = parseArgs({
  options: {
    models: { type: "string", default: "claude-opus-5-5" },
    briefs: { type: "string" },
    sets: { type: "string", default: "baseline,singles" },
    "pair-pool": { type: "string", default: "top" },
    limit: { type: "string", default: "25" },
    delay: { type: "string", default: "30" },
    "dry-run": { type: "boolean", default: false },
    "persist-only": { type: "boolean", default: false },
    env: { type: "string", default: ".env.prefill.local" },
    help: { type: "boolean", default: false },
  },
});

if (opt.help) {
  console.log(HELP);
  process.exit(0);
}

if (existsSync(opt.env)) process.loadEnvFile(opt.env);
if (!(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)) {
  console.error(`No Redis credentials. Put KV_REST_API_URL and KV_REST_API_TOKEN in ${opt.env} (see README).`);
  process.exit(1);
}
// Imported after the env file is loaded, so it connects to Redis, not memory.
const { store } = await import("../lib/store.ts");

const limit = Number(opt.limit);
const delayMs = Number(opt.delay) * 1000;
const models = opt.models.split(",").map((m) => m.trim()).filter(Boolean);
const briefs = opt.briefs ? BRIEFS.filter((b) => opt.briefs!.split(",").includes(b.id)) : BRIEFS;
const sets = opt.sets.split(",").map((s) => s.trim());

// Skill sets, most popular first. Ids inside a set use manifest order, as the site does.
const ORDER = new Map(SKILLS.map((s, i) => [s.id, i]));
const canon = (ids: string[]) => [...ids].sort((a, b) => ORDER.get(a)! - ORDER.get(b)!);
const popular = SKILLS_BY_POPULARITY.map((s) => s.id);
const pool = (opt["pair-pool"] === "all" ? SKILLS_BY_POPULARITY : TOP_SKILLS).map((s) => s.id);

const skillSets: string[][] = [];
if (sets.includes("baseline")) skillSets.push([]);
if (sets.includes("singles")) for (const id of popular) skillSets.push([id]);
if (sets.includes("pairs"))
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) skillSets.push(canon([pool[i], pool[j]]));

type Job = { model: string; briefId: string; brief: string; skills: string[]; key: string };
const jobs: Job[] = [];
for (const skills of skillSets)
  for (const model of models)
    for (const b of briefs) jobs.push({ model, briefId: b.id, brief: b.text, skills, key: runKey(model, b.text, skills) });

const s = store();
const missing: Job[] = [];
const toPersist: string[] = [];
for (const job of jobs) {
  const run = await s.getRun(job.key);
  if (!run) missing.push(job);
  else if (run.source === "claude-code") toPersist.push(job.key);
}

console.log(`${jobs.length} combinations, ${jobs.length - missing.length} already cached, ${missing.length} to go.`);
if (!opt["dry-run"]) {
  let n = 0;
  for (const key of toPersist) if (await s.persistRun(key)) n++;
  if (n) console.log(`Removed the expiry from ${n} prefilled result${n === 1 ? "" : "s"}.`);
}
if (opt["persist-only"]) process.exit(0);
if (opt["dry-run"]) {
  for (const j of missing.slice(0, limit)) console.log(`  next: ${label(j)}`);
  process.exit(0);
}

const work = mkdtempSync(join(tmpdir(), "prefill-"));
process.on("exit", () => rmSync(work, { recursive: true, force: true }));

let done = 0;
let fails = 0;
for (const job of missing) {
  if (done >= limit) break;
  if (await s.getRun(job.key)) continue; // a visitor made it meanwhile
  const t0 = Date.now();
  process.stdout.write(`[${done + 1}/${Math.min(limit, missing.length)}] ${label(job)} ... `);
  try {
    const run = await generate(job);
    await s.putRun(run);
    done++;
    fails = 0;
    console.log(`saved (${Math.round((Date.now() - t0) / 1000)}s, ${run.usage?.output ?? "?"} output tokens)`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`failed: ${msg}`);
    if (err instanceof LimitError) {
      console.log("\nYour Claude usage limit was reached. Run the same command again after it resets; cached results are skipped.");
      break;
    }
    if (++fails >= 3) {
      console.log("\nThree failures in a row, stopping. Check the message above, then run again.");
      break;
    }
  }
  if (done < limit) await new Promise((r) => setTimeout(r, delayMs));
}
console.log(`\nDone: ${done} new result${done === 1 ? "" : "s"} saved.`);
process.exit(0);

function label(j: Job) {
  return `${j.model} · ${j.briefId} · ${j.skills.length ? j.skills.join(" + ") : "baseline"}`;
}


/** One generation through `claude -p`, with the site's own prompt and no tools. */
async function generate(job: Job): Promise<RunRecord> {
  const skillTexts = job.skills.map((id) => bundledSkill(id)!);
  const promptFile = join(work, "system.txt");
  writeFileSync(promptFile, buildSystem(skillTexts).map((b) => b.text).join("\n\n"));

  const args = [
    "-p",
    "--model", job.model,
    "--effort", "low",
    "--system-prompt-file", promptFile,
    "--tools", "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--setting-sources", "",
    "--max-turns", "1",
    "--no-session-persistence",
    "--output-format", "json",
  ];
  // Never let an API key in the environment switch Claude Code to API billing.
  const env = { ...process.env };
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_TOKEN"]) delete env[k];

  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { cwd: work, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => reject(new Error(`couldn't start claude (${e.message}). Is Claude Code installed?`)));
    child.on("close", (code) => (stdout.trim() ? resolve(stdout) : reject(new Error(stderr.trim() || `claude exited with ${code}`))));
    child.stdin.end(buildUserMessage(job.brief));
  });

  let res: {
    is_error?: boolean;
    subtype?: string;
    result?: string;
    usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
    modelUsage?: Record<string, unknown>;
  };
  try {
    res = JSON.parse(out);
  } catch {
    throw new Error(out.trim().slice(0, 300));
  }
  const text = res.result ?? "";
  if (res.is_error) {
    if (/usage limit|hit your limit|rate limit|limit reached/i.test(text)) throw new LimitError(text.slice(0, 200));
    throw new Error(text.slice(0, 300) || res.subtype || "claude returned an error");
  }
  // A result keyed to one model must come from that model, not a fallback.
  const used = Object.keys(res.modelUsage ?? {});
  if (used.length && !used.some((m) => m.startsWith(job.model))) {
    throw new Error(`Claude Code answered with ${used.join(", ")}, not ${job.model}; not saved`);
  }
  const html = extractHtml(text);
  if (!/<\/(body|html)>/i.test(html)) throw new Error("no complete HTML page in the reply; not saved");

  const u = res.usage ?? {};
  return {
    key: job.key,
    briefId: job.briefId,
    brief: job.brief,
    skills: job.skills,
    model: job.model,
    html,
    createdAt: Date.now(),
    source: "claude-code",
    usage: {
      input: u.input_tokens ?? 0,
      output: u.output_tokens ?? 0,
      cacheRead: u.cache_read_input_tokens ?? 0,
      cacheWrite: u.cache_creation_input_tokens ?? 0,
    },
  };
}
