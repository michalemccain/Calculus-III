# Quick Check answer engine

`assets/tb-questions.js` hydrates every Quick Check box the LaTeX pipeline emits. Each box gets an answer field, the buttons **Check**, **Show hint**, **Reveal answer** and **Try again**, and feedback in an `aria-live` region. Everything runs client-side, and every URL is relative (the site lives under a GitHub Pages project subpath). The engine never uses `eval` or `new Function`. Answers are read by its own parser, `assets/questions/mathparse.js`.

| File | Role |
|---|---|
| `assets/tb-questions.js` | entry point (module). Boots on DOMContentLoaded and sets `<html data-tb-questions="ready">` |
| `assets/questions/_core.js` | registry, lazy loading of types, hydration, the shared UI, KaTeX helpers, spec normalization |
| `assets/questions/mathparse.js` | safe tokenizer, parser, evaluator and TeX printer; tolerance and sampling helpers |
| `assets/questions/numeric.js`, `expression.js`, `vector.js`, `mc.js` | one file per question type |
| `assets/questions/vendor/katex.mjs` | vendored KaTeX 0.16.47 ES module (MIT, `LICENSE-katex.txt`), loaded only when needed |
| `assets/questions.css` | styles; reads only the `--q-*` tokens (tb-questions block in `theme.css`) |
| `harness/questions-demo.html` | one box of each type, with the pipeline's exact markup |
| `scripts/check_questions.py` | unit and end-to-end checks |

## Page setup

```html
<link rel="stylesheet" href="assets/katex.min.css">                 <!-- already on every page -->
<script type="module" src="assets/tb-questions.js"></script>       <!-- relative, like tb-controls.js -->
```

`questions.css` is added automatically, relative to the module. The build has to copy `assets/tb-questions.js`, `assets/questions/` (including `vendor/`) and `assets/questions.css` into `site-output/assets/`.

## Authoring syntax (LaTeX)

```latex
\begin{checkpoint}[type=vector, answer={-7, 4}, tol=0.001]
  Find $\overrightarrow{AB}$ for $A = (4, -1)$ and $B = (-3, 3)$.
  \hint{Subtract the coordinates of the tail $A$ from those of the head $B$.}
  \explanation{$\overrightarrow{AB} = \langle -3 - 4,\; 3 - (-1) \rangle = \langle -7, 4 \rangle$.}
\end{checkpoint}
```

| Option | Meaning | Default |
|---|---|---|
| `type` | `numeric`, `expression`, `vector` or `mc` | `mc` if there are `\choice`s, else `numeric` |
| `answer` | in calculator syntax: `sqrt(29)`, `25*sqrt(3)`, `2t cos(t^2)`, `{-7, 4}` | (not used for `mc`) |
| `tol` | absolute tolerance | see below |
| `reltol` | relative tolerance (fraction of the answer). `tol` and `reltol` add: `abs(student - answer) <= tol + reltol*abs(answer)` | |
| `vars` | variables of an expression: `{t}` or `{x, y}` | `t` |
| `domain` | sampling interval for an expression: `{a, b}` (may use `pi`) | `{-2, 2}` |
| `multi` | `true` makes `mc` "select all that apply" (checkboxes) | single choice (radio buttons) |

Inside the environment: the prompt, `\hint{…}`, `\explanation{…}`, and for `mc` one `\choice{…}` per choice, with `\choice*{…}` marking the correct ones.

**Tolerance defaults:**
- **numeric and vector:** about 1e-9, absolute plus relative, so give a `tol` whenever students will type decimals, for example `tol=0.001`.
- **expression:** 1e-6 absolute plus 1e-6 relative at each sample point.

Option values may use scientific notation (`tol=1e-6`). Student answers may not (see below).

### What the pipeline emits (the engine's input)

```html
<section class="checkpoint" id="cp:131-components" data-checkpoint='{"type":"vector","answer":"-7, 4","tol":"0.001","hint":"…TeX…","explanation":"…TeX…","choices":[{"text":"…","correct":true}],"multi":true}'>
  <h3 class="checkpoint__heading"><span class="env-label env-label--checkpoint">Quick Check 1</span></h3>
  <div class="checkpoint__prompt">…rendered prompt…</div>
  <ul class="checkpoint__choices"><li>…rendered choice…</li>…</ul>      <!-- mc only -->
  <p class="checkpoint__soon">Interactive answer checking coming soon</p>
</section>
```

What the engine does with this markup:
- **The "coming soon" note:** removed once the box is hydrated. If hydration fails, its text changes to say checking is unavailable.
- **Choices:** the `<li>` HTML becomes the labels of the radio buttons or checkboxes, matched to `choices[i].correct` by order.
- **Hint and explanation:** rendered client-side from the payload TeX with KaTeX. Text-mode `\textbf`, `\emph`, `\texttt`, `~`, `--` and `---` are handled.
- **Optional server-rendered versions:** if the box contains `<template class="checkpoint__hint">…</template>` or `<template class="checkpoint__explanation">…</template>`, those are used instead (this is preferred, see the report).
- **Macros:** `\vecb`, `\norm`, `\abs` and `\R` are built in, matching `content/macros.tex`, and the check fails if the two drift. A page can add more with `<script type="application/json" id="tb-tex-macros">{"\\foo": "…"}</script>`.
- **Other elements:** any element with `data-tb-question='{…same JSON…}'` is hydrated too.

## Calculator syntax (what students type)

- **Operators:** `+ - * / ^`. `**` also works for powers.
- **Grouping:** parentheses; `[ ]` and `{ }` also group.
- **Unicode:** `− × · ÷ π √` are accepted.
- **Functions:** `sqrt sin cos tan sec csc cot asin acos atan arcsin arccos arctan sinh cosh tanh exp ln log abs`.
  - `log` is base 10 and `ln` is natural.
  - Parentheses are optional: `sin t`, `sin 2t` = sin(2t), `sin^2 t` = (sin t)², and `sin t cos t` = (sin t)(cos t).
- **Constants:** `pi`, `e`.
- **Implicit multiplication:** `2t`, `3(t+1)`, `(t+1)(t-1)`, `2pi`, `t sin t`, and `tsint` (names are split by longest match), and `xy` when both are variables.
- **Precedence:** `^` is right-associative and binds tighter than unary minus (`-t^2` = −(t²); `2^-1` works). Implicit and explicit products have the same precedence, read left to right (`1/2t` = (1/2)·t). The live KaTeX preview under the box shows how the answer was read.
- **Not accepted:**
  - Scientific notation: `1e-3` reads as 1·e − 3.
  - Commas outside vectors.
  - Two numbers in a row: `2 3`.
  - Unknown names. The message names the allowed variables.
- **Error messages:** errors come back as `MathError` with a student-friendly message ("A closing parenthesis ")" is missing.").

## How each type checks

- **numeric:** the student's answer may be an exact expression (`sqrt(2)/2`). It's evaluated with no variables and compared within `tol`/`reltol`. A non-finite value (`1/0`) is flagged as unreadable. A wrong answer reports the student's value, the tolerance, and a sign hint when the sign is wrong.
- **expression:** both formulas are parsed with `vars` and compared at 24 points sampled uniformly from `domain` with a seeded PRNG, so a given answer always gets the same points.
  - **Points the answer can't use:** points where the answer itself is NaN or ±Inf are skipped.
  - **Points the student's formula can't use:** if the student's formula is undefined at more than a quarter of the remaining points, it is wrong (so `2 ln(t)` ≠ `ln(t^2)` on [−2, 2], but they are equal on `domain={0.1,3}`).
  - **Minimum:** at least 6 valid points are needed.
  - **Feedback** mentions a constant answer when the expected one varies.
- **vector:** accepts `<a, b>`, `⟨a, b⟩`, `(a, b)`, `[a, b]` or `a, b`, with any number of components, each of which may be an expression. It reports a component-count mismatch, or which components are off.
- **mc:**
  - **Single choice:** exactly one correct choice must be selected.
  - **`multi=true`:** the selected set must equal the correct set. Feedback says whether something wrong is selected, something correct is missing, or both.
  - **Reveal:** outlines the correct choices.

## UI behavior

- **Check:** the result goes into the `role="status"` / `aria-live="polite"` region, with an icon, "Correct!" or "Not quite.", and type-specific feedback.
  - **Enter:** pressing Enter in the input checks.
  - **Empty or unreadable answers:** shown as "invalid" with a message, and the input gets `aria-invalid`.
- **Show hint / Hide hint:** has `aria-expanded` and `aria-controls`. Shown only when there is a hint.
- **Reveal answer:** shows the answer (rendered with KaTeX) and the explanation, outlines the correct mc choices, and is disabled until Try again.
- **Try again:** appears after any check or reveal. It clears the input, feedback, hint and reveal, and focuses the input.
- **State attribute:** the box exposes `data-tb-q-state="idle|correct|wrong|invalid|revealed"`, used by the tests and available for styling.
- **Saved state:** a correct answer is remembered in `localStorage` (`tb-q:<path>#<id>`). Next visit the box says "You answered this one correctly before." It is optional, and the box works the same in private mode.
- **Targets and input:** every target (buttons, the input, whole choice rows) is at least 44 px. Focus rings use `--q-focus`. The inputs use a font size of at least 16 px, so iOS doesn't zoom.
- **Theming:** all colors, spacing and sizes come from the `--q-*` tokens in the tb-questions block of `theme.css`.

## API

```js
import { TB } from './assets/tb-questions.js';     // TB is the same object tb-controls.js uses
TB.registerQuestion(type, def);
TB.loadQuestionType(type);        // import('./questions/<type>.js') relative to the engine
TB.hydrateQuestion(el); TB.bootQuestions(root); TB.questionFor(el);
TB.questionUtils                  // parse, evaluate, toTeX, compile, close, rng, splitTopLevel, parseList,
                                  // numberFrom, MathError, texToHTML, richTeX, loadKatex, normalizeSpec, textInput, h
```

`def`:

| Member | Required | Meaning |
|---|---|---|
| `create(el, spec, api)` | yes | build the answer UI inside `el` (may be async). `this` is a per-box instance (`Object.create(def)`) |
| `check(response, spec)` | yes | returns `{ correct, feedback }`. Throw `MathError(message)` or return `{ invalid: true, feedback }` for unreadable input. It may be async |
| `reset()` | recommended | clear the UI (Try again) |
| `response()` | optional | return the current response. Otherwise the core uses the last value passed to `api.setResponse` |
| `answerHTML(spec, api)` | optional | HTML for "Answer:" on reveal (the default renders `spec.answer` through `toTeX`) |
| `reveal(spec)` | optional | extra reveal behavior (mc outlines the correct choices) |
| `invalid(on)`, `focus()` | optional | mark the input invalid, and focus it after Try again |

`spec` is normalized:
- `vars` becomes an array.
- `domain` becomes `[a, b]` as numbers.
- `tol` and `reltol` become numbers or `undefined`.
- `multi` becomes a boolean.
- Outer braces are stripped from `answer`.
- Unknown keys pass through, so a new type can read its own options.

`api`: `spec`, `box`, `choiceHTML[]` (the pipeline's rendered `<li>` HTML), `promptId`, `setResponse(v)`, `submit()`, `textInput({label, placeholder, hint, preview(v) -> TeX, inputmode})`, which returns `{el, input, reset, focus, invalid, disable}` (a labelled 44 px input with a live KaTeX preview and Enter to submit), plus `texToHTML(tex)`, `richTeX(text)`, `h(tag, attrs, ...kids)`, `uid(prefix)` and `math` (the parser module).

Events: after each check the box fires `tb:questioncheck` (bubbles) with `{ correct, response }`.

## Adding a question type

Add **one file**, `assets/questions/<type>.js`. Lowercase letters, digits and hyphens. The engine imports it the first time a box uses `type=<type>`.

```js
// assets/questions/interval.js: answers like [1, 3) or (-inf, 2]
import { registerQuestion } from './_core.js';
import { MathError, numberFrom, close } from './mathparse.js';

function parseInterval(s) {
  const m = /^\s*([[(])\s*(.+?)\s*,\s*(.+?)\s*([\])])\s*$/.exec(s);
  if (!m) throw new MathError('Write an interval like [1, 3) or (-inf, 2].');
  const end = (x) => (/^-?inf/.test(x) ? (x.startsWith('-') ? -Infinity : Infinity) : numberFrom(x));
  return { lo: end(m[2]), hi: end(m[3]), lc: m[1] === '[', rc: m[4] === ']' };
}

registerQuestion('interval', {
  create(el, spec, api) {
    this.field = api.textInput({ label: 'Your interval', placeholder: 'e.g. [1, 3)', hint: 'Use [ ] for closed ends, ( ) for open ends.' });
    el.append(this.field.el);
  },
  response() { return this.field.input.value; },
  check(resp, spec) {
    const a = parseInterval(String(spec.answer)), s = parseInterval(resp);
    const eq = (x, y) => (x === y) || close(x, y, spec.tol, spec.reltol);
    if (!eq(s.lo, a.lo) || !eq(s.hi, a.hi)) return { correct: false, feedback: 'The endpoints are not right.' };
    if (s.lc !== a.lc || s.rc !== a.rc) return { correct: false, feedback: 'Right endpoints; check which ends are included.' };
    return { correct: true };
  },
  reset() { this.field.reset(); },
  invalid(on) { this.field.invalid(on); },
  focus() { this.field.focus(); },
});
```

Then author `\begin{checkpoint}[type=interval, answer={[1, 3)}]`. Add unit cases for the new checker to `CHECK_CASES` in `scripts/check_questions.py` (it imports `assets/questions/<type>.js` and calls the exported check function; export one as the built-in types do). Add a box to `harness/questions-demo.html` for the end-to-end run.

## Testing

```bash
venv/bin/python scripts/check_questions.py        # exit 0 = pass; TB_ONLY=desktop,phone limits viewports
```

- **Unit tests:** run in Chromium against the real modules.
  - Parser: values, precedence, implicit multiplication, unicode, safety against names such as `constructor` or `__proto__`.
  - Error messages, `toTeX` output, and that every preview renders in KaTeX.
  - Over 50 checker cases across the four types, including tolerance edges, domains, undefined points, vector formats and mc sets.
  - Spec normalization, macro sync with `content/macros.tex`, rich TeX, and the registry.
- **End to end:** runs on the harness and on every built page with a checkpoint, at desktop, iPad 10 portrait (820×1180, touch) and phone (390×844, touch):
  - a correct answer is marked correct, with the KaTeX preview
  - Try again resets and focuses the input
  - a wrong answer is marked wrong (submitted with Enter on desktop)
  - unreadable and empty answers are flagged
  - the hint opens and closes, including by keyboard
  - reveal shows the answer and explanation with no KaTeX errors
  - every target is at least 44 px
  - a full reset, and no console errors
- **Pages not yet loading the engine:** a built page that doesn't load `tb-questions.js` is tested on a temporary overlay copy of `site-output` with the engine injected, and the run notes it.
- **Static checks:** no inline styles, no hard-coded colors, no `eval` or `Function`, no root-absolute URLs.
- **Screenshots:** `screenshots-review/quick-check--<viewport>--correct.png` and `--wrong.png`.
