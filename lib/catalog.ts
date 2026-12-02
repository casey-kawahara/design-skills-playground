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
    id: "clinical",
    title: "Hospital dashboard (internal tool)",
    text: "An internal hospital dashboard for the staff running a 24-bed ward. Information dense: a patient table with vitals, filters, a detail panel for the selected patient, an overdue meds list, bulk actions, and critical alerts. Built for speed and scanning, not decoration.",
  },
  {
    id: "brand",
    title: "Patagucci story site (marketing)",
    text: "A marketing story site for Patagucci, an outdoor gear brand that repairs its jackets. It has a full-bleed hero, a scroll-driven story in three chapters, a manifesto section, and a product spotlight, with minimal interaction. The visuals and typography do the work.",
  },
  {
    id: "consumer",
    title: "Recipe app (consumer app)",
    text: "A consumer recipe app built for engagement: search with filters, a 'cook tonight' card, recipe carousels with save buttons, a meal-plan strip, tab navigation, and social interactions such as likes, comments and sharing. Standard consumer interactions, nothing too complex. Design at phone width, centered on the page.",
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
