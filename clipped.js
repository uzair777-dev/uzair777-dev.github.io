/* clipped.js: the file on the desk. One shell for every page: fetching, tabs, sheets, sheet backs, Clippy.
   Plain script, zero build. Part 1 of 4: helpers. window.MOCK is set only by the Magpie preview. */
(function (W) {
  'use strict';
  var MOCK = W.MOCK || null;
  var root = document.documentElement;
  var C = W.Clipped = { mock: MOCK, log: [], ui: {}, global: null };

  function box(kind) {
    var mem = {};
    function s() { try { return W[kind]; } catch (e) { return null; } }
    return {
      get: function (k) {
        try { var v = s().getItem(k); if (v !== null) return v; } catch (e) {}
        return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
      },
      set: function (k, v) { mem[k] = String(v); try { s().setItem(k, String(v)); } catch (e) {} }
    };
  }
  C.store = box('localStorage'); // storage throws in a sandboxed page, so memory takes over
  C.session = box('sessionStorage');

  var subs = {};
  C.on = function (name, fn) { (subs[name] = subs[name] || []).push(fn); };
  C.emit = function (name, data) {
    (subs[name] || []).forEach(function (fn) { try { fn(data); } catch (e) { console.error(e); } });
  };

  C.fmt = function (s, v) {
    return String(s == null ? '' : s).replace(/\{(\w+)\}/g, function (m, k) { return v && v[k] != null ? v[k] : m; });
  };
  function units() { return C.ui.units || ['B', 'KB', 'MB', 'ms', 's']; }
  C.size = function (b) {
    var u = units();
    return b < 1024 ? b + ' ' + u[0] : b < 1048576 ? (b / 1024).toFixed(1) + ' ' + u[1] : (b / 1048576).toFixed(2) + ' ' + u[2];
  };
  C.ms = function (t) {
    var u = units();
    return t < 10 ? t.toFixed(1) + ' ' + u[3] : t < 1000 ? Math.round(t) + ' ' + u[3] : (t / 1000).toFixed(2) + ' ' + u[4];
  };

  // JSON paths are site-absolute ("/res/..."); the preview serves everything relative to itself.
  C.url = function (p) {
    if (!p || /^([a-z][\w+.-]*:|#|\/\/)/i.test(p)) return p;
    if (MOCK) return /^\/?devlogs\/?(index\.html)?$/.test(p) ? '#devlogs' : p.replace(/^\//, '');
    return p.charAt(0) === '/' ? p : '/' + p;
  };
  // {page}, {link: "about"} and "#about" are sheets; anything with "/" or ":" is a real address.
  C.target = function (o) {
    var to = o.href || o.link || (o.page ? '#' + o.page : '');
    return /[\/:]/.test(to) || to.charAt(0) === '#' ? to : '#' + to;
  };

  // Text from JSON goes in as html (through Tags, so the tags work anywhere); labels as text.
  C.el = function (tag, a, kids) {
    var n = document.createElement(tag);
    Object.keys(a || {}).forEach(function (k) {
      var v = a[k];
      if (v == null || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = W.Tags.render(v, { rewriteSrc: C.url });
      else if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, k === 'href' || k === 'src' ? C.url(v) : v === true ? '' : v);
    });
    (function add(list) {
      list.forEach(function (c) {
        if (Array.isArray(c)) add(c);
        else if (c != null && c !== false) n.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
      });
    })([].concat(kids == null ? [] : kids));
    return n;
  };
  C.link = function (o, cls, label) {
    var to = C.target(o);
    var away = /^https?:/i.test(to) || /\.(pdf|odt|xml)$/i.test(to);
    return C.el('a', { class: cls, href: to, target: away ? '_blank' : null, rel: away ? 'noopener' : null,
      html: label != null ? label : o.text || o.label });
  };
  C.icon = function (src) { return src ? C.el('img', { class: 'ic', src: src, alt: '', width: 18, height: 18 }) : null; };
  C.still = function () { return !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches); };
  C.play = function (node, cls, done) {
    if (C.still()) { if (done) done(); return; }
    var over = false;
    function end(e) {
      if (over || (e && e.target !== node)) return;
      over = true;
      node.removeEventListener('animationend', end);
      node.classList.remove(cls);
      if (done) done();
    }
    node.addEventListener('animationend', end);
    node.classList.add(cls);
    setTimeout(end, 800);
  };

  var memo = {};
  function wait() {
    return MOCK && MOCK.slow ? new Promise(function (ok) { setTimeout(ok, 150 + Math.random() * 400); }) : Promise.resolve();
  }
  // Every data file comes through here, so the receipt and the sheet backs can say exactly what was used.
  C.fetchLogged = function (path, as) {
    if (memo[path]) return memo[path].then(function (r) { return Object.assign({}, r, { cached: true }); });
    var t0 = performance.now();
    var p = wait().then(function () { return fetch(C.url(path)); }).then(function (res) {
      if (!res.ok) throw new Error(res.status + ' ' + path);
      return res.text();
    }).then(function (text) {
      var r = { file: path.replace(/^(https?:\/\/|\/)/, ''), text: text, bytes: new Blob([text]).size, ms: performance.now() - t0, cached: false };
      if (as === 'json') r.data = JSON.parse(text);
      if (as === 'xml') {
        r.data = new DOMParser().parseFromString(text, 'application/xml');
        var bad = r.data.querySelector('parsererror');
        if (bad) throw new Error(r.file + ': ' + bad.textContent);
      }
      C.log.push(r);
      C.emit('file', r);
      return r;
    });
    memo[path] = p;
    p.catch(function () { delete memo[path]; });
    return p;
  };

  // The room's light follows the visitor's clock: morning sun, bright noon, late afternoon, then the desk lamp.
  C.light = function (d) {
    var h = (d || new Date()).getHours();
    return h >= 5 && h <= 10 ? 'morning' : h >= 11 && h <= 14 ? 'noon' : h >= 15 && h <= 18 ? 'afternoon' : 'night';
  };
  var asked = /[?&]light=(morning|noon|afternoon|night)\b/.exec(location.search); // ?light=night shows another hour
  function lightNow() { return (MOCK && MOCK.light) || (asked && asked[1]) || C.light(); }
  C.look = function (k, v) {
    if (k && v) C.store.set('clipped.' + k, v);
    var dark = W.matchMedia && W.matchMedia('(prefers-color-scheme: dark)').matches;
    var theme = C.store.get('clipped.theme') || (dark ? 'dark' : 'light');
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-light', lightNow());
    C.emit('look', { theme: theme });
  };
  setInterval(function () { if (root.hasAttribute('data-light') && root.getAttribute('data-light') !== lightNow()) C.look(); }, 60000);

  // Light to dark is a camera move: it rises off the desk (everything shrinks), then tilts up to the blackboard on the wall.
  // Dark to light plays it backwards. Reduced motion or no View Transitions: instant.
  var camBusy = false, P = 'perspective(1400px) ';
  var AWAY = [[0, 'translateY(0) rotateX(0deg) scale(1)'], [.42, 'translateY(0) rotateX(0deg) scale(.68)'], [1, 'translateY(115%) rotateX(58deg) scale(.68)']];
  var ARRIVE = [[0, 'translateY(-115%) rotateX(-58deg) scale(.68)'], [.42, 'translateY(-115%) rotateX(-58deg) scale(.68)'],
    [.82, 'translateY(0) rotateX(0deg) scale(.68)'], [1, 'translateY(0) rotateX(0deg) scale(1)']];
  function frames(list, back) {
    return (back ? list.slice().reverse() : list).map(function (f) { return { offset: back ? 1 - f[0] : f[0], transform: P + f[1] }; });
  }
  C.camera = function (toDark, apply) {
    if (C.still() || typeof document.startViewTransition !== 'function') { apply(); return; }
    if (camBusy) return; // one full-screen move at a time
    camBusy = true;
    var safety = setTimeout(function () { camBusy = false; }, 1800);
    root.setAttribute('data-cam', toDark ? 'up' : 'down');
    var vt = document.startViewTransition(apply);
    vt.ready.then(function () {
      var o = { duration: 1500, easing: 'cubic-bezier(0.45, 0.05, 0.25, 1)', fill: 'both' };
      root.animate(frames(toDark ? AWAY : ARRIVE, !toDark), Object.assign({ pseudoElement: '::view-transition-old(root)' }, o));
      root.animate(frames(toDark ? ARRIVE : AWAY, !toDark), Object.assign({ pseudoElement: '::view-transition-new(root)' }, o));
    }, function () {});
    function done() {
      root.removeAttribute('data-cam');
      clearTimeout(safety);
      setTimeout(function () { camBusy = false; }, 80);
    }
    vt.finished.then(done, done);
  };

  C.receipt = function (files, t0, extra) {
    var ui = C.ui, total = 0;
    files.forEach(function (f) { total += f.bytes; });
    return C.el('footer', { class: 'receipt' }, [
      C.el('p', { text: C.fmt(ui.receipt, { files: files.length, size: C.size(total), ms: C.ms(performance.now() - t0) }) }),
      C.el('ul', null, files.map(function (f) {
        return C.el('li', null, [C.el('b', { text: f.file }), C.el('span', { text: C.size(f.bytes) }),
          C.el('span', { text: f.cached ? ui.reused : C.ms(f.ms) })]);
      })),
      extra ? C.el('p', { text: extra }) : null
    ]);
  };
})(window);
/* clipped.js part 2 of 4: the desk, the tabs, the sheet and its back. Part 3 is Clippy, part 4 the cover and boot. */
(function (W) {
  'use strict';
  var C = W.Clipped, el = C.el, MOCK = C.mock, root = document.documentElement;
  var parts = {}, seq = 0, current = null, pending = null;
  C.renderers = {};
  C.register = function (type, fn) { C.renderers[type] = fn; };
  C.standalone = document.body.getAttribute('data-sheet'); // set by devlogs/index.html and 404.html
  var target = C.target;
  C.target = function (o) { // from a standalone page, sheet links lead back to the file at /
    var t = target(o);
    return C.standalone && t.charAt(0) === '#' && (o.page || o.link) ? '/' + t : t;
  };

  function dec(s) { try { return decodeURIComponent(s); } catch (e) { return s; } }
  function route() {
    var h = dec(location.hash.slice(1));
    if (C.standalone) return { page: C.standalone, arg: C.standalone === '404' ? location.pathname : h };
    var i = h.indexOf('/'), page = (i < 0 ? h : h.slice(0, i)) || 'home';
    return C.pages.indexOf(page) < 0 ? { page: '404', arg: h } : { page: page, arg: i < 0 ? '' : h.slice(i + 1) };
  }

  function chrome(g) {
    var ui = C.ui, menu = (g.navigation && g.navigation.menu) || [], f = g.footer || {}, desk0 = g.desk || {}, clamp = desk0.clamp;
    C.pages = menu.filter(function (m) { return m.page; }).map(function (m) { return m.page; }).concat('404');
    function tool(id, text, key, on, off) {
      var b = el('button', { class: 'tool', id: id, type: 'button', text: text, onclick: function () {
        var v = root.getAttribute('data-' + key) === on ? off : on;
        if (key === 'theme') C.camera(v === 'dark', function () { C.look(key, v); });
        else C.look(key, v);
      } });
      function sync() { b.setAttribute('aria-pressed', String(root.getAttribute('data-' + key) === on)); }
      C.on('look', sync);
      sync();
      return b;
    }
    var dark = tool('t-theme', ui.dark, 'theme', 'dark', 'light');
    dark.setAttribute('aria-label', ui.darkName);
    parts.tabs = el('nav', { class: 'tabs', 'aria-label': ui.tabs }, menu.map(function (m) {
      var a = C.link(m, 'tab');
      a.setAttribute('data-page', m.page || '');
      if (m.note) a.appendChild(el('span', { class: 'note', text: m.note }));
      return a;
    }));
    parts.turn = el('button', { class: 'turn', type: 'button', text: ui.turn, onclick: function () { C.turn(); } });
    parts.front = el('section', { class: 'front' });
    parts.back = el('section', { class: 'back', hidden: true });
    parts.sheet = el('article', { class: 'sheet', id: 'sheet', tabindex: '-1' }, [parts.turn, parts.front, parts.back]);
    // The study desk around the clipboard: things at the edges, mostly off-screen. Listed in global.json desk.props.
    var props = el('div', { class: 'props', 'aria-hidden': 'true' }, (desk0.props || []).map(function (p) {
      return el('img', { class: 'prop ' + p.name, src: p.src, alt: '' });
    }));
    var light = ['light', 'sun', 'glow'].map(function (c) { return el('div', { class: c, 'aria-hidden': 'true' }); }); // tint, window, lamp
    var stamp = ui.cia ? [el('p', { class: 'stamp', 'aria-hidden': 'true', text: ui.cia.stamp }),
      el('p', { class: 'case', 'aria-hidden': 'true', text: ui.cia.label })] : null; // only shown on the CIA file
    function away(u) { return /^https?:/.test(u) ? '_blank' : null; }
    var desk = el('div', { class: 'desk' }, [
      el('header', { class: 'desk-top' }, [
        el('a', { class: 'brand', href: C.target({ page: 'home' }), text: g.site.logo }),
        el('div', { class: 'tools' }, [dark])]),
      el('main', { class: 'file', id: 'main' }, [parts.tabs, el('div', { class: 'board' }, [
        clamp ? el('img', { class: 'clamp', src: clamp, alt: '' }) : null, stamp,
        el('div', { class: 'stack' }, parts.sheet)])]),
      el('footer', { class: 'desk-foot' }, [
        el('ul', { class: 'links' }, (f.links || []).map(function (l) {
          return el('li', null, el('a', { href: l.url, target: away(l.url), rel: away(l.url) && 'noopener' }, [C.icon(l.icon), l.name]));
        })),
        f.footerNote ? el('p', { class: 'note', html: f.footerNote }) : null,
        el('p', { class: 'copy', text: C.fmt(f.copyright, { year: new Date().getFullYear() }) })])]);
    var skip = el('a', { class: 'skip', href: '#sheet', text: ui.skip, onclick: function (e) { e.preventDefault(); focusSheet(); } });
    document.body.prepend.apply(document.body, [skip, props, desk].concat(light));
    // Easter egg: type c, i, a anywhere outside a text field and the clipboard becomes a classified file. Again to put it back.
    var typed = '';
    document.addEventListener('keydown', function (e) {
      var t = e.target;
      if (!ui.cia || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return;
      typed = (typed + e.key.toLowerCase()).slice(-3);
      if (typed !== 'cia') return;
      typed = '';
      var on = root.getAttribute('data-board') !== 'cia';
      if (on) root.setAttribute('data-board', 'cia'); else root.removeAttribute('data-board');
      if (C.clippy) C.clippy.say(on ? ui.cia.on : ui.cia.off, {}, 'cia');
    });
  }

  function focusSheet() {
    var h = parts.front.querySelector('h1') || parts.sheet;
    h.setAttribute('tabindex', '-1');
    h.focus();
  }
  function reveal() { // Clippy's "show me X" options scroll to a section without touching the address
    var t = pending && document.getElementById(pending), h = t && (t.querySelector('h2') || t);
    pending = null;
    if (!t) return;
    h.setAttribute('tabindex', '-1');
    h.focus({ preventScroll: true });
    t.scrollIntoView({ behavior: C.still() ? 'auto' : 'smooth', block: 'start' });
  }
  C.go = function (page, section) {
    if (C.standalone) { location.href = '/#' + page; return; }
    pending = section || null;
    if (current && current.route.page === page && !current.route.arg) reveal();
    else location.hash = page;
  };

  function show(r, user) {
    var my = ++seq, waits = [];
    var ctx = { route: r, t0: performance.now(), extra: null, open: 1, actions: {},
      files: [current ? Object.assign({}, C.files.global, { cached: true }) : C.files.global],
      wait: function (p) { waits.push(p); return p; } };
    parts.sheet.setAttribute('aria-busy', 'true');
    return C.fetchLogged('/data/pages/' + r.page + '.json', 'json').then(function (res) {
      ctx.files.push(res);
      ctx.data = res.data;
      return (C.renderers[res.data.type] || C.renderers.generic)(res.data, ctx);
    }).then(function (node) {
      if (my !== seq) return;
      put(node, ctx, user);
      if (waits.length) Promise.allSettled(waits).then(function () { if (my === seq) stamp(ctx); });
    }, function (e) {
      if (my !== seq) return;
      console.error(e);
      ctx.data = { title: C.global.site.name };
      put(el('p', { text: C.fmt(C.ui.broken, { error: e.message }) }), ctx, user);
    });
  }
  function put(node, ctx, user) {
    var first = !current;
    function fill() {
      if (!parts.back.hidden) flip(false, true);
      parts.front.replaceChildren(node, C.receipt(ctx.files, ctx.t0, ctx.extra));
      current = ctx;
      parts.sheet.removeAttribute('aria-busy');
      document.title = C.fmt(C.ui.docTitle, { page: ctx.title || ctx.data.title, site: C.global.site.name });
      [].forEach.call(parts.tabs.children, function (a) {
        if (a.getAttribute('data-page') === ctx.route.page) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      if (pending) reveal(); else if (user) focusSheet();
      C.emit('sheet', ctx);
    }
    if (first) fill();
    else C.play(parts.sheet, 'leaving', function () { fill(); C.play(parts.sheet, 'arriving'); });
  }
  function stamp(ctx) { // late files (GitHub) arrived: the receipt and the back say so
    var old = parts.front.querySelector('.receipt');
    if (old) old.replaceWith(C.receipt(ctx.files, ctx.t0, ctx.extra));
    if (!parts.back.hidden) back(ctx);
  }

  C.turn = function (toBack) {
    var want = toBack == null ? parts.back.hidden : !!toBack;
    if (!current || want === !parts.back.hidden) return;
    C.play(parts.sheet, 'flip-out', function () { flip(want); C.play(parts.sheet, 'flip-in'); });
  };
  function flip(toBack, quiet) {
    if (toBack) back(current);
    parts.front.hidden = toBack;
    parts.back.hidden = !toBack;
    parts.turn.textContent = toBack ? C.ui.turnBack : C.ui.turn;
    if (!quiet) C.emit('turn', { back: toBack, ctx: current });
  }
  function back(ctx) {
    var ui = C.ui;
    parts.back.replaceChildren(el('h2', { text: ui.backTitle }), el('p', { class: 'intro', text: ui.backIntro }));
    (ctx.back || ctx.files).forEach(function (f, i) {
      var code = el('code');
      code.innerHTML = paint(f.text, f.kind || (/\.xml$/i.test(f.file) ? 'xml' : 'json'));
      parts.back.appendChild(el('details', { class: 'src', open: (ctx.open === i || ctx.open === f.file) || null }, [
        el('summary', { text: C.fmt(ui.backFile, { file: f.file, size: C.size(f.bytes), ms: f.cached ? ui.reused : C.ms(f.ms) }) }),
        el('pre', { role: 'region', tabindex: '0', 'aria-label': C.fmt(ui.srcLabel, { file: f.file }) }, code)]));
    });
  }
  function paint(text, kind) { // colours keys, strings and tags; every character stays as it is in the file
    var re = kind === 'xml' ? /(<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->)|(<[^>]+>)/g : /("(?:\\.|[^"\\])*")(\s*:)?/g;
    var esc = W.Tags.escape, out = '', last = 0, m;
    while ((m = re.exec(text))) {
      out += esc(text.slice(last, m.index));
      if (kind === 'xml') out += '<span class="' + (m[1] ? 's' : 't') + '">' + esc(m[0]) + '</span>';
      else out += '<span class="' + (m[2] ? 'k' : 's') + '">' + esc(m[1]) + '</span>' + (m[2] || '');
      last = re.lastIndex;
    }
    return out + esc(text.slice(last));
  }

  C.shell = { chrome: chrome, show: show, route: route };
})(window);
/* clipped.js part 3 of 4: Clippy. He holds the file shut. When a sheet's JSON has a clippy block he wakes up and says it,
   once per visit. His line also goes to a polite live region, so screen readers hear what sighted visitors read. */
(function (W) {
  'use strict';
  var C = W.Clipped, el = C.el;
  var p = null, tip = null, vars = {}, id = '';

  function muted() { return C.store.get('clipped.mute.' + id) === '1'; }
  function state(awake) {
    p.aside.classList.toggle('asleep', !awake);
    p.sprite.setAttribute('aria-expanded', String(awake));
    p.sprite.setAttribute('aria-label', awake ? C.ui.awake : C.ui.asleep);
  }
  function sleep() {
    if (!p) return;
    p.balloon.hidden = true;
    p.live.textContent = '';
    state(false);
  }
  function set(t, v, tid) { tip = t || null; vars = v || {}; id = tid || ''; }
  function wake() {
    if (!p) return;
    if (!tip) { C.play(p.sprite, 'hop'); return; }
    var line = C.fmt(tip.say, vars);
    p.say.innerHTML = W.Tags.render(line);
    p.opts.replaceChildren.apply(p.opts, (tip.options || []).map(option));
    p.mute.checked = muted();
    p.balloon.hidden = false;
    state(true);
    setTimeout(function () { if (!p.balloon.hidden) p.live.textContent = C.ui.assistant + ': ' + W.Tags.plain(line); }, 80);
    C.play(p.sprite, 'hop');
  }
  // {label, href} is a link; {label, page, section} changes sheet; {label, action} runs one; {label} alone closes.
  function option(o) {
    var label = C.fmt(o.label, vars);
    if (o.href) {
      var a = C.link(o, 'opt', label);
      a.addEventListener('click', sleep);
      return a;
    }
    return el('button', { class: 'opt', type: 'button', html: label, onclick: function () {
      var act = o.action && C.current && C.current.actions[o.action], next = act ? act(o) : null;
      if (next) { set(next, vars, id); wake(); return; }
      sleep();
      if (o.action === 'turn') C.turn(false);
      else if (o.page) C.go(o.page, o.section);
    } });
  }
  function auto(seen) {
    sleep();
    if (!tip || muted() || C.session.get('clipped.seen.' + seen)) return;
    C.session.set('clipped.seen.' + seen, '1');
    var mine = tip;
    (C.opened || Promise.resolve()).then(function () { if (tip === mine) wake(); });
  }
  function sheetTip(c) { set(c.tip || c.data.clippy, c.tipVars, c.tipId || c.route.page); }

  C.on('sheet', function (c) {
    C.current = c;
    sheetTip(c);
    auto(id + '/' + (c.route.arg || ''));
  });
  C.on('turn', function (e) {
    if (!e.back) { sheetTip(e.ctx); sleep(); return; }
    var xml = e.ctx.files.some(function (f) { return /\.xml$/i.test(f.file); });
    set(C.global.clippy && C.global.clippy.back, { kind: (C.ui.kinds || {})[xml ? 'xml' : 'json'] }, 'back');
    auto('back');
  });

  function build(g) {
    var ui = C.ui;
    function close() { sleep(); p.sprite.focus(); }
    p = {};
    p.sprite = el('button', { class: 'sprite', type: 'button', 'aria-controls': 'balloon', onclick: function () {
      if (p.balloon.hidden) wake(); else sleep();
    } }, el('img', { src: g.clippy.image, alt: '' }));
    p.say = el('p', { class: 'say', id: 'clippy-say' });
    p.opts = el('div', { class: 'opts' });
    p.mute = el('input', { type: 'checkbox', onchange: function () {
      C.store.set('clipped.mute.' + id, p.mute.checked ? '1' : '0');
      if (p.mute.checked) close();
    } });
    // The sprite comes first so Tab goes from Clippy into his tip; the CSS draws the balloon above him.
    p.balloon = el('div', { class: 'balloon', id: 'balloon', role: 'group', 'aria-labelledby': 'clippy-say', hidden: true,
      onkeydown: function (e) { if (e.key === 'Escape') close(); } }, [
      el('button', { class: 'x', type: 'button', 'aria-label': ui.close, onclick: close }),
      p.say, p.opts, el('label', { class: 'nomore' }, [p.mute, ui.nomore])]);
    p.live = el('p', { class: 'sr-only', 'aria-live': 'polite' });
    p.aside = el('aside', { class: 'assistant asleep', 'aria-label': ui.assistant }, [p.sprite, p.balloon, p.live]);
    document.body.appendChild(p.aside);
    state(false);
  }

  C.clippy = { build: build, sleep: sleep, say: function (t, v, tid) { set(t, v, tid); wake(); } };
})(window);
/* clipped.js part 4 of 4: the cover and boot. */
(function (W) {
  'use strict';
  var C = W.Clipped, el = C.el;

  // Shown only if the first sheet takes longer than preloader.showAfter ms. It lists the files as they really
  // arrive, then Clippy lets go and the file opens. No minimum display time.
  function cover(g, t0) {
    var pre = g.preloader || {}, ui = C.ui, node = null, log = null, done = false, timer = 0, ready;
    C.opened = new Promise(function (ok) { ready = ok; });
    if (!pre.enabled) { ready(); return; }
    function row(f) {
      if (log) log.appendChild(el('li', null, [el('span', { class: 'f', text: f.file }),
        el('span', { class: 'b', text: C.size(f.bytes) }), el('span', { class: 't', text: C.ms(f.ms) })]));
    }
    function later(ms, fn) { setTimeout(fn, C.still() ? 0 : ms); }
    timer = setTimeout(function () {
      log = el('ol', { class: 'cover-log' });
      node = el('div', { class: 'cover', 'aria-hidden': 'true' }, el('div', { class: 'cover-file' }, [
        g.clippy && g.clippy.clip ? el('img', { class: 'cover-clip', src: g.clippy.clip, alt: '' }) : null,
        el('p', { class: 'cover-label' }, [ui.cover, el('small', { text: ui.coverNote })]), log]));
      C.log.forEach(row);
      document.body.appendChild(node);
    }, Math.max(0, (pre.showAfter || 0) - (performance.now() - t0)));
    C.on('file', row);
    C.on('sheet', function () {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (!node) { ready(); return; }
      node.classList.add('unclip');
      later(450, function () {
        node.classList.add('open');
        later(350, function () { node.remove(); log = null; ready(); });
      });
    });
  }

  C.boot = function () {
    var t0 = performance.now(), S = C.shell, M = C.mock;
    if (M && M.theme) C.store.set('clipped.theme', M.theme);
    return C.fetchLogged('/data/global.json', 'json').then(function (res) {
      var g = C.global = res.data;
      C.ui = g.ui || {};
      C.files = { global: res };
      W.Tags.configure({ fontBase: C.url('/data/fonts/'), heard: C.ui.heard });
      C.look();
      S.chrome(g);
      if (g.clippy) C.clippy.build(g);
      cover(g, t0);
      W.addEventListener('hashchange', function () { S.show(S.route(), true); });
      return S.show(S.route(), false);
    }).catch(function (e) {
      console.error(e);
      var fail = document.getElementById('boot-fail'); // plain words kept in the HTML for when global.json can't load
      if (fail) fail.hidden = false;
    });
  };
  // After every script has run (end of body or defer), so all renderers are registered first.
  function start() { if (!C.booted) { C.booted = true; C.boot(); } }
  if (document.readyState === 'complete') start();
  else {
    document.addEventListener('DOMContentLoaded', start, { once: true });
    W.addEventListener('load', start, { once: true });
  }
})(window);
