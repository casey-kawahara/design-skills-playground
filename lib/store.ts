// Storage for cached results and rate-limit counters.
// Uses Upstash Redis when KV_REST_API_URL / KV_REST_API_TOKEN are set (Vercel
// Marketplace sets these), otherwise an in-memory fallback for local dev.
import { Redis } from "@upstash/redis";
import { PROMPT_VERSION } from "./version";

export type RunRecord = {
  key: string;
  briefId: string; // preset id, or "custom"
  brief: string;
  skills: string[];
  model: string;
  html: string;
  createdAt: number;
  /** "claude-code" when made locally by scripts/prefill.ts. */
  source?: string;
  usage?: { input: number; output: number; cacheRead: number; cacheWrite: number };
};

export type StoredSkill = { id: string; name: string; url: string; content: string; chars: number };

export type RunSummary = Omit<RunRecord, "html">;

interface Store {
  getRun(key: string): Promise<RunRecord | null>;
  putRun(run: RunRecord): Promise<void>;
  /** Removes a saved result's expiry. Returns true if it had one. */
  persistRun(key: string): Promise<boolean>;
  listRuns(briefId: string, limit: number): Promise<RunSummary[]>;
  getSkill(id: string): Promise<StoredSkill | null>;
  putSkill(skill: StoredSkill): Promise<void>;
  /** Increments a counter that expires after ttlSeconds; returns the new value. */
  incr(key: string, ttlSeconds: number): Promise<number>;
  decr(key: string): Promise<void>;
}

const RUN_TTL = 60 * 60 * 24 * 90; // keep results 90 days
// Results prefilled by scripts/prefill.mts never expire.
const neverExpires = (run: RunRecord) => run.source === "claude-code";
const INDEX_MAX = 500;
// Lists are per prompt version, so a prompt change starts every board fresh.
const indexKey = (briefId: string) => `index:v${PROMPT_VERSION}:${briefId}`;

// Runs that use a pasted skill aren't listed publicly either: the skill could be anything.
const isPublic = (run: RunRecord) => run.briefId !== "custom" && !run.skills.some((id) => id.startsWith("custom-"));

function summary({ html: _html, ...rest }: RunRecord): RunSummary {
  return rest;
}

class RedisStore implements Store {
  constructor(private r: Redis) {}
  async getRun(key: string) {
    return (await this.r.get<RunRecord>(`run:${key}`)) ?? null;
  }
  async putRun(run: RunRecord) {
    const idx = indexKey(run.briefId);
    if (neverExpires(run)) await this.r.set(`run:${run.key}`, run);
    else await this.r.set(`run:${run.key}`, run, { ex: RUN_TTL });
    // Custom briefs aren't listed publicly: people may type private details.
    if (isPublic(run)) {
      await this.r.zadd(idx, { score: run.createdAt, member: JSON.stringify(summary(run)) });
      await this.r.zremrangebyrank(idx, 0, -INDEX_MAX - 1);
    }
  }
  async persistRun(key: string) {
    return (await this.r.persist(`run:${key}`)) === 1;
  }
  async getSkill(id: string) {
    return (await this.r.get<StoredSkill>(`skill:${id}`)) ?? null;
  }
  async putSkill(skill: StoredSkill) {
    await this.r.set(`skill:${skill.id}`, skill, { ex: RUN_TTL });
  }
  async listRuns(briefId: string, limit: number) {
    const rows = await this.r.zrange<(string | RunSummary)[]>(indexKey(briefId), 0, limit - 1, { rev: true });
    return rows.map((x) => (typeof x === "string" ? (JSON.parse(x) as RunSummary) : x));
  }
  async incr(key: string, ttlSeconds: number) {
    const n = await this.r.incr(key);
    if (n === 1) await this.r.expire(key, ttlSeconds);
    return n;
  }
  async decr(key: string) {
    await this.r.decr(key);
  }
}

class MemoryStore implements Store {
  runs = new Map<string, RunRecord>();
  counters = new Map<string, { n: number; exp: number }>();
  skills = new Map<string, StoredSkill>();
  async getSkill(id: string) {
    return this.skills.get(id) ?? null;
  }
  async putSkill(skill: StoredSkill) {
    this.skills.set(skill.id, skill);
  }
  async getRun(key: string) {
    return this.runs.get(key) ?? null;
  }
  async putRun(run: RunRecord) {
    this.runs.set(run.key, run);
  }
  async persistRun(_key: string) {
    return false; // memory results don't expire
  }
  async listRuns(briefId: string, limit: number) {
    if (briefId === "custom") return [];
    return [...this.runs.values()]
      .filter((r) => r.briefId === briefId && isPublic(r))
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, limit)
      .map(summary);
  }
  async incr(key: string, ttlSeconds: number) {
    const now = Date.now();
    const c = this.counters.get(key);
    const next = !c || c.exp < now ? { n: 1, exp: now + ttlSeconds * 1000 } : { ...c, n: c.n + 1 };
    this.counters.set(key, next);
    return next.n;
  }
  async decr(key: string) {
    const c = this.counters.get(key);
    if (c) c.n = Math.max(0, c.n - 1);
  }
}

const g = globalThis as unknown as { __store?: Store };

export function store(): Store {
  if (!g.__store) {
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
    g.__store = url && token ? new RedisStore(new Redis({ url, token })) : new MemoryStore();
  }
  return g.__store;
}
