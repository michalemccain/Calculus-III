// figlib DEMO: 3D vector field.
import { TB } from '../../assets/tb-controls.js';
import { vectorFieldFigure } from '../index.js';

TB.defineFigure('figlib-demo-field3d', vectorFieldFigure({
  F: ['-y', 'x', '0.4'], FLabelHtml: '⟨−<i>y</i>, <i>x</i>, 0.4⟩',
  x: [-2, 2], y: [-2, 2], z: [-2, 2], density: 5,
  alt: 'Arrows on a 3D grid for F = ⟨−y, x, 0.4⟩. The arrows circle counterclockwise around the z-axis and tilt slightly upward, so flow lines are helices.'
}));
