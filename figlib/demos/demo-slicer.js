// figlib DEMO: region slicer for a triple integral.
import { TB } from '../../assets/tb-controls.js';
import { regionSlicerFigure } from '../index.js';

TB.defineFigure('figlib-demo-slicer', regionSlicerFigure({
  bounds: [['x', '0', '1'], ['y', '0', '1 - x'], ['z', '0', '1 - x - y']],
  slices: ['x', 'y', 'z'], slice: 'x', position: 0.35,
  axesRange: { x: [0, 1.25], y: [0, 1.25], z: [0, 1.25] }, view: { azimuth: 28, elevation: 22 },
  alt: 'A tetrahedron with corners at the origin, (1, 0, 0), (0, 1, 0) and (0, 0, 1), drawn as a translucent solid. A highlighted cross-section perpendicular to the chosen axis moves through it as the slider changes; each cross-section is a right triangle, also shown flat in a second panel with its area.'
}));
