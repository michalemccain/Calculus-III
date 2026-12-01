// figlib DEMO: a surface linked to its level curves.
import { TB } from '../../assets/tb-controls.js';
import { surfaceFigure } from '../index.js';

TB.defineFigure('figlib-demo-surface-contour', surfaceFigure({
  f: '(x^2 + 3 y^2) exp(1 - x^2 - y^2)', fLabel: 'f(x, y)',
  x: [-2.5, 2.5], y: [-2.5, 2.5], z: [0, 3.2], resolution: 56,
  contour: true, levels: [0.25, 0.5, 1, 1.5, 2, 2.5, 2.9], level: 1, probe: [1.2, 0.8],
  aspect: [1, 1, 0.6],      // view: theme default (raised, ~37/17 deg)
  alt: 'Left: the surface z = (x² + 3y²)e^(1 − x² − y²), with a low point at the origin, two tall peaks on the y-axis and two lower bumps on the x-axis. Right: its level curves. A slider picks a height c; the plane z = c cuts the surface along the highlighted curve, which is the level curve f(x, y) = c in the right panel. A movable point shows (x, y) and f(x, y).'
}));
