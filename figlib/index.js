/* figlib — Calc III figure drawing components. Each figure file (figures/interactive/chC/fig-C-S-N.js) does:
     import { TB } from '../../../assets/tb-controls.js';
     import { surfaceFigure } from '../../../figlib/index.js';
   All URLs are relative (the site is served under a project subpath).
     TB.defineFigure('fig-4-1-3', surfaceFigure({ f: 'x^2 - y^2', ... }));                 */
export { surfaceFigure, contourFigure } from './components/surface.js';
export { vectorFieldFigure } from './components/vectorfield.js';
export { regionSlicerFigure } from './components/regionslicer.js';
export { space3dFigure } from './components/space3d.js';
export { Scene3D, stats } from './core/scene3d.js';
export { Plot2D } from './core/plot2d.js';
export { fatLines } from './core/fatlines.js';
export { Layer3D, planePolygon, clipLine, rayPlane, rayLine, basis as planeBasis } from './core/shapes3d.js';
export { compileExpr } from './core/expr.js';
export * as grid from './core/grid.js';
export { readTheme, themeForCtx, TOKENS, REQUESTED_TOKENS } from './theme.js';
export { vectorFigure, VecPanel, Draw, H as vecHtml, setControlEnabled, syncLocators, edited, VEC_TOKENS } from './components/vectors2d.js';
export * as vecmath from './components/vecmath.js';
