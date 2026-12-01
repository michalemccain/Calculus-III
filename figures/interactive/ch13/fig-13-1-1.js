/* fig-13-1-1: Equal arrows (13.1.1 Basic Vector Operations). Original figure, drawn from code.
   Drag the arrow's middle to move it (runs stay fixed) or its head to change it; ghost copies stay equal. */
import { TB } from '../../../assets/tb-controls.js';
import { vectorFigure, vecHtml as H, syncLocators, edited, vecmath as M } from '../../../figlib/index.js';

const W = 6, TAIL0 = [-2, -1], V0 = [3, 2];
const GHOSTS = [[-5, 2], [1, -5], [-5, -5], [2, 1], [-1, 3], [3, -2]];
const fit = (T, V) => [0, 1].map((k) => Math.max(-W - Math.min(0, V[k]), Math.min(W - Math.max(0, V[k]), T[k])));   // keep tail and head in the window

TB.defineFigure('fig-13-1-1', vectorFigure({
  alt: 'A grid from -6 to 6 with one draggable arrow, initially from (-2, -1) to (1, 1), which goes 3 right and 2 up, and faint copies of the same arrow at other places in the plane. Moving the arrow keeps its runs; moving its head changes every copy to match.',
  fallback: { src: new URL('../../static/ch13/fig-13-1-1.png', import.meta.url).href, alt: 'An arrow going 3 right and 2 up, with equal copies elsewhere on the grid.', exists: true },
  colors: { v: 'curve1' },
  panels: [{ name: 'plane', label: 'Equal arrows on a grid', x: [-W, W], y: [-W, W] }],
  controls: [
    { type: 'locator', name: 'body', label: 'Move the arrow', init: M.add(TAIL0, M.scale(0.5, V0)), panels: ['plane'], min: [-W, -W], max: [W, W], snap: 0.5, step: 0.5,
      color: '--fig-vector-v',
      format: (b, s) => { const x = 2 * b[0] - s.head[0], y = 2 * b[1] - s.head[1]; return { tex: `\\text{tail at }(${M.fmtTex(x)}, ${M.fmtTex(y)})`, text: `tail at (${M.fmt(x)}, ${M.fmt(y)})` }; } },
    { type: 'locator', name: 'head', label: 'Arrow head', init: M.add(TAIL0, V0), panels: ['plane'], min: [-W, -W], max: [W, W], snap: 1, step: 1,
      color: '--fig-vector-v',
      format: (h) => ({ tex: `\\text{head at }(${M.fmtTex(h[0])}, ${M.fmtTex(h[1])})`, text: `head at (${M.fmt(h[0])}, ${M.fmt(h[1])})` }) },
    { type: 'checkbox', name: 'ghosts', label: 'Show equal copies', init: true }
  ],
  model(state, I, ctx, fresh) {
    if (fresh) { const h = state.head, b = state.body; I.model = { T: M.sub(M.scale(2, b), h), V: M.scale(2, M.sub(h, b)) }; }
    else if (edited(state, I, 'body') && !edited(state, I, 'head')) {          // body moved: translate, runs fixed
      const V = I.model.V; I.model.T = fit(M.sub(state.body, M.scale(0.5, V)).map(Math.round), V);
    } else if (edited(state, I, 'head')) I.model.V = M.sub(state.head, I.model.T);   // head moved: new vector
    const { T, V } = I.model;
    syncLocators(ctx, state, I, { body: M.add(T, M.scale(0.5, V)), head: M.add(T, V) });
  },
  draw(D, state, I) {
    const { T, V } = I.model;
    if (state.ghosts) for (const g of GHOSTS) {
      const e = M.add(g, V); if (M.same(g, T) || Math.max(...g.map(Math.abs), ...e.map(Math.abs)) > W) continue;
      D.vec(g, e, { color: 'curve1', opacity: D.ghost() });
    }
    D.vec(T, M.add(T, V), { color: 'curve1', width: D.S.line * 1.5, label: '**v**' });
    D.dot(T, { color: 'curve1', ring: true });
  },
  readout(state, I) {
    const V = I.model.V;
    return H.row(`${H.v('v', 'curve1')}: <b>${M.runsWords(V)}</b>`) + H.note(state.ghosts ? 'Every copy has the same runs, so they are all the same vector.' : 'Position is not part of a vector: only how far and which way.');
  }
}));
