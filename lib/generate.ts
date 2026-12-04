// One generation: calls Claude (or the mock) and returns the saved-ready record.
// Shared by the visitor-facing /api/generate and the automatic baselines.
import Anthropic from "@anthropic-ai/sdk";
import { createHash } from "node:crypto";
import { MAX_TOKENS, PROMPT_VERSION, type SkillText, buildSystem, buildUserMessage, extractHtml } from "./prompt";
import type { RunRecord } from "./store";

// Models that support server-side refusal fallbacks.
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

/** Identical requests share one cached result, so repeats cost nothing. */
export const runKey = (model: string, brief: string, skills: string[]) =>
  createHash("sha256").update(JSON.stringify([PROMPT_VERSION, model, brief, skills])).digest("hex").slice(0, 32);

export const isMock = () => process.env.MOCK_GENERATION === "1";

type Opts = {
  key: string;
  model: string;
  briefId: string;
  brief: string;
  skills: SkillText[];
  apiKey: string;
  onDelta?: (text: string) => void;
  signal?: AbortSignal;
};

export async function generateRun({ key, model, briefId, brief, skills, apiKey, onDelta, signal }: Opts): Promise<RunRecord> {
  const ids = skills.map((s) => s.id);

  if (isMock()) {
    // Local development without an API key: fake a streamed page.
    const html = mockHtml(brief, ids);
    for (let i = 0; i < html.length; i += 400) {
      onDelta?.(html.slice(i, i + 400));
      await new Promise((r) => setTimeout(r, 60));
    }
    return { key, briefId, brief, skills: ids, model, html, createdAt: Date.now() };
  }

  const client = new Anthropic({ apiKey });
  const useFallbacks = FALLBACK_MODELS.has(model);
  const msgStream = client.beta.messages.stream(
    {
      model,
      max_tokens: MAX_TOKENS,
      // Low effort keeps thinking short: we want a quick visual, not deep reasoning.
      output_config: { effort: "low" },
      system: buildSystem(skills),
      messages: [{ role: "user", content: buildUserMessage(brief) }],
      ...(useFallbacks ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    },
    { signal },
  );

  let text = "";
  for await (const event of msgStream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      text += event.delta.text;
      onDelta?.(event.delta.text);
    }
  }
  const final = await msgStream.finalMessage();

  if (final.stop_reason === "refusal") {
    throw new Error("Claude declined this request. Try a different brief.");
  }
  const html = extractHtml(text);
  if (!/<\/(body|html)>/i.test(html)) {
    throw new Error(
      final.stop_reason === "max_tokens"
        ? "The design ran past the length limit. Try again or pick fewer skills."
        : "Claude didn't return a complete HTML page. Try again.",
    );
  }

  return {
    key,
    briefId,
    brief,
    skills: ids,
    model,
    html,
    createdAt: Date.now(),
    usage: {
      input: final.usage.input_tokens,
      output: final.usage.output_tokens,
      cacheRead: final.usage.cache_read_input_tokens ?? 0,
      cacheWrite: final.usage.cache_creation_input_tokens ?? 0,
    },
  };
}

/** A short, friendly message for any generation error. */
export function errorMessage(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "That API key was rejected.";
  if (err instanceof Anthropic.RateLimitError) return "Anthropic is rate limiting this key. Wait a moment and try again.";
  if (err instanceof Anthropic.APIError) return `Anthropic API error (${err.status ?? "network"}). Try again.`;
  return err instanceof Error ? err.message : "Something went wrong.";
}

function mockHtml(brief: string, skills: string[]): string {
  const hue = [...skills.join()].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 360, 210);
  const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
  return `<!doctype html><html><head>${skills.map((x) => `<meta name="skill-summary" data-skill="${x}" content="Mock summary: palette, type and spacing choices from ${esc(x)}">`).join("")}<style>
body{margin:0;font:18px/1.5 system-ui;background:hsl(${hue} 40% 96%);color:hsl(${hue} 30% 15%)}
header{padding:80px 64px;background:hsl(${hue} 60% 45%);color:#fff}h1{font-size:56px;margin:0 0 12px}
section{padding:48px 64px;display:grid;grid-template-columns:repeat(3,1fr);gap:24px}
.c{background:#fff;border-radius:12px;padding:24px;min-height:160px}
</style></head><body><header><h1${skills[0] ? ` data-skill="${skills[0]}" data-skill-note="Oversized display headline"` : ""}>Mock design</h1><p>${esc(brief)}</p></header>
<section>${(skills.length ? skills : ["no skills"]).map((x) => `<div class="c"${skills.length ? ` data-skill="${x}" data-skill-note="Card styling for ${esc(x)}"` : ""}><b>${esc(x)}</b></div>`).join("")}</section>
</body></html>`;
}
