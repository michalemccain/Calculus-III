/* Shared helpers: parse the option strings the build passes through (ranges like "-2pi..2pi", "0..3 = 1"). */
import { compileExpr } from '../../figlib/index.js';

export const num = (s) => {
  const v = compileExpr(String(s).trim(), [])();
  if (!Number.isFinite(v)) throw new Error(`"${s}" is not a number`);
  return v;
};

/* "a..b" -> [a, b];  "a..b = c" -> { range: [a, b], init: c } */
export function range(s, fallback) {
  if (s == null || s === '') return fallback;
  const [r, init] = String(s).split('=');
  const parts = r.split('..');
  if (parts.length !== 2) throw new Error(`range "${s}" must look like a..b`);
  const out = [num(parts[0]), num(parts[1])];
  if (!(out[1] > out[0])) throw new Error(`range "${s}": the second number must be larger`);
  return init != null ? { range: out, init: num(init) } : out;
}

/* "z = x^2 - y^2" -> { lhs: 'z', rhs: 'x^2 - y^2' } */
export function equation(src, lhsDefault) {
  const m = String(src).match(/^\s*([A-Za-z]\w*(?:\([^)]*\))?)\s*=\s*(.+)$/);
  return m ? { lhs: m[1], rhs: m[2].trim() } : { lhs: lhsDefault, rhs: String(src).trim() };
}

export const pretty = (s) => String(s).replace(/\*/g, '·').replace(/\^2\b/g, '²').replace(/\^3\b/g, '³').replace(/-/g, '−').replace(/\bpi\b/g, 'π');

export const niceStep = (span) => { const raw = span / 100, p = Math.pow(10, Math.floor(Math.log10(raw))); return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw); };
