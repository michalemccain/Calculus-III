/* Safe calculator-syntax parser for Quick Check answers.
 * No eval, no new Function: tokenizer -> recursive-descent parser -> AST -> tree-walking evaluator.
 *
 *   parse(src, {vars: ['t']})  -> AST           (throws MathError with a student-friendly message)
 *   evaluate(ast, {t: 1.5})    -> number        (NaN / ±Infinity are possible; callers decide)
 *   toTeX(ast)                 -> TeX string    (for the live KaTeX preview)
 *   compile(src, opts)         -> {ast, eval(env), tex, vars}
 *
 * Syntax: + - * / ^ (or **), parentheses, implicit multiplication (2t, 3(t+1), t sin t, (t+1)(t-1), 2pi),
 * functions sqrt sin cos tan sec csc cot asin acos atan arcsin arccos arctan sinh cosh tanh exp ln log abs,
 * constants pi and e. log is base 10, ln is natural. "sin x" and "sin^2 x" work without parentheses.
 * Unicode − × · ÷ π √ are accepted. Scientific notation (1e-3) is NOT accepted, because "2e-1" means 2e − 1.
 */

export class MathError extends Error {
  constructor(message, pos) { super(message); this.name = 'MathError'; this.pos = pos; }
}

const FUNCS = {
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x),
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  exp: Math.exp, ln: Math.log, log: Math.log10, abs: Math.abs,
};
const CONSTS = { pi: Math.PI, e: Math.E };
const FUNC_TEX = {
  sin: '\\sin', cos: '\\cos', tan: '\\tan', sec: '\\sec', csc: '\\csc', cot: '\\cot',
  asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan', arcsin: '\\arcsin', arccos: '\\arccos', arctan: '\\arctan',
  sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh', ln: '\\ln', log: '\\log', exp: '\\exp',
};

export const functionNames = Object.keys(FUNCS);
export const constantNames = Object.keys(CONSTS);

export function normalize(src) {
  return String(src ?? '')
    .replace(/[\u2212\u2012\u2013\u2014]/g, '-')
    .replace(/[\u00d7\u22c5\u00b7\u2219]/g, '*')
    .replace(/\u00f7/g, '/')
    .replace(/\u03c0/g, 'pi')
    .replace(/\u221a/g, 'sqrt')
    .replace(/\*\*/g, '^')
    .replace(/[\u00a0\u2009\u202f]/g, ' ');
}

/* ---------- tokenizer ---------- */
function splitName(word, pos, names) {
  // Greedy longest match against known names, so "tsint" -> t, sin, t and "2pi" works.
  const out = [];
  let i = 0;
  while (i < word.length) {
    let best = null;
    for (const n of names) if (word.startsWith(n, i) && (!best || n.length > best.length)) best = n;
    if (!best) {
      const rest = word.slice(i);
      throw new MathError(`I don't know the name "${rest}".`, pos + i);
    }
    out.push({ name: best, pos: pos + i });
    i += best.length;
  }
  return out;
}

export function tokenize(src, vars = []) {
  const s = normalize(src);
  const names = [...functionNames, ...constantNames, ...vars];
  const toks = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
      if (!m) throw new MathError('A lone "." is not a number.', i);
      if (s[i + m[0].length] === '.') throw new MathError(`"${m[0]}." has too many decimal points.`, i);
      toks.push({ t: 'num', v: parseFloat(m[0]), pos: i, src: m[0] });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_]+/.exec(s.slice(i));
      for (const part of splitName(m[0], i, names)) {
        const t = FUNCS[part.name] && !vars.includes(part.name) ? 'fn'
          : vars.includes(part.name) ? 'var' : 'const';
        toks.push({ t, v: part.name, pos: part.pos });
      }
      i += m[0].length;
      continue;
    }
    if ('+-*/^(),'.includes(c)) { toks.push({ t: c, pos: i }); i++; continue; }
    if (c === '[' || c === '{') { toks.push({ t: '(', pos: i }); i++; continue; }
    if (c === ']' || c === '}') { toks.push({ t: ')', pos: i }); i++; continue; }
    throw new MathError(`I can't use the character "${c}".`, i);
  }
  return toks;
}

/* ---------- parser ---------- */
export function parse(src, opts = {}) {
  const vars = (opts.vars || []).filter(Boolean);
  const toks = tokenize(src, vars);
  if (!toks.length) throw new MathError('Enter an answer first.', 0);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const startsPrimary = (t) => t && (t.t === 'num' || t.t === 'var' || t.t === 'const' || t.t === 'fn' || t.t === '(');
  const describe = (t) => (t ? (t.v !== undefined ? `"${t.src ?? t.v}"` : `"${t.t}"`) : 'the end');

  function expect(type) {
    const t = next();
    if (!t || t.t !== type) {
      if (type === ')') throw new MathError('A closing parenthesis ")" is missing.', t ? t.pos : -1);
      throw new MathError(`Expected "${type}" but found ${describe(t)}.`, t ? t.pos : -1);
    }
    return t;
  }

  function sum() {
    let a = product();
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = next().t;
      a = { k: 'bin', op, a, b: product() };
    }
    return a;
  }

  function product(stopAtFn = false) {
    let a = unary();
    for (;;) {
      const t = peek();
      if (t && (t.t === '*' || t.t === '/')) {
        if (stopAtFn) break;
        next();
        a = { k: 'bin', op: t.t, a, b: unary() };
      } else if (startsPrimary(t)) {
        if (stopAtFn && t.t === 'fn') break;
        const prev = toks[p - 1];
        if (t.t === 'num' && prev && prev.t === 'num') throw new MathError(`Two numbers in a row ("${prev.src} ${t.src}"). Add an operator.`, t.pos);
        a = { k: 'bin', op: '*', a, b: power(), implicit: true };
      } else break;
    }
    return a;
  }

  function unary() {
    const t = peek();
    if (t && (t.t === '-' || t.t === '+')) {
      next();
      const a = unary();
      return t.t === '-' ? { k: 'neg', a } : a;
    }
    return power();
  }

  function power() {
    const base = primary();
    if (peek() && peek().t === '^') {
      next();
      return { k: 'bin', op: '^', a: base, b: unary() }; // right-associative; allows 2^-1
    }
    return base;
  }

  function primary() {
    const t = next();
    if (!t) throw new MathError('The answer ends too early. Something is missing after the last operator.', -1);
    switch (t.t) {
      case 'num': return { k: 'num', v: t.v, src: t.src };
      case 'var': return { k: 'var', n: t.v };
      case 'const': return { k: 'const', n: t.v };
      case '(': {
        if (peek() && peek().t === ')') throw new MathError('Empty parentheses "()".', t.pos);
        const e = sum();
        if (peek() && peek().t === ',') throw new MathError('Unexpected comma. Use one value here.', peek().pos);
        expect(')');
        return { k: 'group', a: e };
      }
      case 'fn': {
        let exp = null;
        if (peek() && peek().t === '^') { next(); exp = unary(); } // sin^2 x
        let arg;
        if (peek() && peek().t === '(') {
          next();
          if (peek() && peek().t === ')') throw new MathError(`${t.v}() needs something inside the parentheses.`, t.pos);
          arg = sum();
          expect(')');
        } else if (startsPrimary(peek()) || (peek() && peek().t === '-')) {
          arg = peek().t === '-' ? unary() : product(true);
        } else {
          throw new MathError(`${t.v} needs an input, like ${t.v}(t).`, t.pos);
        }
        const node = { k: 'fn', f: t.v, a: arg };
        return exp ? { k: 'bin', op: '^', a: node, b: exp, fnPow: true } : node;
      }
      case ')': throw new MathError('There is an extra closing parenthesis ")".', t.pos);
      case ',': throw new MathError('Unexpected comma.', t.pos);
      default: throw new MathError(`Something is missing before "${t.t}".`, t.pos);
    }
  }

  const ast = sum();
  if (p < toks.length) {
    const t = toks[p];
    if (t.t === ')') throw new MathError('There is an extra closing parenthesis ")".', t.pos);
    if (t.t === ',') throw new MathError('Unexpected comma. Use one value here.', t.pos);
    throw new MathError(`I didn't expect ${describe(t)} here.`, t.pos);
  }
  return ast;
}

/* ---------- evaluation ---------- */
export function evaluate(node, env = {}) {
  switch (node.k) {
    case 'num': return node.v;
    case 'const': return CONSTS[node.n];
    case 'var': {
      const v = env[node.n];
      if (typeof v !== 'number') throw new MathError(`No value for "${node.n}".`);
      return v;
    }
    case 'group': return evaluate(node.a, env);
    case 'neg': return -evaluate(node.a, env);
    case 'fn': return FUNCS[node.f](evaluate(node.a, env));
    case 'bin': {
      const a = evaluate(node.a, env), b = evaluate(node.b, env);
      switch (node.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return a / b;
        case '^': return powReal(a, b);
      }
    }
  }
  throw new MathError('Internal: unknown node.');
}

/* Real powers: (-8)^(1/3) = -2 (odd-denominator roots of negatives), otherwise Math.pow semantics. */
function powReal(a, b) {
  if (a < 0 && !Number.isInteger(b)) {
    for (const d of [3, 5, 7, 9]) {
      const n = b * d;
      if (Math.abs(n - Math.round(n)) < 1e-9) {
        const r = Math.pow(-a, b);
        return Math.round(n) % 2 === 0 ? r : -r;
      }
    }
  }
  return Math.pow(a, b);
}

export function variablesIn(node, out = new Set()) {
  if (!node) return out;
  if (node.k === 'var') out.add(node.n);
  if (node.a) variablesIn(node.a, out);
  if (node.b) variablesIn(node.b, out);
  return out;
}

/* ---------- TeX ---------- */
const PREC = { '+': 1, '-': 1, '*': 2, '/': 2, neg: 2.5, '^': 3 };
function prec(n) {
  if (n.k === 'bin') return n.op === '/' ? 4 : PREC[n.op]; // \frac is self-delimiting
  if (n.k === 'neg') return PREC.neg;
  return 5;
}
const paren = (s) => `\\left(${s}\\right)`;
function texNum(n) { return n.src ?? String(n.v); }
const startsWithDigit = (n) => {
  while (n.k === 'bin' && n.op !== '/') n = n.a;
  return n.k === 'num' || (n.k === 'bin' && n.op === '/' && false);
};

export function toTeX(n) {
  switch (n.k) {
    case 'num': return texNum(n);
    case 'const': return n.n === 'pi' ? '\\pi' : 'e';
    case 'var': return n.n.length > 1 ? (['alpha', 'beta', 'gamma', 'theta', 'phi', 'rho', 'lambda', 'mu', 'omega', 'tau'].includes(n.n) ? `\\${n.n}` : `\\mathit{${n.n}}`) : n.n;
    case 'group': return paren(toTeX(n.a));
    case 'neg': {
      const s = toTeX(n.a);
      return '-' + (prec(n.a) <= 2 && n.a.k !== 'neg' ? paren(s) : n.a.k === 'neg' ? paren(s) : s);
    }
    case 'fn': {
      const arg = toTeX(n.a);
      if (n.f === 'sqrt') return `\\sqrt{${stripGroup(n.a)}}`;
      if (n.f === 'abs') return `\\left|${stripGroup(n.a)}\\right|`;
      if (n.f === 'exp') return `e^{${stripGroup(n.a)}}`;
      const simple = n.a.k === 'num' || n.a.k === 'var' || n.a.k === 'const';
      return `${FUNC_TEX[n.f]}${simple ? ' ' + arg : (n.a.k === 'group' ? arg : paren(arg))}`;
    }
    case 'bin': {
      if (n.op === '/') return `\\frac{${stripGroup(n.a)}}{${stripGroup(n.b)}}`;
      if (n.op === '^') {
        if (n.fnPow && n.a.k === 'fn' && FUNC_TEX[n.a.f]) {
          const f = n.a; const arg = toTeX(f.a);
          const simple = f.a.k === 'num' || f.a.k === 'var' || f.a.k === 'const';
          return `${FUNC_TEX[f.f]}^{${stripGroup(n.b)}}${simple ? ' ' + arg : (f.a.k === 'group' ? arg : paren(arg))}`;
        }
        const base = toTeX(n.a);
        const needs = prec(n.a) <= 3 || n.a.k === 'fn' && n.a.f !== 'sqrt' && n.a.f !== 'abs';
        return `{${needs && n.a.k !== 'group' ? paren(base) : base}}^{${stripGroup(n.b)}}`;
      }
      const pa = prec(n.a), pb = prec(n.b), p = PREC[n.op];
      let a = toTeX(n.a), b = toTeX(n.b);
      if (pa < p) a = paren(a);
      if (pb < p || (pb === p && (n.op === '-' ))) b = n.b.k === 'group' ? b : paren(b);
      if (n.op === '*') {
        if (n.b.k === 'neg') b = paren(b);
        const dot = !n.implicit || startsWithDigit(n.b);
        return `${a}${dot ? ' \\cdot ' : ' '}${b}`;
      }
      if (n.op === '+' && n.b.k === 'neg') return `${a} + ${paren(b)}`;
      return `${a} ${n.op} ${b}`;
    }
  }
  return '';
}
function stripGroup(n) { return n.k === 'group' ? toTeX(n.a) : toTeX(n); }

/* ---------- convenience ---------- */
export function compile(src, opts = {}) {
  const ast = parse(src, opts);
  return { ast, tex: toTeX(ast), vars: [...variablesIn(ast)], eval: (env = {}) => evaluate(ast, env) };
}

/* Split "a, b, c" at top-level commas only (commas inside parentheses stay). */
export function splitTopLevel(src, sep = ',') {
  const parts = [];
  let depth = 0, cur = '';
  for (const ch of String(src)) {
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === sep && depth === 0) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  return parts.map((s) => s.trim());
}

/* Parse an option list such as "{t}", "x, y", "{-2, 2}", "{0, 2pi}". */
export function parseList(v) {
  if (v === undefined || v === null || v === '') return [];
  if (Array.isArray(v)) return v.map(String);
  let s = String(v).trim();
  while (/^\{.*\}$/.test(s)) s = s.slice(1, -1).trim();
  return splitTopLevel(s).filter((x) => x !== '');
}

export function numberFrom(src, opts = {}) {
  if (typeof src === 'number') return src;
  return evaluate(parse(String(src), opts), {});
}

/* |a - b| <= tol + reltol * |b|. With neither set, use a tiny default so float noise passes. */
export function close(a, b, tol, reltol) {
  const t = Number.isFinite(tol) ? tol : (Number.isFinite(reltol) ? 0 : 1e-9);
  const r = Number.isFinite(reltol) ? reltol : (Number.isFinite(tol) ? 0 : 1e-9);
  return Math.abs(a - b) <= t + r * Math.abs(b) + 1e-12;
}

/* Deterministic PRNG so a given answer always samples the same points (repeatable checks). */
export function rng(seedStr = '') {
  let h = 2166136261 >>> 0;
  for (const c of String(seedStr)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
