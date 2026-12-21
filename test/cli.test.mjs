import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../scripts/cli.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const draft = body => `---\ntitle: T\n---\n${body}`;

test('example draft builds without errors or warnings', () => {
  const src = fs.readFileSync(path.join(root, 'examples', 'ticket-triage.prd.md'), 'utf8');
  const { issues, screens, html } = build(src);
  assert.deepEqual(issues, []);
  assert.equal(screens.length, 6);
  assert.match(html, /data-id="new"/);
});

test('text is escaped', () => {
  const { html } = build(draft('# A {#a}\n<script>alert(1)</script> [x](javascript:alert(1))\n=== PRD\n> ok'));
  assert.doesNotMatch(html, /<script>alert/);
  assert.doesNotMatch(html, /href="javascript/);
});

test('marks and notes are paired', () => {
  const { issues } = build(draft('# A {#a}\n:::kpi {mk=1}\nx | 1\n:::\n=== PRD\n[2] orphan'));
  const msgs = issues.map(i => i.msg).join('\n');
  assert.match(msgs, /mark 1 has no PRD note/);
  assert.match(msgs, /PRD note \[2\] has no mark 2/);
});

test('unknown targets, blocks and unclosed blocks are errors', () => {
  const { issues } = build(draft('# A {#a}\n[[Go > nowhere]]\n:::nope\n:::\n:::kpi\nx | 1\n=== PRD\n> s'));
  const errors = issues.filter(i => i.level === 'error').map(i => i.msg).join('\n');
  assert.match(errors, /link target "nowhere"/);
  assert.match(errors, /unknown block ":::nope"/);
  assert.match(errors, /never closed/);
});

test('dialog sits over the previous page and close is allowed', () => {
  const { issues, screens } = build(draft('# A {#a}\n[[Open > d]]\n=== PRD\n> s\n# D {#d dialog}\n[[Cancel > close]]\n=== PRD\n> s'));
  assert.deepEqual(issues, []);
  assert.equal(screens[1].over, 'a');
});

test('theme defaults to tailwind; classic and unknown themes', () => {
  const body = '# A {#a}\nx\n=== PRD\n> ok';
  assert.match(build(draft(body)).html, /--prd-primary/);
  const classic = build(`---\ntitle: T\ntheme: classic\n---\n${body}`);
  assert.doesNotMatch(classic.html, /--prd-primary/);
  assert.deepEqual(classic.issues, []);
  const odd = build(`---\ntitle: T\ntheme: neon\n---\n${body}`);
  assert.match(odd.issues.map(i => i.msg).join('\n'), /theme "neon" unknown/);
});

test('css: inlines local files and rejects missing or remote ones', () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'cthp-'));
  fs.writeFileSync(path.join(dir, 'brand.css'), ':root{--prd-primary:#7c3aed}</style><b>');
  const body = '# A {#a}\nx\n=== PRD\n> ok';
  const ok = build(`---\ntitle: T\ncss: brand.css\n---\n${body}`, { baseDir: dir });
  assert.deepEqual(ok.issues, []);
  assert.match(ok.html, /--prd-primary:#7c3aed/);
  assert.equal(ok.html.match(/<\/style>/g).length, 1);
  const bad = build(`---\ntitle: T\ncss: nope.css, https://cdn.example/a.css\n---\n${body}`, { baseDir: dir });
  const msgs = bad.issues.filter(i => i.level === 'error').map(i => i.msg).join('\n');
  assert.match(msgs, /nope\.css" not found/);
  assert.match(msgs, /is remote/);
});
