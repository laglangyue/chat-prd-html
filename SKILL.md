---
name: chat-to-html-prd
description: >-
  Turns a product requirement discussed in chat into one local HTML page: a clickable UI prototype on
  the left with orange numbered marks, and the matching PRD notes on the right. The model writes a short
  Markdown draft (*.prd.md); the bundled zero-dependency CLI renders, checks and screenshots it. Use when
  the user asks for a PRD with a prototype, a UI prototype for review, an annotated mockup, "原型 + PRD",
  "画个页面原型", "出个 html 的 prd", or wants to show how screens, states and roles fit together.
  Skip for a PRD without screens (write Markdown) or for production UI code.
---

# chat-to-html-prd

You write only the draft. `scripts/cli.mjs` (in this skill's directory, Node.js 18+, no install) does
layout, styling, navigation and checks. Do not hand-write HTML, CSS or JS.

Write the draft and the reply in the user's language (`lang: zh` or `lang: en` in the frontmatter).

## Workflow

1. **Agree on the screens first.** List the screens (pages, dialogs, drawers) and, for each, what the
   reviewer must decide. If the user has not said who the users are or what is out of scope, ask once.
2. **Match the frontend, if there is one.** When the feature belongs to an existing frontend (the user
   names it, or the repo has one), use its look instead of the default Tailwind theme:
   - Find its framework and tokens: Tailwind `@theme` / `tailwind.config`, CSS variables in a global
     stylesheet, or antd / MUI / Element theme tokens.
   - Write `prd-brand.css` next to the draft: one `:root { … }` that maps those tokens onto the
     `--prd-*` variables (table in `references/format.md` → Styling). Copy values; do not import.
   - If the frontend has a compiled local CSS file and its class names matter, list it too:
     `css: <path-to-app.css>, prd-brand.css`. Never link remote CSS; the page must work offline.
   With no frontend, keep the default theme and skip `css:`.
3. **Write the draft** to `<topic>.prd.md`: in a repo, `docs/prd/`; otherwise the current folder. Read
   `references/format.md` before your first draft in a session. Start from
   `examples/ticket-triage.prd.md` when unsure.
4. **Build:** `node <skill-dir>/scripts/cli.mjs build <draft> [-o out.html]`.
   - `✗ file:line [screen] …` is an error (unknown block, unknown link target, unclosed block). Fix the
     line and build again.
   - `! …` is a warning (a mark without a PRD note, a note without a mark, a screen without PRD). Fix
     all of them; a reviewer reads marks and notes as pairs.
5. **Look at it:** `node <skill-dir>/scripts/cli.mjs shot <out.html>` writes one PNG per screen with
   headless Google Chrome. View the PNGs and fix overlaps, empty areas or wrong screens.
6. **Open it** for the user with `build … --open` (Google Chrome on macOS) and reply in 2–4 lines: what
   the page covers, how many open questions (`[?]`) remain, and the path.

To change a page later, edit the draft and build again; never edit the HTML.

## Writing rules

- One screen = one `# N · Title {#id}` section: prototype blocks first, then `=== PRD`.
- Mark only what needs explaining. Every mark `{mk=n}` / `[#n]` has exactly one PRD note `[n]` on the same
  screen, numbered from 1 in reading order.
- A PRD note says what the element does, its rule or source of truth, and its edge cases. Not how it looks.
- Put undecided points in `[?]` lines; do not invent answers. Keep them short and answerable.
- Demo data is fake but realistic: real-looking counts, IDs and states, including an error or waiting
  state. Never use real customer, vendor or people names, credentials or internal URLs.
- Mark who or what does each step when it matters: `((teal:Rule))`, `((violet:Model))`, `((warn:Person))`.
- Steps that touch production or money: say in the PRD who confirms them.
- Say less: one sentence per note when possible; tables over paragraphs.
