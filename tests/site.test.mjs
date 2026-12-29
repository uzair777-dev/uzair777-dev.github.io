// Run from the repo root: node --test tests/site.test.mjs
// Guards the site's data architecture, local references, caching config and content format.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const has = (p) => existsSync(join(ROOT, p.endsWith('/') ? p + 'index.html' : p));
const strings = (o) => typeof o === 'string' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(strings) : [];
const JS = ['tags.js', 'clipped.js', 'pages.js', 'turn.js', 'devlogs/devlogs.js', 'sw.js'];
const data = {};
for (const f of ['global.json', ...readdirSync(join(ROOT, 'data/pages')).filter((f) => f.endsWith('.json')).map((f) => 'pages/' + f)]) {
  try { data[f] = JSON.parse(read('data/' + f)); } catch (e) { data[f] = e; }
}
const g = data['global.json'];
const text = Object.values(data).flatMap(strings).join('\n');

test('every data file is valid JSON', () => {
  for (const [f, v] of Object.entries(data)) assert.ok(!(v instanceof Error), f + ': ' + v.message);
});

test('every tab, Clippy option and devLOGS config target resolves', () => {
  const pages = new Set(g.navigation.menu.map((m) => m.page).filter(Boolean));
  for (const p of [...pages, '404']) assert.ok(has(`data/pages/${p}.json`), p);
  const links = [...g.navigation.menu];
  for (const v of Object.values(data)) for (const t of [v.clippy, v.entryClippy, v.clippy && v.clippy.back]) if (t && t.say) links.push(...t.options);
  for (const o of links) {
    assert.ok(o.label, JSON.stringify(o));
    if (o.page) assert.ok(pages.has(o.page), o.page);
    if (o.href && o.href[0] === '/' && !o.href.includes('{')) assert.ok(has(o.href), o.href);
  }
  const dv = data['pages/devlogs.json'];
  assert.ok(dv.editor && dv.editor.label && dv.editor.href, 'devLOGS composer link config');
  assert.ok(has(dv.editor.href), dv.editor.href);
  for (const k of ['searchLabel', 'searchPlaceholder', 'filterLabel', 'all', 'sortNewest', 'sortOldest', 'empty']) {
    assert.equal(typeof dv.controls[k], 'string', 'devLOGS controls.' + k);
    assert.ok(dv.controls[k].length > 0, 'devLOGS controls.' + k);
  }
  assert.equal(dv.try, undefined, 'Try-tags config should be gone');
});

test('every local asset referenced by content, CSS or shared JS exists', () => {
  const all = text + '\n' + read('devlogs/logs.xml') + '\n' + read('clipped.css') + '\n' + read('turn.css');
  const refs = new Set([...all.matchAll(/(?<![\w/.-])\/?((?:res|data|devlogs)\/[\w./-]+\.\w+)/g)].map((m) => m[1]));
  for (const f of JS) {
    const code = read(f);
    for (const m of code.matchAll(/['"`]\/?((?:res|data|devlogs)\/[\w./-]+\.\w+)/g)) refs.add(m[1]);
  }
  for (let i = 0; i < 7; i++) {
    const ext = existsSync(join(ROOT, `data/fonts/font-${i}.ttf`)) ? 'ttf' : 'otf';
    refs.add(`data/fonts/font-${i}.${ext}`);
  }
  assert.ok(refs.size >= 20, refs.size + ' paths');
  for (const r of refs) assert.ok(has(r), r);
});

test('no visible sentences are typed into the shared JavaScript', () => {
  for (const f of JS) {
    const code = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1');
    const found = [...code.matchAll(/(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g)].map((m) => m[2]).filter((s) => /[A-Za-z]+ [A-Za-z]+ [A-Za-z]+/.test(s));
    assert.deepEqual(found, [], f);
  }
});

test('devLOGS keeps its XML format and has no public/ references', () => {
  const xml = read('devlogs/logs.xml');
  const items = xml.match(/<item\b[\s\S]*?<\/item>/g) || [];
  const ids = items.map((s) => (/<id>\s*(\d+)\s*<\/id>/.exec(s) || [])[1]);
  assert.ok(items.length >= 4, 'entries: ' + items.length);
  assert.ok(ids.every(Boolean), ids.join());
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  assert.ok(items.every((s) => /<title>[\s\S]*?\S[\s\S]*?<\/title>/.test(s)), 'every entry has a title');
  assert.doesNotMatch(xml, /\/public\//);
});

test('CV stays downloadable in all three formats', () => {
  for (const x of ['pdf', 'odt', 'xml']) assert.ok(has('res/resume/resume.' + x), x);
});

test('page shells load shared code, bootstrap theme before CSS and avoid Google Fonts', () => {
  const shared = ['/clipped.css', '/turn.css', '/tags.js', '/turn.js', '/clipped.js', '/pages.js', '/devlogs/devlogs.js'];
  for (const f of ['index.html', 'devlogs/index.html', '404.html']) {
    const h = read(f);
    for (const s of shared) assert.ok(h.includes(`"${s}"`), `${f} loads ${s}`);
    assert.doesNotMatch(h, /fonts\.googleapis|©|&copy;/, f);
    const theme = h.indexOf("localStorage.getItem('clipped.theme')");
    const css = h.indexOf('"/clipped.css"');
    assert.ok(theme >= 0 && css > theme, `${f}: inline theme script runs before CSS`);
    assert.match(h, /__coverStart/, `${f}: records cover start timestamp`);
  }
  assert.ok(read('devlogs/editor.html').includes('"/tags.js"'), 'editor shares tags.js');
});

test('motion respects reduced-motion preferences', () => {
  assert.match(read('clipped.css'), /prefers-reduced-motion:\s*reduce/);
  assert.match(read('turn.css'), /prefers-reduced-motion:\s*reduce/);
  assert.match(read('clipped.js'), /C\.still\(\)/);
});

test('media cache configuration is shared and conservative', () => {
  const SW = read('sw.js'), CL = read('clipped.js'), TG = read('tags.js');
  assert.match(SW, /clipped-media-v1/);
  assert.match(CL, /clipped-media-v1/);
  assert.match(TG, /clipped-media-v1/);
  assert.match(SW, /\/res\//);
  assert.match(SW, /\/data\/fonts\//);
  assert.match(SW, /range/i, 'range requests bypass cache');
  assert.match(SW, /clients\.claim/);
  assert.match(CL, /serviceWorker\.register\('\/sw\.js'/);
});

test('preloader config and year placeholder are present', () => {
  assert.equal(g.preloader.enabled, true);
  assert.equal(g.preloader.minShow, 2200);
  assert.equal(g.preloader.showAfter, undefined);
  assert.match(g.footer.copyright, /\{year\}/);
});

test('docs and robots no longer point at deleted scaffolding', () => {
  const readme = read('README.md');
  assert.match(readme, /clipped\.js/);
  assert.match(readme, /clipped-media-v1/);
  assert.doesNotMatch(readme, /devlogs\/index\.js|devlogs\/parser\.js/);
  assert.doesNotMatch(read('robots.txt'), /test_\*\.html/);
});
