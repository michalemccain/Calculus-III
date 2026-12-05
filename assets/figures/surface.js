/* surface: 3D surface plotter z = f(x, y). Wraps figlib's surfaceFigure (three.js, vendored).
   Options: x, y (ranges), z (optional range; auto if omitted), contour (true -> side-by-side level-curve panel),
   levels (count), alt (screen-reader description). */
import { surfaceFigure } from '../../figlib/index.js';
import { range, equation, pretty, num } from './options.js';

export function surface(p) {
  const { lhs, rhs } = equation(p.expr, 'z'), o = p.options || {};
  const x = range(o.x, [-2, 2]), y = range(o.y, [-2, 2]), z = range(o.z, undefined);
  const contour = String(o.contour || '').toLowerCase() === 'true';
  const cfg = {
    f: rhs, x, y, z, contour,
    levels: o.levels != null ? Math.max(1, Math.round(num(o.levels))) : undefined,
    fLabel: lhs === 'z' ? 'f(x, y)' : lhs,
    alt: o.alt || `Interactive 3D graph of the surface z = ${pretty(rhs)} for ${pretty(o.x || '-2..2').replace('..', ' ≤ x ≤ ')}, ${pretty(o.y || '-2..2').replace('..', ' ≤ y ≤ ')}. Drag to rotate.`,
    fallback: null
  };
  if (!z) delete cfg.z;
  if (cfg.levels == null) delete cfg.levels;
  return surfaceFigure(cfg);
}
