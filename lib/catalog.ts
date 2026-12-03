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
  /** skills.sh install count, or null when no public count exists. */
  installs: number | null;
  /** GitHub stars for the skill's repository. */
  stars: number | null;
  /** True when the repository holds many skills, so stars aren't specific to this one. */
  starsShared: boolean;
  bestFor: string;
  /** "top" for the ten most installed, "more" for the extra list. */
  tier: string;
};

/** Manifest order. Keep it stable: cache keys depend on it. */
export const SKILLS: SkillMeta[] = skillsMeta;

/** Display order: most installed first, then by stars (shared-repo stars don't count). */
const ownStars = (s: SkillMeta) => (s.starsShared ? 0 : (s.stars ?? 0));
export const SKILLS_BY_POPULARITY: SkillMeta[] = [...SKILLS].sort(
  (a, b) => (b.installs ?? -1) - (a.installs ?? -1) || ownStars(b) - ownStars(a),
);

export const TOP_SKILLS = SKILLS_BY_POPULARITY.filter((s) => s.tier !== "more");
export const MORE_SKILLS = SKILLS_BY_POPULARITY.filter((s) => s.tier === "more");

export const POPULARITY_SOURCE =
  "Installs from skills.sh, as listed by skillselion.com and paralect.com on Dec 1, 2026. Skills without a public count are ordered by GitHub stars.";

export const compact = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n);

export const SKILL_IDS = new Set(SKILLS.map((s) => s.id));

export type Brief = { id: string; title: string; text: string };

export const BRIEFS: Brief[] = [
  {
    id: "clinical",
    title: "Hospital dashboard (internal tool)",
    text: "An internal hospital dashboard for the staff running a 24-bed ward. Information dense: a patient table with vitals, filters, a detail panel for the selected patient, an overdue meds list, bulk actions, and critical alerts. Built for speed and scanning, not decoration.",
  },
  {
    id: "brand",
    title: "Backpacking story site (marketing)",
    text: "A marketing story site for a backpacking gear brand that repairs its own gear for free. It has a full-bleed hero, a scroll-driven story in three chapters, a manifesto section, and a product spotlight with its most popular items. The typography and visuals support the brand and its story.",
  },
  {
    id: "consumer",
    title: "Recipe app (consumer app)",
    text: "A consumer recipe app built for engagement: search with filters, a 'cook tonight' card, recipe carousels with save buttons, a meal-plan strip, tab navigation, and social interactions such as likes, comments and sharing. Standard consumer interactions, nothing too complex. Design at phone width, centered on the page.",
  },
];

export const CUSTOM_BRIEF_MAX = 600;

/** Skills people add by pasting a link. Ids are a hash of the skill's text. */
export const CUSTOM_SKILL_MAX_CHARS = 40000;
export const CUSTOM_SKILL_MAX_PER_RUN = 3;
export const CUSTOM_SKILL_ID = /^custom-[a-f0-9]{12}$/;
export type CustomSkillMeta = { id: string; name: string; url: string; chars: number };

export const MODEL_LABELS: Record<string, string> = {
  "claude-opus-5-5": "Claude Opus 5.5",
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "claude-haiku-5-5": "Claude Haiku 5.5",
};

/** Rough token estimate (about 4 characters per token). */
export const approxTokens = (chars: number) => Math.round(chars / 4);
