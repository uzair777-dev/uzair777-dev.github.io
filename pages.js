/* pages.js part 1 of 2: the cover sheet. A renderer takes (data, ctx) and returns a node; names match app.js. */
(function (W) {
  'use strict';
  var C = W.Clipped, el = C.el;
  var API = 'https://api.github.com/repos/', OG = 'https://opengraph.githubassets.com/1/', KEEP = 30 * 60 * 1000;

  function ref(url) {
    var m = /github\.com\/([\w.-]+)\/([\w.-]+)/.exec(url) || ['', '?', '?'];
    return { owner: m[1], name: m[2], full: m[1] + '/' + m[2], url: url };
  }

  // One API call per repo, kept for 30 minutes in this tab. The preview reads a dated snapshot instead.
  function github(refs, ctx) {
    var ui = C.ui.github || {}, key = refs.map(function (r) { return r.full; }).join(' '), hit = null;
    if (C.mock) return C.fetchLogged(C.mock.snapshot, 'json').then(function (r) {
      ctx.files.push(r);
      var when = new Date(r.data.fetched_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
      return { repos: r.data.repos, note: C.fmt(ui.snapshot, { date: when }) };
    });
    try { hit = JSON.parse(C.session.get('clipped.github')); } catch (e) {}
    if (hit && hit.key === key && Date.now() - hit.t < KEEP) return Promise.resolve({ repos: hit.repos, note: ui.cached });
    return Promise.all(refs.map(function (r) {
      return C.fetchLogged(API + r.full, 'json').then(function (x) { ctx.files.push(x); return x.data; });
    })).then(function (repos) {
      C.session.set('clipped.github', JSON.stringify({ key: key, t: Date.now(), repos: repos }));
      return { repos: repos, note: C.fmt(ui.live, { calls: refs.length }) };
    });
  }

  C.register('home', function renderHomePage(d, ctx) {
    var h = d.hero || {}, g = d.github || {}, refs = (g.repos || []).map(ref), me = String(g.user || '').toLowerCase();
    var clip = C.global.clippy && C.global.clippy.clip;
    function row(r, x) { // until GitHub answers, a repo is just its name from home.json
      x = x || {};
      var meta = [];
      if (r.owner.toLowerCase() !== me) meta.push(C.fmt(g.by, { owner: r.owner }));
      if (x.language) meta.push(x.language);
      if (x.fork && x.parent) meta.push(C.fmt(g.fork, { parent: x.parent.full_name }));
      if (x.stargazers_count) meta.push(x.stargazers_count === 1 ? g.star : C.fmt(g.stars, { n: x.stargazers_count }));
      return el('li', null, [
        el('img', { class: 'og', src: C.mock ? 'snapshot/og/' + r.name + '.jpg' : OG + r.full, alt: '', loading: 'lazy', width: 176, height: 88,
          onerror: function () { this.parentNode.classList.add('no-og'); this.remove(); } }), // GitHub's card service can say no (429): the repo stays, the picture goes
        el('div', null, [
          el('a', { class: 'name', href: r.url, target: '_blank', rel: 'noopener', text: x.name || r.name }),
          meta.length ? el('p', { class: 'meta', text: meta.join(', ') }) : null,
          x.description ? el('p', { class: 'desc', text: x.description }) : null])]);
    }
    var list = el('ul', { class: 'repo-list' }, refs.map(function (r) { return row(r); }));
    if (refs.length) ctx.wait(github(refs, ctx).then(function (res) {
      var by = {};
      res.repos.forEach(function (x) { by[String(x.full_name).toLowerCase()] = x; });
      list.replaceChildren.apply(list, refs.map(function (r) { return row(r, by[r.full.toLowerCase()]); }));
      ctx.extra = res.note;
    }, function () { ctx.extra = (C.ui.github || {}).saved; }));
    return el('div', { class: 'page home' }, [
      el('div', { class: 'hero' }, [
        el('div', { class: 'hero-text' }, [
          el('h1', { html: h.name }), el('p', { class: 'title', html: h.title }), el('p', { class: 'desc', html: h.description }),
          el('p', { class: 'cta' }, [].concat(h.cta || []).map(function (c, i) { return C.link(c, i ? 'btn alt' : 'btn'); }))]),
        h.image ? el('figure', { class: 'photo' }, [
          clip ? el('img', { class: 'clip', src: clip, alt: '' }) : null,
          el('img', { class: 'pic', src: h.image, alt: h.imageAlt || '', width: 290, height: 290 }),
          h.imageCaption ? el('figcaption', { html: h.imageCaption }) : null]) : null]),
      refs.length ? el('section', { class: 'repos', id: 'repos', 'aria-labelledby': 'repos-h' }, [
        el('h2', { id: 'repos-h', html: g.title }), list]) : null]);
  });
})(window);
/* pages.js part 2 of 2: about, experience, contact, resources, 404, and a fallback for any other type. */
(function (W) {
  'use strict';
  var C = W.Clipped, el = C.el;
  function paras(list) { return [].concat(list || []).map(function (p) { return el('p', { html: p }); }); }
  function part(cls, id, title, body) {
    return el('section', { class: cls, 'aria-labelledby': id }, [el('h2', { id: id, html: title }), body]);
  }
  function away(url) { return /^https?:/i.test(url); }

  C.register('about', function renderAboutPage(d) {
    var hd = d.headings || {}, order = [], by = {};
    (d.skills || []).forEach(function (s) { // grouped under his own level words, in the order they first appear
      if (!by[s.level]) { by[s.level] = []; order.push(s.level); }
      by[s.level].push(s);
    });
    return el('div', { class: 'page about' }, [
      el('h1', { html: d.title }),
      el('div', { class: 'prose' }, paras(d.content)),
      d.featured && d.featured.length ? part('bring', 'bring-h', hd.featured, el('dl', { class: 'bring-list' }, d.featured.map(function (f) {
        return el('div', null, [el('dt', null, [C.icon(f.icon), el('span', { html: f.title })]), el('dd', { html: f.description })]);
      }))) : null,
      order.length ? part('skills', 'skills-h', hd.skills, el('div', { class: 'levels' }, order.map(function (lv) {
        return el('div', { class: 'level' }, [el('h3', { html: lv }), el('ul', null, by[lv].map(function (s) {
          return el('li', null, [C.icon(s.icon), el('span', { html: s.name }),
            s.proof ? C.link(s.proof, 'proof', C.fmt(d.proofText, { label: s.proof.label })) : null]);
        }))]);
      }))) : null]);
  });

  C.register('experience', function renderExperiencePage(d) {
    var cv = d.resume || {}, hd = d.headings || {}, meta = el('span', { class: 'meta' });
    var down = cv.link ? C.link({ href: cv.link }, 'btn alt', cv.downloadText) : null;
    if (down) down.setAttribute('download', '');
    if (cv.link && cv.sizeText) fetch(C.url(cv.link), { method: 'HEAD' }).then(function (r) {
      var n = +r.headers.get('content-length'); // stays blank when the server doesn't say
      if (r.ok && n > 0) meta.textContent = C.fmt(cv.sizeText, { size: C.size(n) });
    }).catch(function () {});
    function ledger(key, list) {
      return list && list.length ? part('ledger', key + '-h', hd[key], el('ol', { class: 'ledger-list' }, list.map(function (x) {
        return el('li', null, [
          el('div', { class: 'when' }, [el('p', { class: 'dur', html: x.duration }), x.location ? el('p', { class: 'loc', html: x.location }) : null]),
          el('div', { class: 'what' }, [el('h3', { html: x.title }), el('p', { class: 'org', html: x.company || x.institution }),
            x.description && x.description.length ? el('ul', null, x.description.map(function (t) { return el('li', { html: t }); })) : null,
            x.technologies && x.technologies.length ? el('p', { class: 'tech', html: x.technologies.join(', ') }) : null])]);
      }))) : null;
    }
    return el('div', { class: 'page experience' }, [
      el('h1', { html: d.title }),
      cv.link ? el('div', { class: 'cv' }, [el('p', { html: cv.outsideText }),
        el('div', { class: 'cv-actions' }, [C.link({ href: cv.link }, 'btn', cv.insideText), down, meta])]) : null,
      ledger('work', d.work), ledger('academic', d.academic)]);
  });

  C.register('contact', function renderContactPage(d) {
    var f = d.form || {}, to = f.to || {}, er = f.errors || {}, mail = f.mail || {};
    var err = el('p', { class: 'err', role: 'alert' });
    var rows = (f.fields || []).map(function (x) {
      var id = 'm-' + x.name, box = el(x.type === 'textarea' ? 'textarea' : 'input', { id: id, name: x.name,
        type: x.type === 'textarea' ? null : x.type, required: !!x.required, autocomplete: { name: 'name', email: 'email' }[x.name] || 'off' });
      return { x: x, box: box, node: el('div', { class: 'row' }, [el('label', { for: id, html: x.label }), box]) };
    });
    function send(e) {
      e.preventDefault();
      var val = {}, bad = null;
      rows.forEach(function (r) {
        var v = r.box.value.trim();
        val[r.x.name] = v;
        r.box.removeAttribute('aria-invalid');
        if (bad) return;
        if (r.x.required && !v) bad = { r: r, msg: er.required };
        else if (r.x.type === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) bad = { r: r, msg: er.email };
      });
      err.classList.toggle('ok', !bad);
      if (bad) {
        err.textContent = C.fmt(bad.msg, { label: bad.r.x.label });
        bad.r.box.setAttribute('aria-invalid', 'true');
        bad.r.box.focus();
        return;
      }
      location.href = 'mailto:' + to.email + '?subject=' + encodeURIComponent(C.fmt(mail.subject, val)) +
        '&body=' + encodeURIComponent(C.fmt(mail.body, val));
      err.textContent = C.fmt(er.sent, { email: to.email });
    }
    return el('div', { class: 'page contact' }, [
      el('h1', { html: d.title }), el('p', { class: 'lede', html: d.description }),
      el('form', { class: 'memo', novalidate: true, onsubmit: send }, [
        el('div', { class: 'row' }, [el('b', { html: to.label }), el('span', null, [to.value + ' ', el('a', { href: 'mailto:' + to.email, text: to.email })])]),
        rows.map(function (r) { return r.node; }), err, el('button', { class: 'btn', type: 'submit', html: f.submit })]),
      d.social && d.social.length ? el('ul', { class: 'social' }, d.social.map(function (s) {
        return el('li', null, el('a', { href: s.url, target: away(s.url) ? '_blank' : null, rel: away(s.url) ? 'noopener' : null }, [C.icon(s.icon), s.name]));
      })) : null]);
  });

  C.register('resources', function renderResourcesPage(d) {
    var pk = d.peek || {};
    function folder(f) {
      var id = 'sem-' + f.sem, fid = (/\/folders\/([\w-]+)/.exec(f.link || '') || [])[1], frame = null;
      // each control is named "Semester IV, Open in Google Drive", not five identical links
      var acts = el('span', { class: 'acts' }, el('a', { id: id + '-a', href: f.link, target: '_blank', rel: 'noopener',
        'aria-labelledby': id + ' ' + id + '-a' }, [d.linkText, el('span', { class: 'sr-only', text: ' ' + d.newTab })]));
      var li = el('li', null, [el('span', { class: 'sem', id: id, html: f.text }), acts]);
      if (fid && pk.embed) {
        var btn = el('button', { class: 'peek', id: id + '-p', type: 'button', 'aria-expanded': 'false',
          'aria-labelledby': id + ' ' + id + '-p', html: pk.open });
        btn.addEventListener('click', function () { // Drive's own folder view, loaded only when asked for
          var open = btn.getAttribute('aria-expanded') !== 'true';
          if (open && !frame) {
            // Drive sizes its list once, from the frame it loads in: so the frame gets its final size first, and reloads
            // when its width changes a lot (window resized, phone rotated).
            var url = C.fmt(pk.embed, { id: fid }), wide = 0, again = 0;
            li.appendChild(frame = el('iframe', { class: 'drive', title: C.fmt(pk.title, { name: W.Tags.plain(f.text) }) }));
            requestAnimationFrame(function () { wide = frame.clientWidth; frame.src = url; });
            if (W.ResizeObserver) new ResizeObserver(function () {
              if (!wide || frame.hidden || Math.abs(frame.clientWidth - wide) < 40) return;
              clearTimeout(again);
              again = setTimeout(function () { wide = frame.clientWidth; frame.src = url; }, 300);
            }).observe(frame);
          }
          frame.hidden = !open;
          btn.setAttribute('aria-expanded', String(open));
          btn.innerHTML = W.Tags.render(open ? pk.close : pk.open);
        });
        acts.appendChild(btn);
      }
      return li;
    }
    return el('div', { class: 'page resources' }, [
      el('h1', { html: d.title }), d.note1 ? el('p', { class: 'lede', html: d.note1 }) : null,
      el('ul', { class: 'folders' }, (d.folders || []).map(folder)),
      d.note2 ? el('p', { class: 'fine', html: d.note2 }) : null]);
  });

  C.register('404', function render404Page(d, ctx) {
    var path = ctx.route.arg || '';
    return el('div', { class: 'page notfound' }, [
      el('h1', { html: d.heading }),
      path ? el('p', { class: 'asked', html: C.fmt(d.asked, { path: W.Tags.escape(path) }) }) : null,
      paras(d.lines),
      el('p', { class: 'cta' }, (d.links || []).map(function (l, i) { return C.link(l, i ? 'btn alt' : 'btn'); }))]);
  });

  C.register('generic', function renderGenericPage(d) {
    return el('div', { class: 'page generic' }, [el('h1', { html: d.title }), el('div', { class: 'prose' }, paras(d.content))]);
  });
})(window);
