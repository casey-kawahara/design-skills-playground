import { store } from "./store";

const DAY = 60 * 60 * 24;

const num = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : d;
};

export const limits = () => ({
  perIp: num(process.env.FREE_RUNS_PER_IP_PER_DAY, 5),
  global: num(process.env.FREE_RUNS_PER_DAY, 200),
});

export function clientIp(req: Request): string {
  const h = req.headers;
  return (
    h.get("x-real-ip") ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** Shown for both the per-visitor and the site-wide cap. */
const CAP_MESSAGE =
  "The free tier is used up for today. Add your own Anthropic API key in Settings found at the bottom of the menu to the left to generate more designs, or browse existing results.";

const today = () => new Date().toISOString().slice(0, 10);

export type LimitResult =
  | { ok: true; remaining: number; release: () => Promise<void> }
  | { ok: false; reason: string };

/**
 * Reserves one free-tier generation for this IP. Call release() if the
 * generation fails so the visitor isn't charged for it.
 */
export async function reserveFreeRun(ip: string): Promise<LimitResult> {
  const { perIp, global } = limits();
  const s = store();
  const ipKey = `limit:ip:${ip}:${today()}`;
  const globalKey = `limit:global:${today()}`;

  const usedIp = await s.incr(ipKey, DAY);
  if (usedIp > perIp) {
    await s.decr(ipKey);
    return {
      ok: false,
      reason: CAP_MESSAGE,
    };
  }
  const usedGlobal = await s.incr(globalKey, DAY);
  if (usedGlobal > global) {
    await s.decr(ipKey);
    await s.decr(globalKey);
    return {
      ok: false,
      reason: CAP_MESSAGE,
    };
  }
  return {
    ok: true,
    remaining: perIp - usedIp,
    release: async () => {
      await s.decr(ipKey);
      await s.decr(globalKey);
    },
  };
}
