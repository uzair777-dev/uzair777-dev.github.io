/* Turn: a viewport-sized paper flap, or a duster and chalk on the blackboard.
   The new sheet is already in place; these overlays animate the old sheet clone away over it. */
(function (W) {
  'use strict';

  function still() {
    return !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function rectBox(r) {
    var top = Math.max(0, r.top), bottom = Math.min(W.innerHeight, r.bottom);
    return { rect: r, top: top, height: Math.max(0, bottom - top), offset: top - r.top };
  }
  function visibleBox(node) {
    return rectBox(node.getBoundingClientRect());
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
  function prepClone(c, box, row) {
    [].forEach.call(c.querySelectorAll('[id]'), function (n) { n.removeAttribute('id'); });
    c.removeAttribute('id');
    c.removeAttribute('hidden');
    c.hidden = false;
    c.setAttribute('aria-hidden', 'true');
    c.inert = true;
    c.classList.add('turn-clone');
    c.style.position = 'absolute';
    c.style.left = '0';
    c.style.top = (-box.offset - (row || 0)) + 'px';
    c.style.width = box.rect.width + 'px';
    c.style.maxWidth = 'none';
    c.style.height = 'auto';
    c.style.margin = '0';
    c.style.visibility = 'visible';
    var sheet = document.getElementById('sheet') || document.body;
    var cs = W.getComputedStyle(sheet); // offsets the sheet hands down (the scribble sits against them)
    ['--pt', '--px'].forEach(function (k) { var v = cs.getPropertyValue(k); if (v) c.style.setProperty(k, v.trim()); });
    return c;
  }
  function snapshotFromClone(clone, box, cls, row) {
    prepClone(clone, box, row);
    var n = document.createElement('div');
    n.className = 'turn-snapshot ' + cls;
    n.appendChild(clone);
    return n;
  }
  function allFinished(list) {
    return Promise.all(list.map(function (a) { return a.finished.catch(function () {}); }));
  }
  function sheetStyle(stage) {
    var cs = W.getComputedStyle(document.getElementById('sheet') || document.body);
    stage.style.color = cs.color;
    stage.style.font = cs.font;
    stage.style.textShadow = cs.textShadow;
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

  // The old sheet peels from its top-right corner. For a backward move the roles swap: the old sheet
  // lies underneath while the new sheet unfolds on top, so Home lands over About.
  function page(source, opts) {
    if (!source || still() || !W.Element.prototype.animate) return Promise.resolve();
    var box = (opts && opts.rect) ? rectBox(opts.rect) : visibleBox(document.getElementById('sheet'));
    if (!box.height || !box.rect.width || box.rect.bottom < 0 || box.rect.top > W.innerHeight) return Promise.resolve();
    var reverse = opts && opts.dir === 'back' && opts.newSource;
    var over = overlay('turn-page');
    var stage = space('turn-page-space', box);
    sheetStyle(stage);
    var rest, flap;
    if (reverse) {
      var under = snapshotFromClone(source, box, 'turn-peel-under', 0);
      var newRest = opts.newSource.cloneNode(true);
      var newFlap = opts.newSource.cloneNode(true);
      rest = snapshotFromClone(newRest, box, 'turn-peel-rest', 0);
      // turn-peel-flap-fresh: this flap carries the new page, not the old page's blank back, so it
      // must not get the faint grayscale ghost treatment meant for a peeled-away sheet.
      flap = snapshotFromClone(newFlap, box, 'turn-peel-flap turn-peel-flap-fresh', 0);
      stage.appendChild(under);
    } else {
      var flapClone = source.cloneNode(true);
      rest = snapshotFromClone(source, box, 'turn-peel-rest', 0);
      flap = snapshotFromClone(flapClone, box, 'turn-peel-flap', 0);
    }
    var lift = document.createElement('div');
    lift.className = 'turn-peel-lift';
    lift.appendChild(flap);
    stage.appendChild(rest);
    stage.appendChild(lift);
    over.appendChild(stage);
    document.body.appendChild(over);

    var w = box.rect.width, h = box.height, len = Math.sqrt(w * w + h * h);
    var d = [-w / len, h / len], rect = [[0, 0], [w, 0], [w, h], [0, h]];
    var phi = Math.atan2(d[1], d[0]) * 180 / Math.PI + 90, n = 24, restK = [], flapK = [];
    for (var i = 0; i <= n; i++) {
      var t = i / n, m = (reverse ? 1 - t : t) * (len + 60) + 0.5;
      var M = [w + d[0] * m, d[1] * m];
      restK.push({ offset: t, clipPath: half(rect, M, d, 1) });
      flapK.push({ offset: t, clipPath: half(rect, M, d, -1), transform: 'translate(' + M[0].toFixed(1) + 'px,' + M[1].toFixed(1) +
        'px) rotate(' + phi.toFixed(2) + 'deg) scaleY(-1) rotate(' + (-phi).toFixed(2) + 'deg) translate(' + (-M[0]).toFixed(1) + 'px,' + (-M[1]).toFixed(1) + 'px)' });
    }
    // Forward: old page lifts slowly then peels fast. Backward: new page should visibly start landing
    // right away, not stay hidden behind the old page for most of the turn.
    var timing = { duration: 1550, easing: reverse ? 'cubic-bezier(.15,.9,.3,1)' : 'cubic-bezier(.45,.05,.3,1)', fill: 'both' };
    var animations = [rest.animate(restK, timing), flap.animate(flapK, timing)];
    return allFinished(animations).then(function () { over.remove(); }, function () { over.remove(); });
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
    var enter = 120, scrub = 880, phase = 1120;
    var scrubTime = (scrub / rows.length) * .82;
    var hx = home.left + (home.width || p.width) / 2;
    var hy = home.top + (home.height || p.height) / 2;
    function at(x, y, time, angle) {
      return { offset: time / phase, transform: 'translate3d(' + (x - p.width * (chalk ? .84 : .5)) + 'px,' +
        (y - p.height / 2) + 'px,0) rotate(' + angle + 'deg)', easing: 'linear' };
    }
    var frames = [at(hx, hy, 0, -4)];
    rows.forEach(function (row, i) {
      var start = enter + i * (scrub / rows.length), rtl = i % 2 === 1;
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

  // Dark room: one old-sheet clone is wiped off the board while duster + chalk trace the rows.
  // The new sheet is already live underneath, but a blank board layer hides it until chalk's pass:
  // duster wipes the old sheet away to bare board first, then chalk's own wipe reveals the new sheet.
  function board(source, opts) {
    if (!source || still() || !W.Element.prototype.animate) return Promise.resolve();
    var box = (opts && opts.rect) ? rectBox(opts.rect) : visibleBox(document.getElementById('sheet'));
    if (!box.height || !box.rect.width || box.rect.bottom < 0 || box.rect.top > W.innerHeight) return Promise.resolve();
    var over = overlay('turn-board');
    var stage = space('turn-board-space', box);
    sheetStyle(stage);
    var count = Math.max(4, Math.min(8, Math.round(box.height / 95)));
    var rowH = box.height / count, rows = [];
    for (var i = 0; i < count; i++) rows.push(i * rowH);
    var oldLayer = snapshotFromClone(source, box, 'turn-board-layer turn-board-old', 0);
    var blankLayer = document.createElement('div');
    blankLayer.className = 'turn-snapshot turn-board-blank';
    stage.appendChild(oldLayer);
    stage.appendChild(blankLayer);
    over.appendChild(stage);

    // Wipe from the top down, in step with the duster/chalk sweep (row 0 first): the already-erased
    // rows reveal the new sheet immediately instead of leaving the old title covering it till the end.
    var oldAnim = oldLayer.animate([
      { clipPath: 'inset(0 0 0 0)' },
      { clipPath: 'inset(100% 0 0 0)' }
    ], { duration: 1120, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'both' });
    // The blank board stays opaque through the duster pass, then chalk's own top-down wipe uncovers
    // the real new sheet row by row, in step with the chalk prop instead of all at once.
    var blankAnim = blankLayer.animate([
      { clipPath: 'inset(0 0 0 0)' },
      { clipPath: 'inset(100% 0 0 0)' }
    ], { duration: 1120, delay: 1120, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'both' });

    var home = homeBox(opts && opts.home);
    var duster = prop('duster', home), chalk = prop('chalk', home);
    over.appendChild(duster.node);
    over.appendChild(chalk.node);
    document.body.appendChild(over);
    var animations = [oldAnim, blankAnim];
    animations.push(duster.node.animate(propFrames(duster, home, rows, rowH, box, false),
      { duration: 1120, easing: 'linear', fill: 'both' }));
    animations.push(chalk.node.animate(propFrames(chalk, home, rows, rowH, box, true),
      { duration: 1120, delay: 1120, easing: 'linear', fill: 'both' }));
    return allFinished(animations).then(function () { over.remove(); }, function () { over.remove(); });
  }

  W.Turn = { page: page, board: board };
})(window);
