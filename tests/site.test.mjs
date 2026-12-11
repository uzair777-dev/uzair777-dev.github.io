// Run from the repo root: node --test tests/site.test.mjs   (SITE_ROOT=/another/copy checks that copy instead)
// Guards the rules the site is built on: every word comes from data/, nothing points at a missing file,
// the template tells stay out, and motion stays photosensitive-safe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const has = (p) => existsSync(join(ROOT, p.endsWith('/') ? p + 'index.html' : p));
const strings = (o) => typeof o === 'string' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(strings) : [];
const JS = ['tags.js', 'clipped.js', 'pages.js', 'devlogs/devlogs.js'];
const data = {};
for (const f of ['global.json', ...readdirSync(join(ROOT, 'data/pages')).filter((f) => f.endsWith('.json')).map((f) => 'pages/' + f)]) {
  try { data[f] = JSON.parse(read('data/' + f)); } catch (e) { data[f] = e; }
}
const g = data['global.json'];
const text = Object.values(data).flatMap(strings).join('\n');

test('every data file is valid JSON', () => {
  for (const [f, v] of Object.entries(data)) assert.ok(!(v instanceof Error), f + ': ' + v.message);
});

test('every tab and every Clippy option leads somewhere real', () => {
  const pages = new Set(g.navigation.menu.map((m) => m.page).filter(Boolean));
  for (const p of [...pages, '404']) assert.ok(has(`data/pages/${p}.json`), p);
  const links = [...g.navigation.menu];
  for (const v of Object.values(data)) for (const t of [v.clippy, v.entryClippy, v.clippy && v.clippy.back]) if (t && t.say) links.push(...t.options);
  for (const o of links) {
    assert.ok(o.label, JSON.stringify(o));
    if (o.page) assert.ok(pages.has(o.page), o.page);
    if (o.href && o.href[0] === '/') assert.ok(has(o.href), o.href);
  }
});

test('every res/ and data/ file the content points at exists', () => {
  const all = text + read('devlogs/logs.xml');
  const refs = new Set([...all.matchAll(/(?<![\w/.-])\/?((?:res|data)\/[\w./-]+\.\w+)/g)].map((m) => m[1]));
  assert.ok(refs.size >= 10, refs.size + ' paths');
  for (const r of refs) assert.ok(has(r), r);
});

test('no visible text is typed into the JavaScript', () => {
  for (const f of JS) {
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1');
    const found = [...code.matchAll(/(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g)].map((m) => m[2]).filter((s) => /[A-Za-z]+ [A-Za-z]+ [A-Za-z]+/.test(s));
    assert.deepEqual(found, [], f);
  }
});

test('none of the template tells are back', () => {
  for (const [what, re] of [['arrows', /[→↗↓←]/], ['dot separators', / · /], ['"quiet"', /\bquiet\b/i], ['"//" eyebrows', /(^|\s)\/\/ /m]]) assert.doesNotMatch(text, re, what);
  const css = read('clipped.css').split('\n').filter((l) => !/^(:root\[data-light=|\.(light|sun|glow)\b)/.test(l)).join('\n'); // the room light glows on purpose
  assert.doesNotMatch(css, /radial-gradient|blur\(/, 'soft glows');
  assert.doesNotMatch(css, /content:\s*['"](\/\/|·|→|↗)/, 'eyebrows or arrows drawn in CSS');
});

test('motion stays photosensitive-safe and stops for reduced motion', () => {
  assert.match(read('tags.js'), /Math\.max\(0\.85, 1\.45 - n \* 0\.055\)/);
  const js = read('clipped.js');
  assert.match(js, /if \(C\.still\(\) \|\| typeof document\.startViewTransition !== 'function'\) \{ apply\(\); return; \}/, 'the light/dark camera move is instant for reduced motion');
  assert.match(js, /if \(camBusy\) return;/, 'one full-screen camera move at a time');
  assert.match(read('clipped.css'), /prefers-reduced-motion: ?reduce\)\s*\{\s*\*,\s*\*::before,\s*\*::after\s*\{\s*animation:\s*none\s*!important/);
});

test('devLOGS keeps its format: a title and a unique id per entry, nothing from public/', () => {
  const xml = read('devlogs/logs.xml');
  const items = xml.match(/<item\b[\s\S]*?<\/item>/g) || [];
  const ids = items.map((s) => (/<id>\s*(\d+)\s*<\/id>/.exec(s) || [])[1]);
  assert.ok(items.length >= 4 && ids.every(Boolean), ids.join());
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  assert.ok(items.every((s) => /<title>[\s\S]*?\S[\s\S]*?<\/title>/.test(s)), 'every entry has a title');
  assert.doesNotMatch(xml, /\/public\//);
});

test('the year fills itself in', () => {
  assert.match(g.footer.copyright, /\{year\}/);
});

test('old engine, test pages and stale copies are gone; all three CV formats stay', () => {
  for (const p of ['app.js', 'public', 'src', 'test_fix.html', 'test_homepage_fix.html', 'test_svg_icons.html', 'devlogs/index.js', 'devlogs/parser.js', 'devlogs/styles.css']) assert.ok(!existsSync(join(ROOT, p)), p);
  for (const x of ['pdf', 'odt', 'xml']) assert.ok(has('res/resume/resume.' + x), x);
});

test('every page loads the shared code and nothing from Google Fonts', () => {
  for (const f of ['index.html', 'devlogs/index.html', '404.html']) {
    const h = read(f);
    for (const s of ['/clipped.css', ...JS.map((j) => '/' + j)]) assert.ok(h.includes(`"${s}"`), `${f} loads ${s}`);
    assert.doesNotMatch(h, /fonts\.googleapis|©|&copy;/, f);
  }
  assert.ok(read('devlogs/editor.html').includes('"/tags.js"'), 'the editor shares tags.js');
});
