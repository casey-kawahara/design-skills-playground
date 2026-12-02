# Third-party notices

The `skills/` directory bundles design skills written by other people, unchanged except where noted. Each skill stays under its original license, and a copy of that license sits next to it.

| Skill | Author | Source | Commit | License | License file |
|---|---|---|---|---|---|
| Frontend Design | Anthropic | [anthropics/skills](https://github.com/anthropics/skills) | `6e83444` | Apache-2.0 | `skills/frontend-design/LICENSE` |
| UI/UX Pro Max | Next Level Builder | [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | `1edeab8` | MIT | `skills/ui-ux-pro-max/LICENSE` |
| Taste Skill | Leonxlnx | [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) | `952435f` | MIT | `skills/taste-skill/LICENSE` |
| Impeccable | Paul Bakaus | [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | `9aa25c2` | Apache-2.0 | `skills/impeccable/LICENSE` |
| Emil Design Eng | Emil Kowalski | [emilkowalski/skills](https://github.com/emilkowalski/skills) | `cdc447a` | MIT | `skills/emil-design-eng/LICENSE` |
| Web Interface Guidelines | Vercel | [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) | `5a37a63` | MIT | `skills/web-design-guidelines/LICENSE` |
| Hallmark | Nutlope | [Nutlope/hallmark](https://github.com/Nutlope/hallmark) | `04977e1` | MIT | `skills/hallmark/LICENSE` |
| Interface Design | Damola Akinleye | [Dammyjay93/interface-design](https://github.com/Dammyjay93/interface-design) | `2f9be32` | MIT | `skills/interface-design/LICENSE` |
| Huashu Design | alchaincyf | [alchaincyf/huashu-design](https://github.com/alchaincyf/huashu-design) | `5906569` | MIT | `skills/huashu-design/LICENSE` |
| Canvas Design | Anthropic | [anthropics/skills](https://github.com/anthropics/skills) | `6e83444` | Apache-2.0 | `skills/canvas-design/LICENSE` |

Notes:
- **Web Interface Guidelines** is the `references/command.md` rules file from Vercel's `web-design-guidelines` skill, which is itself a pinned snapshot of vercel-labs/web-interface-guidelines.
- **UI/UX Pro Max** ships only the `SKILL.md` rules. The original's searchable data files and scripts aren't included.
- **Impeccable** includes its upstream `NOTICE.md`, as Apache-2.0 requires.

To update a skill, replace its `SKILL.md`, update its commit in `skills/manifest.json`, and run `npm run skills`.
