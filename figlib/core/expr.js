/* Safe math-expression compiler: compileExpr('x^2 - 3y + sin(x y)', ['x','y']) -> (x, y) => number.
   Supports + - * / ^ (or **), implicit multiplication, parentheses, pi, e and common functions. No eval. */
const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  atan2: Math.atan2, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp,
  ln: Math.log, log: Math.log, log10: Math.log10, sqrt: Math.sqrt, abs: Math.abs, min: Math.min,
  max: Math.max, floor: Math.floor, ceil: Math.ceil, sign: Math.sign, pow: Math.pow,
  sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x)
};
const CONSTS = { pi: Math.PI, e: Math.E };
function tokenize(s) {
  const re = /\s*(\d*\.\d+(?:[eE][+-]?\d+)?|\d+(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*|\*\*|[-+*/^(),])/y;
  const out = []; let m; re.lastIndex = 0;
  while (re.lastIndex < s.length) {
    const start = re.lastIndex;
    m = re.exec(s);
    if (!m) { if (/^\s*$/.test(s.slice(start))) break; throw new Error('Bad character in expression "' + s + '" at ' + start); }
    let t = m[1];
    if (t === '**') t = '^';
    if (/^[\d.]/.test(t)) out.push({ k: 'num', v: parseFloat(t) });
    else if (/^[A-Za-z_]/.test(t)) out.push({ k: 'id', v: t });
    else out.push({ k: 'op', v: t });
  }
  return out;
}
export function compileExpr(src, vars = []) {
  if (typeof src === 'function') return src;
  if (typeof src === 'number') return () => src;
  const toks = tokenize(String(src)); let i = 0;
  const idx = {}; vars.forEach((v, j) => (idx[v] = j));
  const peek = () => toks[i];
  const isOp = (t, v) => t && t.k === 'op' && t.v === v;
  function fail(msg) { throw new Error(msg + ' in expression "' + src + '"'); }
  function expr() {
    let a = term();
    while (isOp(peek(), '+') || isOp(peek(), '-')) {
      const op = toks[i++].v, b = term(), A = a;
      a = op === '+' ? (s) => A(s) + b(s) : (s) => A(s) - b(s);
    }
    return a;
  }
  function startsAtom(t) { return t && (t.k === 'num' || t.k === 'id' || isOp(t, '(')); }
  function term() {
    let a = unary();
    for (;;) {
      const t = peek();
      if (isOp(t, '*') || isOp(t, '/')) {
        i++; const b = unary(), A = a;
        a = t.v === '*' ? (s) => A(s) * b(s) : (s) => A(s) / b(s);
      } else if (startsAtom(t)) { const b = power(), A = a; a = (s) => A(s) * b(s); }
      else return a;
    }
  }
  function unary() {
    if (isOp(peek(), '-')) { i++; const a = unary(); return (s) => -a(s); }
    if (isOp(peek(), '+')) { i++; return unary(); }
    return power();
  }
  function power() {
    const a = atom();
    if (isOp(peek(), '^')) { i++; const b = unary(); return (s) => Math.pow(a(s), b(s)); }
    return a;
  }
  function atom() {
    const t = toks[i++];
    if (!t) fail('Unexpected end');
    if (t.k === 'num') { const v = t.v; return () => v; }
    if (isOp(t, '(')) { const a = expr(); if (!isOp(toks[i++], ')')) fail('Missing )'); return a; }
    if (t.k === 'id') {
      if (isOp(peek(), '(') && FUNCS[t.v]) {
        i++; const args = [];
        if (!isOp(peek(), ')')) { args.push(expr()); while (isOp(peek(), ',')) { i++; args.push(expr()); } }
        if (!isOp(toks[i++], ')')) fail('Missing )');
        const fn = FUNCS[t.v];
        if (args.length === 1) { const a0 = args[0]; return (s) => fn(a0(s)); }
        return (s) => fn.apply(null, args.map((g) => g(s)));
      }
      if (t.v in idx) { const j = idx[t.v]; return (s) => s[j]; }
      if (t.v in CONSTS) { const v = CONSTS[t.v]; return () => v; }
      fail('Unknown name "' + t.v + '"');
    }
    fail('Unexpected "' + t.v + '"');
  }
  const body = expr();
  if (i < toks.length) fail('Unexpected "' + toks[i].v + '"');
  return function () { return body(arguments); };
}

