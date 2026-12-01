/* expression: a formula in the variables listed in vars={t} (default: t).
 * Equivalence by sampling random points in domain={a,b} (default [-2,2]); points where the
 * answer is NaN/Inf are skipped. Tolerance: tol (absolute) + reltol (relative), default 1e-6 each. */
import { registerQuestion } from './_core.js';
import { parse, evaluate, toTeX, MathError, close, rng, variablesIn } from './mathparse.js';

export const SAMPLES = 24;
export const MIN_VALID = 6;

export function varsOf(spec) { return spec.vars && spec.vars.length ? spec.vars : ['t']; }

export function checkExpression(response, spec) {
  const vars = varsOf(spec);
  let student;
  try { student = parse(String(response), { vars }); }
  catch (e) {
    if (e instanceof MathError && /don't know the name/.test(e.message)) {
      throw new MathError(`${e.message} Use ${vars.join(', ')}${vars.length > 1 ? ' as the variables' : ' as the variable'}, and * for products if a name is unclear.`);
    }
    throw e;
  }
  const answer = parse(String(spec.answer), { vars });
  const [lo, hi] = spec.domain || [-2, 2];
  const tol = Number.isFinite(spec.tol) ? spec.tol : 1e-6;
  const reltol = Number.isFinite(spec.reltol) ? spec.reltol : 1e-6;
  const rand = rng(String(spec.answer) + '|' + vars.join(','));
  let valid = 0, tries = 0, mismatch = 0, studentUndefined = 0;
  while (valid < SAMPLES && tries < SAMPLES * 8) {
    tries++;
    const env = {};
    for (const v of vars) env[v] = lo + (hi - lo) * rand();
    const a = evaluate(answer, env);
    if (!Number.isFinite(a)) continue; // skip where the answer itself is undefined
    const s = evaluate(student, env);
    if (!Number.isFinite(s)) { studentUndefined++; if (studentUndefined > SAMPLES / 4) { mismatch++; break; } continue; }
    valid++;
    if (!close(s, a, tol, reltol)) { mismatch++; break; }
  }
  if (!mismatch && valid >= MIN_VALID) return { correct: true, feedback: '' };
  if (!mismatch && valid < MIN_VALID) {
    return { correct: false, feedback: 'Your expression is undefined at most points where the answer is defined.' };
  }
  const used = [...variablesIn(student)];
  if (!used.length && variablesIn(answer).size) {
    return { correct: false, feedback: `Your answer is a constant, but the answer depends on ${vars.join(', ')}.` };
  }
  return { correct: false, feedback: 'Your expression is not equivalent to the answer. Check the preview to make sure it reads the way you meant.' };
}

registerQuestion('expression', {
  create(el, spec, api) {
    const vars = varsOf(spec);
    this.field = api.textInput({
      label: `Your answer (in ${vars.join(', ')})`,
      placeholder: vars.length === 1 ? `e.g. 2${vars[0]}^2 + sin(${vars[0]})` : '',
      hint: 'Use * ^ / and functions like sqrt, sin, exp, ln. Check the preview.',
      preview: (v) => toTeX(parse(v, { vars })),
    });
    el.append(this.field.el);
  },
  response() { return this.field.input.value; },
  check: checkExpression,
  answerHTML(spec, api) { return api.texToHTML(toTeX(parse(String(spec.answer), { vars: varsOf(spec) }))); },
  reset() { this.field.reset(); },
  invalid(on) { this.field.invalid(on); },
  focus() { this.field.focus(); },
});
