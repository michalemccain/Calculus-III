// figlib DEMO (not a textbook figure). Saddle surface.
import { TB } from '../../assets/tb-controls.js';
import { surfaceFigure } from '../index.js';

TB.defineFigure('figlib-demo-surface', surfaceFigure({
  f: 'x^2 - y^2', x: [-2, 2], y: [-2, 2], z: [-4, 4], resolution: 40, opacity: 0.8,   // brief: surface opacity 0.5 / 0.7 / 0.8 / 0.9; 0.8 keeps the sage underside sage on white
  levels: [-3, -2, -1, 0, 1, 2, 3],
  // view / box ratio / box: theme defaults (raised view ~37/17 deg, BoxRatios {1,1,0.4}, Boxed -> False)
  alt: 'A saddle-shaped surface z = x² − y² over the square −2 ≤ x ≤ 2, −2 ≤ y ≤ 2. Along the x-direction it curves upward like a parabola; along the y-direction it curves downward. The top of the surface is amber and the underside sage. Level curves on the surface project onto the floor as hyperbolas.',
  fallback: { src: new URL('./static/demo-saddle.png', import.meta.url).href, alt: 'Saddle surface z = x² − y².', exists: true }
}));
