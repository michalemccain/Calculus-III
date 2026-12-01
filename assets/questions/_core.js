/* Quick Check engine core: registry, lazy type loading, hydration of LaTeX checkpoint markup,
 * the shared Check / Show hint / Reveal answer / Try again UI, and KaTeX helpers.
 * All URLs are relative to this module (GitHub Pages project subpath safe). */
import * as MP from './mathparse.js';

const G = globalThis;
export const TB = G.__TB || (G.__TB = {});

const QTYPES = new Map();
const QLOADING = new Map();
const ALIASES = { 'multiple-choice': 'mc', choice: 'mc', number: 'numeric', expr: 'expression', vec: 'vector' };
const BOXES = new Set();
const STORE_PREFIX = 'tb-q:';

export const DEFAULT_MACROS = {
  // Mirrors content/macros.tex; check_questions.py verifies they stay in sync.
  '\\R': '\\mathbb{R}',
  '\\norm': '\\left\\lVert #1\\right\\rVert',
  '\\vecb': '\\mathbf{#1}',
  '\\abs': '\\left\\lvert #1\\right\\rvert',
};

/* ---------- registry ---------- */
export function registerQuestion(type, def) {
  if (!type || typeof type !== 'string') throw new TypeError('registerQuestion: type must be a string');
  if (!def || typeof def.create !== 'function' || typeof def.check !== 'function') {
    throw new TypeError(`registerQuestion(${type}): def needs create() and check()`);
  }
  QTYPES.set(type, def);
  return def;
}

export function loadQuestionType(type) {
  type = ALIASES[type] || type;
  if (QTYPES.has(type)) return Promise.resolve(QTYPES.get(type));
  if (!/^[a-z][a-z0-9-]*$/.test(type)) return Promise.reject(new Error(`Bad question type "${type}"`));
  if (!QLOADING.has(type)) {
    QLOADING.set(type, import(new URL(`./${type}.js`, import.meta.url).href).then(() => {
      if (!QTYPES.has(type)) throw new Error(`questions/${type}.js did not call registerQuestion('${type}')`);
      return QTYPES.get(type);
    }));
  }
  return QLOADING.get(type);
}

/* ---------- KaTeX ---------- */
let katexP = null;
export function loadKatex() {
  if (G.katex && typeof G.katex.renderToString === 'function') return Promise.resolve(G.katex);
  if (!katexP) katexP = import(new URL('./vendor/katex.mjs', import.meta.url).href).then((m) => m.default || m);
  return katexP;
}

let macrosCache = null;
export function pageMacros() {
  if (macrosCache) return macrosCache;
  let extra = {};
  const el = document.getElementById('tb-tex-macros') || document.getElementById('tb-katex-macros');
  if (el) { try { extra = JSON.parse(el.textContent || '{}'); } catch { /* ignore */ } }
  macrosCache = { ...DEFAULT_MACROS, ...extra };
  return macrosCache;
}

export async function texToHTML(tex, { display = false } = {}) {
  const k = await loadKatex();
  return k.renderToString(String(tex), { throwOnError: false, displayMode: display, macros: { ...pageMacros() }, output: 'htmlAndMathml' });
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* Light text-mode TeX -> HTML for payload strings ("Use $\norm{\vecb v}$ ..."). */
function textModeHTML(s) {
  let out = esc(s)
    .replace(/---/g, '\u2014').replace(/--/g, '\u2013')
    .replace(/``/g, '\u201c').replace(/''/g, '\u201d')
    .replace(/~/g, '\u00a0')
    .replace(/\\%/g, '%').replace(/\\&amp;/g, '&amp;').replace(/\\,/g, '\u2009');
  for (let i = 0; i < 4; i++) {
    out = out.replace(/\\(textbf|emph|textit|texttt|text)\{([^{}]*)\}/g, (m, cmd, body) => {
      const tag = { textbf: 'strong', emph: 'em', textit: 'em', texttt: 'code', text: 'span' }[cmd];
      return `<${tag}>${body}</${tag}>`;
    });
  }
  return out.replace(/\n\s*\n/g, '<br><br>');
}

/* Render mixed text + $math$ / \(math\) / $$display$$ / \[display\]. */
export async function richTeX(src) {
  const s = String(src ?? '');
  const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^$]+?)\$|\\\(([\s\S]+?)\\\)/g;
  let html = '', last = 0, m;
  const jobs = [];
  while ((m = re.exec(s))) {
    html += textModeHTML(s.slice(last, m.index));
    const display = m[1] !== undefined || m[2] !== undefined;
    const tex = (m[1] ?? m[2] ?? m[3] ?? m[4]).trim();
    const key = `\u0000${jobs.length}\u0000`;
    jobs.push(texToHTML(tex, { display }));
    html += key;
    last = re.lastIndex;
  }
  html += textModeHTML(s.slice(last));
  const rendered = await Promise.all(jobs);
  return html.replace(/\u0000(\d+)\u0000/g, (_, i) => rendered[+i]);
}

/* ---------- small DOM helper (no inline styles) ---------- */
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid);
  return el;
}

let uidN = 0;
const uid = (p) => `${p}-${(++uidN).toString(36)}`;

/* ---------- spec normalization ---------- */
export function normalizeSpec(raw = {}) {
  const spec = { ...raw };
  spec.type = ALIASES[spec.type] || spec.type || (Array.isArray(spec.choices) && spec.choices.length ? 'mc' : 'numeric');
  spec.vars = MP.parseList(spec.vars);
  // Options may use scientific notation (tol=1e-6) even though student answers may not.
  const num = (v) => (v === undefined || v === null || v === '' ? undefined
    : /^\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(String(v)) ? Number(v) : MP.numberFrom(v));
  const dom = MP.parseList(spec.domain);
  spec.domain = dom.length === 2 ? dom.map((d) => num(d)) : [-2, 2];
  spec.tol = num(spec.tol);
  spec.reltol = num(spec.reltol);
  spec.multi = spec.multi === true || spec.multi === 'true';
  if (typeof spec.answer === 'string') spec.answer = spec.answer.trim().replace(/^\{([\s\S]*)\}$/, '$1');
  return spec;
}

/* ---------- shared text input with live preview (numeric, expression, vector use it) ---------- */
export function textInput(api, { label = 'Your answer', placeholder = '', preview = null, inputmode = 'text', hint = '' } = {}) {
  const id = uid('tbq-in');
  const input = h('input', {
    id, class: 'tb-q__input', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    inputmode, placeholder, 'aria-describedby': `${id}-help ${id}-prev`,
  });
  const help = h('span', { class: 'tb-q__help', id: `${id}-help`, text: hint });
  const prev = h('div', { class: 'tb-q__preview', id: `${id}-prev`, 'aria-hidden': 'true' });
  const wrap = h('div', { class: 'tb-q__field' },
    h('label', { class: 'tb-q__label', for: id, text: label }),
    input, help, preview ? prev : null);
  let seq = 0;
  const update = async () => {
    api.setResponse(input.value);
    input.removeAttribute('aria-invalid');
    if (!preview) return;
    const my = ++seq;
    const v = input.value.trim();
    if (!v) { prev.replaceChildren(); prev.dataset.state = 'empty'; return; }
    try {
      const tex = preview(v);
      const html = await texToHTML(tex);
      if (my !== seq) return;
      prev.innerHTML = html;
      prev.dataset.state = 'ok';
    } catch (e) {
      if (my !== seq) return;
      prev.replaceChildren(h('span', { class: 'tb-q__preview-error', text: e instanceof MP.MathError ? e.message : 'Keep typing\u2026' }));
      prev.dataset.state = 'error';
    }
  };
  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); api.submit(); } });
  return {
    el: wrap, input,
    reset() { input.value = ''; seq++; prev.replaceChildren(); prev.dataset.state = 'empty'; input.removeAttribute('aria-invalid'); api.setResponse(''); },
    disable(on) { input.readOnly = !!on; },
    focus() { input.focus(); },
    invalid(on) { if (on) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); },
    refresh: update,
  };
}

/* ---------- storage (optional "answered" state) ---------- */
function storeKey(box) {
  const id = box.id || box.dataset.tbQId;
  return id ? `${STORE_PREFIX}${location.pathname}#${id}` : null;
}
function stored(box) { try { const k = storeKey(box); return k ? localStorage.getItem(k) : null; } catch { return null; } }
function store(box, v) { try { const k = storeKey(box); if (k) localStorage.setItem(k, v); } catch { /* private mode */ } }

/* ---------- the Quick Check instance ---------- */
class Question {
  constructor(box, spec, def) {
    this.box = box; this.spec = spec; this.def = def;
    this.inst = Object.create(def);
    this.response = '';
    this.state = 'idle';
  }

  async build() {
    const { box, spec } = this;
    const choicesUl = box.querySelector(':scope > .checkpoint__choices');
    const choiceHTML = choicesUl ? [...choicesUl.children].map((li) => li.innerHTML) : [];
    const prompt = box.querySelector(':scope > .checkpoint__prompt');
    if (prompt && !prompt.id) prompt.id = uid('tbq-prompt');

    const answer = h('div', { class: 'tb-q__answer' });
    const fb = h('div', { class: 'tb-q__feedback', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    const hintBox = h('div', { class: 'tb-q__hint', hidden: true, id: uid('tbq-hint') });
    const revealBox = h('div', { class: 'tb-q__reveal', hidden: true, id: uid('tbq-reveal') });
    const btn = (cls, text, onclick, extra = {}) => h('button', { type: 'button', class: `tb-q__btn ${cls}`, text, onclick, ...extra });
    this.btnCheck = btn('tb-q__btn--check', 'Check', () => this.check());
    this.btnHint = this.hasHint() ? btn('tb-q__btn--hint', 'Show hint', () => this.toggleHint(), { 'aria-expanded': 'false', 'aria-controls': hintBox.id }) : null;
    this.btnReveal = btn('tb-q__btn--reveal', 'Reveal answer', () => this.reveal(), { 'aria-expanded': 'false', 'aria-controls': revealBox.id });
    this.btnRetry = btn('tb-q__btn--retry', 'Try again', () => this.reset(true), { hidden: true });
    const actions = h('div', { class: 'tb-q__actions', role: 'group', 'aria-label': 'Quick Check actions' },
      this.btnCheck, this.btnHint, this.btnReveal, this.btnRetry);
    const ui = h('div', { class: 'tb-q' }, answer, actions, fb, hintBox, revealBox);
    Object.assign(this, { answer, fb, hintBox, revealBox, ui, actions });

    const self = this;
    this.api = {
      spec, box, choiceHTML, promptId: prompt ? prompt.id : null,
      setResponse(v) { self.response = v; if (self.state === 'wrong' || self.state === 'invalid') self.setState('idle', { keepFeedback: true }); },
      submit() { self.check(); },
      textInput: (opts) => textInput(self.api, opts),
      texToHTML, richTeX, h, uid, math: MP,
    };
    this.inst.api = this.api; this.inst.el = answer; this.inst.spec = spec;
    await this.inst.create(answer, spec, this.api);

    box.querySelector(':scope > .checkpoint__soon')?.remove();
    choicesUl?.remove();
    box.append(ui);
    box.classList.add('checkpoint--live');
    box.dataset.tbQ = 'ready';
    if (stored(box) === 'correct') {
      box.dataset.tbQAnswered = 'true';
      fb.replaceChildren(h('span', { class: 'tb-q__note', text: 'You answered this one correctly before.' }));
    }
    this.setState('idle', { keepFeedback: true });
  }

  hasHint() { return !!(this.spec.hint || this.box.querySelector(':scope > template.checkpoint__hint')); }

  setState(state, { keepFeedback = false } = {}) {
    this.state = state;
    this.box.dataset.tbQState = state;
    this.btnRetry.hidden = !(state === 'correct' || state === 'wrong' || state === 'revealed' || state === 'invalid');
    if (!keepFeedback && state === 'idle') { this.fb.replaceChildren(); this.fb.dataset.result = ''; }
  }

  currentResponse() {
    return typeof this.inst.response === 'function' ? this.inst.response() : this.response;
  }

  async check() {
    const resp = this.currentResponse();
    const empty = resp === undefined || resp === null || (typeof resp === 'string' && !resp.trim()) || (Array.isArray(resp) && !resp.length);
    if (empty) {
      this.show('invalid', 'Enter an answer first.', '');
      this.setState('invalid');
      return { correct: false, empty: true };
    }
    let res;
    try {
      res = await this.def.check.call(this.inst, resp, this.spec);
    } catch (e) {
      const msg = e instanceof MP.MathError ? e.message : 'Something went wrong checking that answer.';
      this.inst.invalid?.(true);
      this.show('invalid', "I couldn't read that answer.", msg);
      this.setState('invalid');
      if (!(e instanceof MP.MathError)) console.warn('[tb-questions]', e);
      return { correct: false, error: msg };
    }
    res = res || { correct: false };
    this.inst.invalid?.(false);
    if (res.invalid) {
      this.show('invalid', "I couldn't read that answer.", res.feedback || '');
      this.setState('invalid');
      return res;
    }
    if (res.correct) {
      this.show('correct', 'Correct!', res.feedback || '');
      this.setState('correct');
      store(this.box, 'correct');
    } else {
      this.show('wrong', 'Not quite.', res.feedback || 'Try again, or open the hint.');
      this.setState('wrong');
    }
    this.box.dispatchEvent(new CustomEvent('tb:questioncheck', { bubbles: true, detail: { correct: !!res.correct, response: resp } }));
    return res;
  }

  show(result, head, detail) {
    this.fb.dataset.result = result;
    const icon = h('span', { class: 'tb-q__icon', 'aria-hidden': 'true', text: result === 'correct' ? '\u2713' : result === 'wrong' ? '\u2717' : '!' });
    this.fb.replaceChildren(icon, h('strong', { class: 'tb-q__verdict', text: head }), detail ? ' ' : '', detail ? h('span', { class: 'tb-q__detail', text: detail }) : '');
  }

  async fill(target, cls, tex) {
    if (target.dataset.filled) return;
    const tpl = this.box.querySelector(`:scope > template.${cls}`);
    if (tpl) target.append(tpl.content.cloneNode(true));
    else if (tex) target.innerHTML = await richTeX(tex);
    target.dataset.filled = '1';
  }

  async toggleHint(force) {
    const open = force !== undefined ? force : this.hintBox.hidden;
    if (open) {
      await this.fill(this.hintBox, 'checkpoint__hint', this.spec.hint);
      if (!this.hintBox.querySelector('.tb-q__box-title')) this.hintBox.prepend(h('p', { class: 'tb-q__box-title', text: 'Hint' }));
    }
    this.hintBox.hidden = !open;
    this.btnHint?.setAttribute('aria-expanded', String(open));
    if (this.btnHint) this.btnHint.textContent = open ? 'Hide hint' : 'Show hint';
  }

  async reveal() {
    if (!this.revealBox.dataset.filled) {
      const ansWrap = h('p', { class: 'tb-q__answer-line' }, h('strong', { text: 'Answer: ' }));
      let ansHTML = null;
      try { ansHTML = await this.def.answerHTML?.call(this.inst, this.spec, this.api); } catch { ansHTML = null; }
      if (ansHTML === null || ansHTML === undefined) {
        try { ansHTML = await texToHTML(MP.toTeX(MP.parse(String(this.spec.answer), { vars: this.spec.vars }))); }
        catch { ansHTML = esc(String(this.spec.answer ?? '')); }
      }
      const span = h('span', { class: 'tb-q__answer-value' }); span.innerHTML = ansHTML;
      ansWrap.append(span);
      const expl = h('div', { class: 'tb-q__explanation' });
      await this.fill(expl, 'checkpoint__explanation', this.spec.explanation);
      this.revealBox.replaceChildren(h('p', { class: 'tb-q__box-title', text: 'Answer' }), ansWrap, expl.childNodes.length ? expl : '');
      this.revealBox.dataset.filled = '1';
    }
    this.revealBox.hidden = false;
    this.btnReveal.setAttribute('aria-expanded', 'true');
    this.btnReveal.disabled = true;
    this.inst.reveal?.(this.spec);
    this.setState('revealed');
    this.fb.dataset.result = 'revealed';
    this.fb.replaceChildren(h('span', { class: 'tb-q__detail', text: 'Answer revealed below. Press Try again to work it yourself.' }));
  }

  reset(focus = false) {
    this.inst.reset?.();
    this.response = '';
    this.toggleHint(false);
    this.revealBox.hidden = true;
    this.btnReveal.disabled = false;
    this.btnReveal.setAttribute('aria-expanded', 'false');
    this.setState('idle');
    if (focus) {
      if (typeof this.inst.focus === 'function') this.inst.focus();
      else this.answer.querySelector('input, button, select, textarea')?.focus();
    }
  }
}

/* ---------- hydration ---------- */
function readSpec(box) {
  const raw = box.dataset.checkpoint || box.dataset.tbQuestion || '{}';
  return normalizeSpec(JSON.parse(raw));
}

export async function hydrate(box) {
  if (box.__tbQ || box.dataset.tbQ === 'loading') return box.__tbQ;
  box.dataset.tbQ = 'loading';
  try {
    const spec = readSpec(box);
    const def = await loadQuestionType(spec.type);
    const q = new Question(box, spec, def);
    await q.build();
    box.__tbQ = q;
    BOXES.add(q);
    return q;
  } catch (e) {
    box.dataset.tbQ = 'error';
    console.warn('[tb-questions] could not hydrate', box.id || box, e);
    const soon = box.querySelector(':scope > .checkpoint__soon');
    if (soon) soon.textContent = 'Answer checking is unavailable for this question.';
    return null;
  }
}

let cssDone = false;
function ensureCSS() {
  if (cssDone) return;
  cssDone = true;
  const href = new URL('../questions.css', import.meta.url).href;
  if ([...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => l.href === href)) return;
  document.head.append(h('link', { rel: 'stylesheet', href, 'data-tb-questions': '' }));
}

export function boot(root = document) {
  const boxes = [...root.querySelectorAll('section.checkpoint[data-checkpoint], [data-tb-question]')];
  if (!boxes.length) return Promise.resolve([]);
  ensureCSS();
  return Promise.all(boxes.map(hydrate));
}

export function questionFor(el) { return (el.closest ? el.closest('.checkpoint, [data-tb-question]') : el)?.__tbQ || null; }

for (const [k, v] of Object.entries({
  registerQuestion, loadQuestionType, hydrateQuestion: hydrate, bootQuestions: boot, questionFor,
  questionTypes: () => [...QTYPES.keys()],
  questionUtils: { ...MP, texToHTML, richTeX, loadKatex, normalizeSpec, textInput, h, DEFAULT_MACROS },
})) if (!(k in TB)) TB[k] = v;
