#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const VERSION = '0.1.0';
const NAME = 'chat-to-html-prd';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STEP_STATES = new Set(['done', 'run', 'stop', 'wait', 'human']);
const RESERVED_TARGETS = new Set(['close', 'back']);
const UI = {
  zh: { hint: '橙色编号 = 右侧 PRD 条目', marks: '编号', open: '待确认', empty: '这一屏还没有 PRD 说明' },
  en: { hint: 'Orange numbers = PRD notes on the right', marks: 'Marks', open: 'Open questions', empty: 'No PRD notes for this screen yet' },
};

const OPEN_RE = /^(:{3,})\s*([a-z][\w-]*)\s*(?:\{(.*)\})?\s*$/;
const SCREEN_RE = /^# (.+?)\s*(?:\{([^}]*)\})?\s*$/;
const PRD_RE = /^={3,}\s*PRD\s*$/i;
const INLINE_RE = /`([^`]+)`|\[\[([!~]?)(.+?)(?:\s+>\s+(.+?))?\]\]|\(\((?:(ok|warn|danger|info|gray|violet|teal):)?(.+?)\)\)|\[#(\d+)\]|\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*/g;
const CJK = /[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef\u3000-\u303f]/;

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clamp = (v, lo, hi, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.max(lo, n)) : dflt; };
const nonEmpty = b => b.lines.filter(l => l.trim());
const isButtonsOnly = t => t.includes('[[') && !t.replace(/\[\[.+?\]\]/g, '').trim();
const joinLines = ls => ls.reduce((a, l) => (!a ? l : CJK.test(a.slice(-1)) && CJK.test(l[0]) ? a + l : `${a} ${l}`), '');

export function parseAttrs(text = '') {
  const attrs = { flags: [] };
  const re = /#([\w-]+)|\.([\w-]+)|([\w-]+)=(?:"([^"]*)"|'([^']*)'|([^\s"']+))|([\w-]+)/g;
  for (const m of String(text).matchAll(re)) {
    if (m[1]) attrs.id = m[1];
    else if (m[2]) attrs.flags.push(m[2]);
    else if (m[3] && m[3] !== 'flags') attrs[m[3]] = m[4] ?? m[5] ?? m[6];
    else if (m[7]) attrs.flags.push(m[7]);
  }
  return attrs;
}

function splitRow(row) {
  return row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
}

function splitFrontmatter(src) {
  const meta = {};
  const m = src.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!m) return { meta, body: src, offset: 0 };
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([\w-]+)\s*:\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  return { meta, body: src.slice(m[0].length), offset: m[0].split('\n').length - 1 };
}

function parseNodes(lines, firstLine, issues, screen) {
  const nodes = [];
  let md = [];
  let mdLine = firstLine;
  const flush = () => {
    if (md.some(l => l.trim())) nodes.push({ kind: 'md', lines: md, line: mdLine });
    md = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(OPEN_RE);
    if (!m) {
      if (!md.length) mdLine = firstLine + i;
      md.push(lines[i]);
      continue;
    }
    flush();
    let j = i + 1;
    while (j < lines.length && lines[j].trim() !== m[1]) j++;
    if (j >= lines.length) issues.push({ level: 'error', line: firstLine + i, screen, msg: `block "${m[2]}" opened with ${m[1]} is never closed (add a line with exactly ${m[1]})` });
    nodes.push({ kind: 'block', name: m[2], attrs: parseAttrs(m[3]), lines: lines.slice(i + 1, j), line: firstLine + i });
    i = j;
  }
  flush();
  return nodes;
}

export function parseDraft(src) {
  src = String(src).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const issues = [];
  const { meta, body, offset } = splitFrontmatter(src);
  const lines = body.split('\n');
  const screens = [];
  const pre = [];
  let cur = null;
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ln = offset + i + 1;
    if (fence) {
      if (line.trim() === fence) fence = null;
    } else if (OPEN_RE.test(line)) {
      fence = line.match(OPEN_RE)[1];
    } else {
      const h = line.match(SCREEN_RE);
      if (h) {
        cur = { title: h[1].trim(), attrs: parseAttrs(h[2]), line: ln, body: [], start: ln + 1 };
        screens.push(cur);
        continue;
      }
    }
    (cur ? cur.body : pre).push(line);
  }
  const preNodes = parseNodes(pre, offset + 1, issues, null);
  const sidebar = preNodes.find(n => n.kind === 'block' && n.name === 'sidebar') || null;
  for (const n of preNodes) {
    if (n !== sidebar) issues.push({ level: 'warn', line: n.line, screen: null, msg: 'content before the first "# screen" is ignored (only :::sidebar belongs there)' });
  }
  let lastPage = null;
  screens.forEach((s, i) => {
    s.id = s.attrs.id || `s${i}`;
    s.kind = s.attrs.flags.includes('dialog') ? 'dialog' : s.attrs.flags.includes('drawer') ? 'drawer' : 'page';
    s.hidden = s.attrs.flags.includes('hidden');
    if (s.kind === 'page') lastPage = s.id;
    else s.over = s.attrs.over || lastPage || null;
    const cut = s.body.findIndex(l => PRD_RE.test(l));
    s.protoLines = cut < 0 ? s.body : s.body.slice(0, cut);
    s.prdLines = cut < 0 ? null : s.body.slice(cut + 1);
    s.prdStart = cut < 0 ? null : s.start + cut + 1;
  });
  if (!screens.length) issues.push({ level: 'error', line: 1, screen: null, msg: 'no screens: start each screen with a line like "# 1 · List {#list}"' });
  return { meta, sidebar, screens, issues };
}

function addTarget(ctx, id, line) {
  ctx.targets.push({ id, screen: ctx.screen, line });
  return ` data-go="${esc(id)}"`;
}

function action(spec, ctx) {
  if (!spec) return '';
  const m = spec.trim().match(/^([\w-]+)?\s*(?:"(.*)")?$/);
  if (!m) {
    ctx.issues.push({ level: 'error', line: ctx.line, screen: ctx.screen, msg: `bad button action "${spec}": use [[Label > target]] or [[Label > target "toast"]]` });
    return '';
  }
  return (m[1] ? addTarget(ctx, m[1], ctx.line) : '') + (m[2] ? ` data-toast="${esc(m[2])}"` : '');
}

function link(text, href, ctx) {
  if (href.startsWith('#')) return `<a${addTarget(ctx, href.slice(1), ctx.line)}>${inl(text, ctx)}</a>`;
  if (/^(https?:|mailto:)/i.test(href)) return `<a href="${esc(href)}" target="_blank" rel="noopener">${inl(text, ctx)}</a>`;
  return inl(text, ctx);
}

export function inl(s, ctx) {
  s = String(s ?? '');
  let out = '';
  let last = 0;
  for (const m of s.matchAll(INLINE_RE)) {
    out += esc(s.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] !== undefined) out += `<code>${esc(m[1])}</code>`;
    else if (m[3] !== undefined) {
      const cls = m[2] === '!' ? 'btn pri' : m[2] === '~' ? 'btn danger' : 'btn';
      out += `<button class="${cls}"${action(m[4], ctx)}>${inl(m[3], ctx)}</button>`;
    } else if (m[6] !== undefined) out += `<span class="pill p-${m[5] || 'gray'}">${inl(m[6], ctx)}</span>`;
    else if (m[7] !== undefined) {
      ctx.marks.add(Number(m[7]));
      out += `<span class="mark" data-mk="${m[7]}">${m[7]}</span>`;
    } else if (m[8] !== undefined) out += link(m[8], m[9], ctx);
    else if (m[10] !== undefined) out += `<b>${inl(m[10], ctx)}</b>`;
  }
  return out + esc(s.slice(last));
}

function renderTable(rows, attrs, ctx) {
  const cells = rows.map(splitRow);
  const head = cells[0] || [];
  let body = cells.slice(1);
  let align = [];
  if (body[0] && body[0].every(c => /^:?-{2,}:?$/.test(c))) {
    align = body[0].map(c => (c.endsWith(':') ? (c.startsWith(':') ? 'c' : 'n') : ''));
    body = body.slice(1);
  }
  const cls = i => (align[i] ? ` class="${align[i]}"` : '');
  const go = attrs.click ? addTarget(ctx, attrs.click, ctx.line) : '';
  return `<div class="tbl"><table><thead><tr>${head.map((h, i) => `<th${cls(i)}>${inl(h, ctx)}</th>`).join('')}</tr></thead><tbody>${body
    .map(r => `<tr${go ? ` class="click"${go}` : ''}>${head.map((_, i) => `<td${cls(i)}>${inl(r[i] ?? '', ctx)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>`;
}

const SPECIAL = [/^\|/, /^#{2,4}\s/, /^[-*]\s+/, /^\d+\.\s+/, /^>\s/, /^\[(\d+|\?)\]\s?/];

export function renderMd(lines, ctx, prd = false) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const t = lines[i].trim();
    ctx.line = (ctx.base ?? 0) + i;
    if (!t) { i++; continue; }
    let m;
    if (t.startsWith('|')) {
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(lines[i++]);
      out.push(renderTable(rows, {}, ctx));
    } else if ((m = t.match(/^(#{2,4})\s+(.*)$/))) {
      const lvl = prd ? Math.min(m[1].length + 1, 5) : m[1].length;
      out.push(`<h${lvl}>${inl(m[2], ctx)}</h${lvl}>`);
      i++;
    } else if (prd && (m = t.match(/^\[(\d+)\]\s*(.*)$/))) {
      ctx.notes.add(Number(m[1]));
      out.push(`<div class="note" data-note="${m[1]}"><span class="mark">${m[1]}</span><div>${inl(m[2], ctx)}</div></div>`);
      i++;
    } else if (prd && t.startsWith('[?]')) {
      const qs = [];
      while (i < lines.length && lines[i].trim().startsWith('[?]')) qs.push(lines[i++].trim().slice(3).trim());
      out.push(`<div class="open"><b>${esc(ctx.ui.open)}</b><ul>${qs.map(q => `<li>${inl(q, ctx)}</li>`).join('')}</ul></div>`);
    } else if (/^([-*]|\d+\.)\s+/.test(t)) {
      const tag = /^\d+\./.test(t) ? 'ol' : 'ul';
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      out.push(`<${tag}>${items.map(x => `<li>${inl(x, ctx)}</li>`).join('')}</${tag}>`);
    } else if (t.startsWith('> ')) {
      out.push(`<p class="${prd ? 'sub' : 'muted'}">${inl(t.slice(2), ctx)}</p>`);
      i++;
    } else {
      const para = [t];
      i++;
      while (i < lines.length && lines[i].trim() && !SPECIAL.some(re => re.test(lines[i].trim()))) para.push(lines[i++].trim());
      out.push(`<p>${inl(joinLines(para), ctx)}</p>`);
    }
  }
  return out.join('');
}

let radioGroup = 0;

const R = {
  header(b, ctx) {
    let title = '';
    let crumbs = '';
    let actions = '';
    const subs = [];
    for (const l of nonEmpty(b)) {
      const t = l.trim();
      if (t.startsWith('> ')) crumbs = inl(t.slice(2), ctx);
      else if (isButtonsOnly(t)) actions += inl(t, ctx);
      else if (!title) title = inl(t, ctx);
      else subs.push(inl(t, ctx));
    }
    return `<div class="head"><div class="grow">${crumbs ? `<div class="crumbs">${crumbs}</div>` : ''}<h1>${title}</h1>${subs.map(s => `<div class="meta">${s}</div>`).join('')}</div>${actions ? `<div class="row">${actions}</div>` : ''}</div>`;
  },
  kpi(b, ctx) {
    const items = nonEmpty(b).map(splitRow);
    const cols = clamp(b.attrs.cols, 1, 6, Math.min(items.length, 4) || 1);
    return `<div class="grid" style="--cols:${cols}">${items
      .map(([l, v, n]) => `<div class="kpi"><div class="l">${inl(l, ctx)}</div><div class="v">${inl(v, ctx)}</div>${n ? `<div class="n">${inl(n, ctx)}</div>` : ''}</div>`)
      .join('')}</div>`;
  },
  table(b, ctx) {
    return renderTable(nonEmpty(b), b.attrs, ctx);
  },
  stepper(b, ctx) {
    return `<div class="stepper">${nonEmpty(b)
      .map(l => {
        const c = splitRow(l);
        const target = c.length > 1 && c[c.length - 1].startsWith('>') ? c.pop().slice(1).trim() : '';
        const [st = 'wait', title = '', sub = '', who = ''] = c;
        let state = st.toLowerCase();
        if (!STEP_STATES.has(state)) {
          ctx.issues.push({ level: 'warn', line: b.line, screen: ctx.screen, msg: `stepper state "${st}" is not one of done/run/stop/wait/human` });
          state = 'wait';
        }
        const go = target ? addTarget(ctx, target, b.line) : '';
        return `<div class="step ${state === 'human' ? 'wait human' : state}${go ? ' click' : ''}"${go}><div class="t">${inl(title, ctx)}</div>${sub ? `<div class="s">${inl(sub, ctx)}</div>` : ''}${who ? `<div class="who">${inl(who, ctx)}</div>` : ''}</div>`;
      })
      .join('')}</div>`;
  },
  tabs(b, ctx) {
    return `<div class="tabs">${nonEmpty(b)
      .map(l => {
        const m = l.trim().match(/^(\*)?\s*(.+?)(?:\s*\((\d+)\))?(?:\s*>\s*([\w-]+))?$/);
        const go = m[4] ? addTarget(ctx, m[4], b.line) : '';
        return `<button class="${m[1] ? 'on' : ''}"${go}>${inl(m[2], ctx)}${m[3] ? `<span class="c">${m[3]}</span>` : ''}</button>`;
      })
      .join('')}</div>`;
  },
  alert(b, ctx) {
    const tone = ['ok', 'warn', 'danger', 'info'].find(t => b.attrs.flags.includes(t)) || 'info';
    const lines = nonEmpty(b).map(l => l.trim());
    const acts = lines.filter(isButtonsOnly);
    const text = lines.filter(l => !isButtonsOnly(l));
    return `<div class="alert ${tone}"><div class="grow">${text.map((t, i) => (i === 0 ? `<b>${inl(t, ctx)}</b>` : `<div>${inl(t, ctx)}</div>`)).join('')}</div>${acts.length ? `<div class="row">${acts.map(a => inl(a, ctx)).join('')}</div>` : ''}</div>`;
  },
  form(b, ctx) {
    const cols = clamp(b.attrs.cols, 1, 3, 1);
    const fields = nonEmpty(b).map(l => {
      const [rawLabel = '', rawKind = 'text', value = '', help = ''] = splitRow(l);
      const req = rawLabel.endsWith('*');
      const label = `${inl(req ? rawLabel.slice(0, -1) : rawLabel, ctx)}${req ? '<span class="req">*</span>' : ''}`;
      const kind = rawKind.toLowerCase() || 'text';
      const ph = value.startsWith('~');
      const val = ph ? value.slice(1) : value;
      const valAttr = ph ? ` placeholder="${esc(val)}"` : ` value="${esc(val)}"`;
      const opts = val.split(/\s+\/\s+/).filter(Boolean).map(o => ({ on: o.startsWith('*'), text: o.replace(/^\*/, '') }));
      let control;
      if (kind === 'textarea') control = `<textarea class="input"${ph ? ` placeholder="${esc(val)}"` : ''}>${ph ? '' : esc(val)}</textarea>`;
      else if (kind === 'select') control = `<select class="input">${opts.map(o => `<option${o.on ? ' selected' : ''}>${esc(o.text)}</option>`).join('')}</select>`;
      else if (kind === 'choice') {
        const group = `g${++radioGroup}`;
        control = `<div class="choice">${opts.map(o => `<label class="${o.on ? 'on' : ''}"><input type="radio" name="${group}"${o.on ? ' checked' : ''}>${inl(o.text, ctx)}</label>`).join('')}</div>`;
      } else if (kind === 'check') control = `<div class="checks">${opts.map(o => `<label><input type="checkbox"${o.on ? ' checked' : ''}> ${inl(o.text, ctx)}</label>`).join('')}</div>`;
      else if (kind === 'file') control = `<div class="drop">${inl(val, ctx)}</div>`;
      else if (kind === 'static') control = `<div class="static">${inl(val, ctx)}</div>`;
      else if (kind === 'readonly') control = `<input class="input" readonly${valAttr}>`;
      else {
        if (kind !== 'text' && kind !== 'date') ctx.issues.push({ level: 'warn', line: b.line, screen: ctx.screen, msg: `form field kind "${rawKind}" unknown; use text/textarea/select/choice/check/file/static/readonly/date` });
        control = `<input class="input" type="${kind === 'date' ? 'date' : 'text'}"${valAttr}>`;
      }
      return `<div class="field${kind === 'textarea' ? ' full' : ''}"><label>${label}</label>${control}${help ? `<div class="help">${inl(help, ctx)}</div>` : ''}</div>`;
    });
    return `<div class="fields" style="--cols:${cols}">${fields.join('')}</div>`;
  },
  log(b) {
    const lines = [...b.lines];
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    return `<pre class="log">${esc(lines.join('\n'))}</pre>`;
  },
  card(b, ctx) {
    const { title, meta } = b.attrs;
    return `<div class="card">${title || meta ? `<div class="ch"><h3>${inl(title, ctx)}</h3>${meta ? `<span class="muted small">${inl(meta, ctx)}</span>` : ''}</div>` : ''}${renderNodes(parseNodes(b.lines, b.line + 1, ctx.issues, ctx.screen), ctx)}</div>`;
  },
  grid(b, ctx) {
    const nodes = parseNodes(b.lines, b.line + 1, ctx.issues, ctx.screen);
    const cols = clamp(b.attrs.cols, 1, 6, Math.min(nodes.length, 6) || 1);
    return `<div class="grid" style="--cols:${cols}">${nodes.map(n => `<div class="cell">${renderNodes([n], ctx)}</div>`).join('')}</div>`;
  },
  box(b, ctx) {
    const h = clamp(b.attrs.h, 40, 900, 160);
    return `<div class="box" style="height:${h}px"><div>${nonEmpty(b).map(l => inl(l.trim(), ctx)).join('<br>')}</div></div>`;
  },
  progress(b, ctx) {
    return `<div class="progs">${nonEmpty(b)
      .map(l => {
        const [label = '', value = '0', tone = 'info', note = ''] = splitRow(l);
        const v = Math.max(0, Math.min(100, Number.parseFloat(value) || 0));
        const t = ['ok', 'warn', 'danger', 'info', 'violet', 'teal', 'gray'].includes(tone) ? tone : 'info';
        return `<div class="prog"><div class="row"><span>${inl(label, ctx)}</span>${note ? `<span class="muted small">${inl(note, ctx)}</span>` : ''}<span class="sp"></span><b>${esc(value)}${/%$/.test(value) ? '' : '%'}</b></div><div class="bar"><span class="t-${t}" style="width:${v}%"></span></div></div>`;
      })
      .join('')}</div>`;
  },
  timeline(b, ctx) {
    return `<ul class="tl">${nonEmpty(b)
      .map(l => {
        const [time = '', ...rest] = splitRow(l);
        return `<li><span class="time">${inl(time, ctx)}</span>${inl(rest.join(' · '), ctx)}</li>`;
      })
      .join('')}</ul>`;
  },
  footer(b, ctx) {
    const lines = nonEmpty(b).map(l => l.trim());
    const acts = lines.filter(isButtonsOnly);
    const text = lines.filter(l => !isButtonsOnly(l));
    return `<div class="foot"><div class="grow">${text.map(t => inl(t, ctx)).join('<br>')}</div>${acts.map(a => inl(a, ctx)).join('')}</div>`;
  },
};

function renderBlock(b, ctx) {
  ctx.line = b.line;
  const fn = Object.hasOwn(R, b.name) ? R[b.name] : null;
  if (!fn) {
    ctx.issues.push({ level: 'error', line: b.line, screen: ctx.screen, msg: `unknown block ":::${b.name}"; known: ${Object.keys(R).join(', ')}` });
    return '';
  }
  let html = fn(b, ctx);
  if (b.attrs.mk) {
    const n = Number.parseInt(b.attrs.mk, 10);
    if (Number.isFinite(n)) {
      ctx.marks.add(n);
      html = `<div class="mk" data-mk="${n}"><span class="mark">${n}</span>${html}</div>`;
    }
  }
  return html;
}

function renderNodes(nodes, ctx) {
  return nodes
    .map(n => {
      if (n.kind === 'block') return renderBlock(n, ctx);
      ctx.base = n.line;
      const html = renderMd(n.lines, ctx);
      ctx.base = 0;
      return html;
    })
    .join('');
}

function renderSidebar(block, meta, ctx) {
  let html = `<div class="brand">${inl(meta.brand || meta.title || '', ctx)}</div>`;
  for (const l of block.lines) {
    const t = l.trim();
    if (!t) continue;
    if (t.startsWith('## ')) {
      html += `<div class="grp">${inl(t.slice(3), ctx)}</div>`;
      continue;
    }
    const sub = /^\s{2,}[-*]\s/.test(l);
    const m = t.replace(/^[-*]\s+/, '').match(/^(.+?)(?:\s+>\s+([\w-]+(?:\s+[\w-]+)*))?$/);
    const ids = m[2] ? m[2].split(/\s+/) : [];
    const go = ids.length ? addTarget(ctx, ids[0], block.line) : '';
    ids.slice(1).forEach(id => ctx.targets.push({ id, screen: null, line: block.line }));
    html += `<div class="it${sub ? ' sub' : ''}${go ? ' click' : ''}"${go}${ids.length ? ` data-screens="${esc(ids.join(' '))}"` : ''}>${inl(m[1], ctx)}</div>`;
  }
  return html;
}

function newCtx(issues, ui, screen) {
  return { issues, ui, screen, marks: new Set(), notes: new Set(), targets: [], line: 0, base: 0 };
}

const THEMES = { tailwind: () => fs.readFileSync(path.join(ROOT, 'styles', 'tailwind.css'), 'utf8'), classic: () => CSS };

function themeCss(meta, baseDir, issues) {
  let name = String(meta.theme || 'tailwind').trim().toLowerCase();
  if (!THEMES[name]) {
    issues.push({ level: 'warn', line: 1, screen: null, msg: `theme "${meta.theme}" unknown; use tailwind or classic (using tailwind)` });
    name = 'tailwind';
  }
  const parts = [THEMES[name]()];
  for (const rel of String(meta.css || '').split(',').map(s => s.trim()).filter(Boolean)) {
    if (/^[a-z]+:\/\//i.test(rel) || rel.startsWith('//')) {
      issues.push({ level: 'error', line: 1, screen: null, msg: `css "${rel}" is remote; only local files are inlined (the page must work offline)` });
      continue;
    }
    const abs = path.resolve(baseDir, rel);
    if (!fs.existsSync(abs)) {
      issues.push({ level: 'error', line: 1, screen: null, msg: `css file "${rel}" not found (resolved to ${abs})` });
      continue;
    }
    parts.push(`/* ${rel.replace(/\*\//g, '')} */\n${fs.readFileSync(abs, 'utf8')}`);
  }
  return parts.join('\n').replace(/<\/style/gi, '<\\/style');
}

export function build(src, opts = {}) {
  radioGroup = 0;
  const doc = parseDraft(src);
  const { meta, sidebar, screens, issues } = doc;
  const styles = themeCss(meta, opts.baseDir || process.cwd(), issues);
  const lang = /^en/i.test(meta.lang || '') ? 'en' : 'zh';
  const ui = UI[lang];
  const targets = [];
  const seen = new Map();
  for (const s of screens) {
    if (seen.has(s.id)) issues.push({ level: 'error', line: s.line, screen: s.id, msg: `duplicate screen id "${s.id}" (first used on line ${seen.get(s.id)})` });
    else seen.set(s.id, s.line);
    if (!s.attrs.id) issues.push({ level: 'warn', line: s.line, screen: s.id, msg: `screen has no id; add {#some-id} so links stay stable (using "${s.id}")` });
  }
  const ids = new Set(screens.map(s => s.id));
  const sideCtx = newCtx(issues, ui, null);
  const sideHtml = sidebar ? renderSidebar(sidebar, meta, sideCtx) : '';
  targets.push(...sideCtx.targets);

  const pages = [];
  const overlays = [];
  const prds = [];
  for (const s of screens) {
    const ctx = newCtx(issues, ui, s.id);
    const nodes = parseNodes(s.protoLines, s.start, issues, s.id);
    if (s.kind === 'page') {
      pages.push(`<section class="screen" data-id="${esc(s.id)}" hidden>${renderNodes(nodes, ctx)}</section>`);
    } else {
      if (!s.over || !ids.has(s.over) || screens.find(x => x.id === s.over)?.kind !== 'page') {
        issues.push({ level: 'error', line: s.line, screen: s.id, msg: `${s.kind} needs over=<page id> naming a page screen to sit on` });
      }
      const foot = nodes.filter(n => n.kind === 'block' && n.name === 'footer');
      const body = nodes.filter(n => !foot.includes(n));
      const title = s.attrs.title || s.title.replace(/^[\w.]+\s*·\s*/, '');
      const head = `<div class="dh"><b>${inl(title, ctx)}</b><span class="sp"></span><button class="x" data-go="close" aria-label="close">×</button></div>`;
      const footHtml = foot.length ? `<div class="df">${renderNodes(foot, ctx)}</div>` : '';
      overlays.push(`<section class="screen overlay ov-${s.kind}" data-id="${esc(s.id)}" hidden><div class="${s.kind}">${head}<div class="db">${renderNodes(body, ctx)}</div>${footHtml}</div></section>`);
    }
    const pctx = { ...newCtx(issues, ui, s.id), targets: ctx.targets, base: s.prdStart ?? 0 };
    const prdBody = s.prdLines ? renderMd(s.prdLines, pctx, true) : '';
    prds.push(`<section class="prd-screen" data-for="${esc(s.id)}" hidden><h2>${inl(s.title, pctx)}</h2>${prdBody || `<p class="muted">${esc(ui.empty)}</p>`}</section>`);
    targets.push(...ctx.targets);

    if (!s.prdLines) issues.push({ level: 'warn', line: s.line, screen: s.id, msg: 'screen has no "=== PRD" section' });
    for (const n of ctx.marks) if (!pctx.notes.has(n)) issues.push({ level: 'warn', line: s.line, screen: s.id, msg: `mark ${n} has no PRD note "[${n}]"` });
    for (const n of pctx.notes) if (!ctx.marks.has(n)) issues.push({ level: 'warn', line: s.prdStart ?? s.line, screen: s.id, msg: `PRD note [${n}] has no mark ${n} on the prototype (use {mk=${n}} or [#${n}])` });
  }
  for (const t of targets) {
    if (!ids.has(t.id) && !RESERVED_TARGETS.has(t.id)) issues.push({ level: 'error', line: t.line, screen: t.screen, msg: `link target "${t.id}" is not a screen id` });
  }
  issues.sort((a, b) => (a.line || 0) - (b.line || 0));

  const title = meta.title || 'Prototype';
  const data = JSON.stringify(screens.map(s => ({ id: s.id, kind: s.kind, over: s.over || null }))).replace(/</g, '\\u003c');
  const tabs = screens.filter(s => !s.hidden).map(s => `<button data-go="${esc(s.id)}">${esc(s.title)}</button>`).join('');
  const html = `<!doctype html>
<html lang="${lang === 'en' ? 'en' : 'zh-CN'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="generator" content="${NAME} ${VERSION}">
<title>${esc(title)}</title>
<style>${styles}</style>
</head>
<body>
<div class="topbar"><b>${esc(title)}</b>${tabs}<span class="sp"></span><span class="hint">${esc(meta.hint || ui.hint)}</span><button id="mkt" class="on">${esc(ui.marks)}</button></div>
<div class="wrap">
<div class="app${sidebar ? '' : ' noside'}">${sidebar ? `<aside class="side">${sideHtml}</aside>` : ''}<main class="main">${pages.join('\n')}</main>${overlays.join('\n')}</div>
<aside class="prd" id="prd">${prds.join('\n')}</aside>
</div>
<div class="toast" id="toast" hidden></div>
<script>const SCREENS=${data};${RUNTIME}</script>
</body>
</html>
`;
  return { html, issues, screens, meta };
}

const CSS = `:root{--primary:#1868db;--primary-h:#0b4fb0;--tint:#e9f2ff;--ink:#141414;--ink2:#5c5c5c;--line:#e0e0e0;--line2:#eee;--shell:#fafafa;--side:#0b4fb0;--mark:#e8590c;
--ok:#216e4e;--ok-bg:#dcfff1;--warn:#7f5f01;--warn-bg:#fff7d6;--danger:#ae2a19;--danger-bg:#ffedeb;--info:#0c56c4;--info-bg:#e9f2ff;--violet:#5e4db2;--violet-bg:#f3f0ff;--teal:#206a83;--teal-bg:#e7f9ff;--gray:#555;--gray-bg:#f0f0f0;--r:8px;--rs:4px}
*{box-sizing:border-box}
body{margin:0;font:13px/1.5 Inter,-apple-system,"PingFang SC","Microsoft YaHei","Helvetica Neue",sans-serif;color:var(--ink);background:#e9ebef}
button{font:inherit;cursor:pointer}
[hidden]{display:none!important}
a[data-go]{color:var(--primary);cursor:pointer;text-decoration:none}
.sp{flex:1}.grow{flex:1;min-width:0}.muted{color:var(--ink2)}.small{font-size:12px}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;background:#f1f2f4;border-radius:3px;padding:0 4px}
.topbar{position:sticky;top:0;z-index:50;background:#1d2430;color:#fff;display:flex;align-items:center;gap:6px;padding:8px 14px;flex-wrap:wrap}
.topbar b{margin-right:10px;font-size:14px}
.topbar button{background:transparent;border:1px solid #3c4658;color:#cfd6e2;border-radius:999px;padding:3px 11px;font-size:12px}
.topbar button.on{background:#fff;color:#1d2430;border-color:#fff}
.topbar .hint{color:#9aa5b8;font-size:12px}
.wrap{display:grid;grid-template-columns:minmax(0,1fr) 420px;gap:14px;padding:14px;align-items:start}
.app{background:var(--shell);border:1px solid #cfd3da;border-radius:10px;overflow:clip;display:grid;grid-template-columns:200px minmax(0,1fr);min-height:calc(100vh - 80px);position:relative}
.app.noside{grid-template-columns:minmax(0,1fr)}
.side{background:var(--side);color:#fff;padding:12px 8px;font-size:12.5px}
.side .brand{font-weight:700;padding:4px 8px 12px;font-size:13px}
.side .grp{opacity:.65;font-size:11px;padding:10px 8px 4px;letter-spacing:.04em}
.side .it{padding:5px 8px;border-radius:6px;opacity:.85;display:flex;gap:6px;align-items:center}
.side .it.click{cursor:pointer}.side .it.sub{padding-left:22px}
.side .it.on{background:rgba(255,255,255,.16);opacity:1;font-weight:600}
.side .pill{font-size:10px;padding:0 5px;background:#ffd75e;color:#3a2c00}
.main{padding:18px 22px 24px;min-width:0}
.main p{margin:0 0 10px}.main ul,.main ol{margin:0 0 10px;padding-left:18px}
h1{font-size:20px;margin:0;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
h2{font-size:15px;margin:0 0 8px}h3{font-size:13px;margin:0 0 6px}
.head{display:flex;align-items:flex-start;gap:12px;margin-bottom:14px}
.crumbs{color:var(--ink2);font-size:12px;margin-bottom:6px}
.meta{color:var(--ink2);font-size:12px;margin-top:4px}
.btn{border:1px solid var(--line);background:#fff;border-radius:var(--rs);padding:5px 12px;color:var(--ink)}
.btn:hover{background:#f4f6f8}
.btn.pri{background:var(--primary);color:#fff;border-color:var(--primary)}.btn.pri:hover{background:var(--primary-h)}
.btn.danger{color:var(--danger);border-color:#e6b3ab}
.card{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:14px;margin-bottom:12px}
.card .ch{display:flex;align-items:center;gap:8px;margin-bottom:8px}.card .ch h3{margin:0;flex:1}
.card>:last-child,.cell>:last-child,.mk>:last-child{margin-bottom:0}
.grid{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:12px;margin-bottom:12px}
.kpi{background:#fff;border:1px solid var(--line);border-radius:var(--r);padding:10px 12px}
.kpi .v{font-size:20px;font-weight:650}.kpi .l,.kpi .n{color:var(--ink2);font-size:12px}
.tbl{border:1px solid var(--line);border-radius:var(--r);overflow:auto;margin-bottom:12px;background:#fff}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:7px 9px;border-bottom:1px solid var(--line2);vertical-align:top}
th{font-weight:600;color:var(--ink2);font-size:12px;background:#fafafa}
tbody tr:last-child td{border-bottom:0}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}td.c,th.c{text-align:center}
tr.click{cursor:pointer}tr.click:hover td{background:#f5f8fd}
.pill{display:inline-flex;align-items:center;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:550;white-space:nowrap}
.p-ok{background:var(--ok-bg);color:var(--ok)}.p-warn{background:var(--warn-bg);color:var(--warn)}.p-danger{background:var(--danger-bg);color:var(--danger)}.p-info{background:var(--info-bg);color:var(--info)}
.p-gray{background:var(--gray-bg);color:var(--gray)}.p-violet{background:var(--violet-bg);color:var(--violet)}.p-teal{background:var(--teal-bg);color:var(--teal)}
.tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);margin:4px 0 14px}
.tabs button{border:0;background:transparent;padding:8px 12px;color:var(--ink2);border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs button.on{color:var(--primary);border-bottom-color:var(--primary);font-weight:600}
.tabs .c{margin-left:5px;background:#eef0f3;border-radius:999px;padding:0 6px;font-size:11px;color:#444}
.tabs button.on .c{background:var(--tint);color:var(--primary)}
.stepper{display:flex;background:#fff;border:1px solid var(--line);border-radius:var(--r);overflow:hidden;margin-bottom:12px}
.step{flex:1;padding:9px 10px;border-right:1px solid var(--line2);font-size:12px;min-width:0}
.step:last-child{border-right:0}.step.click{cursor:pointer}.step.click:hover{background:#f5f8fd}
.step .t{font-weight:600;display:flex;gap:6px;align-items:center}.step .s{color:var(--ink2);font-size:11.5px;margin-top:2px}.step .who{margin-top:4px}
.step.done .t::before{content:"✓";color:var(--ok)}
.step.run{background:#f2f7ff}.step.run .t::before{content:"●";color:var(--primary)}
.step.stop{background:#fff6f4}.step.stop .t::before{content:"■";color:var(--danger)}
.step.wait{color:#777}.step.wait .t::before{content:"○";color:#aaa}.step.wait.human .t::before{content:"◆";color:var(--warn)}
.alert{border-radius:var(--r);padding:10px 12px;margin-bottom:12px;display:flex;gap:10px;align-items:center;border:1px solid}
.alert.danger{background:var(--danger-bg);border-color:#efc2ba;color:#5d1a10}.alert.warn{background:var(--warn-bg);border-color:#ecd98f;color:#4d3a00}
.alert.info{background:var(--info-bg);border-color:#b9d3f7;color:#0b3a80}.alert.ok{background:var(--ok-bg);border-color:#a6e1c6;color:#0f4430}
.fields{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:0 14px}
.field{margin-bottom:12px}.field.full{grid-column:1/-1}
.field label{display:block;font-weight:600;font-size:12px;margin-bottom:4px}
.field .help{color:var(--ink2);font-size:11.5px;margin-top:3px}.req{color:var(--danger);margin-left:2px}
.input{width:100%;border:1px solid #c9ced6;border-radius:var(--rs);padding:6px 8px;font:inherit;background:#fff}
textarea.input{min-height:70px;resize:vertical}.input[readonly]{background:#f5f5f5;color:#555}
.choice{display:flex;gap:8px;flex-wrap:wrap}
.choice label{flex:1;min-width:80px;border:1px solid #c9ced6;border-radius:6px;padding:7px 8px;cursor:pointer;font-weight:400;font-size:12.5px;margin:0}
.choice label.on{border-color:var(--primary);background:var(--tint)}.choice input{margin:0 5px 0 0}
.checks label{display:inline-flex;gap:4px;margin-right:14px;font-weight:400;font-size:12.5px}
.drop{border:1.5px dashed #c9ced6;border-radius:6px;padding:16px;text-align:center;color:var(--ink2);background:#fff}
.box{background:repeating-linear-gradient(45deg,#f6f7f9,#f6f7f9 10px,#eef0f3 10px,#eef0f3 20px);border:1px dashed #c9ced6;border-radius:6px;display:flex;align-items:center;justify-content:center;color:#777;text-align:center;margin-bottom:12px;padding:10px}
.log{background:#14181f;color:#d7dde8;border-radius:6px;padding:10px;font:11.5px/1.55 ui-monospace,Menlo,monospace;white-space:pre-wrap;max-height:280px;overflow:auto;margin:0 0 12px}
.progs{margin-bottom:12px}.prog{margin-bottom:9px}.prog .row{font-size:12px;margin-bottom:3px}
.bar{height:8px;background:#edf0f4;border-radius:99px;overflow:hidden}.bar span{display:block;height:100%;border-radius:99px}
.t-ok{background:#22a06b}.t-warn{background:#e2b203}.t-danger{background:#e34935}.t-info{background:var(--primary)}.t-violet{background:#8270db}.t-teal{background:#2898bd}.t-gray{background:#999}
.tl{list-style:none;margin:0 0 12px;padding:0 0 0 14px;border-left:2px solid var(--line)}
.tl li{position:relative;padding:3px 0 7px 4px}
.tl li::before{content:"";position:absolute;left:-21px;top:9px;width:8px;height:8px;border-radius:50%;background:#fff;border:2px solid var(--primary)}
.tl .time{color:var(--ink2);font-size:12px;margin-right:8px;font-variant-numeric:tabular-nums}
.foot{position:sticky;bottom:0;margin:14px -22px -24px;padding:10px 22px;background:#fff;border-top:1px solid var(--line);display:flex;align-items:center;gap:8px;z-index:5}
.df .foot{position:static;margin:0;padding:0;border:0;background:none}
.overlay{position:absolute;inset:0;background:rgba(0,0,0,.35);z-index:20;display:flex;justify-content:center;align-items:flex-start;padding-top:50px}
.ov-drawer{display:block;padding:0}
.dialog{background:#fff;border-radius:10px;width:min(620px,92%);box-shadow:0 10px 40px rgba(0,0,0,.25)}
.drawer{position:absolute;top:0;right:0;bottom:0;width:min(640px,92%);background:#fff;box-shadow:-8px 0 30px rgba(0,0,0,.18);overflow:auto;display:flex;flex-direction:column}
.dh{padding:14px 18px;border-bottom:1px solid var(--line);display:flex;align-items:center;font-size:15px}
.dh .x{border:0;background:none;font-size:20px;line-height:1;color:var(--ink2)}
.db{padding:16px 18px;flex:1}
.df{padding:12px 18px;border-top:1px solid var(--line);background:#fafafa}
.drawer .df{position:sticky;bottom:0}
.mark{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:var(--mark);color:#fff;font-size:11px;font-weight:700;flex:none;vertical-align:middle;margin:0 3px;line-height:1}
.mk{position:relative;outline:2px dashed var(--mark);outline-offset:3px;border-radius:4px;margin-bottom:16px}
.mk>.mark{position:absolute;left:-11px;top:-11px;z-index:3;margin:0}
.mk>.fields{padding:8px 0 0 8px}
.mk.hl{outline-style:solid;background:rgba(232,89,12,.05)}.mark.hl{box-shadow:0 0 0 3px rgba(232,89,12,.3)}
.nomarks .app .mark{display:none}.nomarks .app .mk{outline:none}
.prd{background:#fff;border:1px solid #cfd3da;border-radius:10px;padding:16px 18px;position:sticky;top:58px;max-height:calc(100vh - 72px);overflow:auto}
.prd h2{font-size:16px;margin-bottom:2px}.prd .sub{color:var(--ink2);font-size:12px;margin:0 0 12px}
.prd h3{font-size:12.5px;margin:14px 0 6px;color:#333;border-left:3px solid var(--primary);padding-left:7px}
.prd h4{font-size:12.5px;margin:10px 0 4px}
.prd p{margin:4px 0 8px}.prd ul,.prd ol{margin:0 0 8px;padding-left:18px}.prd li{margin:3px 0}
.prd .tbl{margin:4px 0 8px}.prd table{font-size:12px}.prd th,.prd td{padding:5px 6px}
.note{display:flex;gap:6px;margin:4px -4px;padding:3px 4px;border-radius:6px;cursor:pointer}
.note .mark{margin:1px 0 0}.note.hl{background:#fff1e6}
.open{background:#fff8e6;border:1px solid #f1dc9b;border-radius:6px;padding:8px 10px;margin:10px 0}.open ul{margin:4px 0 0}
.toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1d2430;color:#fff;border-radius:8px;padding:9px 14px;z-index:100;box-shadow:0 6px 20px rgba(0,0,0,.3)}
@media (max-width:1200px){.wrap{grid-template-columns:1fr}.prd{position:static;max-height:none}}
@media print{.topbar,.toast{display:none}.prd{position:static;max-height:none}}`;

const RUNTIME = `(function(){
var $=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var byId={};SCREENS.forEach(function(s){byId[s.id]=s});
var firstPage=(SCREENS.filter(function(s){return s.kind==='page'})[0]||SCREENS[0]||{}).id;
var cur=null,hov=null;
function show(id){
  var s=byId[id]||byId[firstPage];if(!s)return;var prev=cur;cur=s;
  var base=s.kind!=='page'&&s.over&&byId[s.over]?s.over:s.id;
  $$('.screen').forEach(function(e){e.hidden=!(e.dataset.id===base||e.dataset.id===s.id)});
  $$('.prd-screen').forEach(function(e){e.hidden=e.dataset.for!==s.id});
  $$('.topbar [data-go]').forEach(function(b){b.classList.toggle('on',b.dataset.go===s.id)});
  $$('.side [data-screens]').forEach(function(b){var ids=b.dataset.screens.split(' ');b.classList.toggle('on',ids.indexOf(s.id)>=0||ids.indexOf(base)>=0)});
  if(location.hash.slice(1)!==s.id)history.replaceState(null,'','#'+s.id);
  if(s.kind!=='page'||!prev||(prev.over||prev.id)!==base)window.scrollTo(0,0);
  $('#prd').scrollTop=0;hov=null;
}
function go(id){
  if(id==='close'||id==='back'){if(cur&&cur.kind!=='page')show(cur.over||firstPage);return}
  show(id);
}
function toast(msg){var t=$('#toast');t.textContent=msg;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(function(){t.hidden=true},2600)}
function hl(n,on){$$('[data-mk="'+n+'"],[data-note="'+n+'"]').forEach(function(e){if(!e.closest('[hidden]'))e.classList.toggle('hl',on)})}
document.addEventListener('click',function(e){
  var t=e.target;
  var ch=t.closest('.choice label');if(ch)$$('label',ch.parentNode).forEach(function(l){l.classList.toggle('on',l===ch)});
  var tab=t.closest('.tabs button');if(tab&&!tab.dataset.go)$$('button',tab.parentNode).forEach(function(b){b.classList.toggle('on',b===tab)});
  var note=t.closest('.note');if(note){var el=$$('.app [data-mk="'+note.dataset.note+'"]').filter(function(x){return !x.closest('[hidden]')})[0];if(el)el.scrollIntoView({block:'center',behavior:'smooth'});return}
  if(t.classList.contains('overlay')){go('close');return}
  var a=t.closest('[data-go],[data-toast]');if(!a)return;e.preventDefault();
  if(a.dataset.go)go(a.dataset.go);
  if(a.dataset.toast)toast(a.dataset.toast);
});
document.addEventListener('mouseover',function(e){var el=e.target.closest('[data-mk],[data-note]');var n=el?(el.dataset.mk||el.dataset.note):null;if(n!==hov){if(hov)hl(hov,false);hov=n;if(n)hl(n,true)}});
document.addEventListener('keydown',function(e){
  if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
  if(e.key==='Escape')go('close');
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){var tabs=$$('.topbar [data-go]').map(function(b){return b.dataset.go});var i=tabs.indexOf(cur&&cur.id);var j=i+(e.key==='ArrowRight'?1:-1);if(j>=0&&j<tabs.length)show(tabs[j])}
});
$('#mkt').addEventListener('click',function(){document.body.classList.toggle('nomarks');this.classList.toggle('on')});
window.addEventListener('hashchange',function(){var id=decodeURIComponent(location.hash.slice(1));if(!cur||id!==cur.id)show(id)});
show(decodeURIComponent(location.hash.slice(1))||firstPage);
})();`;

function printIssues(issues, file) {
  for (const i of issues) {
    const where = `${file}:${i.line || 1}${i.screen ? ` [${i.screen}]` : ''}`;
    console.log(`${i.level === 'error' ? '✗' : '!'} ${where} ${i.msg}`);
  }
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const r = spawnSync('which', [bin], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return null;
}

function openInBrowser(file) {
  const opts = { detached: true, stdio: 'ignore' };
  if (process.platform === 'darwin') {
    const chrome = spawnSync('open', ['-a', 'Google Chrome', file]);
    if (chrome.status !== 0) spawn('open', [file], opts).unref();
  } else if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', file], opts).unref();
  else spawn('xdg-open', [file], opts).unref();
}

function shot(htmlFile, opts) {
  const abs = path.resolve(htmlFile);
  const html = fs.readFileSync(abs, 'utf8');
  const m = html.match(/const SCREENS=(\[.*?\]);/);
  if (!m) throw new Error(`${htmlFile} was not built by ${NAME}`);
  const all = JSON.parse(m[1]).map(s => s.id);
  const wanted = !opts.screen || opts.screen === 'all' ? all : opts.screen.split(',');
  for (const id of wanted) if (!all.includes(id)) throw new Error(`no screen "${id}"; screens: ${all.join(', ')}`);
  const chrome = findChrome();
  if (!chrome) throw new Error('Google Chrome not found; set CHROME_PATH');
  const single = wanted.length === 1 && opts.out && opts.out.endsWith('.png');
  const dir = single ? path.dirname(path.resolve(opts.out)) : path.resolve(opts.out || `${abs.replace(/\.html?$/i, '')}-shots`);
  fs.mkdirSync(dir, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `${NAME}-chrome-`));
  const outFiles = [];
  try {
    for (const id of wanted) {
      const out = single ? path.resolve(opts.out) : path.join(dir, `${id}.png`);
      const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, `--window-size=${opts.width || 1600},${opts.height || 1000}`, '--virtual-time-budget=1500', `--screenshot=${out}`, `file://${abs}#${encodeURIComponent(id)}`];
      const r = spawnSync(chrome, args, { encoding: 'utf8', timeout: 60000 });
      if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`Chrome failed for screen "${id}": ${(r.stderr || '').trim().split('\n').slice(-3).join(' ')}`);
      outFiles.push(out);
    }
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
  return outFiles;
}

const HELP = `${NAME} ${VERSION}: build a clickable prototype + PRD page from a Markdown draft

Usage:
  ${NAME} build <draft.prd.md> [-o out.html] [--open]
  ${NAME} check <draft.prd.md>
  ${NAME} shot <page.html> [--screen id|id,id|all] [-o out.png|dir] [--width 1600] [--height 1000]
  ${NAME} init [file.prd.md]

build   writes the HTML (default: next to the draft); exit 1 when the draft has errors
check   reports errors and warnings without writing
shot    screenshots screens with headless Google Chrome (for visual checks)
init    copies the example draft to start from
Draft format: references/format.md`;

function main(argv) {
  const [cmd, ...rest] = argv;
  const opts = { _: [] };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '-o' || a === '--out') opts.out = rest[++i];
    else if (a === '--open') opts.open = true;
    else if (a === '--screen') opts.screen = rest[++i];
    else if (a === '--width') opts.width = Number(rest[++i]);
    else if (a === '--height') opts.height = Number(rest[++i]);
    else opts._.push(a);
  }
  const file = opts._[0];
  if (!cmd || cmd === 'help' || cmd === '-h' || cmd === '--help') return console.log(HELP), 0;
  if (cmd === '-v' || cmd === '--version' || cmd === 'version') return console.log(VERSION), 0;
  if (cmd === 'init') {
    const dest = path.resolve(file || 'example.prd.md');
    if (fs.existsSync(dest)) return console.error(`✗ ${dest} already exists`), 1;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'examples', 'ticket-triage.prd.md'), dest);
    return console.log(`✓ ${dest}`), 0;
  }
  if (cmd === 'shot') {
    if (!file) return console.error('✗ shot needs a built .html file'), 2;
    try {
      for (const f of shot(file, opts)) console.log(`✓ ${f}`);
      return 0;
    } catch (e) {
      return console.error(`✗ ${e.message}`), 1;
    }
  }
  if (cmd !== 'build' && cmd !== 'check') return console.error(`✗ unknown command "${cmd}"\n\n${HELP}`), 2;
  if (!file) return console.error(`✗ ${cmd} needs a draft file`), 2;
  const src = fs.readFileSync(file, 'utf8');
  const { html, issues, screens } = build(src, { baseDir: path.dirname(path.resolve(file)) });
  printIssues(issues, file);
  const errors = issues.filter(i => i.level === 'error').length;
  const warns = issues.length - errors;
  const summary = `${screens.length} screens, ${errors} errors, ${warns} warnings`;
  if (cmd === 'check') return console.log(`${errors ? '✗' : '✓'} ${summary}`), errors ? 1 : 0;
  const out = path.resolve(opts.out || `${file.replace(/(\.prd)?\.md$/i, '')}.html`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  console.log(`${errors ? '✗' : '✓'} ${out} (${summary})`);
  if (opts.open) openInBrowser(out);
  return errors ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
