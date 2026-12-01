/* Pointer gestures inside one panel: one-pointer drag, two-pointer pinch, tap, double-tap,
   ctrl/⌘+wheel (= trackpad pinch) zoom, keyboard (arrows, + / −, 0). Returns a detach() function.
   Plain wheel is NOT captured so the page still scrolls; touch scroll gating is the controls library's job. */
export function attachGestures(el, h) {
  const pts = new Map(); let pinch0 = null, down = null, lastTap = 0, moved = false;
  const local = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const on = (type, fn, opt) => { el.addEventListener(type, fn, opt); return () => el.removeEventListener(type, fn, opt); };
  const offs = [];
  offs.push(on('pointerdown', (e) => {
    if (e.button > 0) return;
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
    pts.set(e.pointerId, local(e));
    if (pts.size === 1) { down = { p: local(e), t: performance.now() }; moved = false; h.onStart && h.onStart(local(e), e); }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); moved = true; }
    e.preventDefault();
  }));
  offs.push(on('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId), cur = local(e); pts.set(e.pointerId, cur);
    if (pts.size === 1) {
      if (down && Math.hypot(cur[0] - down.p[0], cur[1] - down.p[1]) > 6) moved = true;
      h.onDrag && h.onDrag(cur[0] - prev[0], cur[1] - prev[1], cur, e);
    } else if (pts.size === 2 && pinch0) {
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (d > 0 && h.onZoom) h.onZoom(d / pinch0, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      pinch0 = d;
    }
    e.preventDefault();
  }));
  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId); if (pts.size < 2) pinch0 = null;
    if (pts.size === 0) {
      const now = performance.now();
      if (down && !moved && now - down.t < 350) {
        if (now - lastTap < 320) { lastTap = 0; h.onDoubleTap && h.onDoubleTap(); } else { lastTap = now; h.onTap && h.onTap(local(e)); }
      }
      down = null; h.onEnd && h.onEnd();
    }
  };
  offs.push(on('pointerup', end), on('pointercancel', end), on('lostpointercapture', end));
  offs.push(on('wheel', (e) => { if (!(e.ctrlKey || e.metaKey) || !h.onZoom) return; e.preventDefault(); h.onZoom(Math.exp(-e.deltaY * 0.01), local(e)); }, { passive: false }));
  offs.push(on('contextmenu', (e) => e.preventDefault()));
  offs.push(on('keydown', (e) => {
    const k = e.key, K = h.onKey || (() => {}); let used = true;
    if (k === 'ArrowLeft') K(-1, 0); else if (k === 'ArrowRight') K(1, 0); else if (k === 'ArrowUp') K(0, -1); else if (k === 'ArrowDown') K(0, 1);
    else if ((k === '+' || k === '=') && h.onZoom) h.onZoom(1.15); else if ((k === '-' || k === '_') && h.onZoom) h.onZoom(1 / 1.15);
    else if ((k === '0' || k === 'Home') && h.onDoubleTap) h.onDoubleTap(); else used = false;
    if (used) e.preventDefault();
  }));
  return () => offs.forEach((f) => f());
}
