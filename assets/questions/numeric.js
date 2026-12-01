/* numeric: one number. The student may type an expression such as sqrt(2)/2 or 25*sqrt(3).
 * Correct when |student - answer| <= tol + reltol*|answer| (tol absolute by default). */
import { registerQuestion } from './_core.js';
import { parse, evaluate, toTeX, MathError, close, numberFrom } from './mathparse.js';

export function checkNumeric(response, spec) {
  const ans = numberFrom(spec.answer);
  let val;
  try { val = evaluate(parse(String(response), { vars: [] }), {}); }
  catch (e) {
    if (e instanceof MathError && /don't know the name/.test(e.message)) {
      throw new MathError(`${e.message} This answer is a number, so it can't contain variables.`);
    }
    throw e;
  }
  if (!Number.isFinite(val)) return { correct: false, invalid: true, feedback: 'That value is undefined or infinite.' };
  if (close(val, ans, spec.tol, spec.reltol)) return { correct: true, feedback: '' };
  const tolNote = Number.isFinite(spec.tol) ? ` (within ${spec.tol})` : Number.isFinite(spec.reltol) ? ` (within ${spec.reltol * 100}%)` : '';
  const sign = Math.sign(val) !== Math.sign(ans) && ans !== 0 ? ' Check the sign.' : '';
  return { correct: false, feedback: `Your value is about ${round(val)}, which doesn't match${tolNote}.${sign}` };
}
const round = (x) => (Math.abs(x) >= 1e5 || (Math.abs(x) < 1e-4 && x !== 0) ? x.toExponential(3) : String(+x.toPrecision(6)));

registerQuestion('numeric', {
  create(el, spec, api) {
    this.field = api.textInput({
      label: 'Your answer', placeholder: 'e.g. sqrt(2)/2', inputmode: 'text',
      hint: 'A number or an exact expression like sqrt(2)/2.',
      preview: (v) => toTeX(parse(v, { vars: [] })),
    });
    el.append(this.field.el);
  },
  response() { return this.field.input.value; },
  check: checkNumeric,
  reset() { this.field.reset(); },
  invalid(on) { this.field.invalid(on); },
  focus() { this.field.focus(); },
});
