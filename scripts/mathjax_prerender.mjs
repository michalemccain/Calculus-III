#!/usr/bin/env node
// Pre-render the MathML in a content fragment with MathJax (Node), at build time.
//   node scripts/mathjax_prerender.mjs <fragment.html>
// This is the standard step for every content file the build writes.
// Each <math>...</math> is replaced by MathJax SVG output (MathJax "newcm" fonts,
// which follow Latin Modern / Computer Modern, the fonts LaTeX uses). The glyph
// outlines are stored once in a hidden SVG cache, so the page needs no MathJax
// script and no math fonts in the browser. The original MathML is kept in a
// hidden element next to each SVG (for accessibility and so the text is unchanged).
// Styling (STIX Two Text, hidden-source rules) lives in assets/style.css.
import fs from "node:fs";
import MathJax from "mathjax";

const [file] = process.argv.slice(2);

await MathJax.init({
  loader: { load: ["input/mml", "output/svg"] },
  svg: { fontCache: "global" },
});
const adaptor = MathJax.startup.adaptor;

let html = fs.readFileSync(file, "utf8");
const maths = html.match(/<math\b[\s\S]*?<\/math>/g) || [];
let errors = 0;
const rendered = [];
for (const mml of maths) {
  const display = /<math\b[^>]*\bdisplay="block"/.test(mml);
  const node = await MathJax.mathml2svgPromise(mml, { display });
  const svg = adaptor.outerHTML(node);
  if (/merror|data-mjx-error/.test(svg)) errors++;
  rendered.push(
    '<span class="mj-prerendered' + (display ? " mj-display" : "") + '">' + svg.replace("<mjx-container ", '<mjx-container aria-hidden="true" ') +
    '<span class="mj-source">' + mml + "</span></span>"
  );
}
let i = 0;
html = html.replace(/<math\b[\s\S]*?<\/math>/g, () => rendered[i++]);

if (maths.length) {
  // Hidden cache of glyph outlines + MathJax's SVG styles.
  const cache = adaptor.outerHTML(adaptor.firstChild(adaptor.body(MathJax.startup.document.document)));
  const styles = adaptor.outerHTML(MathJax.svgStylesheet());
  html = html.replace("</head>", "  " + styles + "\n</head>", 1);
  html = html.replace(/(<body\b[^>]*>)/, "$1\n" + cache, 1);
}
fs.writeFileSync(file, html);
console.log(`prerendered ${maths.length} expressions (${errors} errors) in ${file}`);
if (errors) process.exit(1);
