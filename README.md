# chat-prd-html

English | [简体中文](README.zh-CN.md)

Turn a requirement you discussed with an AI agent into **one offline HTML page**:

- **Left:** a clickable UI prototype (pages, dialogs, drawers) with orange numbered marks on the elements that matter.
- **Right:** the PRD notes for those numbers, plus open questions.

It ships as an agent skill (Claude Code, Codex, DeepSeek Harness and other `SKILL.md` hosts) and a
zero-dependency Node.js CLI.

## Why

- **The agent writes content, not HTML.** It writes a short Markdown draft (`*.prd.md`); the CLI owns layout,
  styling and navigation, so every page looks consistent.
- **Built-in checks.** Every mark must have a PRD note (and the reverse), and every button or link must point
  to a real screen. Errors come back with line numbers so the agent can fix them.
- **The agent can see its result.** `shot` renders one PNG per screen with headless Chrome.
- **One file, works offline.** CSS is inlined; no CDN, no runtime dependency. Easy to share or attach.

```
agent writes *.prd.md ──> scripts/cli.mjs build ──> one HTML file
          ↑                        │
          └── errors / warnings ───┘
```

## Install

Requires Node.js 18+. Clone the repo and link it into your agent's skill folder:

```sh
git clone https://github.com/laglangyue/chat-prd-html.git
ln -s "$PWD/chat-prd-html" ~/.codex/skills/chat-prd-html     # Codex
ln -s "$PWD/chat-prd-html" ~/.claude/skills/chat-prd-html    # Claude Code
```

For [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`), clone it straight into the
user skill folder:

```sh
git clone https://github.com/laglangyue/chat-prd-html.git ~/.dsh/skills/chat-prd-html
```

Then ask the agent, for example: *"Draw a prototype with a PRD for ticket triage"*. The agent agrees on the
screens with you, writes the draft, builds, screenshots, fixes issues and opens the page.

## Quick start (CLI only)

```sh
node scripts/cli.mjs init my-feature.prd.md          # copy the example draft
node scripts/cli.mjs build my-feature.prd.md --open  # write my-feature.html and open it
```

| Command | What it does |
|---|---|
| `init <draft.prd.md>` | Start a new draft from the example |
| `build <draft.prd.md> [-o out.html] [--open]` | Render the HTML page (also runs the checks) |
| `check <draft.prd.md>` | Report errors and warnings only; exits 1 on errors |
| `shot <page.html> [--screen id\|all] [-o out] [--width 1600] [--height 1000]` | One PNG per screen (needs Google Chrome) |

## Draft at a glance

```markdown
---
title: Ticket triage · UI prototype
lang: en
---

# 1 · Ticket list {#list}

:::header
Tickets
[[!New ticket > detail]]
:::

:::table {mk=1 click=detail}
| ID | Subject | Status |
| --- | --- | --- |
| T-1042 | Login fails on SSO | ((warn:Waiting)) |
:::

=== PRD
> Agents see their open tickets here.
[1] Sorted by SLA deadline; a row opens the ticket detail.
[?] Should closed tickets be hidden by default?

# 2 · Ticket detail {#detail drawer}

:::form
Subject | readonly | Login fails on SSO
Priority* | select | P1 / *P2 / P3
:::

:::footer
[[Cancel > close]] [[!Save > list "Saved"]]
:::

=== PRD
> Opens over the list as a drawer.
```

- `# N · Title {#id}` starts a screen; add `dialog` or `drawer` for overlays.
- Blocks: `header`, `kpi`, `table`, `stepper`, `tabs`, `alert`, `form`, `card`, `grid`, `box`, `progress`,
  `timeline`, `log`, `footer`, `sidebar`.
- `mk=n` / `[#n]` draws mark `n`; `[n]` under `=== PRD` is its note; `[?]` is an open question.

Full syntax: [references/format.md](references/format.md). Full example:
[examples/ticket-triage.prd.md](examples/ticket-triage.prd.md).

## Styling

- **Default:** Tailwind theme, precompiled into `styles/tailwind.css` and inlined.
- **Match your product:** add `css: prd-brand.css` to the frontmatter with a `:root { --prd-primary: …; }`
  mapping (optionally also your product's compiled local CSS). See
  [references/format.md#styling](references/format.md#styling).
- **Classic:** `theme: classic` uses the original hand-written style.

## Development

```sh
npm test                          # node --test
npm install && npm run build:css  # after editing styles/tailwind.src.css
```

## Credits

- The draft-plus-renderer architecture follows the idea of answer-me-with-html.
- The prototype-left, PRD-right layout follows the idea of [pmprd](https://github.com/xinyuefangfang/pmprd).

No code was copied from either project.

## License

[MIT](LICENSE)
