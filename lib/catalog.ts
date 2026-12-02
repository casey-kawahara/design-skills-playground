// Shared, client-safe catalog of skills and briefs (no skill text here, so the
// browser bundle stays small).
import skillsMeta from "./skills.meta.json";

export type SkillMeta = {
  id: string;
  name: string;
  author: string;
  repo: string;
  license: string;
  blurb: string;
  sourceUrl: string;
  chars: number;
};

export const SKILLS: SkillMeta[] = skillsMeta;

export const SKILL_IDS = new Set(SKILLS.map((s) => s.id));

export type Brief = { id: string; title: string; text: string };

export const BRIEFS: Brief[] = [
  {
    id: "landing",
    title: "Coffee roaster landing page",
    text: "A landing page for Driftwood, a small-batch coffee roaster that ships weekly subscriptions. Include a hero, three product cards, a how-it-works section, and a footer.",
  },
  {
    id: "dashboard",
    title: "Freelancer dashboard",
    text: "An analytics dashboard for a solo freelancer: revenue this month, a 12-month revenue chart, an outstanding invoices table, and a client list.",
  },
  {
    id: "signup",
    title: "Meditation app sign-up",
    text: "A sign-up screen for a meditation app: email, password, a plan picker (free / premium), and social sign-in options.",
  },
];

export const CUSTOM_BRIEF_MAX = 600;

export const MODEL_LABELS: Record<string, string> = {
  "claude-opus-5-5": "Claude Opus 5.5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
};

/** Rough token estimate (about 4 characters per token). */
export const approxTokens = (chars: number) => Math.round(chars / 4);
