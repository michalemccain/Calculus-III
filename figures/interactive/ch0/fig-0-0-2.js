/* fig-0-0-2: LIFECYCLE TEST FIGURE (control-library demos; not a textbook figure).
   A tiny WebGL panel whose clear color follows the theme colormap as an autoplaying animator runs.
   Used by harness/lifecycle.html to prove: the 8-live-WebGL cap (oldest evicted first), dispose/rebuild,
   offscreen pause, and that prefers-reduced-motion starts the animator paused. */
import { TB } from '../../../assets/tb-controls.js';

TB.defineFigure('fig-0-0-2', {
  alt: 'A colored square whose color cycles smoothly through the theme colormap.',
  panels: [{ name: 'gl', kind: 'webgl', label: 'color' }],
  controls: [{ type: 'animator', name: 'u', label: 'Color', min: 0, max: 1, init: 0, duration: 4, playing: true }],
  init(ctx) {
    const canvas = document.createElement('canvas'); ctx.panels.gl.el.appendChild(canvas);
    const gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: false });
    ctx.__demo = { canvas, gl };
    window.__tbDemoGL = (window.__tbDemoGL || 0) + 1;
    const size = () => { canvas.width = Math.max(1, Math.round(ctx.panels.gl.el.clientWidth * ctx.dpr)); canvas.height = Math.max(1, Math.round(ctx.panels.gl.el.clientHeight * ctx.dpr)); };
    ctx.onResize(size); size();
  },
  render(st, ctx) {
    const { gl, canvas } = ctx.__demo; if (!gl) return;
    const [r, g, b] = ctx.theme.colormap(st.u);
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(r / 255, g / 255, b / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  },
  dispose(ctx) {
    const { gl, canvas } = ctx.__demo || {};
    const lose = gl && gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
    if (canvas) canvas.remove();
    window.__tbDemoGL = (window.__tbDemoGL || 1) - 1;
  }
});
