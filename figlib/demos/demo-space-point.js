// figlib DEMO (not a textbook figure): a point in R^3 that can be dragged, with its coordinate box (13.2 building blocks).
import { TB } from '../../assets/tb-controls.js';
import { space3dFigure } from '../index.js';
TB.defineFigure('figlib-demo-space-point', space3dFigure({
  x: [-1, 4], y: [-1, 4], z: [-1, 4], view: { azimuth: 30, elevation: 22 },
  axes: { ticks: 5, octants: 'all', when: 'oct' },
  planes: { xy: true, yz: false, xz: false },
  drag: { name: 'P', label: 'Point P', init: [3, 2, 2.5], box: true, boxToggle: 'box' },
  toggles: [{ name: 'box', label: 'Coordinate box', init: true }, { name: 'vec', label: 'Position vector', init: false }, { name: 'oct', label: 'Octant signs', init: false }],
  vectors: [{ to: 'drag', label: '<b>p</b>', color: 'vector_3d', legs: false, when: 'vec' }],
  readout: (s, fmt) => `<i>P</i> = (${s.P.map((v) => fmt(v)).join(', ')}) &nbsp; |<i>OP</i>| = ${fmt(Math.hypot(...s.P))}`,
  alt: 'Right-handed x, y and z axes with the xy-plane shaded. A point P at (3, 2, 2.5) has a dashed box drawn back to the three coordinate planes, with its shadows marked on them. P can be dragged in the horizontal plane, or up and down when the drag mode is set to z.',
  fallback: { src: new URL('./static/demo-space-point.png', import.meta.url).href, alt: 'The point P(3, 2, 2.5) with its coordinate box.', exists: true }
}));
