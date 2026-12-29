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
  C.ASSET_CACHE = 'clipped-media-v1';
  function registerCache() {
    if (MOCK || !('serviceWorker' in W.navigator) || !/^https?:$/.test(W.location.protocol)) return;
    try { W.navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {}); } catch (e) {}
  }
  registerCache();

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
  C.fetchLogged = function (path, as, opts) {
    var quiet = opts && opts.prefetch;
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
      if (!quiet) { C.log.push(r); C.emit('file', r); }
      return r;
    });
    memo[path] = p;
    p.catch(function () { delete memo[path]; });
    return p;
  };
  C.prefetch = function (path, as) {
    if (MOCK) return Promise.resolve();
    return C.fetchLogged(path, as, { prefetch: true }).catch(function () {});
  };

  // First cold load: wait for the page's own media/fonts, then make sure they are in the shared cache.
  C.mediaReady = function (root) {
    if (MOCK) return Promise.resolve();
    var imgs = [].slice.call((root || document).querySelectorAll('img[src]')).filter(function (img) {
      return img.getClientRects().length > 0;
    });
    var waits = imgs.map(function (img) {
      if (img.loading === 'lazy') img.loading = 'eager';
      return new Promise(function (resolve) {
        if (img.complete) return resolve();
        function done() { resolve(); }
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      });
    });
    var fonts = (W.document && document.fonts && document.fonts.ready) ? document.fonts.ready.catch(function () {}) : Promise.resolve();
    return Promise.race([
      Promise.all(waits.concat([fonts])),
      new Promise(function (resolve) { setTimeout(resolve, 12000); })
    ]);
  };
  C.mediaUrls = function (root) {
    var out = [], seen = {};
    function add(url) {
      if (!url) return;
      try {
        var u = new URL(url, location.href);
        if (u.origin !== location.origin) return;
        if (!/^\/(?:res\/|data\/fonts\/)/.test(u.pathname)) return;
        if (seen[u.pathname]) return;
        seen[u.pathname] = 1;
        out.push(u.pathname);
      } catch (e) {}
    }
    [].forEach.call((root || document).querySelectorAll('img[src], img[data-src]'), function (img) {
      if (img.getClientRects().length === 0) return;
      add(img.getAttribute('src') || img.getAttribute('data-src'));
    });
    try { performance.getEntriesByType('resource').forEach(function (e) { add(e.name); }); } catch (e) {}
    return out;
  };
  C.warmMedia = function (urls) {
    if (MOCK || !urls || !urls.length || !('caches' in W)) return Promise.resolve();
    return W.caches.open(C.ASSET_CACHE).then(function (cache) {
      return Promise.all(urls.map(function (path) {
        return cache.match(path).then(function (hit) {
          if (hit) return;
          return W.fetch(path, { credentials: 'same-origin' }).then(function (res) {
            if (res && res.ok && res.type === 'basic') return cache.put(path, res.clone());
          }).catch(function () {});
        });
      }));
    }).catch(function () {});
  };
  C.preloadDataImages = function (data) {
    if (MOCK || !data) return;
    var seen = {};
    (function walk(v) {
      if (typeof v === 'string') {
        var m = /^(?:\/)?(?:res\/[^\s"'<>]+\.(?:svg|png|jpe?g|webp|gif))$/i.exec(v);
        if (m && !seen[m[0]]) {
          seen[m[0]] = 1;
          var l = document.createElement('link');
          l.rel = 'preload'; l.as = 'image'; l.href = C.url(v);
          document.head.appendChild(l);
        }
        return;
      }
      if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { walk(v[k]); });
    })(data);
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

  // Light/dark switch: the old site's pinhole iris. Dark opens out of the button, light closes back into it.
  // Reduced motion or no View Transitions: instant. One full-screen move at a time.
  var irisBusy = false;
  C.iris = function (from, toDark, apply) {
    if (C.still() || typeof document.startViewTransition !== 'function') { apply(); return; }
    if (irisBusy) return;
    irisBusy = true;
    var settled = false;
    function done() {
      if (settled) return;
      settled = true;
      root.removeAttribute('data-iris');
      clearTimeout(safety);
      irisBusy = false;
    }
    var safety = setTimeout(done, 3500);
    var r = from.getBoundingClientRect(), w = W.innerWidth, h = W.innerHeight;
    var x = r.width ? r.left + r.width / 2 : w / 2, y = r.height ? r.top + r.height / 2 : h / 2;
    var at = 'px at ' + x + 'px ' + y + 'px)';
    var shut = 'circle(0' + at, wide = 'circle(' + (Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 2) + at;
    root.setAttribute('data-iris', toDark ? 'to-dark' : 'to-light');
    var vt = document.startViewTransition(apply);
    var anim = null;
    var ready = vt.ready.then(function () {
      try {
        anim = root.animate({ clipPath: toDark ? [shut, wide] : [wide, shut] }, { duration: 1700, easing: 'cubic-bezier(0.45, 0.05, 0.25, 1)',
          fill: 'both', pseudoElement: toDark ? '::view-transition-new(root)' : '::view-transition-old(root)' });
      } catch (e) { anim = null; }
    }, function () {});
    Promise.all([
      ready,
      vt.finished.catch(function () {}),
      ready.then(function () { return anim ? anim.finished.catch(function () {}) : null; }, function () { return null; })
    ]).then(done, done);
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
  function guessRoute() {
    var h = dec(location.hash.slice(1));
    if (C.standalone) return { page: C.standalone, arg: C.standalone === '404' ? location.pathname : h };
    var i = h.indexOf('/'), page = (i < 0 ? h : h.slice(0, i)) || 'home';
    if (!/^[a-z0-9-]+$/i.test(page)) page = '404';
    return { page: page, arg: i < 0 ? '' : h.slice(i + 1) };
  }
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
        if (key === 'theme') C.iris(b, v === 'dark', function () { C.look(key, v); });
        else C.look(key, v);
      } });
      function sync() { b.setAttribute('aria-pressed', String(root.getAttribute('data-' + key) === on)); }
      C.on('look', sync);
      sync();
      return b;
    }
    var dark = tool('t-theme', ui.dark, 'theme', 'dark', 'light');
    function darkText() { // the button says what it does next, in his words
      var d = root.getAttribute('data-theme') === 'dark';
      dark.textContent = d ? ui.light : ui.dark;
      dark.setAttribute('aria-label', d ? ui.lightName : ui.darkName);
      dark.removeAttribute('aria-pressed');
    }
    C.on('look', darkText);
    darkText();
    function warm(m) {
      if (!m.page) return;
      C.prefetch('/data/pages/' + m.page + '.json', 'json');
      if (m.page === 'devlogs' && !C.standalone) C.prefetch('/devlogs/logs.xml', 'xml');
    }
    parts.tabs = el('nav', { class: 'tabs', 'aria-label': ui.tabs }, menu.map(function (m) {
      var a = C.link(m, 'tab');
      a.setAttribute('data-page', m.page || '');
      if (m.note) a.appendChild(el('span', { class: 'note', text: m.note }));
      if (m.page) {
        var w = function () { warm(m); };
        a.addEventListener('pointerenter', w, { once: true });
        a.addEventListener('focus', w, { once: true });
        a.addEventListener('touchstart', w, { once: true, passive: true });
      }
      return a;
    }));
    parts.turn = el('button', { class: 'turn', type: 'button', text: ui.turn, onclick: function () { C.turn(); } });
    parts.front = el('section', { class: 'front' });
    parts.back = el('section', { class: 'back', hidden: true });
    parts.sheet = el('article', { class: 'sheet', id: 'sheet', tabindex: '-1' }, [parts.turn, parts.front, parts.back]);
    // The study desk around the clipboard: things at the edges, mostly off-screen. Listed in global.json desk.props.
    // The desk (light) and the wall (dark) are one layer behind the file that scrolls slower than it, so the things
    // on it drift past. Listed in global.json desk.props and wall.props; a prop with several src files is stacked (the clock).
    function gone() { var n = this.closest('.prop') || this; n.remove(); } // a missing drawing leaves no broken-image box
    function imgAttrs() { return { decoding: 'async', alt: '', onerror: gone }; }
    function prop(p, room) {
      if (Array.isArray(p.src)) return el('div', { class: 'prop ' + p.name, 'data-room': room },
        p.src.map(function (s, i) { return el('img', Object.assign({ class: 'part p' + i, src: s }, imgAttrs())); }));
      return el('img', Object.assign({ class: 'prop ' + p.name, 'data-room': room, src: p.src }, imgAttrs()));
    }
    var wall = g.wall || {};
    // A different handful of things lies about on every visit, so the desk never looks like a catalogue.
    // The lamp always stays (it lights the night); ?props=all shows everything.
    function pick(list, n, keep) {
      list = list || [];
      if (/[?&]props=all\b/.test(location.search)) return list;
      var out = list.filter(function (p) { return keep.indexOf(p.name) >= 0; });
      var rest = list.filter(function (p) { return keep.indexOf(p.name) < 0; });
      while (out.length < n && rest.length) out.push(rest.splice(Math.floor(Math.random() * rest.length), 1)[0]);
      return list.filter(function (p) { return out.indexOf(p) >= 0; });
    }
    var chosen = {
      light: pick(desk0.props, desk0.show || 7, ['lamp']),
      dark: pick(wall.props, wall.show || 3, [])
    };
    var props = el('div', { class: 'props', 'aria-hidden': 'true' });
    parts.ledge = el('div', { class: 'ledge', 'aria-hidden': 'true' });
    var narrow = W.matchMedia ? W.matchMedia('(max-width: 860px)') : null;
    var HIDE_NARROW = ['sticky', 'eraser', 'sharpener', 'paperclips', 'magnets', 'dne'];
    var mountedProps = { light: false, dark: false };
    var handsTimer = 0;
    function activeRoom() { return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }
    function clockHands() {
      var clock = props.querySelector('.prop.clock');
      if (!clock) return;
      var d = new Date(), m = d.getMinutes() + d.getSeconds() / 60;
      clock.style.setProperty('--hr', ((d.getHours() % 12) + m / 60) * 30 + 'deg');
      clock.style.setProperty('--mn', m * 6 + 'deg');
    }
    function mountRoom(room, rebuild) {
      if (activeRoom() !== room) return;
      if (mountedProps[room] && !rebuild) return;
      var narrowNow = !!(narrow && narrow.matches);
      if (rebuild) {
        [].slice.call(props.children).forEach(function (n) { if (n.getAttribute('data-room') === room) n.remove(); });
        if (room === 'dark') parts.ledge.replaceChildren();
      }
      mountedProps[room] = true;
      chosen[room].forEach(function (p) {
        if (narrowNow && HIDE_NARROW.indexOf(p.name) >= 0) return;
        props.appendChild(prop(p, room));
      });
      if (room === 'dark') {
        (wall.ledge || []).forEach(function (p) {
          parts.ledge.appendChild(el('img', Object.assign({ class: 'lp ' + p.name, src: p.src }, imgAttrs())));
        });
        if (!handsTimer && props.querySelector('.prop.clock')) handsTimer = setInterval(clockHands, 20000);
        clockHands();
      }
    }
    // Phones: the flags fold into one bookmark that names the sheet you're on; it fans them out.
    parts.tabs.id = 'tabs-list';
    parts.index = el('button', { class: 'index', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'tabs-list' },
      [el('span', { class: 'ix-k', text: ui.index || 'Pages' }), el('span', { class: 'ix-v' })]);
    function fold(open) { parts.index.setAttribute('aria-expanded', String(open)); }
    parts.index.addEventListener('click', function () { fold(parts.index.getAttribute('aria-expanded') !== 'true'); });
    parts.tabs.addEventListener('click', function (e) {
      var a = e.target.closest('a');
      if (!a) return;
      fold(false);
      if (C.standalone && a.getAttribute('data-page') === C.standalone) {
        e.preventDefault();
        if (location.hash) {
          try {
            history.pushState(null, '', location.pathname + location.search);
            C.shell.show(C.shell.route(), true);
          } catch (_) { location.hash = ''; }
        } else W.scrollTo(0, 0);
      }
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.index,.tabs')) fold(false); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && parts.index.getAttribute('aria-expanded') === 'true') { fold(false); parts.index.focus(); }
    });
    var light = ['light', 'sun', 'glow'].map(function (c) { return el('div', { class: c, 'aria-hidden': 'true' }); }); // tint, window, lamp
    var stamp = ui.cia ? [el('p', { class: 'stamp', 'aria-hidden': 'true', text: ui.cia.stamp }),
      el('p', { class: 'case', 'aria-hidden': 'true', text: ui.cia.label })] : null; // only shown on the CIA file
    function away(u) { return /^https?:/.test(u) ? '_blank' : null; }
    var desk = el('div', { class: 'desk' }, [
      el('header', { class: 'desk-top' }, [
        el('a', { class: 'brand', href: C.target({ page: 'home' }), text: g.site.logo }),
        el('div', { class: 'tools' }, [dark])]),
      el('main', { class: 'file', id: 'main' }, [(parts.board = el('div', { class: 'board' }, [
        clamp ? el('img', { class: 'clamp', src: clamp, alt: '', loading: 'lazy', decoding: 'async', fetchpriority: 'low' }) : null, stamp,
        el('div', { class: 'stack' }, [parts.index, parts.tabs, parts.sheet]), parts.ledge]))]),
      el('footer', { class: 'desk-foot' }, [
        el('ul', { class: 'links' }, (f.links || []).map(function (l) {
          return el('li', null, el('a', { href: l.url, target: away(l.url), rel: away(l.url) && 'noopener' }, [C.icon(l.icon), l.name]));
        })),
        f.footerNote ? el('p', { class: 'note', html: f.footerNote }) : null,
        el('p', { class: 'copy', text: C.fmt(f.copyright, { year: new Date().getFullYear() }) })])]);
    var skip = el('a', { class: 'skip', href: '#sheet', text: ui.skip, onclick: function (e) { e.preventDefault(); focusSheet(); } });
    document.body.prepend.apply(document.body, [skip, props, desk].concat(light));
    mountRoom(activeRoom());
    function idle(fn) { if (W.requestIdleCallback) W.requestIdleCallback(fn, { timeout: 700 }); else setTimeout(fn, 200); }
    // Only the active room's props ever get mounted, and a few board textures (chalk grain/smudge/swirl,
    // frame, ledge, the chalk cursor, the turn's duster + chalk) are CSS/JS that only loads once dark is
    // actually on - so whichever theme didn't load first has never fetched any of this. Warm the whole
    // set - both rooms' props and every dark-only texture - into the shared cache on idle: lazy (runs
    // after the active room's own first paint, not before) but aggressive (one batch, not trickled).
    idle(function () {
      var urls = [];
      function addSrc(s) { if (Array.isArray(s)) urls.push.apply(urls, s); else if (s) urls.push(s); }
      (desk0.props || []).forEach(function (p) { addSrc(p.src); });
      (wall.props || []).forEach(function (p) { addSrc(p.src); });
      (wall.ledge || []).forEach(function (p) { addSrc(p.src); });
      ['res/svg/paper/chalk-grain.svg', 'res/svg/paper/chalk-smudge.svg', 'res/svg/paper/chalk-swirl.svg',
        'res/svg/board/frame.svg', 'res/svg/board/ledge.svg', 'res/svg/board/chalk-cursor.svg',
        'res/svg/board/duster.svg', 'res/svg/board/chalk-white.svg', 'res/svg/desk/pencil-cursor.svg'
      ].forEach(function (p) { urls.push(p); });
      C.warmMedia(urls.map(C.url));
    });
    C.on('look', function () { mountRoom(activeRoom()); });
    if (narrow && narrow.addEventListener) narrow.addEventListener('change', function () { mountRoom(activeRoom(), true); });
    // Where the desk sits for a scroll position p (0 top, 1 bottom): it moves with the file near both ends and lags in
    // the middle, so the file slides over it and both arrive together. Cubic: f(0)=0, f(1)=1, f'(0)=f'(1)=k.
    var travel = 0, maxScroll = 0, tick = 0, k = 1, kf = el('style'), timeline = !!(W.CSS && CSS.supports && CSS.supports('animation-timeline: scroll()'));
    document.head.appendChild(kf);
    function lag(p) { var a = 2 * (k - 1), b = -3 * (k - 1); return ((a * p + b) * p + k) * p; }
    function room() { tick = 0;
      if (timeline || C.still()) return;
      var p = maxScroll > 0 ? Math.min(1, Math.max(0, W.scrollY / maxScroll)) : 0;
      props.style.transform = 'translate3d(0,' + (-travel * lag(p)).toFixed(1) + 'px,0)';
    }
    function measure() {
      maxScroll = root.scrollHeight - W.innerHeight;
      travel = Math.round(Math.max(0, Math.min(maxScroll * 0.45, 2600)));
      k = travel > 0 ? Math.min(2.6, Math.max(1, maxScroll / travel)) : 1;
      root.style.setProperty('--travel', travel + 'px');
      if (timeline) {
        for (var i = 0, s = '@keyframes room-travel{'; i <= 20; i++) s += i * 5 + '%{transform:translate3d(0,' + (-travel * lag(i / 20)).toFixed(1) + 'px,0)}';
        kf.textContent = s + '}';
      }
      room();
    }
    if (!timeline) W.addEventListener('scroll', function () { if (!tick && !C.still()) tick = requestAnimationFrame(room); }, { passive: true });
    W.addEventListener('resize', measure);
    if (W.ResizeObserver) new ResizeObserver(function () { requestAnimationFrame(measure); }).observe(desk);
    measure();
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

  function show(r, user, pagePromise) {
    var my = ++seq, waits = [];
    var ctx = { route: r, t0: performance.now(), extra: null, open: 1, actions: {},
      files: [current ? Object.assign({}, C.files.global, { cached: true }) : C.files.global],
      wait: function (p) { waits.push(p); return p; } };
    parts.sheet.setAttribute('aria-busy', 'true');
    return (pagePromise || C.fetchLogged('/data/pages/' + r.page + '.json', 'json')).then(function (res) {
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
  var turning = false, queued = null;
  function dark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }
  function tidy() { [parts.front, parts.back].forEach(function (n) { if (n.getAttribute('style') === '') n.removeAttribute('style'); }); }
  function tabOrder() { return [].map.call(parts.tabs.children, function (a) { return a.getAttribute('data-page'); }); }
  function cloneSheet(node) {
    var c = node.cloneNode(true);
    c.removeAttribute('id');
    c.removeAttribute('hidden');
    c.hidden = false;
    c.setAttribute('aria-hidden', 'true');
    c.inert = true;
    [].forEach.call(c.querySelectorAll('[id]'), function (n) { n.removeAttribute('id'); });
    return c;
  }
  function flushQueued() {
    if (!queued) return;
    var q = queued;
    queued = null;
    put(q.node, q.ctx, q.user);
  }
  function put(node, ctx, user) {
    if (turning) { queued = { node: node, ctx: ctx, user: user }; return; }
    var first = !current, hold = false;
    function fill() {
      if (!parts.back.hidden) flip(false, true);
      var note = ctx.data && ctx.data.scribble; // his pencil note in the top margin (chalk, on the blackboard)
      parts.front.replaceChildren.apply(parts.front, [note ? el('p', { class: 'scribble', html: note }) : null, node,
        C.receipt(ctx.files, ctx.t0, ctx.extra)].filter(Boolean));
      current = ctx;
      parts.sheet.removeAttribute('aria-busy');
      document.title = C.fmt(C.ui.docTitle, { page: ctx.title || ctx.data.title, site: C.global.site.name });
      [].forEach.call(parts.tabs.children, function (a) {
        if (a.getAttribute('data-page') === ctx.route.page) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      var on = parts.tabs.querySelector('[aria-current]');
      parts.index.lastChild.textContent = on ? on.childNodes[0].textContent : '';
      if (!hold) land();
    }
    function land() {
      if (pending) reveal(); else if (user) focusSheet();
      C.emit('sheet', ctx);
    }
    if (first) {
      hold = true;
      fill();
      var firstLand = function () { hold = false; land(); };
      var ready = C.mediaReady();
      ready.then(firstLand, firstLand); // first paint waits only for the page's own media, not the cache warm-up
      ready.then(function () { return C.warmMedia(C.mediaUrls()); });
      return;
    }
    if (turning || !W.Turn || C.still()) { fill(); return; }
    // Old sheet snapshot (1 clone). Turn adds at most one more copy for the lifted corner; new sheet stays visible under it.
    var from = parts.back.hidden ? parts.front : parts.back, order = tabOrder();
    var dir = order.indexOf(ctx.route.page) < order.indexOf(current.route.page) ? 'back' : 'forward';
    // The turn box is clipped to the viewport: starting it while scrolled deep into the old sheet only
    // animates whatever sliver is on screen and leaves the rest of the viewport already flat on the new
    // page. Snap back to the sheet's top first, same offset the post-turn correction below already uses.
    var preTop = from.getBoundingClientRect().top;
    if (preTop < 0) W.scrollTo(0, W.scrollY + preTop - 12);
    var oldBox = from.getBoundingClientRect();
    var oldSnapshot = cloneSheet(from);
    hold = true;
    turning = true;
    fill();
    parts.front.hidden = false;
    var run;
    try { run = dark() ? W.Turn.board(oldSnapshot, { rect: oldBox, boardRect: parts.board.getBoundingClientRect(), home: parts.ledge.querySelector('.duster') })
      : W.Turn.page(oldSnapshot, { rect: oldBox, dir: dir, newSource: dir === 'back' ? parts.front : null }); }
    catch (e) { run = Promise.reject(e); }
    function finish() {
      turning = false;
      tidy();
      parts.front.hidden = false;
      var top = parts.sheet.getBoundingClientRect().top;
      if (top < 0) W.scrollTo(0, W.scrollY + top - 12);
      if (queued) flushQueued(); else land();
    }
    run.then(finish, finish);
  }
  function stamp(ctx) { // late files (GitHub) arrived: the receipt and the back say so
    var old = parts.front.querySelector('.receipt');
    if (old) old.replaceWith(C.receipt(ctx.files, ctx.t0, ctx.extra));
    if (!parts.back.hidden) back(ctx);
  }

  C.turn = function (toBack) {
    var want = toBack == null ? parts.back.hidden : !!toBack;
    if (!current || turning || want === !parts.back.hidden) return;
    if (!W.Turn || C.still()) { flip(want); return; }
    var from = want ? parts.front : parts.back, to = want ? parts.back : parts.front;
    var preTop = from.getBoundingClientRect().top;
    if (preTop < 0) W.scrollTo(0, W.scrollY + preTop - 12);
    var oldBox = from.getBoundingClientRect();
    var oldSnapshot = cloneSheet(from);
    if (want) back(current);
    parts.front.hidden = want;
    parts.back.hidden = !want;
    turning = true;
    var run;
    try { run = dark() ? W.Turn.board(oldSnapshot, { rect: oldBox, boardRect: parts.board.getBoundingClientRect(), home: parts.ledge.querySelector('.duster') })
      : W.Turn.page(oldSnapshot, { rect: oldBox, dir: want ? 'forward' : 'back', newSource: want ? null : parts.front }); }
    catch (e) { run = Promise.reject(e); }
    function finish() { turning = false; tidy(); flip(want, false, true); }
    run.then(finish, finish);
  };
  function flip(toBack, quiet, noRebuild) {
    if (toBack && !noRebuild) back(current);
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

  C.shell = { chrome: chrome, show: show, route: route, guessRoute: guessRoute };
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

  // Cover is in the HTML, so it is visible from the first paint. It is a true minimum-delay loader:
  // dismissal starts at max(sheetReadyAt, coverStart + minShow), so a slow load keeps the cover on until the sheet is ready.
  function cover(g, t0) {
    var pre = g.preloader || {}, ui = C.ui, node = document.getElementById('cover'), log = null, done = false, ready;
    var shown = (typeof W.__coverStart === 'number' && isFinite(W.__coverStart)) ? W.__coverStart : 0;
    C.opened = new Promise(function (ok) { ready = ok; });
    if (!pre.enabled) { if (node) node.remove(); ready(); return; }
    function row(f) {
      if (log) log.appendChild(el('li', null, [el('span', { class: 'f', text: f.file }),
        el('span', { class: 'b', text: C.size(f.bytes) }), el('span', { class: 't', text: C.ms(f.ms) })]));
    }
    function later(ms, fn) { setTimeout(fn, C.still() ? 0 : ms); }
    function make() {
      if (!node) {
        shown = performance.now();
        node = el('div', { class: 'cover', id: 'cover', 'aria-hidden': 'true' }, el('div', { class: 'cover-file' }, [
          g.clippy && g.clippy.clip ? el('img', { class: 'cover-clip', src: g.clippy.clip, alt: '' }) : null,
          el('p', { class: 'cover-label' }), el('ol', { class: 'cover-log' })]));
        document.body.appendChild(node);
      }
      var label = node.querySelector('.cover-label'); // the words come from global.json, like everywhere else
      if (label && ui.cover) label.replaceChildren(ui.cover, el('small', { text: ui.coverNote }));
      log = node.querySelector('.cover-log');
      if (log) { log.replaceChildren(); C.log.forEach(row); }
    }
    make();
    C.on('file', row);
    C.on('sheet', function () {
      if (done) return;
      done = true;
      if (!node) { ready(); return; }
      var sheetReadyAt = performance.now();
      var dismissAt = Math.max(sheetReadyAt, shown + (pre.minShow || 0));
      var wait = Math.max(0, dismissAt - sheetReadyAt);
      function exitNow() {
        node.classList.add('unclip');
        later(900, function () {
          node.classList.add('open');
          later(1050, function () { node.remove(); log = null; ready(); });
        });
      }
      if (wait > 0) setTimeout(exitNow, wait); else exitNow();
    });
  }

  // Once a page's JSON is prefetched, also top up the shared media cache with whatever of its images
  // isn't already cached - same regex C.preloadDataImages uses, just reading JSON instead of the DOM,
  // so assets can be warmed before a page is ever opened. Glitch/devlog-entry fonts aren't matched by
  // this (.woff2 isn't in the list), so they stay lazy as intended.
  C.mediaUrlsFromData = function (data) {
    var out = [], seen = {};
    (function walk(v) {
      if (typeof v === 'string') {
        var m = /^(?:\/)?(?:res\/[^\s"'<>]+\.(?:svg|png|jpe?g|webp|gif))$/i.exec(v);
        if (m) { var u = C.url(m[0]); if (!seen[u]) { seen[u] = 1; out.push(u); } }
        return;
      }
      if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { walk(v[k]); });
    })(data);
    return out;
  };

  function schedulePrefetch() {
    if (C.mock) return;
    try {
      var conn = W.navigator.connection;
      if (conn && (conn.saveData || /^(2g|slow-2g)$/.test(conn.effectiveType || ''))) return;
    } catch (e) {}
    var pages = (C.pages || []).filter(function (p) { return p !== '404'; }), i = 0;
    // One page at a time, each on its own idle slice: fetch its JSON (memoized if we already have it),
    // then warm only the images missing from the shared cache. Spreads the whole site's requests out
    // instead of firing them all at once, and cache.match already skips anything already cached, so a
    // warm repeat visitor costs nothing extra.
    function step() {
      if (i >= pages.length) return;
      var p = pages[i++];
      C.prefetch('/data/pages/' + p + '.json', 'json').then(function (r) {
        return C.warmMedia(C.mediaUrlsFromData(r && r.data));
      }).then(next, next);
    }
    function next() {
      if (W.requestIdleCallback) W.requestIdleCallback(step, { timeout: 2500 });
      else setTimeout(step, 400);
    }
    next();
  }

  C.boot = function () {
    var t0 = performance.now(), S = C.shell, M = C.mock;
    if (M && M.theme) C.store.set('clipped.theme', M.theme);
    var guess = S.guessRoute();
    var globalP = C.fetchLogged('/data/global.json', 'json');
    var pageP = C.fetchLogged('/data/pages/' + guess.page + '.json', 'json');
    var pageSettled = pageP.then(function (r) { return { ok: true, r: r }; }, function () { return { ok: false }; });
    return Promise.all([globalP, pageSettled]).then(function (all) {
      var res = all[0], ps = all[1], g = C.global = res.data;
      C.ui = g.ui || {};
      C.files = { global: res };
      W.Tags.configure({ fontBase: C.url('/data/fonts/'), heard: C.ui.heard });
      C.look();
      if (ps.ok && ps.r && ps.r.data) C.preloadDataImages(ps.r.data);
      S.chrome(g);
      if (g.clippy) C.clippy.build(g);
      cover(g, t0);
      W.addEventListener('hashchange', function () { S.show(S.route(), true); });
      var r = S.route();
      var pp = r.page === guess.page ? pageP : C.fetchLogged('/data/pages/' + r.page + '.json', 'json');
      if (r.page !== guess.page) pp.then(function (x) { if (x && x.data) C.preloadDataImages(x.data); }, function () {});
      var prefetched = false;
      C.on('sheet', function () {
        if (prefetched) return;
        prefetched = true;
        schedulePrefetch();
      });
      return S.show(r, false, pp);
    }).catch(function (e) {
      console.error(e);
      var fail = document.getElementById('boot-fail'); // plain words kept in the HTML for when global.json can't load
      if (fail) fail.hidden = false;
      var cv = document.getElementById('cover');
      if (cv) cv.remove();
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
