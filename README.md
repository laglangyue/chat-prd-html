# chat-to-html-prd

Turn a requirement you discussed with an AI agent into **one local HTML page**: a clickable UI prototype on
the left, orange numbered marks on the elements that matter, and the PRD notes for those numbers on the
right. Built as an agent skill (Claude Code, Codex and other `SKILL.md` hosts) plus a zero-dependency Node CLI.

把和 AI 讨论出的需求变成**一个本地 HTML**：左边是可点击的原型，关键元素上有橙色编号，右边是对应编号的 PRD 条目。

## How it works

```
agent writes a short Markdown draft (*.prd.md) ──> scripts/cli.mjs ──> one offline HTML file
                 ↑                                        │
                 └──── errors and warnings with line numbers ┘
```

- The agent writes content only: screens, blocks such as `:::table` or `:::form`, and PRD notes `[1]`, `[?]`.
- The CLI owns layout, styling and navigation, so every page looks the same and nothing is hand-written HTML.
- The CLI checks that every mark has a PRD note (and the reverse) and that every button or link points to a real screen.
- `shot` takes a PNG per screen with headless Chrome, so the agent can look at its own result.

## Styling

- Default theme: Tailwind, precompiled into `styles/tailwind.css` and inlined. No CDN, no runtime dependency.
- To match an existing product, add `css: prd-brand.css` to the draft frontmatter with a `:root { --prd-primary: …; }`
  mapping (and optionally the product's compiled CSS). See [references/format.md](references/format.md#styling).
- `theme: classic` keeps the original hand-written style.
- Changing the built-in theme: edit `styles/tailwind.src.css`, then `npm install && npm run build:css`.

## Install

Requires Node.js 18+. Clone the repo and link it into your agent's skill folder:

```sh
git clone <this-repo> chat-to-html-prd
ln -s "$PWD/chat-to-html-prd" ~/.codex/skills/chat-to-html-prd     # Codex
ln -s "$PWD/chat-to-html-prd" ~/.claude/skills/chat-to-html-prd    # Claude Code
```

Then ask the agent for a prototype with a PRD, for example: "给工单分诊画一个带 PRD 的原型".

## CLI

```sh
node scripts/cli.mjs init my-feature.prd.md          # start from the example
node scripts/cli.mjs build my-feature.prd.md --open  # write my-feature.html and open it
node scripts/cli.mjs check my-feature.prd.md         # errors and warnings only
node scripts/cli.mjs shot my-feature.html            # PNG per screen (Google Chrome)
```

Draft syntax: [references/format.md](references/format.md). Full example:
[examples/ticket-triage.prd.md](examples/ticket-triage.prd.md).

## Credits

- The draft-plus-renderer architecture follows the idea of answer-me-with-html.
- The prototype-left, PRD-right layout follows the idea of [pmprd](https://github.com/xinyuefangfang/pmprd).

No code was copied from either project.

## License

MIT
