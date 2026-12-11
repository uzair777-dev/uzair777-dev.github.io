/* devlogs.js: devLOGS as a sheet. logs.xml keeps its format; items are read with the same fields as
   devlogs/parser.js parseItem. In the file an entry is #devlogs/<id>; on /devlogs/ it stays #<id>, so old links work. */
(function (W) {
  'use strict';
  var C = W.Clipped, el = C.el;

  function kid(it, sel) { var n = it.querySelector(':scope > ' + sel); return n ? n.textContent.trim() : ''; }
  function items(doc) {
    return [].map.call(doc.querySelectorAll('feed > channel > item'), function (it) {
      var c = it.querySelector(':scope > content');
      return { id: kid(it, 'id'), title: kid(it, 'title'), type: kid(it, 'type'), heading: kid(it, 'heading'),
        description: kid(it, 'description'), content: c ? c.innerHTML : '', date: +kid(it, 'pubDate > date') || 0 };
    }).filter(function (x) { return x.id && x.title; }).sort(function (a, b) { return b.date - a.date; });
  }
  function indent(l) { return /^[ \t]*/.exec(l)[0].length; }
  function dedent(s) {
    var lines = String(s).replace(/^[ \t]*\n/, '').replace(/\s+$/, '').split('\n');
    var pad = Math.min.apply(Math, lines.filter(function (l) { return l.trim(); }).map(indent));
    return lines.map(function (l) { return l.slice(Math.min(pad, indent(l))); }).join('\n');
  }
  // One <item> exactly as it is in the downloaded file, for the back of an entry and the tag box.
  function cut(raw, id) {
    return dedent((raw.match(/(^[ \t]*)?<item\b[\s\S]*?<\/item>/gm) || []).filter(function (s) {
      var m = /<id>([\s\S]*?)<\/id>/.exec(s);
      return m && m[1].trim() === String(id);
    })[0] || '');
  }
  function words(html) { return String(html).replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length; }
  function stamp(x) {
    var t = new Date(x.date * 1000);
    return x.date ? el('time', { datetime: t.toISOString(), text: t.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) }) : el('span');
  }
  function leave() {
    if (!C.standalone) { location.hash = 'devlogs'; return; }
    history.pushState(null, '', location.pathname + location.search);
    C.shell.show(C.shell.route(), true);
  }

  C.register('devlogs', function renderDevlogsPage(d, ctx) {
    function href(id) { return '#' + (C.standalone ? '' : 'devlogs/') + id; }
    return C.fetchLogged(d.source, 'xml').then(function (res) {
      var list = items(res.data), at = -1;
      ctx.files.push(res);
      ctx.open = res.file;
      list.forEach(function (x, i) { if (x.id === ctx.route.arg) at = i; });
      return at < 0 ? index(d, res, list, href) : entry(d, ctx, res, list, at, href);
    });
  });

  function index(d, res, list, href) {
    var t = d.try || {}, m = /<content>([\s\S]*?)<\/content>/.exec(cut(res.text, t.from)), sample = m ? dedent(m[1]) : '';
    var box = el('textarea', { id: 'try-box', spellcheck: 'false' }), out = el('div', { class: 'try-out' }), queued = 0;
    function draw() { queued = 0; out.innerHTML = W.Tags.render(box.value, { rewriteSrc: C.url }); }
    box.value = sample;
    box.addEventListener('input', function () { if (!queued) queued = requestAnimationFrame(draw); });
    draw();
    return el('div', { class: 'page devlogs' }, [
      el('h1', { html: d.title }), el('p', { class: 'tagline', html: d.tagline }),
      el('ol', { class: 'logs' }, list.map(function (x) {
        return el('li', null, [stamp(x), el('div', null, [el('a', { class: 'title', href: href(x.id), html: x.title }),
          x.description ? el('p', { html: x.description }) : null])]);
      })),
      sample ? el('section', { class: 'try', 'aria-labelledby': 'try-h' }, [
        el('h2', { id: 'try-h', html: t.title }), el('label', { for: 'try-box', html: t.label }), box, out]) : null]);
  }

  function entry(d, ctx, res, list, i, href) {
    var x = list[i], raw = cut(res.text, x.id), sub = x.heading.toLowerCase() !== x.title.toLowerCase() ? x.heading : '';
    ctx.title = W.Tags.plain(x.title);
    ctx.tip = d.entryClippy;
    ctx.tipId = 'entry';
    ctx.tipVars = { description: x.description };
    ctx.actions.short = function () { return { say: d.short, options: [] }; };
    if (raw) { // the back shows this entry's <item>, not all of logs.xml
      var one = { file: C.fmt(d.itemFile, { file: res.file, id: x.id }), kind: 'xml', text: raw,
        bytes: new Blob([raw]).size, ms: res.ms, cached: res.cached };
      ctx.back = ctx.files.map(function (f) { return f === res ? one : f; });
      ctx.open = ctx.back.indexOf(one);
    }
    var copy = el('button', { class: 'btn alt', type: 'button', text: d.copy, onclick: function () {
      var url = location.href;
      try { navigator.clipboard.writeText(url).then(function () { copy.textContent = d.copied; }, function () { W.prompt(d.copy, url); }); }
      catch (e) { W.prompt(d.copy, url); }
    } });
    function near(y, key) { return y ? el('a', { href: href(y.id), html: C.fmt(d[key], { title: y.title }) }) : null; }
    return el('div', { class: 'page devlogs' }, el('article', { class: 'entry' }, [
      el('button', { class: 'back-link', type: 'button', text: d.back, onclick: leave }),
      el('h1', { html: x.title }),
      sub ? el('p', { class: 'sub', html: sub }) : null,
      el('p', { class: 'meta-line' }, [stamp(x), x.type ? el('span', { html: x.type }) : null,
        el('span', { text: C.fmt(d.readTime, { n: Math.max(1, Math.round(words(x.content) / 200)) }) })]),
      el('div', { class: 'entry-body', html: x.content }),
      el('p', { class: 'cta' }, copy),
      list.length > 1 ? el('nav', { class: 'pager', 'aria-label': d.pager }, [near(list[i - 1], 'newer'), near(list[i + 1], 'older')]) : null]));
  }
})(window);
