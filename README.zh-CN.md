# chat-prd-html

[English](README.md) | 简体中文

把和 AI 讨论出的需求，变成**一个可离线打开的 HTML 页面**：

- **左边**：可点击的 UI 原型（页面、弹窗、抽屉），关键元素上有橙色编号。
- **右边**：与编号一一对应的 PRD 说明，以及待确认问题。

它既是一个 Agent 技能（支持 Claude Code、Codex、DeepSeek Harness 等读取 `SKILL.md` 的工具），也是一个零依赖的
Node.js 命令行工具。

## 为什么用它

- **Agent 只写内容，不写 HTML。** Agent 写一份简短的 Markdown 草稿（`*.prd.md`），布局、样式和页面跳转都由
  CLI 负责，所以每次产出的页面风格一致。
- **自带检查。** 每个编号都必须有对应的 PRD 条目（反之亦然），每个按钮和链接都必须指向存在的页面。
  报错会带行号，Agent 可以直接修。
- **Agent 能看到自己的成果。** `shot` 用无头 Chrome 给每个页面截一张 PNG。
- **单文件、可离线。** CSS 全部内联，不依赖 CDN 或任何运行时，方便分享和作为附件发送。

```
Agent 写 *.prd.md ──> scripts/cli.mjs build ──> 一个 HTML 文件
        ↑                        │
        └──── 错误 / 警告 ───────┘
```

## 安装

需要 Node.js 18+。克隆仓库，然后链接到 Agent 的技能目录：

```sh
git clone https://github.com/laglangyue/chat-prd-html.git
ln -s "$PWD/chat-prd-html" ~/.codex/skills/chat-prd-html     # Codex
ln -s "$PWD/chat-prd-html" ~/.claude/skills/chat-prd-html    # Claude Code
```

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`dsh`）用户直接克隆到用户技能目录：

```sh
git clone https://github.com/laglangyue/chat-prd-html.git ~/.dsh/skills/chat-prd-html
```

然后直接对 Agent 说，例如：“给工单分诊画一个带 PRD 的原型”。Agent 会先和你确认要哪些页面，再写草稿、
构建、截图检查、修正问题，最后打开页面。

## 快速上手（只用 CLI）

```sh
node scripts/cli.mjs init my-feature.prd.md          # 从示例复制一份草稿
node scripts/cli.mjs build my-feature.prd.md --open  # 生成 my-feature.html 并打开
```

| 命令 | 作用 |
|---|---|
| `init <draft.prd.md>` | 从示例新建一份草稿 |
| `build <draft.prd.md> [-o out.html] [--open]` | 生成 HTML 页面（同时执行检查） |
| `check <draft.prd.md>` | 只输出错误和警告；有错误时退出码为 1 |
| `shot <page.html> [--screen id\|all] [-o out] [--width 1600] [--height 1000]` | 每个页面截一张 PNG（需要 Google Chrome） |

## 草稿长什么样

```markdown
---
title: 工单分诊 · UI 原型
lang: zh
---

# 1 · 工单列表 {#list}

:::header
工单
[[!新建工单 > detail]]
:::

:::table {mk=1 click=detail}
| 编号 | 主题 | 状态 |
| --- | --- | --- |
| T-1042 | SSO 登录失败 | ((warn:待回复)) |
:::

=== PRD
> 客服在这里查看自己的未结工单。
[1] 按 SLA 截止时间排序；点击一行进入工单详情。
[?] 已关闭的工单是否默认隐藏？

# 2 · 工单详情 {#detail drawer}

:::form
主题 | readonly | SSO 登录失败
优先级* | select | P1 / *P2 / P3
:::

:::footer
[[取消 > close]] [[!保存 > list "已保存"]]
:::

=== PRD
> 以抽屉形式覆盖在列表上。
```

- `# N · 标题 {#id}` 开始一个页面；加 `dialog` 或 `drawer` 表示弹窗或抽屉。
- 可用的块：`header`、`kpi`、`table`、`stepper`、`tabs`、`alert`、`form`、`card`、`grid`、`box`、
  `progress`、`timeline`、`log`、`footer`、`sidebar`。
- `mk=n` / `[#n]` 画出编号 `n`；`=== PRD` 下的 `[n]` 是它的说明；`[?]` 是待确认问题。

完整语法见 [references/format.md](references/format.md)（英文），完整示例见
[examples/ticket-triage.prd.md](examples/ticket-triage.prd.md)。

## 样式

- **默认**：Tailwind 主题，预编译到 `styles/tailwind.css` 并内联进页面。
- **贴合现有产品**：在草稿 frontmatter 里加 `css: prd-brand.css`，文件中用 `:root { --prd-primary: …; }`
  把产品的颜色等变量映射过来（也可以再加上产品已编译好的本地 CSS）。见
  [references/format.md#styling](references/format.md#styling)。
- **经典样式**：`theme: classic` 使用最初的手写样式。

## 开发

```sh
npm test                          # node --test
npm install && npm run build:css  # 修改 styles/tailwind.src.css 后重新编译
```

## 致谢

- “草稿 + 渲染器”的架构借鉴了 answer-me-with-html 的思路。
- “左原型、右 PRD”的布局借鉴了 [pmprd](https://github.com/xinyuefangfang/pmprd) 的思路。

没有复制这两个项目的任何代码。

## 许可证

[MIT](LICENSE)
