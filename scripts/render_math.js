#!/usr/bin/env node
/**
 * Server-side KaTeX renderer.
 * Reads JSON from stdin: either a bare array of { tex, display } (legacy)
 * or an object { macros, items } where macros is a KaTeX macro map.
 * Writes a JSON array of { ok, html, index } or { ok, error, tex, index }.
 * Any failed item should cause the build to abort.
 */
"use strict";

const katex = require("katex");

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  raw += chunk;
});
process.stdin.on("end", () => {
  let parsed;
  try {
    parsed = JSON.parse(raw || "[]");
  } catch (err) {
    process.stderr.write("render_math.js: invalid JSON on stdin: " + err.message + "\n");
    process.exit(2);
  }

  const defaults = {
    "\\R": "\\mathbb{R}",
    "\\vect": "\\mathbf{#1}",
  };
  let items;
  let macros = Object.assign({}, defaults);
  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (parsed && Array.isArray(parsed.items)) {
    items = parsed.items;
    if (parsed.macros && typeof parsed.macros === "object") {
      macros = Object.assign(macros, parsed.macros);
    }
  } else {
    process.stderr.write("render_math.js: expected an array or {macros, items}\n");
    process.exit(2);
  }

  const out = items.map((item, index) => {
    const tex = item && typeof item.tex === "string" ? item.tex : "";
    const display = !!(item && item.display);
    try {
      const html = katex.renderToString(tex, {
        displayMode: display,
        throwOnError: true,
        strict: "error",
        trust: false,
        output: "htmlAndMathml",
        macros,
      });
      return { ok: true, html, index };
    } catch (err) {
      const loc =
        item && (item.file || item.line)
          ? `${item.file || "?"}:${item.line || "?"}: `
          : "";
      return {
        ok: false,
        index,
        tex,
        display,
        file: item && item.file,
        line: item && item.line,
        error: loc + (err && err.message ? err.message : String(err)),
      };
    }
  });

  process.stdout.write(JSON.stringify(out));
  if (out.some((item) => !item.ok)) {
    // exitCode, not process.exit(): exit() can cut off a large stdout write to a pipe (~64 KB).
    process.exitCode = 1;
  }
});
