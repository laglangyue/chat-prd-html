# Draft format (`*.prd.md`)

A draft has a frontmatter, an optional sidebar, then screens. Each screen has prototype blocks, then
`=== PRD` and the PRD notes for that screen.

```markdown
---
title: Ticket triage · UI prototype   # top bar and <title>
brand: Helpdesk                       # sidebar header (defaults to title)
lang: zh                              # zh (default) or en: UI labels
hint: 橙色编号 = 右侧 PRD 条目         # optional top-bar hint
theme: tailwind                       # tailwind (default) or classic
css: brand.css                        # optional local CSS, comma-separated, relative to the draft
---

:::sidebar
## Workspace
- All tickets ((new)) > list new detail   # first id is the link; all ids highlight this item
  - Rules > rules                          # two-space indent = sub item
- Team                                     # no target = static item
:::

# 1 · Ticket list {#list}
...prototype blocks...

=== PRD
> One-line summary of the screen.
[1] Note for mark 1.
## Interaction
- Plain Markdown list
[?] An open question
```

## Screens

`# <title> {#id flags key=value}` starts a screen. The title is shown in the top bar as written.

| Attribute | Meaning |
|---|---|
| `#id` | Stable id used by links and the URL hash. Always set it. |
| `dialog` | Render as a modal over another page. |
| `drawer` | Render as a right-side drawer over another page. |
| `over=id` | The page under a dialog or drawer (default: the previous page screen). |
| `title="…"` | Dialog or drawer title (default: screen title without the `N · ` prefix). |
| `hidden` | Leave out of the top bar (still reachable by links). |

## Blocks

A block starts with `:::name {attrs}` and ends with a line of exactly `:::`. To nest blocks, give the
outer block more colons (`::::grid` … `::::`). Any block takes `mk=n` to draw a dashed outline with
orange number `n`. Text outside blocks is Markdown (`##` heading, paragraphs, lists, `|` tables, `> ` muted line).

| Block | Lines | Attributes |
|---|---|---|
| `header` | first line = title; `> ` line = breadcrumb; a line of only buttons = actions; other lines = subtitle | |
| `kpi` | `label \| value \| note` | `cols` |
| `table` | Markdown table; `---:` right-aligns a column | `click=id` (row opens screen) |
| `stepper` | `state \| title \| sub \| who \| > id`; state = `done` `run` `stop` `wait` `human` | |
| `tabs` | `*Label (count) > id`; `*` = active | |
| `alert` | first line bold; a line of only buttons goes right | flag `info` `ok` `warn` `danger` |
| `form` | `label* \| kind \| value \| help` (see below) | `cols` (1–3) |
| `card` | any blocks or Markdown | `title`, `meta` |
| `grid` | each child block (or Markdown chunk) is a column | `cols` |
| `box` | placeholder text (image, chart, viewer) | `h` (px) |
| `progress` | `label \| 0–100 \| tone \| note` | |
| `timeline` | `time \| text` | |
| `log` | raw monospace text | |
| `footer` | text left, buttons right; sticky on pages, footer bar in dialogs | |

Form kinds: `text`, `textarea`, `select`, `choice` (radio cards), `check`, `file`, `readonly`, `date`,
`static`. A value starting with `~` is a placeholder. Options are split by ` / `; `*` marks the selected one:
`Priority* | select | P1 / *P2 / P3`. A trailing `*` on the label marks the field required.

## Inline syntax

| Syntax | Result |
|---|---|
| `[[Label]]` `[[!Label]]` `[[~Label]]` | button, primary button, danger button |
| `[[Label > id]]` | button that opens a screen; `close` / `back` closes a dialog or drawer |
| `[[Label > id "Saved"]]`, `[[Label > "Saved"]]` | also shows a toast |
| `((Text))`, `((tone:Text))` | pill; tone = `ok` `warn` `danger` `info` `gray` `violet` `teal` |
| `[#3]` | inline orange mark 3 (for headings or single words) |
| `[text](#id)` | link to a screen; `http(s):` links open in a new tab |
| `**bold**`, `` `code` `` | bold, code |

## PRD section

After `=== PRD`, Markdown with three extras:

- `> line` right under the title: one-line summary.
- `[n] text`: the note for mark `n`. Hovering a note highlights its mark and the other way round;
  clicking a note scrolls to its mark.
- `[?] text`: consecutive lines form a yellow "open questions" box.

`##` headings become section titles; `|` tables and lists work as usual.

## Checks

`check` and `build` report:

- errors: unknown block, unclosed block, link target that is no screen id, duplicate id, dialog without a page under it;
- warnings: mark without note, note without mark, screen without `=== PRD`, screen without `#id`, unknown stepper state or form kind.

## Page controls

Top bar buttons switch screens (also ← / →); the URL hash (`page.html#list`) opens a screen directly.
Esc or a click on the backdrop closes a dialog or drawer. The `编号 / Marks` button hides all marks for a clean look.

## Styling

The page is always one offline file. The CLI inlines, in this order:

1. The theme: `tailwind` (default; `styles/tailwind.css`, compiled from `styles/tailwind.src.css`) or
   `classic` (the original hand-written CSS).
2. Each file in `css:`. Local paths only: a missing file or an `http(s)://` URL is an error.

Every color and radius in the `tailwind` theme goes through these variables, so a small `:root { … }`
file in `css:` is enough to match a product:

| Variable | Used for | Default |
|---|---|---|
| `--prd-primary` | buttons, links, active tab, focus | blue-600 |
| `--prd-primary-hover` | button hover | blue-700 |
| `--prd-primary-soft` | selected row, active nav item, info tint | blue-50 |
| `--prd-side` / `--prd-side-ink` | sidebar background / text | blue-700 / white |
| `--prd-ink` / `--prd-muted` | body text / secondary text | slate-900 / slate-500 |
| `--prd-line` / `--prd-line-soft` | borders / row dividers | slate-200 / slate-100 |
| `--prd-surface` | cards, dialogs, PRD panel | white |
| `--prd-shell` | prototype background | slate-50 |
| `--prd-page` | page background | slate-100 |
| `--prd-topbar` | top bar | slate-900 |
| `--prd-radius` | cards, inputs, buttons | radius-lg |
| `--prd-mark` | numbered marks and their outline | orange-600 |
| `--prd-font` | font stack | Tailwind sans |

Matching an existing frontend: map its tokens onto the variables (for example
`--prd-primary: var(--ant-color-primary)` with the antd token values copied in), and optionally add its
compiled CSS file before the mapping file: `css: ../web/dist/app.css, prd-brand.css`.
