// Skills people add by pasting a link to a SKILL.md (or any Markdown file).
// Only public GitHub file hosts are fetched, so the server can't be pointed at
// arbitrary URLs.
import { createHash } from "node:crypto";
import { CUSTOM_SKILL_MAX_CHARS } from "./catalog";
import type { StoredSkill } from "./store";

const RAW_HOSTS = new Set(["raw.githubusercontent.com", "gist.githubusercontent.com"]);

/** Turns a GitHub file link into its raw URL, or returns null if it isn't one we accept. */
export function toRawUrl(input: string): string | null {
  let u: URL;
  try {
    u = new URL(input.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  if (RAW_HOSTS.has(u.hostname)) return u.toString();
  if (u.hostname === "github.com") {
    // github.com/<owner>/<repo>/blob/<ref>/<path>
    const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/blob\/(.+)$/);
    if (m) return `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}`;
  }
  return null;
}

export class SkillFetchError extends Error {}

export async function fetchSkill(url: string): Promise<StoredSkill> {
  const raw = toRawUrl(url);
  if (!raw) {
    throw new SkillFetchError("Paste a GitHub link to a SKILL.md file, like github.com/owner/repo/blob/main/SKILL.md.");
  }
  let res: Response;
  try {
    // No redirects: a redirect could lead off the allowed hosts.
    res = await fetch(raw, { redirect: "error", signal: AbortSignal.timeout(10_000), cache: "no-store" });
  } catch {
    throw new SkillFetchError("Couldn't download that file. Check the link and try again.");
  }
  if (!res.ok) throw new SkillFetchError(`GitHub returned ${res.status} for that link. Is the repository public?`);
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > CUSTOM_SKILL_MAX_CHARS * 4) throw new SkillFetchError("That file is too large.");

  const content = (await res.text()).replace(/\r\n/g, "\n").trim();
  if (!content) throw new SkillFetchError("That file is empty.");
  if (content.length > CUSTOM_SKILL_MAX_CHARS) {
    throw new SkillFetchError(
      `That skill is about ${Math.round(content.length / 4000)}k tokens. The limit is ${CUSTOM_SKILL_MAX_CHARS / 4000}k, to keep runs affordable.`,
    );
  }
  if (/^\s*<(!doctype|html)/i.test(content) || content.includes("\u0000")) {
    throw new SkillFetchError("That doesn't look like a Markdown skill file.");
  }

  const id = "custom-" + createHash("sha256").update(content).digest("hex").slice(0, 12);
  return { id, name: skillName(content, raw), url: raw, content, chars: content.length };
}

/** The frontmatter `name`, else the first heading, else the file's folder name. */
function skillName(content: string, raw: string): string {
  const fm = content.match(/^---\n([\s\S]*?)\n---/);
  const fmName = fm?.[1].match(/^name:\s*["']?(.+?)["']?\s*$/m)?.[1];
  const heading = content.match(/^#\s+(.+)$/m)?.[1];
  const parts = new URL(raw).pathname.split("/").filter(Boolean);
  const folder = parts.length > 1 ? parts[parts.length - 2] : parts[0];
  return (fmName || heading || folder || "Custom skill").replace(/[`*_]/g, "").trim().slice(0, 60);
}
