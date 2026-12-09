/*
  一线 · One Line — the homepage's single green line.

  One line changes shape as the chapters scroll past:
    0 signal      hero        a measured time series, drifting slowly
    1 wave        about       the clean signal a model learns
    2 likelihood  notes       a Gaussian likelihood; a dot marks its maximum
    3 open loop   knowledge   an open circle, gap facing down
    4 orbit       elsewhere   the brand mark's orbit, with its bead

  Wide screens (≥1200px): the line leaves the hero and settles in a fixed frame right of the text;
  each chapter's text fades in and rises with its shape.
  Narrow screens: it flies into the brand mark in the bar and keeps changing there.
  Scroll sets a target; the drawn line eases toward it, and each change travels along the line
  from left to right. Reduced motion: no easing, no drawing in, no drift; shapes switch at the
  halfway point instead of morphing.
*/
(function () {
  'use strict';

  var stage = document.querySelector('[data-line-stage]');
  var slot = document.querySelector('[data-line-slot]');
  if (!stage || !slot || !window.requestAnimationFrame || !window.matchMedia) return;

  var root = document.documentElement;
  var path = stage.querySelector('[data-line-path]');
  var peakDot = stage.querySelector('[data-dot="peak"]');
  var orbitDot = stage.querySelector('[data-dot="orbit"]');
  var frameEl = document.querySelector('[data-line-frame]');
  var dockEl = document.querySelector('[data-line-dock]');
  var bar = document.querySelector('.site-nav');
  var copies = Array.prototype.slice.call(document.querySelectorAll('[data-chapter-copy]'));
  var wideQuery = window.matchMedia('(min-width: 1200px)');
  var reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  var TAU = Math.PI * 2;
  var LOOP_START = 244.8 / 360 * TAU;  // lower left, so the open loop's gap faces down
  var LOOP_SWEEP = 0.86 * TAU;
  var TILT = 26 / 360 * TAU;            // the brand mark's tilt
  var BEAD_U = LOOP_START / TAU;        // where the brand mark's bead sits on the orbit
  var STAGGER = 0.45;
  var DRAW_MS = 1800;
  var EASE_RATE = 7;                    // 1/s: how quickly the drawn line catches the scroll
  var DRIFT = 0.1;                      // rad/s for the hero signal's slowest component
  var BEAD_SPEED = 1 / 36;              // orbits per second

  var wide = false, reduce = false, N = 0, xs = null, ys = null;
  var A = [0, 0], B = [0, 0];
  var vh = 0, navH = 56, maxScroll = 0;
  var now = { f: 0, h: 0 }, goal = { f: 0, h: 0 };
  var clock = 0, last = 0, raf = 0, idle = 0, drawStart = 0, drawn = 0, live = false;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function smooth(p) { p = clamp(p, 0, 1); return p * p * (3 - 2 * p); }
  function easeOut(p) { return 1 - Math.pow(1 - p, 3); }

  function signal(u, t) {
    var x = u * TAU, d = t * DRIFT;
    var burst = 0.55 + 0.45 * Math.sin(0.8 * x + 1.3);
    return 0.5 * Math.sin(1.1 * x + 0.7 - d)
      + 0.24 * Math.sin(2.7 * x + 2.1 - 1.7 * d)
      + burst * (0.12 * Math.sin(6.1 * x + 0.3 - 2.6 * d)
        + 0.07 * Math.sin(13.3 * x + 4.2 - 3.4 * d)
        + 0.045 * Math.sin(24.7 * x + 1.1 - 4.1 * d));
  }

  // Point u (0…1) of shape k inside box b, written to out.
  function shape(k, u, b, t, out) {
    var cx = b.x + b.w / 2, cy = b.y + b.h / 2, th, r, rx, ry, ex, ey, g;
    if (k === 0) { out[0] = b.x + u * b.w; out[1] = cy - signal(u, t) * b.h * 0.56; return; }
    if (k === 1) { out[0] = b.x + u * b.w; out[1] = cy - Math.sin(u * TAU * 2) * b.h * 0.24; return; }
    if (k === 2) {
      g = Math.exp(-0.5 * Math.pow((u - 0.5) / 0.11, 2));
      out[0] = b.x + u * b.w; out[1] = cy + b.h * (0.24 - 0.52 * g); return;
    }
    if (k === 3) {
      r = Math.min(b.w, b.h) * 0.36; th = LOOP_START - u * LOOP_SWEEP;
      out[0] = cx + r * Math.cos(th); out[1] = cy - r * Math.sin(th); return;
    }
    rx = Math.min(b.w * 0.46, b.h); ry = rx * 0.36; th = LOOP_START - u * TAU;
    ex = rx * Math.cos(th); ey = ry * Math.sin(th);
    out[0] = cx + ex * Math.cos(TILT) - ey * Math.sin(TILT);
    out[1] = cy - (ex * Math.sin(TILT) + ey * Math.cos(TILT));
  }

  function boxOf(el, inset) {
    var r = el.getBoundingClientRect();
    return { x: r.left + inset, y: r.top + inset, w: Math.max(1, r.width - 2 * inset), h: Math.max(1, r.height - 2 * inset) };
  }

  // Wide: everything moves together. Narrow: the size shrinks geometrically, like a zoom into the
  // mark, and the line reaches the mark's column before it rises, so it never crosses the name.
  function mix(a, b, e, narrow) {
    var ex = narrow ? 1 - Math.pow(1 - e, 2.2) : e;
    var w = narrow ? a.w * Math.pow(b.w / a.w, e) : a.w + (b.w - a.w) * e;
    var h = narrow ? a.h * Math.pow(b.h / a.h, e) : a.h + (b.h - a.h) * e;
    var cx = a.x + a.w / 2 + (b.x + b.w / 2 - a.x - a.w / 2) * ex;
    var cy = a.y + a.h / 2 + (b.y + b.h / 2 - a.y - a.h / 2) * e;
    return { x: cx - w / 2, y: cy - h / 2, w: w, h: h };
  }

  // Where the scroll position says the line should be.
  function measure() {
    var mid = (vh + navH) / 2;
    var s = slot.getBoundingClientRect(), sc = s.top + s.height / 2;
    var t0 = wide ? mid : navH + (vh - navH) * 0.22;
    var t1 = wide ? navH + (vh - navH) * 0.1 : navH + (vh - navH) * 0.02;
    var h = clamp((t0 - sc) / (t0 - t1), 0, 1);
    var f = h, ahead = maxScroll - (window.scrollY || window.pageYOffset || 0);
    for (var i = 1; i < copies.length; i++) {
      var r = copies[i].getBoundingClientRect(), c = r.top + r.height / 2;
      // A chapter's change starts as its text enters from below and ends when the text is centred,
      // or wherever it stops if the page ends first.
      var end = Math.min(vh - 48, Math.max(mid, c - ahead));
      f += clamp((vh - c) / (vh - end), 0, 1);
    }
    goal.h = h;
    goal.f = Math.min(4, f);
  }

  function place(dot, x, y, alpha, radius) {
    dot.setAttribute('cx', x.toFixed(1));
    dot.setAttribute('cy', y.toFixed(1));
    dot.setAttribute('r', radius.toFixed(2));
    dot.setAttribute('opacity', alpha.toFixed(3));
  }

  function render() {
    var e = reduce ? (now.h < 0.5 ? 0 : 1) : smooth(now.h);
    var from = boxOf(slot, 0);
    var to = wide ? boxOf(frameEl, 0) : boxOf(dockEl, 3);
    var box = mix(from, to, e, !wide);
    var f = reduce ? Math.round(now.f) : now.f;
    var k = Math.min(3, Math.floor(f)), p = f - k;
    var t = reduce ? 0 : clock;
    var d = '';

    for (var i = 0; i < N; i++) {
      var u = i / (N - 1);
      var q = reduce ? p : smooth(p * (1 + STAGGER) - STAGGER * u);
      shape(k, u, box, t, A);
      if (q > 0) {
        shape(k + 1, u, box, t, B);
        A[0] += (B[0] - A[0]) * q;
        A[1] += (B[1] - A[1]) * q;
      }
      xs[i] = A[0]; ys[i] = A[1];
      d += (i ? 'L' : 'M') + A[0].toFixed(1) + ' ' + A[1].toFixed(1);
    }
    path.setAttribute('d', d);

    if (drawn < 1) {
      path.style.strokeDasharray = '1 1';
      path.style.strokeDashoffset = String(1 - easeOut(drawn));
    } else if (path.style.strokeDasharray) {
      path.style.strokeDasharray = '';
      path.style.strokeDashoffset = '';
    }

    var radius = wide ? 3 : 3 - 1.5 * e;
    var shown = drawn >= 1 ? 1 : 0;
    var mid = (N - 1) >> 1;
    var peak = reduce ? (f === 2 ? 1 : 0) : clamp(1 - Math.abs(now.f - 2) / 0.3, 0, 1);
    place(peakDot, xs[mid], ys[mid], peak * shown, radius);

    var orbit = reduce ? (f === 4 ? 1 : 0) : clamp((now.f - 3.65) / 0.3, 0, 1);
    var bu = reduce ? BEAD_U : (BEAD_U + clock * BEAD_SPEED) % 1;
    var at = bu * (N - 1), j = Math.min(N - 2, Math.floor(at)), w = at - j;
    place(orbitDot, xs[j] + (xs[j + 1] - xs[j]) * w, ys[j] + (ys[j + 1] - ys[j]) * w, orbit * shown, radius);

    // Narrow screens: the line becomes the brand mark, so the drawn mark steps aside.
    if (dockEl) dockEl.style.opacity = wide ? '' : String(1 - smooth((e - 0.8) / 0.2));

    // Wide screens: each chapter's text arrives in the same stretch of scroll as its shape,
    // fading in and rising 16px, so the two read as one movement. Chapter i is the change from
    // shape i to shape i + 1.
    var lead = wide && !reduce;
    for (var c = 0; c < copies.length; c++) {
      var st = copies[c].style;
      if (!lead) { if (st.opacity) { st.opacity = ''; st.transform = ''; } continue; }
      var a = smooth((now.f - c) * 1.4);
      st.opacity = a.toFixed(3);
      st.transform = a >= 1 ? '' : 'translateY(' + (16 * (1 - a)).toFixed(1) + 'px)';
    }

    if (!live) { live = true; root.classList.add('line-live'); }
  }

  function tick(ts) {
    raf = 0;
    var dt = last ? Math.min(0.064, (ts - last) / 1000) : 1 / 60;
    last = ts;
    clock += dt;
    measure();
    if (reduce) {
      now.f = goal.f; now.h = goal.h;
    } else {
      var k = 1 - Math.exp(-dt * EASE_RATE);
      now.f += (goal.f - now.f) * k;
      now.h += (goal.h - now.h) * k;
      if (Math.abs(goal.f - now.f) < 1e-4) now.f = goal.f;
      if (Math.abs(goal.h - now.h) < 1e-4) now.h = goal.h;
    }
    if (drawn < 1) drawn = reduce ? 1 : clamp((ts - drawStart) / DRAW_MS, 0, 1);
    render();

    var busy = now.f !== goal.f || now.h !== goal.h || drawn < 1;
    var ambient = !reduce && (now.f < 1 || now.f > 3.65);
    if (busy) request();
    else if (ambient) { clearTimeout(idle); idle = setTimeout(request, 33); }   // ~30 fps when only drifting
    else last = 0;
  }

  function request() {
    if (!raf && !document.hidden) raf = window.requestAnimationFrame(tick);
  }

  function setup() {
    wide = wideQuery.matches;
    reduce = reduceQuery.matches;
    N = wide ? 361 : 241;   // odd, so the middle sample sits exactly at u = 0.5
    xs = new Float64Array(N);
    ys = new Float64Array(N);
    vh = window.innerHeight;
    navH = bar ? bar.offsetHeight : 56;
    maxScroll = Math.max(0, root.scrollHeight - vh);
    if (reduce) drawn = 1;
    request();
  }

  function listen(query, fn) {
    if (query.addEventListener) query.addEventListener('change', fn);
    else if (query.addListener) query.addListener(fn);
  }

  setup();
  drawStart = window.performance ? performance.now() + 120 : 0;
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', setup);
  listen(wideQuery, setup);
  listen(reduceQuery, setup);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { last = 0; request(); } });
  // The notes list can change height once the latest posts load.
  if (window.ResizeObserver) new ResizeObserver(function () { maxScroll = Math.max(0, root.scrollHeight - vh); request(); }).observe(document.body);
})();
