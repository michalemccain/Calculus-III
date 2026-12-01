/* surfaceFigure(cfg): rotatable z = f(x,y), optionally linked to a level-curve (contour) panel.
   cfg: { f, x:[a,b], y:[a,b], z?:[a,b], resolution?, levels?:[...]|count, contour?:bool, level?, probe?:[x,y],
          view?, aspect? (default [1,1, --fig-box-ratio-z or 0.4]), axes? (default from --fig-3d-box), mesh? (false), fLabel?,
          colorBy?: 'solid' (default) | 'height', fill?: 'top' (default) | 'bottom', opacity?, alt, fallback }
   Style brief section 12.9: solid two-sided fills. fill 'top': front (upper) face --fig-surface-top, underside --fig-surface-bottom;
   fill 'bottom': front --fig-surface-bottom, underside --fig-surface-bottom-light (Lighter[bcSurfaceBottom]).
   Level curves on the surface: --fig-surface-mesh at --fig-contour-width; 2D level curves: --fig-contour at --fig-contour-width;
   level plane z = c: --fig-plane-with-surface (falls back to --fig-plane). colorBy 'height' restores the height colormap (--fig-surface-colormap) for surface and contours.
   Controls: c (slider, if linked) · probe (locator on the contour and surface panels, if probe given or contour shown)
             levels / plane (checkbox) · reset.
   Every colour, width, size and opacity comes from the theme (T.C / T.S / T.A / T.light). */
import * as THREE from '../vendor/three.module.js';
import { compileExpr } from '../core/expr.js';
import { sampleGrid, levelSegments, ticks, fmt, fmtTex, autoRange, clamp, niceStep } from '../core/grid.js';
import { Scene3D } from '../core/scene3d.js';
import { Plot2D } from '../core/plot2d.js';
import { fatLines } from '../core/fatlines.js';
import { rgbStr } from '../core/theme.js';
import { getInst, setInst, dropInst, lifecycle, themeChanged, resetControl, handleReset, lin, has } from './common.js';

export function surfaceFigure(cfg) {
  const f = compileExpr(cfg.f, ['x', 'y']), X = cfg.x || [-2, 2], Y = cfg.y || [-2, 2];
  const Z = cfg.z || autoRange(f, X, Y), N = cfg.resolution || 48;
  const showSurface = cfg.surface !== false, showContour = !!cfg.contour || cfg.surface === false;
  const linked = showContour || !!cfg.levelSlider;
  let levels = cfg.levels;
  if (levels == null || typeof levels === 'number') levels = ticks(Z[0], Z[1], levels || 8).filter((v) => v > Z[0] && v < Z[1]);
  const c0 = cfg.level != null ? cfg.level : levels[Math.floor(levels.length / 2)] ?? (Z[0] + Z[1]) / 2;
  const byHeight = cfg.colorBy === 'height';
  const fl = cfg.fLabel || 'f(x, y)', fName = fl.replace(/\(.*$/, '');
  const probe0 = cfg.probe === false ? null : cfg.probe ? cfg.probe.slice() : showContour ? [X[0] + (X[1] - X[0]) * 0.7, Y[0] + (Y[1] - Y[0]) * 0.6] : null;
  const inside = (p) => [clamp(p[0], X[0], X[1]), clamp(p[1], Y[0], Y[1])];
  const controls = [];
  if (linked) controls.push({ name: 'c', type: 'slider', label: 'Level c', min: Z[0], max: Z[1], step: cfg.levelStep || niceStep(Z[1] - Z[0], 40), init: c0, format: (v) => ({ tex: `c = ${fmtTex(v)}`, text: `c = ${fmt(v)}` }) });
  if (probe0) controls.push({ name: 'probe', type: 'locator', label: 'Point (x, y)', init: probe0, min: [X[0], Y[0]], max: [X[1], Y[1]],
    panels: [showContour && 'contour', showSurface && 'surface'].filter(Boolean), color: '--fig-point',
    format: (v) => ({ tex: `(x, y) = (${fmtTex(v[0])}, ${fmtTex(v[1])})`, text: `(x, y) = (${fmt(v[0])}, ${fmt(v[1])})` }) });
  if (showSurface && levels.length) controls.push({ name: 'levels', type: 'checkbox', label: 'Level curves', init: cfg.showLevels !== false });
  if (showSurface && linked) controls.push({ name: 'plane', type: 'checkbox', label: 'Plane z = c', init: cfg.showPlane !== false });
  controls.push(resetControl());
  const panels = []; if (showSurface) panels.push({ name: 'surface', kind: 'webgl' }); if (showContour) panels.push({ name: 'contour', kind: 'svg' });

  return {
    alt: cfg.alt, fallback: cfg.fallback, controls, panels,
    init(ctx) {
      const tz = (v) => (v - Z[0]) / (Z[1] - Z[0]);
      const grid = sampleGrid(f, X, Y, N + 1, N + 1), fine = sampleGrid(f, X, Y, 121, 121);
      const levelSegs = levels.map((c) => ({ c, segs: levelSegments(fine, c) }));
      const I = setInst(ctx, { first: true, proj: {} });
      const req = () => ctx.requestRender(), ray = new THREE.Raycaster();
      lifecycle(ctx, I, (I) => {
        const T = I.T, C = T.C, S = T.S, A = T.A, cm = T.colormap, op = cfg.opacity != null ? cfg.opacity : A.surface;
        const bz = Number.isFinite(T.style && T.style.boxRatioZ) ? T.style.boxRatioZ : 0.4; I.scene = I.plot = I.hl = I.drop = null; I.c = undefined;
        if (showSurface) {
          const S3 = I.scene = new Scene3D(ctx.panels.surface.el, { x: X, y: Y, z: Z, aspect: cfg.aspect || [1, 1, bz], view: cfg.view, axes: cfg.axes, label: cfg.alt, onChange: req, avoidLabels: cfg.avoidLabels !== false }, T);
          // surface mesh, lit by the theme's lights: solid two-sided fills (default) or colormap by height (colorBy: 'height')
          const n1 = N + 1, pos = new Float32Array(n1 * n1 * 3), col = new Float32Array(n1 * n1 * 3), ok = new Uint8Array(n1 * n1), idx = [];
          for (let j = 0; j < n1; j++) for (let i = 0; i < n1; i++) {
            const k = j * n1 + i, v = grid.v[k], good = isFinite(v) && v >= Z[0] - 1e-9 && v <= Z[1] + 1e-9; ok[k] = good ? 1 : 0;
            pos.set([grid.xs[i], grid.ys[j], good ? v : 0], k * 3); if (byHeight) { const c = lin(cm(tz(v))); col.set([c.r, c.g, c.b], k * 3); }
          }
          for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
            const a = j * n1 + i, b = a + 1, c = a + n1 + 1, d = a + n1;
            if (ok[a] && ok[b] && ok[c] && ok[d]) idx.push(a, b, c, a, c, d);
          }
          const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); if (byHeight) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
          g.setIndex(idx); g.computeVertexNormals();          // index order a,b,c (counter-clockwise seen from +z): front face = upper side
          const opaque = op >= 1, base = { transparent: !opaque, opacity: op, depthWrite: opaque, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 };
          if (byHeight) I.surfMeshes = [S3.add(new THREE.Mesh(g, S3.litMaterial(Object.assign({ vertexColors: true }, base))))];
          else {
            const [front, back] = cfg.fill === 'bottom' ? [C.surface_bottom, C.surface_bottom_light] : [C.surface_top, C.surface_bottom];
            const under = S3.add(new THREE.Mesh(g, S3.litMaterial(Object.assign({ color: new THREE.Color(back), side: THREE.BackSide }, base))));
            const over = S3.add(new THREE.Mesh(g, S3.litMaterial(Object.assign({ color: new THREE.Color(front), side: THREE.FrontSide }, base))));
            under.renderOrder = 1; over.renderOrder = 2; I.surfMeshes = [over, under];
          }
          I.surfMesh = I.surfMeshes[0];
          // depth pre-pass: a translucent surface still HIDES what is behind it (its far side, level curves on the far side,
          // floor contours under it). Depth only, no colour; drawn before everything else. cfg.seeThrough = true turns it off.
          if (!opaque && cfg.seeThrough !== true) {
            const pre = S3.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, side: THREE.DoubleSide,
              polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
            pre.renderOrder = -10; I.surfPre = pre;
          }
          // wireframe: off by default (style reference: Mesh -> None); cfg.mesh = true turns it on
          if (cfg.mesh) {
          const step = Math.max(1, Math.round(N / 16)), ms = [];
          for (let j = 0; j < n1; j += step) for (let i = 0; i < N; i++) { const a = j * n1 + i; if (ok[a] && ok[a + 1]) ms.push([[grid.xs[i], grid.ys[j], grid.v[a]], [grid.xs[i + 1], grid.ys[j], grid.v[a + 1]]]); }
          for (let i = 0; i < n1; i += step) for (let j = 0; j < N; j++) { const a = j * n1 + i; if (ok[a] && ok[a + n1]) ms.push([[grid.xs[i], grid.ys[j], grid.v[a]], [grid.xs[i], grid.ys[j + 1], grid.v[a + n1]]]); }
          S3.lines(ms, { color: C.wireframe, width: S.thin, opacity: A.wireframe, depthBias: 0.0004 });
          }
          // level curves: on the surface and projected to the floor
          const ls = [], fs = [], fc = [];
          for (const L of levelSegs) for (const sg of L.segs) {
            ls.push([[sg[0][0], sg[0][1], L.c], [sg[1][0], sg[1][1], L.c]]); fs.push([[sg[0][0], sg[0][1], Z[0]], [sg[1][0], sg[1][1], Z[0]]]); fc.push(cm(tz(L.c)));
          }
          I.levelGroup = new THREE.Group();
          if (ls.length) {
            I.levelGroup.add(fatLines(ls, byHeight ? { color: C.ink, width: S.thin, depthBias: 0.001 } : { color: C.surface_mesh, width: S.contour, depthBias: 0.001 }));
            if (cfg.floorContours !== false) I.levelGroup.add(fatLines(fs, byHeight ? { colors: fc, width: S.thin } : { color: C.contour, width: S.thin }));
          }
          S3.add(I.levelGroup);
          // frame the content: surface samples + the floor square (core); top corners of the box only need to stay visible
          if (cfg.fit !== false) {
            const core = [], st = Math.max(1, Math.round(N / 10));
            for (let j = 0; j < n1; j += st) for (let i = 0; i < n1; i += st) { const k = j * n1 + i; if (ok[k]) core.push([grid.xs[i], grid.ys[j], grid.v[k]]); }
            for (const x of X) for (const y of Y) core.push([x, y, Z[0]]);
            const soft = []; for (const x of X) for (const y of Y) soft.push([x, y, Z[1]]);
            S3.fitTo(core, { fill: typeof cfg.fit === 'number' ? cfg.fit : 0.9, soft, margin: S.tick + S.tickLabel * 3 + S.label * 2 });   // frame z label sits tick + 3 tick labels + label left of its edge
          }
          if (linked) {
            const pg = new THREE.PlaneGeometry(X[1] - X[0], Y[1] - Y[0]);
            const pc = C.plane_with_surface || C.plane, pa = (T.colorAlpha || {}).plane_with_surface ?? (T.colorAlpha || {}).plane ?? A.plane;
            I.plane = S3.add(new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: new THREE.Color(pc), transparent: true, opacity: pa, depthWrite: false, side: THREE.DoubleSide })));
            I.plane.position.set((X[0] + X[1]) / 2, (Y[0] + Y[1]) / 2, c0); I.plane.renderOrder = 5;
          }
          // locator mapping for this panel: [x, y] <-> the point (x, y, f(x, y)) on the surface
          I.proj.surface = {
            project: (p) => { const z = f(p[0], p[1]); return isFinite(z) && z >= Z[0] && z <= Z[1] ? S3.project([p[0], p[1], z]) : null; },
            unproject: (px, py) => {
              S3.updateCamera(); ray.setFromCamera(new THREE.Vector2(px / S3.w * 2 - 1, 1 - py / S3.h * 2), S3.camera);
              const hit = ray.intersectObjects(I.surfMeshes, false)[0]; if (!hit) return null;
              const q = S3.data.worldToLocal(hit.point.clone()); return inside([q.x, q.y]);
            }
          };
        }
        if (showContour) {
          const P = I.plot = new Plot2D(ctx.panels.contour.el, { x: X, y: Y, label: 'Level curves of ' + fl, onChange: req,
            onTap: probe0 ? (d) => ctx.setControl('probe', inside(d)) : null }, T);
          // 2D level curves (style brief 12.10): lines only, --fig-contour at --fig-contour-width; the current level c on top in --fig-highlight
          const hw = Math.max(S.line, S.contour) + S.thin;
          P.layers.push((p) => levelSegs.map((L) => p.segs(L.segs, byHeight ? { stroke: rgbStr(cm(tz(L.c))), width: S.thin } : { stroke: C.contour, width: S.contour })).join('') +
            p.segs(I.curSegs || [], { stroke: C.highlight, width: byHeight ? S.line : hw }));
        }
        I.setLevel = (c) => {
          I.c = c; I.curSegs = levelSegments(fine, c);
          if (I.scene) {
            I.scene.remove(I.hl); I.hl = null;
            if (I.curSegs.length) I.hl = I.scene.add(fatLines(I.curSegs.map((s) => [[s[0][0], s[0][1], c], [s[1][0], s[1][1], c]]), { color: C.highlight, width: byHeight ? S.line : Math.max(S.line, S.contour) + S.thin, depthBias: 0.002 }));
            if (I.plane) I.plane.position.z = c;
          }
        };
        return { surface: I.scene, contour: I.plot };
      });
    },
    render(state, ctx) {
      const I = getInst(ctx); if (!I) return; if (themeChanged(state)) I.retheme(); const C = I.T.C, S = I.T.S;
      if (linked && (I.first || has(state, 'c') || I.c !== state.c)) I.setLevel(state.c != null ? state.c : c0);
      handleReset(state, I.scene, I.plot);
      const pr = probe0 ? (state.probe || probe0) : null;
      if (I.scene) {
        I.levelGroup.visible = state.levels !== false;
        if (I.plane) I.plane.visible = state.plane !== false;
        const lab = [];
        if (I.plane && I.plane.visible) lab.push({ p: [X[1], Y[0], I.c], html: `<i>z</i> = ${fmt(I.c)}`, cls: 'math', align: 'left', dx: S.tick });
        I.scene.remove(I.drop); I.drop = null;
        if (pr) {
          const pz = f(pr[0], pr[1]);
          if (isFinite(pz) && pz >= Z[0] && pz <= Z[1]) {
            I.drop = I.scene.add(fatLines([[[pr[0], pr[1], Z[0]], [pr[0], pr[1], pz]]], { color: C.point, width: S.thin, depthBias: 0.003 }));
            lab.push({ p: [pr[0], pr[1], Z[0]], html: '', cls: 'fl-dot ghost' });     // shadow of the point on the floor; the point itself is the locator handle
          }
        }
        I.scene.setLabels('fig', lab);
        I.scene.setReadout(linked ? `Level curve <i>${fl}</i> = ${fmt(I.c)}` : (cfg.readout || ''));
        I.scene.render();
      }
      if (I.plot) {
        I.plot.setReadout(pr ? `(<i>x</i>, <i>y</i>) = (${fmt(pr[0])}, ${fmt(pr[1])}) &nbsp; <i>${fName}</i> = ${fmt(f(pr[0], pr[1]))}` : '');
        I.plot.render();
      }
      I.first = false;
    },
    dispose(ctx) { const I = getInst(ctx); if (!I) return; I.scene && I.scene.dispose(); I.plot && I.plot.dispose(); dropInst(ctx); }
  };
}
export const contourFigure = (cfg) => surfaceFigure(Object.assign({ surface: false }, cfg));
