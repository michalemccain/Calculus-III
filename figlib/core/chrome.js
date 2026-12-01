/* Overlay-chrome measurement for label avoidance.
   The controls library paints a corner "Tap to interact" pill (scroll mode) or a
   corner Done button (interact mode) over the plot. This module returns those
   buttons (and any other overlaid panel button) as axis-aligned boxes in the
   plot element's local coordinates, so 2D and 3D label placement can treat them
   as obstacles. Re-run placement when the mode toggles (tb:interact) or the
   panel resizes; watchOverlayChrome notifies, and callers already re-render on
   resize. */
export const OVERLAY_FALLBACK_RESERVE = [220, 56];   // Site Builder's published phone corner-pill footprint, used only when the button cannot be measured
const TOKEN_W = '--ctrl-overlay-reserve-width', TOKEN_H = '--ctrl-overlay-reserve-height';

function cssPx(el, name, fallback) {
  if (!el || typeof getComputedStyle === 'undefined') return fallback;
  const v = getComputedStyle(el).getPropertyValue(name).trim();
  if (!v) return fallback;
  const n = parseFloat(v);
  return isFinite(n) && n > 0 ? n : fallback;
}
function isShown(el) {
  if (!el || el.hidden) return false;
  if (typeof getComputedStyle === 'undefined') return true;
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  const r = el.getBoundingClientRect();
  return r.width > 1 && r.height > 1;
}
function isPhone(el) {
  const max = cssPx(el, '--ctrl-phone-max', 480);   // same phone breakpoint as figlib/core/css.js
  const vw = typeof window !== 'undefined' ? window.innerWidth : 0;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 0;
  const r = el.getBoundingClientRect();
  return (vw && vw <= max) || (vh && vh <= max) || r.width <= max || r.height <= max;
}
function expectsCornerOverlay(panel) {
  if (!panel || !panel.closest || !panel.closest('.tb-touch')) return false;
  if (panel.classList.contains('tb-panel--pill-none')) return false;
  if (panel.classList.contains('is-interact')) return true;   // Done sits in the same corner, including for centre-pill figures
  return !panel.classList.contains('tb-panel--pill-center');
}

/* plotEl is the panel surface (or the SVG/canvas that fills it). w,h are the
   plot's logical CSS-pixel size (viewBox / Scene3D this.w,this.h). */
export function overlayObstacles(plotEl, w, h) {
  if (!plotEl || typeof plotEl.getBoundingClientRect !== 'function') return [];
  const pr = plotEl.getBoundingClientRect();
  const W = w || pr.width, H = h || pr.height;
  if (pr.width < 1 || pr.height < 1 || W < 1 || H < 1) return [];
  const sx = W / pr.width, sy = H / pr.height, pad = cssPx(plotEl, '--space-1', 4);
  const panel = plotEl.closest && plotEl.closest('.tb-panel');
  const boxOf = (el) => {
    const r = el.getBoundingClientRect();
    return { kind: 'overlay', x0: (r.left - pr.left) * sx - pad, y0: (r.top - pr.top) * sy - pad,
      x1: (r.right - pr.left) * sx + pad, y1: (r.bottom - pr.top) * sy + pad };
  };
  const add = (el) => {
    if (!isShown(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.right < pr.left || r.left > pr.right || r.bottom < pr.top || r.top > pr.bottom) return false;
    boxes.push(boxOf(el)); return true;
  };
  const boxes = [];
  if (panel) {
    const cover = panel.querySelector('.tb-panel__cover');
    const pill = panel.querySelector('.tb-panel__pill');
    const toggle = panel.querySelector('.tb-panel__toggle');
    // A centre pill covers most of the plot in scroll mode — not a useful obstacle.
    if (cover && !cover.hidden && !panel.classList.contains('tb-panel--pill-center')) add(pill);
    if (toggle && !toggle.hidden) add(toggle);   // corner Done, or a toolbar Interact that overlaps the plot
    for (const el of panel.querySelectorAll('.tb-target')) {
      if (el === pill || el === toggle) continue;
      if (el.classList.contains('tb-locator') || el.closest('.tb-locator') || el.closest('.tb-ctrl')) continue;
      add(el);
    }
  }
  if (boxes.length) return boxes;
  // Fallback: a corner overlay is expected (touch + corner pill or Done) but the
  // button could not be measured. Applied on phones (and any plot that matches
  // the phone breakpoint, including a landscape phone's short side).
  if (panel && expectsCornerOverlay(panel) && isPhone(plotEl)) {
    const rw = cssPx(plotEl, TOKEN_W, OVERLAY_FALLBACK_RESERVE[0]), rh = cssPx(plotEl, TOKEN_H, OVERLAY_FALLBACK_RESERVE[1]);
    return [{ kind: 'overlay', x0: W - rw, y0: H - rh, x1: W, y1: H }];
  }
  return [];
}

/* Observe cover/pill/toggle attributes and the host's tb:interact event.
   Returns a disconnect function. onChange should request a re-render (label placement). */
export function watchOverlayChrome(plotEl, onChange) {
  if (!plotEl || typeof MutationObserver === 'undefined') return () => {};
  const panel = plotEl.closest && plotEl.closest('.tb-panel');
  const host = (panel && panel.closest('[data-tb-state]')) || (plotEl.closest && plotEl.closest('[data-tb-state]'));
  const obs = new MutationObserver(() => onChange());
  if (panel) for (const sel of ['.tb-panel__cover', '.tb-panel__pill', '.tb-panel__toggle', '.tb-panel__toolbar']) {
    const el = panel.querySelector(sel); if (el) obs.observe(el, { attributes: true, attributeFilter: ['hidden', 'class', 'aria-pressed'] });
  }
  const ev = () => onChange();
  const evTarget = host || panel || plotEl;
  evTarget.addEventListener && evTarget.addEventListener('tb:interact', ev);
  return () => { obs.disconnect(); evTarget.removeEventListener && evTarget.removeEventListener('tb:interact', ev); };
}
