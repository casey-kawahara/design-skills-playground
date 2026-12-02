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
    title: "Hospital ward dashboard (internal tool)",
    text: "An internal tool for charge nurses running a 24-bed hospital ward. Information dense: a sortable patient table (bed, name, age, acuity, vitals with trend sparklines, pending meds, alerts), a filter bar, and a detail side panel for the selected patient with a vitals chart, medication schedule with overdue items flagged, and recent notes. Show bulk actions, inline status editing, and a critical-alert banner. Built for speed and scanning, not decoration.",
  },
  {
    id: "brand",
    title: "Brand story site (marketing)",
    text: "A marketing site for Tidewell, an independent outdoor gear brand that repairs and resells its own jackets. Built for storytelling, brand and visual appeal: a striking full-bleed hero, a scroll-driven story of a jacket's life across three chapters, a bold manifesto section, a product spotlight, and a closing call to action. Minimal interactions; the visuals and typography do the work.",
  },
  {
    id: "consumer",
    title: "Recipe app home (consumer app)",
    text: "The home screen of Pantry, a consumer recipe app built for daily engagement. Include a greeting with a cooking streak, a search bar with filter chips, a 'cook tonight' hero card, horizontally scrolling recipe carousels with save buttons, a weekly meal-plan strip, and bottom tab navigation. Standard consumer interactions (save, filter, tabs, hover and pressed states), nothing too complex. Design for a phone-width layout centered on the page.",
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
