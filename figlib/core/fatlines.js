/* Screen-space thick line segments for WebGL (WebGL ignores lineWidth). Width is in CSS px.
   Colors are sRGB and written straight to the framebuffer (no colorspace conversion). */
import * as THREE from '../vendor/three.module.js';

const VS = `
attribute vec3 pA; attribute vec3 pB; attribute vec2 corner; attribute vec3 segColor;
uniform vec2 resolution; uniform float width; uniform float depthBias;
varying vec3 vColor; varying float vSw; varying float vW;
void main() {
  vec4 cA = projectionMatrix * modelViewMatrix * vec4(pA, 1.0);
  vec4 cB = projectionMatrix * modelViewMatrix * vec4(pB, 1.0);
  vec2 sA = cA.xy / cA.w * resolution * 0.5, sB = cB.xy / cB.w * resolution * 0.5;
  vec2 d = sB - sA; float L = length(d); vec2 dir = L > 1e-5 ? d / L : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  vec4 c = corner.x < 0.5 ? cA : cB;
  vec2 off = nrm * corner.y * width * 0.5 + dir * (corner.x < 0.5 ? -1.0 : 1.0) * width * 0.35;
  c.xy += off / (resolution * 0.5) * c.w;
  c.z -= depthBias * c.w;
  vColor = segColor; gl_Position = c;
  vSw = (corner.x < 0.5 ? 0.0 : L) * c.w; vW = c.w;      // screen-linear distance along the segment (for dashes)
}`;
const FS = `
uniform vec3 color; uniform float opacity; uniform vec2 dash; varying vec3 vColor; varying float vSw; varying float vW;
void main() {
  if (dash.x > 0.0 && mod(vSw / vW, dash.x + dash.y) > dash.x) discard;
  gl_FragColor = vec4(vColor * color, opacity);
}`;

const CORNERS = [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]];
const css = (c) => new THREE.Color().setStyle(c, THREE.NoColorSpace);   // keep sRGB numbers

/* segs: [[a,b], ...] with a,b = [x,y,z]; opts: { color: css | colors: [[r,g,b] 0..255 per segment], width (px, required: pass a theme size), opacity, depthBias,
   dash?: [on, off] in CSS px (screen space; each segment starts with a dash) } */
const need = (v, what) => { if (v == null || !isFinite(v)) throw new Error('fatLines: ' + what + ' is required (take it from the theme)'); return v; };
export function fatLines(segs, opts = {}) {
  need(opts.width, 'width'); if (!opts.colors && !opts.color) throw new Error('fatLines: color is required (take it from the theme)');
  const n = segs.length, pA = new Float32Array(n * 18), pB = new Float32Array(n * 18), pos = new Float32Array(n * 18),
    cor = new Float32Array(n * 12), col = new Float32Array(n * 18);
  for (let s = 0; s < n; s++) {
    const [a, b] = segs[s], cc = opts.colors ? opts.colors[s].map((v) => v / 255) : [1, 1, 1];
    for (let k = 0; k < 6; k++) {
      const i = s * 6 + k, [cx, cy] = CORNERS[k], e = cx ? b : a;
      pA.set(a, i * 3); pB.set(b, i * 3); pos.set(e, i * 3); cor.set([cx, cy], i * 2); col.set(cc, i * 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('pA', new THREE.BufferAttribute(pA, 3)); g.setAttribute('pB', new THREE.BufferAttribute(pB, 3));
  g.setAttribute('corner', new THREE.BufferAttribute(cor, 2)); g.setAttribute('segColor', new THREE.BufferAttribute(col, 3));
  const op = opts.opacity == null ? 1 : opts.opacity;
  const m = new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS, transparent: op < 1, depthWrite: op >= 1,
    uniforms: { resolution: { value: new THREE.Vector2(800, 600) }, width: { value: opts.width }, depthBias: { value: opts.depthBias || 0 },
      color: { value: opts.colors ? new THREE.Color(1, 1, 1) : css(opts.color) }, opacity: { value: op },
      dash: { value: new THREE.Vector2(opts.dash ? opts.dash[0] : 0, opts.dash ? opts.dash[1] : 0) } }
  });
  m.userData.fatWidth = opts.width; m.userData.fatDash = opts.dash || null;
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.userData.fat = true;
  if (opts.renderOrder != null) mesh.renderOrder = opts.renderOrder;
  return mesh;
}
/* polyline [[x,y,z],...] -> segments */
export const toSegs = (pts) => pts.slice(1).map((p, i) => [pts[i], p]);
