/* tags.js: Uzair's content tags, shared by the site, devLOGS, the editor and the 404.
   <censor>text</censor>, <PCensor>words</PCensor>, <glitch intensity="2-10">text</glitch>.
   Plain script, no build step. Exposes window.Tags. */
(function (root) {
  'use strict';

  var FONT_FILES = ['font-0.ttf', 'font-1.ttf', 'font-2.otf', 'font-3.otf', 'font-4.ttf', 'font-5.ttf', 'font-6.otf'];
  var FONT_NAMES = FONT_FILES.map(function (_f, i) { return 'glitch-font-' + i; });
  var FONT_CACHE = 'devlogs-glitch-fonts-v1';
  var POOL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+';
  var KEEP = /^(A|B|I|EM|STRONG|U|S|P|BR|HR|UL|OL|LI|BLOCKQUOTE|CODE|PRE|IMG|SPAN|SUB|SUP|SMALL|MARK|H3|H4)$/;
  var DROP = /^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|NOSCRIPT|LINK|META|FORM|INPUT|BUTTON|TEXTAREA|SELECT)$/;
  var ATTRS = /^(href|src|alt|title|target|rel|width|height|loading|class|style|aria-hidden|aria-label)$/;
  var cfg = { fontBase: '/data/fonts/', heard: { censor: 'redacted', pcensor: 'bleep' } };
  var fontsAsked = false;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
  function textOf(html) { return String(html).replace(/<[^>]*>/g, ''); }

  // Sighted readers see the aria-hidden part; screen readers hear the sr-only part.
  function wrap(cls, shown, heard) {
    return '<span class="' + cls + '"><span aria-hidden="true">' + shown + '</span>' +
      (heard ? '<span class="sr-only">' + esc(heard) + '</span>' : '') + '</span>';
  }

  function censor(text) {
    var n = textOf(text).replace(/\s+/g, ' ').length;
    return wrap('censor-text', new Array(n + 1).join('\u2588'), cfg.heard.censor);
  }

  // Same rule as before: keep the first and second-to-last letters, star the rest.
  function maskWord(w) {
    if (w.length <= 2) return w;
    if (w.length === 3) return w[0] + '*' + w[2];
    var keep = w.length - 2;
    return w.split('').map(function (ch, i) { return i === 0 || i === keep ? ch : '*'; }).join('');
  }
  function pcensor(text) {
    var shown = textOf(text).split(/(\s+)/).map(function (t) { return /^\s+$/.test(t) ? t : maskWord(t); }).join('');
    return wrap('pcensor-text', esc(shown), cfg.heard.pcensor);
  }

  function glitch(text, level) {
    var n = Math.min(Math.max(parseInt(level, 10) || 5, 2), 10);
    var speed = Math.max(0.85, 1.45 - n * 0.055).toFixed(2); // 0.85s floor is for photosensitivity
    var heard = textOf(text).trim();
    var src = heard || 'xxxxxxx'.slice(0, 3 + Math.floor(Math.random() * 5));
    var shown = src.split('').map(function (ch) {
      if (/\s/.test(ch)) return ' ';
      return '<span class="glitch-char" style="font-family:' + pick(FONT_NAMES) + ',monospace;--glitch-speed:' + speed + 's">' + esc(pick(POOL)) + '</span>';
    }).join('');
    loadFonts();
    return wrap('glitch-container', shown, heard);
  }

  function loadFonts() {
    if (fontsAsked || typeof FontFace === 'undefined' || !document.fonts) return;
    fontsAsked = true;
    FONT_FILES.forEach(function (file, i) {
      var url = cfg.fontBase + file;
      var warm = Promise.resolve();
      try { // a sandboxed page has no Cache Storage: the fonts still load, just uncached
        warm = root.caches.open(FONT_CACHE).then(function (c) {
          return c.match(url).then(function (hit) { return hit || c.add(url); });
        }).catch(function () {});
      } catch (e) {}
      warm.then(function () { return new FontFace(FONT_NAMES[i], 'url("' + url + '")', { display: 'swap' }).load(); })
        .then(function (face) { document.fonts.add(face); })
        .catch(function () {});
    });
  }

  function clean(html, rewriteSrc) {
    var t = document.createElement('template');
    t.innerHTML = html;
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (n) {
        if (n.nodeType === 8) { node.removeChild(n); return; }
        if (n.nodeType !== 1) return;
        var tag = n.tagName.toUpperCase();
        if (DROP.test(tag)) { node.removeChild(n); return; }
        walk(n);
        if (!KEEP.test(tag)) { // unknown tag: keep its contents, drop the tag
          while (n.firstChild) node.insertBefore(n.firstChild, n);
          node.removeChild(n);
          return;
        }
        Array.prototype.slice.call(n.attributes).forEach(function (a) {
          var k = a.name.toLowerCase();
          if (!ATTRS.test(k) || ((k === 'href' || k === 'src') && /^\s*(javascript|vbscript|data):/i.test(a.value))) n.removeAttribute(a.name);
        });
        if (tag === 'A' && n.getAttribute('target') === '_blank') n.setAttribute('rel', 'noopener');
        if (tag === 'IMG') {
          if (!n.hasAttribute('loading')) n.setAttribute('loading', 'lazy');
          if (rewriteSrc && n.getAttribute('src')) n.setAttribute('src', rewriteSrc(n.getAttribute('src')));
        }
      });
    })(t.content);
    return t.innerHTML;
  }

  function render(html, opts) {
    var s = String(html == null ? '' : html)
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<(img|input|source|embed|area|col|track)\s+([^>]*?)\/>/gi, '<$1 $2>')
      .replace(/<(br|hr|wbr)\s*\/>/gi, '<$1>')
      .replace(/<censor>([\s\S]*?)<\/censor>/gi, function (_m, t) { return censor(t); })
      .replace(/<PCensor>([\s\S]*?)<\/PCensor>/gi, function (_m, t) { return pcensor(t); })
      .replace(/<glitch(?:\s+intensity="(\d+)")?\s*>([\s\S]*?)<\/glitch>/gi, function (_m, n, t) { return glitch(t, n); })
      .replace(/<glitch(?:\s+intensity="(\d+)")?\s*\/>/gi, function (_m, n) { return glitch('', n); });
    return clean(s, opts && opts.rewriteSrc);
  }

  // What a screen reader hears, for live announcements.
  function plain(html) {
    var t = document.createElement('template');
    t.innerHTML = render(html);
    Array.prototype.forEach.call(t.content.querySelectorAll('[aria-hidden="true"]'), function (n) { n.parentNode.removeChild(n); });
    return t.content.textContent.replace(/\s+/g, ' ').trim();
  }

  function configure(o) {
    o = o || {};
    if (o.fontBase) cfg.fontBase = o.fontBase;
    if (o.heard) {
      cfg.heard.censor = o.heard.censor || cfg.heard.censor;
      cfg.heard.pcensor = o.heard.pcensor || cfg.heard.pcensor;
    }
  }

  root.Tags = { render: render, plain: plain, configure: configure, loadFonts: loadFonts, escape: esc, fonts: FONT_NAMES, pool: POOL };
})(window);
