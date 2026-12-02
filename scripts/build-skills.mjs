// Bundles skills/<id>/SKILL.md + skills/manifest.json into lib/skills.generated.json
// (server only) and lib/skills.meta.json (browser).
// Run `npm run skills` after adding or updating a skill.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "skills/manifest.json"), "utf8"));

const out = manifest.map((s) => {
  const content = fs.readFileSync(path.join(root, "skills", s.id, "SKILL.md"), "utf8").trim();
  return { ...s, sourceUrl: `https://github.com/${s.repo}/blob/${s.commit}/${s.path}`, chars: content.length, content };
});

fs.writeFileSync(path.join(root, "lib/skills.generated.json"), JSON.stringify(out, null, 2) + "\n");
// Metadata only (no skill text), for the browser bundle.
const meta = out.map(({ content, path: _p, commit: _c, ...m }) => m);
fs.writeFileSync(path.join(root, "lib/skills.meta.json"), JSON.stringify(meta, null, 2) + "\n");
console.log(`Bundled ${out.length} skills (${out.reduce((n, s) => n + s.chars, 0)} chars).`);
