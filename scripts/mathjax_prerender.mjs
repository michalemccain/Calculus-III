#!/usr/bin/env node
// Pre-render the MathML in a content fragment with MathJax (Node), at build time.
//   node scripts/mathjax_prerender.mjs <fragment.html> <out.html> [--textbook]
// Each <math>...</math> is replaced by MathJax SVG output (MathJax "newcm" fonts,
// which follow Latin Modern / Computer Modern, the fonts LaTeX uses). The glyph
// outlines are stored once in a hidden SVG cache, so the page needs no MathJax
// script and no math fonts in the browser. The original MathML is kept in a
// hidden element next to each SVG so the equations stay machine-readable and
// the text of the page is unchanged.
// --textbook also switches the body and headings to STIX Two Text.
import fs from "node:fs";
import MathJax from "mathjax";

const [input, output, ...flags] = process.argv.slice(2);
const textbook = flags.includes("--textbook");

await MathJax.init({
  loader: { load: ["input/mml", "output/svg"] },
  svg: { fontCache: "global" },
});
const adaptor = MathJax.startup.adaptor;

let html = fs.readFileSync(input, "utf8");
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

// Hidden cache of glyph outlines + MathJax's SVG styles.
const cache = adaptor.outerHTML(adaptor.firstChild(adaptor.body(MathJax.startup.document.document)));
const styles = adaptor.outerHTML(MathJax.svgStylesheet());
const extraCss = `
    /* Pre-rendered MathJax output */
    .mj-source { position: absolute !important; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
    .mj-prerendered { position: relative; }
    .mj-prerendered.mj-display { display: block; }
    .mj-prerendered mjx-container[display] { margin: .2em 0; }
` + (textbook ? `
    /* Textbook look: STIX Two Text for body and headings */
    @font-face { font-family: "STIX Two Text"; src: url("fonts/STIXTwoText-Regular.woff2") format("woff2"); font-weight: 400; font-style: normal; font-display: swap; }
    @font-face { font-family: "STIX Two Text"; src: url("fonts/STIXTwoText-Italic.woff2") format("woff2"); font-weight: 400; font-style: italic; font-display: swap; }
    @font-face { font-family: "STIX Two Text"; src: url("fonts/STIXTwoText-Bold.woff2") format("woff2"); font-weight: 700; font-style: normal; font-display: swap; }
    @font-face { font-family: "STIX Two Text"; src: url("fonts/STIXTwoText-BoldItalic.woff2") format("woff2"); font-weight: 700; font-style: italic; font-display: swap; }
    body { font-family: "STIX Two Text", "STIX Two Math", Georgia, "Times New Roman", serif; font-size: 19px; }
` : "");

html = html.replace("</style>", extraCss + "  </style>\n  " + styles, 1);
html = html.replace(/(<body\b[^>]*>)/, "$1\n" + cache, 1);
html = html.replace(/(<body\b[^>]*class=")([^"]*)"/, textbook ? '$1$2 textbook"' : '$1$2 mathjax"');
fs.writeFileSync(output, html);
console.log(`prerendered ${maths.length} expressions (${errors} errors) -> ${output}`);
if (errors) process.exit(1);
