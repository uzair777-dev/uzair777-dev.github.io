// Run from the repo root: node --test tests/browser.test.mjs
// Requires a local Chrome/Chromium binary; skips cleanly if none is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.xml':'application/xml','.txt':'text/plain','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.pdf':'application/pdf','.odt':'application/vnd.oasis.opendocument.text','.woff2':'font/woff2','.ttf':'font/ttf','.otf':'font/otf' };

function findChrome() {
  const candidates = [process.env.CHROME_PATH, 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].filter(Boolean);
  for (const c of candidates) {
    try {
      if (path.isAbsolute(c)) { if (fs.existsSync(c)) return c; }
      else return execFileSync('which', [c], { encoding: 'utf8' }).trim();
    } catch {}
  }
  return null;
}

function startServer(delays = {}) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let pathname;
      try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { pathname = '/'; }
      if (pathname.endsWith('/')) pathname += 'index.html';
      const fp = path.join(ROOT, pathname);
      if (!fp.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
      const send = () => {
        fs.stat(fp, (err, st) => {
          if (err || !st.isFile()) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('404'); }
          res.setHeader('content-type', MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream');
          res.setHeader('cache-control', 'public, max-age=600');
          res.setHeader('last-modified', st.mtime.toUTCString());
          res.setHeader('content-length', st.size);
          if (req.method === 'HEAD') { res.writeHead(200); return res.end(); }
          res.writeHead(200);
          fs.createReadStream(fp).pipe(res);
        });
      };
      const delay = delays[pathname] || 0;
      if (delay) setTimeout(send, delay); else send();
    });
    server.listen(0, '127.0.0.1', () => resolve({
      url: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((r) => server.close(r))
    }));
  });
}

async function launchChrome(bin) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-chrome-'));
  const proc = spawn(bin, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0',
    '--user-data-dir=' + profile, '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start: ' + buf.slice(-400))), 12000);
    proc.stderr.on('data', (d) => {
      buf += d.toString();
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.on('error', (e) => { clearTimeout(timer); reject(e); });
    proc.on('exit', (code) => { clearTimeout(timer); reject(new Error('Chrome exited early (' + code + ')')); });
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const handlers = {};
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id); pending.delete(m.id);
      m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
      return;
    }
    (handlers[m.method] || []).forEach((f) => { try { f(m.params); } catch {} });
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const i = ++id; pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
  const on = (method, fn) => { (handlers[method] = handlers[method] || []).push(fn); };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  await S('Page.enable'); await S('Runtime.enable'); await S('Log.enable'); await S('Network.enable');
  await S('Network.setBlockedURLs', { urls: ['*api.github.com*', '*opengraph.githubassets.com*', '*fonts.googleapis.com*', '*fonts.gstatic.com*', '*cloudflareinsights*'] });
  const errors = [];
  const requests = [];
  on('Runtime.exceptionThrown', (p) => errors.push('EX: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text)));
  on('Log.entryAdded', (p) => { if (p.entry.level === 'error') errors.push('LOG: ' + p.entry.text); });
  on('Network.requestWillBeSent', (p) => requests.push(p.request.url));
  async function evaluate(expression) {
    const r = await S('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result ? r.result.value : null;
  }
  async function waitFor(expression, timeout = 8000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      try { if (await evaluate(expression)) return true; } catch {}
      await sleep(80);
    }
    return false;
  }
  return {
    errors, requests, evaluate, waitFor,
    navigate: async (url) => { await S('Page.navigate', { url }); await sleep(150); },
    reload: async () => { await S('Page.reload'); await sleep(150); },
    addInitScript: (source) => S('Page.addScriptToEvaluateOnNewDocument', { source }),
    close: async () => {
      try { ws.close(); } catch {}
      try { proc.kill(); } catch {}
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
    }
  };
}

const CHROME = findChrome();

test('browser smoke: boot, devLOGS features, theme, cache and editor', { skip: !CHROME && 'Chrome/Chromium not installed', timeout: 90000 }, async () => {
  const server = await startServer();
  const chrome = await launchChrome(CHROME);
  try {
    await chrome.addInitScript(`
      window.__tl = { events: [] };
      (function () {
        var seenSheet = false, seenUnclip = false;
        setInterval(function () {
          try {
            if (!seenSheet && document.querySelector('.page.home')) { seenSheet = true; window.__tl.events.push(['sheet', Math.round(performance.now())]); }
            var c = document.getElementById('cover');
            if (c && c.classList.contains('unclip') && !seenUnclip) { seenUnclip = true; window.__tl.events.push(['unclip', Math.round(performance.now())]); }
            if (!c && seenUnclip) { seenUnclip = false; window.__tl.events.push(['removed', Math.round(performance.now())]); }
          } catch (e) {}
        }, 30);
      })();
    `);
    await chrome.navigate(server.url + '/');
    assert.ok(await chrome.waitFor('document.querySelector(".page.home") && !document.getElementById("cover")', 12000), 'home rendered and cover removed');
    assert.match(await chrome.evaluate('document.title'), /Home . Uzair Shaikh/);
    assert.equal(await chrome.evaluate('document.getElementById("boot-fail").hidden'), true);
    assert.equal(await chrome.evaluate('document.querySelectorAll(".prop[data-room=dark]").length'), 0, 'light load does not create dark-room props');
    assert.ok(await chrome.waitFor('document.querySelectorAll(".prop[data-room=light]").length > 0', 3000), 'light props mount lazily');
    const tl = await chrome.evaluate('JSON.stringify(window.__tl.events)').then(JSON.parse);
    const sheetT = (tl.find((e) => e[0] === 'sheet') || [])[1] || 0;
    const unclipT = (tl.find((e) => e[0] === 'unclip') || [])[1] || 0;
    assert.ok(sheetT > 0, 'sheet appeared: ' + JSON.stringify(tl));
    assert.ok(unclipT >= sheetT, 'cover dismisses only after sheet is ready: ' + JSON.stringify(tl));
    const coldCache = await chrome.evaluate(`(async function () {
      if (!('caches' in window)) return [];
      try { return (await (await caches.open('clipped-media-v1')).keys()).map(function (r) { return new URL(r.url).pathname; }); } catch (e) { return []; }
    })()`);
    assert.ok(coldCache.some((u) => /^\/res\//.test(u)), 'first cold load caches its media: ' + coldCache.length);
    assert.ok(coldCache.some((u) => /^\/data\/fonts\//.test(u)), 'first cold load caches its fonts: ' + coldCache.length);
    const bgStart = Date.now();
    while (Date.now() - bgStart < 3500 && !chrome.requests.some((u) => /\/data\/pages\/about\.json/.test(u))) await sleep(100);
    assert.ok(chrome.requests.some((u) => /\/data\/pages\/about\.json/.test(u)), 'other page JSON prefetches in the background');

    // devLOGS via SPA
    await chrome.evaluate('window.__marker = 1; [...document.querySelectorAll(".tab")].find(a => a.dataset.page === "devlogs").click()');
    assert.ok(await chrome.waitFor('document.querySelector(".page.devlogs .log-controls")', 5000), 'devLOGS SPA route rendered');
    assert.ok(await chrome.waitFor('!document.querySelector(".turn-overlay")', 5000), 'devLOGS transition settled');
    assert.equal(await chrome.evaluate('location.hash'), '#devlogs');
    assert.equal(await chrome.evaluate('window.__marker'), 1, 'SPA navigation did not reload');
    assert.equal(await chrome.evaluate('!!document.querySelector(".try") || !!document.getElementById("try-box")'), false, 'Try-tags UI removed');
    assert.equal(await chrome.evaluate('document.querySelector(".composer-link")?.getAttribute("href")'), '/devlogs/editor.html');
    const initialRows = await chrome.evaluate('document.querySelectorAll(".logs li").length');
    assert.ok(initialRows >= 4, 'all entries render: ' + initialRows);
    assert.equal(chrome.requests.filter((u) => /\/data\/fonts\/font-/.test(u)).length, 0, 'no glitch fonts on list');

    // search / filter / sort
    await chrome.evaluate(`(function () {
      var input = document.getElementById('devlog-search');
      input.value = 'kernel'; input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.ok(await chrome.waitFor(`document.querySelectorAll('.logs li').length < ${initialRows}`, 2500), 'search narrows the list');
    const afterSearch = await chrome.evaluate('document.querySelectorAll(".logs li").length');
    assert.ok(afterSearch >= 1, 'search kept matching entries');
    await chrome.evaluate(`(function () {
      var input = document.getElementById('devlog-search');
      input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.ok(await chrome.waitFor(`document.querySelectorAll('.logs li').length === ${initialRows}`, 2500), 'clearing search restores the list');

    assert.ok(await chrome.evaluate('document.querySelectorAll(".log-filter").length >= 3'), 'type filters rendered');
    await chrome.evaluate('document.querySelectorAll(".log-filter")[1].click()');
    assert.ok(await chrome.waitFor(`document.querySelectorAll('.logs li').length < ${initialRows}`, 2000), 'type filter narrows list');
    assert.equal(await chrome.evaluate('document.querySelectorAll(".log-filter")[1].getAttribute("aria-pressed")'), 'true');
    await chrome.evaluate('document.querySelector(".log-filter").click()');
    assert.ok(await chrome.waitFor(`document.querySelectorAll('.logs li').length === ${initialRows}`, 2000), 'All filter restores list');

    const orderBefore = await chrome.evaluate('JSON.stringify([...document.querySelectorAll(".logs .title")].map(a => a.textContent))');
    await chrome.evaluate('document.querySelector(".log-sort").click()');
    assert.ok(await chrome.waitFor(`JSON.stringify([...document.querySelectorAll(".logs .title")].map(a => a.textContent)) !== ${JSON.stringify(orderBefore)}`, 2000), 'sort toggles order');
    await chrome.evaluate('document.querySelector(".log-sort").click()');
    assert.ok(await chrome.waitFor(`JSON.stringify([...document.querySelectorAll(".logs .title")].map(a => a.textContent)) === ${JSON.stringify(orderBefore)}`, 2000), 'sort toggles back');

    // entry opens, glitch fonts load only now
    await chrome.evaluate('document.querySelector(".logs a.title[href=\\"#devlogs/1\\"]").click()');
    assert.ok(await chrome.waitFor('document.querySelector(".entry .glitch-char")', 6000), 'entry renders glitch content');
    const fontStart = Date.now();
    while (Date.now() - fontStart < 3000 && chrome.requests.filter((u) => /\/data\/fonts\/font-/.test(u)).length === 0) await sleep(80);
    assert.ok(chrome.requests.filter((u) => /\/data\/fonts\/font-/.test(u)).length > 0, 'glitch fonts load after opening entry');
    assert.ok(await chrome.waitFor('!document.querySelector(".turn-overlay")', 5000), 'entry transition settled');
    await chrome.evaluate('document.querySelector(".back-link").click()');
    assert.ok(await chrome.waitFor('location.hash === "#devlogs" && document.querySelector(".log-controls")', 5000), 'back to list');
    assert.ok(await chrome.waitFor('!document.querySelector(".turn-overlay")', 5000), 'back transition settled');

    // about via SPA, light turn both ways
    await chrome.evaluate('[...document.querySelectorAll(".tab")].find(a => a.dataset.page === "about").click()');
    assert.ok(await chrome.waitFor('location.hash === "#about" && document.querySelector(".page.about")', 5000), 'about SPA rendered');
    assert.equal(await chrome.evaluate('window.__marker'), 1, 'still no reload');
    assert.ok(await chrome.waitFor('!document.querySelector(".turn-overlay")', 5000), 'about transition settled');
    // Backward navigation: Home restores/reforms on top of About, which sits static underneath.
    await chrome.evaluate('document.querySelector(".tab[data-page=home]").click()');
    assert.ok(await chrome.waitFor('!!document.querySelector(".turn-peel-under .turn-clone .page.about") && !!document.querySelector(".turn-peel-rest .turn-clone .page.home")', 3000), 'back navigation restores Home over static About');
    assert.ok(await chrome.waitFor('!document.querySelector(".turn-overlay") && !!document.querySelector(".page.home")', 8000), 'back transition settled on Home');
    await chrome.evaluate('document.querySelector(".turn").click()');
    assert.ok(await chrome.waitFor('!document.querySelector(".back").hidden', 5000), 'turn to back');
    assert.ok(await chrome.waitFor('!document.querySelector(".turn-overlay")', 5000), 'back turn cleaned');
    await chrome.evaluate('document.querySelector(".turn").click()');
    assert.ok(await chrome.waitFor('!document.querySelector(".front").hidden', 5000), 'turn to front');
    assert.ok(await chrome.waitFor('!document.querySelector(".turn-overlay")', 5000), 'front turn cleaned');

    // theme toggle + persistence + SW cache after reload
    await chrome.evaluate('document.getElementById("t-theme").click()');
    assert.ok(await chrome.waitFor('document.documentElement.getAttribute("data-theme") === "dark"', 5000), 'theme toggles dark');
    assert.ok(await chrome.waitFor('!document.documentElement.hasAttribute("data-iris")', 5000), 'iris settles');
    assert.ok(await chrome.waitFor('document.querySelectorAll(".prop[data-room=dark]").length > 0', 3000), 'dark props mount on theme switch');
    await chrome.evaluate('window.__beforeReload = 1');
    await chrome.reload();
    assert.ok(await chrome.waitFor('(document.querySelector(".page.home") || document.querySelector(".page.about")) && !document.getElementById("cover")', 12000), 'reloaded page with cover removed');
    assert.equal(await chrome.evaluate('document.documentElement.getAttribute("data-theme")'), 'dark', 'dark theme restored before paint');
    const swState = await chrome.evaluate(`(async function () {
      if (!('serviceWorker' in navigator)) return { no: true };
      var reg = await navigator.serviceWorker.ready;
      var keys = await caches.keys();
      var cached = [];
      try { cached = (await (await caches.open('clipped-media-v1')).keys()).map(function (r) { return new URL(r.url).pathname; }); } catch (e) {}
      return { active: !!(reg && reg.active), controlling: !!navigator.serviceWorker.controller, keys: keys, cached: cached };
    })()`);
    assert.ok(swState.active, 'service worker active');
    assert.ok(swState.keys.includes('clipped-media-v1'), 'shared cache exists: ' + JSON.stringify(swState.keys));
    assert.ok(swState.cached.some((u) => /^\/res\//.test(u) || /^\/data\/fonts\//.test(u)), 'media/fonts cached');

    // old standalone devLOGS link
    await chrome.navigate(server.url + '/devlogs/#1');
    assert.ok(await chrome.waitFor('document.querySelector(".entry .glitch-char") && !document.getElementById("cover")', 12000), 'standalone devLOGS entry renders');
    assert.equal(await chrome.evaluate('location.hash'), '#1');
    assert.equal(await chrome.evaluate('document.querySelectorAll(".try").length'), 0);

    // editor compatibility with shared tags.js
    await chrome.navigate(server.url + '/devlogs/editor.html');
    assert.ok(await chrome.waitFor('document.querySelector(".editor-layout")', 5000), 'editor renders');
    await chrome.evaluate(`(function () {
      var f = document.getElementById('field-content');
      f.value = '<p><censor>secret</censor> and <glitch intensity="5">hi</glitch></p>';
      f.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.ok(await chrome.waitFor('!!document.querySelector("#preview-card-container .censor-text")', 4000), 'editor preview renders shared censor tag');
    assert.deepEqual(chrome.errors, [], 'no page/console errors: ' + JSON.stringify(chrome.errors));
  } finally {
    await chrome.close();
    await server.close();
  }
});

test('preloader stays up for a slow sheet and dismisses only when ready', { skip: !CHROME && 'Chrome/Chromium not installed', timeout: 45000 }, async () => {
  const server = await startServer({ '/data/pages/home.json': 2800 });
  const chrome = await launchChrome(CHROME);
  try {
    await chrome.addInitScript(`
      window.__tl = { events: [] };
      (function () {
        var seenSheet = false, seenUnclip = false;
        setInterval(function () {
          try {
            if (!seenSheet && document.querySelector('.page.home')) { seenSheet = true; window.__tl.events.push(['sheet', Math.round(performance.now())]); }
            var c = document.getElementById('cover');
            if (c && c.classList.contains('unclip') && !seenUnclip) { seenUnclip = true; window.__tl.events.push(['unclip', Math.round(performance.now())]); }
          } catch (e) {}
        }, 30);
      })();
    `);
    await chrome.navigate(server.url + '/');
    assert.ok(await chrome.waitFor('document.querySelector(".page.home") && !document.getElementById("cover")', 12000), 'slow home finishes');
    const tl = await chrome.evaluate('JSON.stringify(window.__tl.events)').then(JSON.parse);
    const sheetT = (tl.find((e) => e[0] === 'sheet') || [])[1] || 0;
    const unclipT = (tl.find((e) => e[0] === 'unclip') || [])[1] || 0;
    assert.ok(sheetT >= 2400, 'sheet really was slow: ' + JSON.stringify(tl));
    assert.ok(unclipT >= sheetT, 'cover stayed until sheet was ready: ' + JSON.stringify(tl));
    assert.ok(unclipT - sheetT < 1800, 'slow load dismisses without an extra minimum hold: ' + JSON.stringify(tl));
  } finally {
    await chrome.close();
    await server.close();
  }
});

test('dark-room board turn: old sheet is opaque and wipes top-down, not bottom-up', { skip: !CHROME && 'Chrome/Chromium not installed', timeout: 45000 }, async () => {
  const server = await startServer();
  const chrome = await launchChrome(CHROME);
  try {
    await chrome.navigate(server.url + '/#experience');
    assert.ok(await chrome.waitFor('document.querySelector(".page.experience") && !document.getElementById("cover")', 12000), 'experience rendered');
    await chrome.evaluate('document.getElementById("t-theme").click()');
    assert.ok(await chrome.waitFor('document.documentElement.getAttribute("data-theme") === "dark" && !document.documentElement.hasAttribute("data-iris")', 5000), 'theme settled dark');
    // Capture and pause the board() animations so we can sample them mid-flight instead of racing a timer.
    await chrome.evaluate(`
      window.__anims = [];
      var orig = Element.prototype.animate;
      Element.prototype.animate = function (kf, opts) { var a = orig.call(this, kf, opts); window.__anims.push(a); a.pause(); return a; };
    `);
    await chrome.evaluate('document.querySelector(".tab[data-page=home]").click()');
    assert.ok(await chrome.waitFor('window.__anims.length > 0 && !!document.querySelector(".turn-board-layer")', 3000), 'dark board turn started');
    // The new sheet (Home) is already live underneath; the old sheet (Experience) clone must have its
    // own opaque chalkboard background, or its text shows through on top of Home's instead of covering it.
    const layerStyle = await chrome.evaluate(`(function () {
      var s = getComputedStyle(document.querySelector('.turn-board-layer'));
      return JSON.stringify({ bg: s.backgroundColor, img: s.backgroundImage });
    })()`).then(JSON.parse);
    assert.notEqual(layerStyle.bg, 'rgba(0, 0, 0, 0)', 'old-sheet layer has an opaque background, not see-through');
    assert.ok(layerStyle.img && layerStyle.img !== 'none', 'old-sheet layer carries the chalkboard texture');
    // Advance partway through the wipe: it must clip away the TOP first (title disappears early, in step
    // with the duster sweeping row 0 first), not the bottom (which would leave the old title covering
    // Home's title for almost the whole turn).
    await chrome.evaluate(`window.__anims.forEach(function (a) {
      var d = (a.effect && a.effect.getTiming && a.effect.getTiming().duration) || 1120;
      a.currentTime = 0.3 * d;
    })`);
    const clip = await chrome.evaluate('getComputedStyle(document.querySelector(".turn-board-layer")).clipPath');
    const top = parseFloat((/inset\(([\d.]+)%/.exec(clip) || [])[1] || '0');
    assert.ok(top > 15 && top < 60, 'clip wipes from the top down at ~30% progress, got ' + clip);
    assert.ok(/inset\([\d.]+% 0(px)? 0(px)?/.test(clip), 'right/bottom stay unclipped while the top eats in: ' + clip);
    await chrome.evaluate('window.__anims.forEach(function (a) { a.finish(); })');
    assert.ok(await chrome.waitFor('!document.querySelector(".turn-overlay") && !!document.querySelector(".page.home")', 5000), 'board turn settles on a clean Home');
    assert.deepEqual(chrome.errors, [], 'no page/console errors: ' + JSON.stringify(chrome.errors));
  } finally {
    await chrome.close();
    await server.close();
  }
});

test('direct hash route preloads that page and its assets before home JSON', { skip: !CHROME && 'Chrome/Chromium not installed', timeout: 45000 }, async () => {
  const server = await startServer();
  const chrome = await launchChrome(CHROME);
  try {
    await chrome.navigate(server.url + '/#about');
    assert.ok(await chrome.waitFor('document.querySelector(".page.about") && !document.getElementById("cover")', 12000), 'direct #about rendered and cover removed');
    const imagesLoaded = await chrome.evaluate('[...document.querySelectorAll(".page.about img")].filter(i => i.getClientRects().length > 0).every(i => i.complete && i.naturalWidth > 0)');
    assert.ok(imagesLoaded, 'about page images loaded before cover dismissal');
    const reqs = chrome.requests;
    const aboutIdx = reqs.findIndex((u) => u.endsWith('/data/pages/about.json'));
    const iconIdx = reqs.findIndex((u) => /\/res\/svg\/(linux|flexible|brain)\.svg/.test(u));
    const homeIdx = reqs.findIndex((u) => u.endsWith('/data/pages/home.json'));
    assert.ok(aboutIdx >= 0, 'about JSON requested directly');
    assert.ok(iconIdx >= 0, 'about assets requested directly');
    assert.ok(iconIdx > aboutIdx, 'about assets requested after its config');
    assert.ok(homeIdx < 0 || aboutIdx < homeIdx, 'home JSON never precedes about');
    assert.ok(homeIdx < 0 || iconIdx < homeIdx, 'about assets preload before home JSON');
  } finally {
    await chrome.close();
    await server.close();
  }
});
