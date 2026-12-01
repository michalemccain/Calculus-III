// figlib DEMO: a sphere and a plane from their equations, with a point that stays on the plane and the plane's normal vector.
import { TB } from '../../assets/tb-controls.js';
import { space3dFigure } from '../index.js';
const C = [1, 2, 1], N = [2, 1, 2], nl = Math.hypot(...N), n = N.map((v) => (v / nl) * 1.6);
TB.defineFigure('figlib-demo-sphere-plane', space3dFigure({
  x: [-1, 4], y: [-1, 4], z: [-1, 3], view: { azimuth: -40, elevation: 20 },
  axes: { ticks: 5 },
  planes: { xy: false },
  spheres: [{ center: C, radius: 1.5, when: 'sphere' }],
  eqPlanes: [{ normal: N, point: C, lines: 6, when: 'plane' }],
  drag: { name: 'Q', label: 'Point Q on the plane', init: [2, 0, 1], plane: { normal: N, point: C }, coords: false },
  vectors: [{ from: 'drag', to: (s) => s.Q.map((v, i) => v + n[i]), label: '<b>n</b>', color: 'normal', when: 'normal' }],
  toggles: [{ name: 'sphere', label: 'Sphere', init: true }, { name: 'plane', label: 'Plane', init: true }, { name: 'normal', label: 'Normal vector', init: true }],
  readout: () => '(<i>x</i> − 1)² + (<i>y</i> − 2)² + (<i>z</i> − 1)² = 2.25 &nbsp; · &nbsp; 2<i>x</i> + <i>y</i> + 2<i>z</i> = 6',
  alt: 'A translucent sphere of radius 1.5 centered at (1, 2, 1) and the plane 2x + y + 2z = 6, which passes through the center and cuts the sphere in a great circle. A point Q can be dragged along the plane; the normal vector n = ⟨2, 1, 2⟩ is drawn from Q.',
  fallback: { src: new URL('./static/demo-sphere-plane.png', import.meta.url).href, alt: 'A sphere and the plane 2x + y + 2z = 6 through its center.', exists: true }
}));
