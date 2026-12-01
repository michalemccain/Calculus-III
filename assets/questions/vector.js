/* vector: components entered as <a, b>, (a, b), [a, b] or a, b. Each component may be an
 * expression (sqrt(2)/2). Checked componentwise with tol / reltol. */
import { registerQuestion } from './_core.js';
import { parse, evaluate, toTeX, MathError, close, splitTopLevel, numberFrom } from './mathparse.js';

export function splitVector(src) {
  let s = String(src).trim()
    .replace(/[\u27e8\u2329\u3008]/g, '<').replace(/[\u27e9\u232a\u3009]/g, '>');
  const pairs = [['<', '>'], ['(', ')'], ['[', ']'], ['{', '}']];
  for (const [o, c] of pairs) {
    if (s.startsWith(o) && s.endsWith(c)) {
      const inner = s.slice(1, -1);
      // Only strip if the outer brackets enclose the whole thing: "(1,2)" yes, "(1)+(2)" no.
      if (o === '<' || splitTopLevel(s).length === 1 && depthOk(inner)) { s = inner; break; }
    }
  }
  if (!s.trim()) throw new MathError('Enter the components separated by commas, like <1, 2>.');
  const parts = splitTopLevel(s);
  if (parts.some((p) => !p)) throw new MathError('One of the components is empty. Check the commas.');
  return parts;
}
function depthOk(inner) {
  let d = 0;
  for (const ch of inner) { if ('([{'.includes(ch)) d++; if (')]}'.includes(ch)) { d--; if (d < 0) return false; } }
  return d === 0;
}

export function parseVector(src) {
  return splitVector(src).map((p, i) => {
    try { return evaluate(parse(p, { vars: [] }), {}); }
    catch (e) {
      if (e instanceof MathError) throw new MathError(`Component ${i + 1}: ${e.message}`);
      throw e;
    }
  });
}

export function answerVector(spec) { return splitVector(spec.answer).map((p) => numberFrom(p)); }

export function checkVector(response, spec) {
  const ans = answerVector(spec);
  const got = parseVector(response);
  if (got.length !== ans.length) {
    return { correct: false, feedback: `Your vector has ${got.length} component${got.length === 1 ? '' : 's'}; this answer needs ${ans.length}.` };
  }
  const bad = [];
  got.forEach((g, i) => { if (!Number.isFinite(g) || !close(g, ans[i], spec.tol, spec.reltol)) bad.push(i + 1); });
  if (!bad.length) return { correct: true, feedback: '' };
  if (bad.length === ans.length) return { correct: false, feedback: 'None of the components match yet.' };
  return { correct: false, feedback: `Component${bad.length > 1 ? 's' : ''} ${bad.join(' and ')} ${bad.length > 1 ? "don't" : "doesn't"} match.` };
}

export function vectorTeX(src) {
  return '\\left\\langle ' + splitVector(src).map((p) => toTeX(parse(p, { vars: [] }))).join(',\\, ') + ' \\right\\rangle';
}

registerQuestion('vector', {
  create(el, spec, api) {
    this.field = api.textInput({
      label: 'Your vector', placeholder: 'e.g. <3, -1>',
      hint: 'Separate components with commas: <a, b> or a, b.',
      preview: (v) => vectorTeX(v),
    });
    el.append(this.field.el);
  },
  response() { return this.field.input.value; },
  check: checkVector,
  answerHTML(spec, api) { return api.texToHTML(vectorTeX(spec.answer)); },
  reset() { this.field.reset(); },
  invalid(on) { this.field.invalid(on); },
  focus() { this.field.focus(); },
});
