// figlib DEMO: 2D vector field with tap-to-trace flow line.
import { TB } from '../../assets/tb-controls.js';
import { vectorFieldFigure } from '../index.js';

TB.defineFigure('figlib-demo-field2d', vectorFieldFigure({
  F: ['x - y', 'x + y'], FLabelHtml: '⟨<i>x</i> − <i>y</i>, <i>x</i> + <i>y</i>⟩',
  x: [-3, 3], y: [-3, 3], density: 15, probe: [1, 0.5],
  alt: 'Arrows on a grid over −3 ≤ x ≤ 3, −3 ≤ y ≤ 3 for F(x, y) = ⟨x − y, x + y⟩. The arrows spiral counterclockwise and outward from the origin; all arrows are drawn the same length. Tapping a point traces the flow line through it; a checkbox adds arrow-tipped flow lines.'
}));
