(function (global) {
  'use strict';

  // 世系图画布控制器：拖动平移、滚轮/双指缩放、适应屏幕与居中定位。
  const MIN_K = 0.35, MAX_K = 1.8;
  let els = null;
  let view = { k: 1, tx: 0, ty: 0 };
  let world = { W: 760, H: 520 };
  let userAdjusted = false;
  let handlers = {};
  let pointers = new Map();
  let panning = false;
  let moved = false;
  let panStart = null;
  let pinch = null;
  let resizeBound = false;

  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  function rectOf() {
    return els.viewport.getBoundingClientRect();
  }

  function apply(animate) {
    if (!els) return;
    els.world.classList.toggle('is-animating', !!animate);
    els.world.style.transform = 'translate(' + view.tx + 'px,' + view.ty + 'px) scale(' + view.k + ')';
    const lbl = els.viewport.querySelector('[data-zoom-label]');
    if (lbl) lbl.textContent = Math.round(view.k * 100) + '%';
    if (animate) {
      setTimeout(() => { if (els) els.world.classList.remove('is-animating'); }, 300);
    }
  }

  function fit(animate) {
    if (!els) return;
    const vw = els.viewport.clientWidth || 800;
    const vh = els.viewport.clientHeight || 520;
    const padX = 36, padY = 32;
    const fitK = Math.min((vw - padX * 2) / world.W, (vh - padY * 2) / world.H);
    // 窄屏上若整棵树压缩过度会难以辨认：保留可读的最小比例，改为左右拖动查看（仍可双指/按钮缩放）
    const k = clamp(vw < 700 ? Math.max(fitK, 0.62) : fitK, MIN_K, 1.05);
    view.k = k;
    view.tx = (vw - world.W * k) / 2;
    view.ty = Math.max(18, (vh - world.H * k) / 2);
    userAdjusted = false;
    apply(!!animate);
  }

  function zoomAt(cx, cy, factor, animate) {
    const k2 = clamp(view.k * factor, MIN_K, MAX_K);
    if (k2 === view.k) return;
    const wx = (cx - view.tx) / view.k;
    const wy = (cy - view.ty) / view.k;
    view.tx = cx - wx * k2;
    view.ty = cy - wy * k2;
    view.k = k2;
    userAdjusted = true;
    apply(!!animate);
  }

  function zoomBy(factor) {
    if (!els) return;
    zoomAt(els.viewport.clientWidth / 2, els.viewport.clientHeight / 2, factor, true);
  }

  function centerOn(id) {
    if (!els) return;
    const card = Array.from(els.world.querySelectorAll('.ft-card')).find((c) => c.dataset.personId === id);
    if (!card) return;
    const x = parseFloat(card.style.left) || 0;
    const y = parseFloat(card.style.top) || 0;
    const w = parseFloat(card.style.width) || 176;
    const h = parseFloat(card.style.height) || 84;
    const vw = els.viewport.clientWidth || 800;
    const vh = els.viewport.clientHeight || 520;
    const k = clamp(Math.max(view.k, 0.86), MIN_K, MAX_K);
    view.k = k;
    view.tx = vw / 2 - (x + w / 2) * k;
    view.ty = vh / 2 - (y + h / 2) * k;
    userAdjusted = true;
    apply(true);
  }

  function onPointerDown(e) {
    if (!els) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest('.ft-card, .ft-zoom, button, a, input, select, textarea')) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { els.viewport.setPointerCapture(e.pointerId); } catch (err) {}
    if (pointers.size === 1) {
      panning = true;
      moved = false;
      panStart = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty };
      els.viewport.classList.add('is-panning');
    } else if (pointers.size === 2) {
      panning = false;
      const pts = Array.from(pointers.values());
      const r = rectOf();
      const cx = (pts[0].x + pts[1].x) / 2 - r.left;
      const cy = (pts[0].y + pts[1].y) / 2 - r.top;
      pinch = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1,
        wx: (cx - view.tx) / view.k,
        wy: (cy - view.ty) / view.k,
        k: view.k
      };
    }
  }

  function onPointerMove(e) {
    if (!els || !pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const pts = Array.from(pointers.values());
      const r = rectOf();
      const cx = (pts[0].x + pts[1].x) / 2 - r.left;
      const cy = (pts[0].y + pts[1].y) / 2 - r.top;
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
      const k2 = clamp(pinch.k * (dist / pinch.dist), MIN_K, MAX_K);
      view.k = k2;
      view.tx = cx - pinch.wx * k2;
      view.ty = cy - pinch.wy * k2;
      userAdjusted = true;
      apply(false);
      return;
    }
    if (!panning || !panStart) return;
    const dx = e.clientX - panStart.x;
    const dy = e.clientY - panStart.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    view.tx = panStart.tx + dx;
    view.ty = panStart.ty + dy;
    if (moved) userAdjusted = true;
    apply(false);
  }

  function endPointer(e, cancelled) {
    if (!els) return;
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    try { els.viewport.releasePointerCapture(e.pointerId); } catch (err) {}
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      const wasPanning = panning;
      const wasMoved = moved;
      panning = false;
      moved = false;
      panStart = null;
      els.viewport.classList.remove('is-panning');
      if (wasPanning && !wasMoved && !cancelled && handlers.onBackground) handlers.onBackground();
    } else if (pointers.size === 1 && panning) {
      const p = Array.from(pointers.values())[0];
      panStart = { x: p.x, y: p.y, tx: view.tx, ty: view.ty };
    }
  }

  function onWheel(e) {
    if (!els) return;
    e.preventDefault();
    const r = rectOf();
    const f = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.045 : 0.0016));
    zoomAt(e.clientX - r.left, e.clientY - r.top, f, false);
  }

  function onResize() {
    if (!els || userAdjusted) return;
    fit(false);
  }

  function bindResize() {
    if (resizeBound) return;
    resizeBound = true;
    global.addEventListener('resize', onResize);
  }

  function mount(opts) {
    if (!opts || !opts.viewport || !opts.world) return;
    els = { viewport: opts.viewport, world: opts.world };
    world.W = opts.W || 760;
    world.H = opts.H || 520;
    handlers = { onBackground: opts.onBackground || null };
    els.viewport.style.setProperty('--world-w', world.W + 'px');
    els.viewport.style.setProperty('--world-h', world.H + 'px');
    const vp = els.viewport;
    vp.addEventListener('pointerdown', onPointerDown);
    vp.addEventListener('pointermove', onPointerMove);
    vp.addEventListener('pointerup', (e) => endPointer(e, false));
    vp.addEventListener('pointercancel', (e) => endPointer(e, true));
    vp.addEventListener('wheel', onWheel, { passive: false });
    vp.addEventListener('dblclick', (e) => {
      if (e.target.closest('.ft-card, .ft-zoom, button')) return;
      fit(true);
    });
    vp.addEventListener('keydown', (e) => {
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.15); }
      if (e.key === '-') { e.preventDefault(); zoomBy(1 / 1.15); }
      if (e.key === '0') { e.preventDefault(); fit(true); }
    });
    bindResize();
    if (opts.reset) fit(false); else apply(false);
  }

  global.FamilyTreeCanvas = { mount, fit: () => fit(true), zoomBy, centerOn, getScale: () => view.k };
})(window);
