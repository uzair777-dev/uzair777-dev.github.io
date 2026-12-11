/* Turn: a viewport-sized paper flap, or a duster and chalk on the blackboard. */
(function (W) {
  'use strict';
  var jobs = new WeakMap();

  function still() {
    return !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function visibleBox(node) {
    var r = node.getBoundingClientRect();
    var top = Math.max(0, r.top), bottom = Math.min(W.innerHeight, r.bottom);
    return { rect: r, top: top, height: Math.max(0, bottom - top), offset: top - r.top };
  }
  function space(cls, box) {
    var n = document.createElement('div');
    n.className = cls;
    n.style.left = box.rect.left + 'px';
    n.style.top = box.top + 'px';
    n.style.width = box.rect.width + 'px';
    n.style.height = box.height + 'px';
    return n;
  }
  function overlay(cls) {
    var n = document.createElement('div');
    n.className = 'turn-overlay ' + cls;
    n.setAttribute('aria-hidden', 'true');
    return n;
  }
  function clone(node, box, row) {
    var c = node.cloneNode(true);
    c.hidden = false;
    c.removeAttribute('hidden');
    c.removeAttribute('id');
    c.setAttribute('aria-hidden', 'true');
    c.classList.add('turn-clone');
    [].forEach.call(c.querySelectorAll('[id]'), function (n) { n.removeAttribute('id'); });
    c.style.position = 'absolute';
    c.style.left = '0';
    c.style.top = (-box.offset - (row || 0)) + 'px';
    c.style.width = box.rect.width + 'px';
    c.style.maxWidth = 'none';
    c.style.height = 'auto';
    c.style.margin = '0';
    c.style.visibility = 'visible';
    var cs = W.getComputedStyle(node); // offsets the sheet hands down (the scribble sits against them)
    ['--pt', '--px'].forEach(function (k) { var v = cs.getPropertyValue(k); if (v) c.style.setProperty(k, v.trim()); });
    return c;
  }
  function snapshot(node, box, cls, row) {
    var n = document.createElement('div');
    n.className = 'turn-snapshot ' + cls;
    n.appendChild(clone(node, box, row));
    return n;
  }
  function settle(front, back) {
    front.hidden = true;
    back.hidden = false;
  }
  function register(front, back, p) {
    jobs.set(front, p);
    jobs.set(back, p);
    function release() { jobs.delete(front); jobs.delete(back); }
    p.then(release, release);
    return p;
  }
  function existing(front, back) {
    return jobs.get(front) || jobs.get(back);
  }
  function restoreStyle(node, value) {
    if (value == null) node.removeAttribute('style');
    else node.setAttribute('style', value);
  }
  function allFinished(list) {
    return Promise.all(list.map(function (a) { return a.finished.catch(function () {}); }));
  }

  // Keep the part of the rectangle on one side of the fold line (keep +1: past M along d, -1: before it).
  function half(pts, M, d, keep) {
    var out = [];
    function side(q) { return keep * ((q[0] - M[0]) * d[0] + (q[1] - M[1]) * d[1]); }
    for (var i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length], sa = side(a), sb = side(b);
      if (sa >= 0) out.push(a);
      if ((sa >= 0) !== (sb >= 0)) { var t = sa / (sa - sb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    if (!out.length) out = [M];
    while (out.length < 6) out.push(out[out.length - 1]);
    return 'polygon(' + out.map(function (q) { return q[0].toFixed(1) + 'px ' + q[1].toFixed(1) + 'px'; }).join(',') + ')';
  }

  // The dog-eared top-right corner is picked up and pulled toward the bottom-left; the fold sweeps across and the
  // next sheet shows underneath. dir 'back' plays it the other way: a sheet is laid back down over this one.
  function page(front, back, opts) {
    var prior = existing(front, back);
    if (prior) return prior;
    if (!front || !back || still() || !W.Element.prototype.animate) {
      if (front && back) settle(front, back);
      return Promise.resolve();
    }
    var box = visibleBox(front);
    if (!box.height || !box.rect.width || box.rect.bottom < 0 || box.rect.top > W.innerHeight) {
      settle(front, back);
      return Promise.resolve();
    }
    var reverse = opts && opts.dir === 'back';
    var oldStyle = front.getAttribute('style');
    var over = overlay('turn-page');
    var stage = space('turn-page-space', box);
    var cs = W.getComputedStyle(front);
    stage.style.color = cs.color;
    stage.style.font = cs.font;
    stage.style.textShadow = cs.textShadow;
    var top = reverse ? back : front, below = reverse ? front : back;
    var under = snapshot(below, box, 'turn-page-under', 0);
    var rest = snapshot(top, box, 'turn-peel-rest', 0);
    var lift = document.createElement('div');
    lift.className = 'turn-peel-lift';
    var flap = snapshot(top, box, 'turn-peel-flap', 0);
    lift.appendChild(flap);
    stage.appendChild(under);
    stage.appendChild(rest);
    stage.appendChild(lift);
    over.appendChild(stage);
    document.body.appendChild(over);
    front.style.visibility = 'hidden';

    var w = box.rect.width, h = box.height, len = Math.sqrt(w * w + h * h);
    var d = [-w / len, h / len], rect = [[0, 0], [w, 0], [w, h], [0, h]];
    var phi = Math.atan2(d[1], d[0]) * 180 / Math.PI + 90, n = 48, restK = [], flapK = [];
    for (var i = 0; i <= n; i++) {
      var t = i / n, m = (reverse ? 1 - t : t) * (len + 60) + 0.5;
      var M = [w + d[0] * m, d[1] * m];
      restK.push({ offset: t, clipPath: half(rect, M, d, 1) });
      flapK.push({ offset: t, clipPath: half(rect, M, d, -1), transform: 'translate(' + M[0].toFixed(1) + 'px,' + M[1].toFixed(1) +
        'px) rotate(' + phi.toFixed(2) + 'deg) scaleY(-1) rotate(' + (-phi).toFixed(2) + 'deg) translate(' + (-M[0]).toFixed(1) + 'px,' + (-M[1]).toFixed(1) + 'px)' });
    }
    var timing = { duration: 1250, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'both' };
    var animations = [rest.animate(restK, timing), flap.animate(flapK, timing)];

    var p = allFinished(animations).then(function () {
      settle(front, back);
      restoreStyle(front, oldStyle);
      over.remove();
    }, function () {
      settle(front, back);
      restoreStyle(front, oldStyle);
      over.remove();
    });
    return register(front, back, p);
  }

  function masks(kind, rtl) {
    var side = rtl ? 'left' : 'right';
    var color = kind === 'old' ? ['transparent', '#000'] : ['#000', 'transparent'];
    function at(a, b, c, d) {
      return 'linear-gradient(to ' + side + ',' + color[0] + ' 0%,' + color[0] + ' ' + a + '%,' +
        color[1] + ' ' + b + '%,' + color[1] + ' 100%)';
    }
    return kind === 'old' ? [at(0, 0), at(43, 57), at(100, 100)] : [at(0, 0), at(43, 57), at(100, 100)];
  }
  function homeBox(home) {
    var r = home && home.nodeType === 1 ? home.getBoundingClientRect() : home;
    if (r && isFinite(r.left) && isFinite(r.top)) return r;
    return { left: W.innerWidth + 50, top: W.innerHeight + 30, width: 118, height: 46 };
  }
  function prop(kind, home) {
    var img = document.createElement('img');
    img.className = 'turn-board-prop turn-board-' + kind;
    img.alt = '';
    img.src = '/res/svg/board/' + (kind === 'duster' ? 'duster.svg' : 'chalk-white.svg');
    var width = kind === 'duster' ? (home.width > 10 ? home.width : 118) : 76;
    img.style.width = width + 'px';
    return { node: img, width: width, height: width * (kind === 'duster' ? 46 / 112 : 10 / 60) };
  }
  function propFrames(p, home, rows, rowH, box, chalk) {
    var enter = 120, scrub = 880, phase = 1120, rowDuration = scrub / rows.length;
    var scrubTime = rowDuration * .82;
    var hx = home.left + (home.width || p.width) / 2;
    var hy = home.top + (home.height || p.height) / 2;
    function at(x, y, time, angle) {
      return { offset: time / phase, transform: 'translate3d(' + (x - p.width * (chalk ? .84 : .5)) + 'px,' +
        (y - p.height / 2) + 'px,0) rotate(' + angle + 'deg)', easing: 'linear' };
    }
    var frames = [at(hx, hy, 0, -4)];
    rows.forEach(function (row, i) {
      var start = enter + i * rowDuration, rtl = i % 2 === 1;
      var left = box.rect.left + 22, right = box.rect.right - 22;
      var x0 = rtl ? right : left, x1 = rtl ? left : right;
      var y = box.top + row + rowH / 2;
      frames.push(at(x0, y, start, chalk ? (rtl ? 168 : -12) : (rtl ? 3 : -3)));
      frames.push(at((x0 + x1) / 2 + (chalk ? (rtl ? -2 : 2) : 0), y + (i % 3 - 1) * 2,
        start + scrubTime / 2, chalk ? (rtl ? 173 : -17) : (rtl ? -2 : 2)));
      frames.push(at(x1, y, start + scrubTime, chalk ? (rtl ? 166 : -10) : (rtl ? 2 : -2)));
    });
    frames.push(at(hx, hy, phase, -4));
    return frames;
  }

  function board(front, back, opts) {
    var prior = existing(front, back);
    if (prior) return prior;
    if (!front || !back || still() || !W.Element.prototype.animate) {
      if (front && back) settle(front, back);
      return Promise.resolve();
    }
    var box = visibleBox(front);
    if (!box.height || !box.rect.width || box.rect.bottom < 0 || box.rect.top > W.innerHeight) {
      settle(front, back);
      return Promise.resolve();
    }
    var oldStyle = front.getAttribute('style');
    var over = overlay('turn-board');
    var stage = space('turn-board-space', box);
    var cs = W.getComputedStyle(front);
    stage.style.color = cs.color;
    stage.style.font = cs.font;
    stage.style.textShadow = cs.textShadow;
    var count = Math.max(4, Math.min(8, Math.round(box.height / 95)));
    var rowH = box.height / count, rows = [], animations = [];
    var scrub = 880, enter = 120, rowDuration = scrub / count, scrubTime = rowDuration * .82;
    for (var i = 0; i < count; i++) {
      var top = i * rowH, rtl = i % 2 === 1;
      var row = document.createElement('div');
      row.className = 'turn-board-row';
      row.style.top = top + 'px';
      row.style.height = (rowH + .6) + 'px';
      var oldLayer = snapshot(front, box, 'turn-board-layer turn-board-old', top);
      var dust = document.createElement('div');
      dust.className = 'turn-board-smear';
      var newLayer = snapshot(back, box, 'turn-board-layer turn-board-new', top);
      row.appendChild(oldLayer);
      row.appendChild(dust);
      row.appendChild(newLayer);
      stage.appendChild(row);
      rows.push(top);
      [oldLayer, newLayer].forEach(function (layer, which) {
        var frames = masks(which ? 'new' : 'old', rtl).map(function (mask) {
          return { maskImage: mask, webkitMaskImage: mask };
        });
        animations.push(layer.animate(frames, { duration: scrubTime, delay: (which ? 1120 : 0) + enter + i * rowDuration,
          easing: 'linear', fill: 'both' }));
      });
      animations.push(dust.animate([
        { opacity: 0, transform: 'translate3d(' + (rtl ? 90 : -20) + '%,0,0) rotate(' + (rtl ? 2 : -2) + 'deg)' },
        { opacity: .2, offset: .25 },
        { opacity: .07, offset: .62 },
        { opacity: 0, transform: 'translate3d(' + (rtl ? -20 : 90) + '%,0,0) rotate(' + (rtl ? -2 : 2) + 'deg)' }
      ], { duration: 720, delay: enter + i * rowDuration + scrubTime * .55, easing: 'ease-out', fill: 'both' }));
    }
    over.appendChild(stage);
    var home = homeBox(opts && opts.home);
    var duster = prop('duster', home), chalk = prop('chalk', home);
    over.appendChild(duster.node);
    over.appendChild(chalk.node);
    document.body.appendChild(over);
    front.style.visibility = 'hidden';
    animations.push(duster.node.animate(propFrames(duster, home, rows, rowH, box, false),
      { duration: 1120, easing: 'linear', fill: 'both' }));
    animations.push(chalk.node.animate(propFrames(chalk, home, rows, rowH, box, true),
      { duration: 1120, delay: 1120, easing: 'linear', fill: 'both' }));

    var p = allFinished(animations).then(function () {
      settle(front, back);
      restoreStyle(front, oldStyle);
      over.remove();
    }, function () {
      settle(front, back);
      restoreStyle(front, oldStyle);
      over.remove();
    });
    return register(front, back, p);
  }

  W.Turn = { page: page, board: board };
})(window);
