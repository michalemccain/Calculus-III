/* mc: multiple choice. Single answer (radio buttons) or multi=true (select all that apply, checkboxes).
 * Choices come from the pipeline's <ul class="checkpoint__choices"> (rendered HTML, by order) and
 * spec.choices [{text, correct}] for correctness. */
import { registerQuestion } from './_core.js';

export function correctSet(spec) {
  return (spec.choices || []).map((c, i) => (c && (c.correct === true || c.correct === 'true') ? i : -1)).filter((i) => i >= 0);
}

export function checkMC(response, spec) {
  const want = correctSet(spec);
  const got = [...new Set((Array.isArray(response) ? response : [response]).map(Number))].sort((a, b) => a - b);
  if (!spec.multi) {
    return got.length === 1 && want.includes(got[0])
      ? { correct: true, feedback: '' }
      : { correct: false, feedback: 'That choice is not correct.' };
  }
  const extra = got.filter((i) => !want.includes(i)).length;
  const missing = want.filter((i) => !got.includes(i)).length;
  if (!extra && !missing) return { correct: true, feedback: '' };
  if (extra && missing) return { correct: false, feedback: 'Some of your selections are wrong, and some correct choices are missing.' };
  if (extra) return { correct: false, feedback: `${extra === 1 ? 'One of your selections is' : 'Some of your selections are'} not correct.` };
  return { correct: false, feedback: 'Those are right, but at least one correct choice is missing.' };
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

registerQuestion('mc', {
  async create(el, spec, api) {
    const { h, uid } = api;
    const n = Math.max(api.choiceHTML.length, (spec.choices || []).length);
    const name = uid('tbq-mc');
    const legendText = spec.multi ? 'Select all that apply' : 'Choose one';
    const fs = h('fieldset', { class: 'tb-q__choices', 'aria-describedby': api.promptId || false },
      h('legend', { class: 'tb-q__legend', text: legendText }));
    this.inputs = [];
    this.items = [];
    for (let i = 0; i < n; i++) {
      const id = `${name}-${i}`;
      const input = h('input', { type: spec.multi ? 'checkbox' : 'radio', name, id, value: String(i), class: 'tb-q__choice-input' });
      const body = h('span', { class: 'tb-q__choice-text' });
      if (api.choiceHTML[i] !== undefined) body.innerHTML = api.choiceHTML[i];
      else body.innerHTML = await api.richTeX(spec.choices[i]?.text ?? '');
      const label = h('label', { class: 'tb-q__choice', for: id },
        input, h('span', { class: 'tb-q__choice-letter', 'aria-hidden': 'true', text: LETTERS[i] || String(i + 1) }), body);
      input.addEventListener('change', () => api.setResponse(this.response()));
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); api.submit(); } });
      this.inputs.push(input); this.items.push(label);
      fs.append(label);
    }
    el.append(fs);
  },
  response() { return this.inputs.filter((x) => x.checked).map((x) => Number(x.value)); },
  check: checkMC,
  async answerHTML(spec) {
    const want = correctSet(spec);
    return want.map((i) => LETTERS[i] || String(i + 1)).join(', ') || '\u2014';
  },
  reveal(spec) {
    const want = correctSet(spec);
    this.items.forEach((li, i) => li.classList.toggle('tb-q__choice--answer', want.includes(i)));
  },
  reset() {
    for (const x of this.inputs) x.checked = false;
    for (const li of this.items) li.classList.remove('tb-q__choice--answer');
  },
  focus() { this.inputs[0]?.focus(); },
});
