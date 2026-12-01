/* fig-13-1-9: Drone in wind (13.1.9 Applications, velocity). Original figure, drawn from code.
   Angles are degrees counterclockwise from east (+x), as in the spec (wind direction 270 = toward south). */
import { TB } from '../../../assets/tb-controls.js';
import { vectorFigure, vecHtml as H, vecmath as M } from '../../../figlib/index.js';

const O = [0, 0];
const win = (s) => { const R = Math.max(10, 5 * Math.ceil((s.air + s.wind) / 5) + 2); return { x: [-R, R], y: [-R, R] }; };   // grows in steps of 5 m/s so every arrow stays in view
const deg = (x) => `${M.fmtFixed(x, 2)}°`;          // two decimals everywhere (text: 41.95°, 18.05°)
const degIn = (x) => ({ tex: `${M.fmtTex(x, 2)}^\\circ`, text: `${M.fmt(x, 2)}°` });  // slider values (whole degrees unless set by Aim)
TB.defineFigure('fig-13-1-9', vectorFigure({
  alt: 'A compass-oriented plane in meters per second, east to the right and north up. The drone air velocity, 12 m/s at 60 degrees from east, is drawn from the origin, the wind velocity, 5 m/s toward the south, from its head, and the ground velocity from the origin, about 8.07 m/s at 41.95 degrees. A button finds the heading that makes the ground track due north.',
  fallback: { src: new URL('../../static/ch13/fig-13-1-9.png', import.meta.url).href, alt: 'Air velocity plus wind velocity equals the drone ground velocity, drawn tip to tail.', exists: true },
  panels: [{ name: 'compass', label: 'Air, wind and ground velocities (m/s)', x: [-22, 22], y: [-22, 22], grid: 5, axisLabels: ['E', 'N'], fit: win }],
  controls: [
    { type: 'slider', name: 'air', label: 'airspeed (m/s)', min: 0, max: 20, step: 0.5, init: 12 },
    { type: 'slider', name: 'heading', label: 'heading (°)', min: 0, max: 360, step: 1, init: 60, format: (x) => degIn(x) },
    { type: 'slider', name: 'wind', label: 'wind speed (m/s)', min: 0, max: 12, step: 0.5, init: 5 },
    { type: 'slider', name: 'windDir', label: 'wind toward (°)', min: 0, max: 360, step: 1, init: 270, format: (x) => degIn(x) },
    { type: 'button', name: 'aim', label: 'Aim for due north' }
  ],
  model(state, I, ctx) {
    I.model = I.model || {};
    if (state.changed && state.changed.has('aim')) {
      const r = M.aimNorth(state.air, state.wind, state.windDir);
      if (r.ok && r.heading != null) { ctx.setControl('heading', r.heading); I.model.expectHeading = r.heading; I.model.msg = `Heading ${deg(r.heading)} cancels the wind's east–west part: ground track due north at ${M.fmt(r.groundSpeed)} m/s.`; }
      else I.model.msg = r.ok ? r.note : r.reason;
    } else if (state.changed && [...state.changed].some((n) => n !== 'heading' || Math.abs(state.heading - I.model.expectHeading) > 1e-9) && state.changed.size) I.model.msg = null;
  },
  draw(D, state) {
    const g = M.droneGround(state.air, state.heading, state.wind, state.windDir), W = D.p.X[1] - D.p.X[0], cw = M.det(g.air, g.ground) < 0 ? 1 : -1;
    if (g.speed > 1e-9) {   // ground track: dashed ray and the drone's position after 1, 2, 3, … seconds
      D.line(O, M.scale(4 * W / g.speed, g.ground), { color: 'highlight', dash: true, opacity: D.ghost() });
      for (let t = 2; t * g.speed <= 1.5 * W; t++) D.dot(M.scale(t, g.ground), { color: 'highlight', size: D.S.point * 0.8, opacity: D.ghost() });
    }
    D.vec(O, g.air, { color: 'curve1', width: D.S.line * 1.5, label: '**a**', side: -cw });
    D.vec(g.air, M.add(g.air, g.wind), { color: 'curve2', width: D.S.line * 1.5, label: '**w**', side: -cw });
    D.vec(O, g.ground, { color: 'highlight', width: D.S.line * 2, label: '**g**', side: cw });
    D.dot(O, { color: 'ink' });
  },
  readout(state, I) {
    const g = M.droneGround(state.air, state.heading, state.wind, state.windDir);
    const r = H.row(`${H.v('g', 'highlight')} = ${H.v('a', 'curve1')} + ${H.v('w', 'curve2')} = ${H.comp(g.ground)} m/s`)
      + H.row(`ground speed ${M.fmt(g.speed)} m/s, direction ${isFinite(g.dir) ? deg(g.dir) : '—'}, drift ${isFinite(g.drift) ? (g.drift > 0 ? '+' : '') + deg(g.drift) + (Math.abs(g.drift) < 0.005 ? '' : g.drift < 0 ? ' (clockwise)' : ' (counterclockwise)') : '—'}`);
    return r + H.note(I.model && I.model.msg ? H.esc(I.model.msg) : 'Angles in degrees, counterclockwise from east.');
  }
}));
