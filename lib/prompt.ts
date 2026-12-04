import type Anthropic from "@anthropic-ai/sdk";
import skillsData from "./skills.generated.json";

export { PROMPT_VERSION } from "./version";

/** Output cap. Includes thinking, so it leaves room for a full page at low effort. */
export const MAX_TOKENS = 16000;

const BASE = `You are generating a visual design mock-up for a side-by-side comparison of design skills.

Output rules:
- Reply with ONE complete, self-contained HTML document and nothing else. Start with <!doctype html>. No Markdown fences, no commentary.
- Put all CSS in a <style> tag. Small inline <script> is allowed for motion or charts, but no external JavaScript.
- Google Fonts <link> tags are allowed. No other external resources: draw images, icons and charts with inline SVG or CSS.
- Use realistic placeholder copy and data. This is a visual mock-up, not production code: favor the look over completeness.
- Design for a 1280px wide desktop viewport. Keep the document under roughly 400 lines.

If design skills are attached below, apply their visual and craft guidance. They were written for an interactive coding agent, so ignore any parts about tools, files, scripts, commands, asking the user questions, offering several directions, or reviewing existing code. Make your own choices and deliver one finished design.

Skill notes: on each element whose design came from an attached skill's guidance, add data-skill="<that skill's name attribute>" and data-skill-note="<the specific choice the skill drove, under 12 words>". Tag the smallest element that shows the choice: a headline, a button, a label, a link, an icon, one card, one stat, one table row or cell, a badge, an input. Never tag a whole section, a page region, a container of other elements, or <body>. Up to 15 tags in total, spread across the page, and only where a skill really drove the choice. Also, for each attached skill, put one <meta name="skill-summary" data-skill="<that skill's name attribute>" content="<the page-wide choices it drove, such as palette, type, spacing, layout or motion, under 20 words>"> in <head>. If no skills are attached, add no tags or summaries.`;

export type SkillText = { id: string; name: string; content: string };

const SKILL_TEXT = new Map<string, SkillText>(skillsData.map((s) => [s.id, { id: s.id, name: s.name, content: s.content }]));

/** Bundled skill text by id. */
export const bundledSkill = (id: string) => SKILL_TEXT.get(id);

/**
 * System prompt: fixed base, then the skills block in a fixed order.
 * Every run, the baseline included, gets the same two blocks with the same
 * wording, so the attached skill text is the only thing that differs.
 * The cache breakpoint sits after the skills, so the same skill set re-used on
 * another brief reads from the prompt cache.
 */
export function buildSystem(skills: SkillText[]): Anthropic.TextBlockParam[] {
  const body = skills.length
    ? skills.map((s) => `<skill name="${s.id}" title="${s.name.replace(/"/g, "'")}">\n${s.content}\n</skill>`).join("\n\n")
    : "(none)";

  return [
    { type: "text", text: BASE },
    {
      type: "text",
      text: `Attached design skills (${skills.length}):\n\n${body}`,
      cache_control: { type: "ephemeral" },
    },
  ];
}

export function buildUserMessage(brief: string): string {
  return `Design brief:\n${brief}`;
}

/** Pulls the HTML document out of the model's reply, tolerating stray fences. */
export function extractHtml(text: string): string {
  const start = text.search(/<!doctype html|<html/i);
  let html = start >= 0 ? text.slice(start) : text;
  const end = html.toLowerCase().lastIndexOf("</html>");
  if (end >= 0) html = html.slice(0, end + "</html>".length);
  return html.trim();
}
