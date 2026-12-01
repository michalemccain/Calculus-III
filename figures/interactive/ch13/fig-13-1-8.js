/* fig-13-1-8: Associativity of addition (13.1.8 Properties of Vector Operations). Original figure, drawn from code.
   Handles sit at the chain's joints: dragging the head of one vector changes only that vector; the later ones keep their components. */
import { TB } from '../../../assets/tb-controls.js';
import { vectorFigure, vecHtml as H, syncLocators, edited, vecmath as M } from '../../../figlib/index.js';

const W = 5, O = [0, 0], NAMES = ['u', 'v', 'w'], INIT = { u: [2, 0], v: [1, 2], w: [-2, 1] }, COL = { u: 'curve1', v: 'curve2', w: 'curve3' };
const CYCLE_MS = 1800;
const joints = (vecs, order) => { const c = M.chain(vecs, order), out = {}; order.forEach((n, k) => { out[n] = c[k + 1]; }); return out; };
const LOC_COLOR = { u: '--fig-vector-u', v: '--fig-vector-v', w: '--fig-vector-w' };
const loc = (n) => ({ type: 'locator', name: n, label: `Head of ${n}`, init: joints(INIT, M.ORDERS[0])[n], panels: ['plane'], min: [-W, -W], max: [W, W], snap: 1, step: 1,
  color: LOC_COLOR[n], format: (p) => ({ tex: `\\text{head at }(${M.fmtTex(p[0])}, ${M.fmtTex(p[1])})`, text: `head at (${M.fmt(p[0])}, ${M.fmt(p[1])})` }) });

TB.defineFigure('fig-13-1-8', vectorFigure({
  alt: 'Vectors u, v and w, initially (2, 0), (1, 2) and (-2, 1), chained tip to tail from the origin to the point u + v + w = (1, 3). A switch highlights the partial sum u + v or v + w as a dashed arrow; the final arrow is the same either way. A checkbox cycles the order of the chain and a Next order button steps through the six orders; the endpoint never changes.',
  fallback: { src: new URL('../../static/ch13/fig-13-1-8.png', import.meta.url).href, alt: 'Three vectors chained tip to tail, with the partial sum u + v dashed and the total from the origin.', exists: true },
  panels: [{ name: 'plane', label: 'Three vectors chained tip to tail', x: [-W, W], y: [-W, W] }],
  controls: [loc('u'), loc('v'), loc('w'),
    { type: 'setter', name: 'group', label: 'Group', init: 'first', options: [{ value: 'first', label: '(u + v) + w' }, { value: 'last', label: 'u + (v + w)' }] },
    { type: 'checkbox', name: 'shuffle', label: 'Shuffle order', init: false },
    { type: 'button', name: 'next', label: 'Next order', title: 'Step to the next of the 6 orders of u, v, w' }],
  setup(I, ctx) {
    I.orderIdx = 0;
    I.timers.push(setInterval(() => { if (I.shuffle) { I.orderIdx = (I.orderIdx + 1) % M.ORDERS.length; I.tick = true; ctx.requestRender(); } }, CYCLE_MS));
  },
  model(state, I, ctx, fresh) {
    I.shuffle = !!state.shuffle;
    if (state.changed && state.changed.has('next')) I.orderIdx = ((I.orderIdx || 0) + 1) % M.ORDERS.length;
    if (fresh) {   // from the locator positions in the default order (also after a dispose / re-init)
      const vecs = {}; let prev = O; for (const n of (I.lastOrder || M.ORDERS[0])) { vecs[n] = M.sub(state[n], prev); prev = state[n]; } I.model = { vecs };
      if (state.changed && state.changed.has('reset')) { I.model = { vecs: JSON.parse(JSON.stringify(INIT)) }; I.orderIdx = 0; }
    } else {
      const lastJ = joints(I.model.vecs, I.lastOrder), lastOrder = I.lastOrder;
      for (const n of NAMES) if (edited(state, I, n)) { const k = lastOrder.indexOf(n), start = k ? lastJ[lastOrder[k - 1]] : O; I.model.vecs[n] = M.sub(state[n], start); }
    }
    I.lastOrder = M.ORDERS[I.orderIdx];
    syncLocators(ctx, state, I, joints(I.model.vecs, I.lastOrder));
  },
  draw(D, state, I) {
    const order = I.lastOrder, vecs = I.model.vecs, c = M.chain(vecs, order), [A, B, C] = order;
    const total = c[3];
    if (state.group === 'first') D.vec(O, c[2], { color: 'muted', dash: true, width: D.S.line, label: `(**${A}** + **${B}**)`, side: -1, at: 0.55 });
    else D.vec(c[1], c[3], { color: 'muted', dash: true, width: D.S.line, label: `(**${B}** + **${C}**)`, side: 1, at: 0.5 });
    order.forEach((n, k) => D.vec(c[k], c[k + 1], { color: COL[n], width: D.S.line * 1.5, label: `**${n}**`, side: 1 }));
    D.vec(O, total, { color: 'highlight', width: D.S.line * 1.5, label: '**u** + **v** + **w**', side: -1, at: 0.45 });
    D.dot(total, { color: 'highlight' });
  },
  readout(state, I) {
    const order = I.lastOrder, vecs = I.model.vecs, [A, B, C] = order, ab = M.add(vecs[A], vecs[B]), bc = M.add(vecs[B], vecs[C]), total = M.add(ab, vecs[C]);
    const v = (n) => H.v(n, COL[n]);
    const line = state.group === 'first'
      ? `(${v(A)} + ${v(B)}) + ${v(C)} = ${H.comp(ab)} + ${H.comp(vecs[C])} = <b>${H.comp(total)}</b>`
      : `${v(A)} + (${v(B)} + ${v(C)}) = ${H.comp(vecs[A])} + ${H.comp(bc)} = <b>${H.comp(total)}</b>`;
    return H.row(`${v('u')} = ${H.comp(vecs.u)} &nbsp; ${v('v')} = ${H.comp(vecs.v)} &nbsp; ${v('w')} = ${H.comp(vecs.w)}`) + H.row(line)
      + H.note(`order: ${order.join(', ')}; the endpoint stays at (${M.fmt(total[0])}, ${M.fmt(total[1])})`);
  }
}));
