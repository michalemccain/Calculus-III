/**
 * Search: client-side, no server, no third-party code.
 * Opens from the header magnifier, "/" (when not typing), or Ctrl/Cmd-K.
 * The index (search-index.json, built by scripts/build.py) loads on first open.
 * Matching: whole words, word starts (prefix), and near misses (typos), over
 * titles and text; results are grouped by type with the matched words marked.
 * Display equations in a result are drawn with KaTeX when they scroll into view.
 */
(function () {
  "use strict";

  var script = document.querySelector("script[data-index]");
  var root = document.querySelector("[data-search]");
  if (!script || !root) return;

  var INDEX_URL = new URL(script.getAttribute("data-index"), location.href).href;
  var KATEX_URL = new URL(script.getAttribute("data-katex"), location.href).href;
  var HIT_KEY = "tb-search-hit";

  var cssNum = function (name, fallback) {
    var v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));
    return isFinite(v) ? v : fallback;
  };
  var DEBOUNCE = cssNum("--set-search-debounce", 120);
  var MAX_RESULTS = cssNum("--set-search-max-results", 40);

  var input = root.querySelector("[data-search-input]");
  var statusEl = root.querySelector("[data-search-status]");
  var body = root.querySelector("[data-search-body]");
  var hint = root.querySelector("[data-search-hint]");
  var list = root.querySelector("[data-search-results]");
  var dialog = root.querySelector(".search__dialog");
  var openers = Array.prototype.slice.call(document.querySelectorAll("[data-search-open]"));

  var TYPES = {
    M: { label: "Terms", order: 0, weight: 1.25 },
    D: { label: "Definitions", order: 1, weight: 1.2 },
    T: { label: "Theorems", order: 2, weight: 1.15 },
    S: { label: "Sections", order: 3, weight: 1.0 },
    E: { label: "Examples", order: 4, weight: 1.0 },
    N: { label: "Notes and projects", order: 5, weight: 0.9 },
    F: { label: "Figures", order: 6, weight: 0.85 }
  };
  var STOP = { the: 1, a: 1, an: 1, of: 1, and: 1, or: 1, to: 1, in: 1, for: 1, is: 1, on: 1, by: 1, with: 1 };
  var W_TITLE = 5;
  var W_TEXT = 1;

  /* ---------- text helpers ---------- */

  function norm(s) {
    return String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }

  function stem(w) {
    if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + "y";
    if (w.length > 4 && /(x|ch|sh|ss)es$/.test(w)) return w.slice(0, -2);
    if (w.length > 3 && /s$/.test(w) && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
    return w;
  }

  function words(s) {
    var m = norm(s).match(/[\p{L}\p{N}]+/gu);
    return m || [];
  }

  function tokens(s) {
    return words(s).map(stem);
  }

  /* Edit distance (insert, delete, swap, replace), giving up once it must exceed max. */
  function within(a, b, max) {
    var la = a.length, lb = b.length;
    if (Math.abs(la - lb) > max) return false;
    var older = null, prev = [], i, j;
    for (j = 0; j <= lb; j++) prev[j] = j;
    for (i = 1; i <= la; i++) {
      var cur = [i], rowMin = i;
      for (j = 1; j <= lb; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        var v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (older && i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) {
          v = Math.min(v, older[j - 2] + 1);
        }
        cur[j] = v;
        if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return false;
      older = prev;
      prev = cur;
    }
    return prev[lb] <= max;
  }

  /* ---------- index ---------- */

  var recs = null;        // records, each with token arrays
  var postings = null;    // token -> array of (record * 2 + field)
  var vocab = null;       // sorted token list
  var loadPromise = null;

  function buildIndex(data) {
    recs = data.r || [];
    postings = new Map();
    var add = function (tok, id) {
      var arr = postings.get(tok);
      if (!arr) { arr = []; postings.set(tok, arr); }
      if (arr[arr.length - 1] !== id) arr.push(id);
    };
    recs.forEach(function (r, i) {
      r.nt = norm(r.t);
      r.tt = tokens(r.t);
      r.tt.forEach(function (t) { add(t, i * 2); });
      tokens(r.x || "").forEach(function (t) { add(t, i * 2 + 1); });
    });
    vocab = Array.from(postings.keys()).sort();
  }

  function loadIndex() {
    if (loadPromise) return loadPromise;
    loadPromise = fetch(INDEX_URL, { credentials: "same-origin" })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) { buildIndex(data); })
      .catch(function (err) {
        loadPromise = null;
        throw err;
      });
    return loadPromise;
  }

  /* First index in the sorted vocabulary that is >= prefix. */
  function lowerBound(prefix) {
    var lo = 0, hi = vocab.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (vocab[mid] < prefix) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  function expand(term, isLast) {
    var out = new Map();
    if (postings.has(term)) out.set(term, 1);
    if (term.length >= 3 || isLast) {
      var n = 0;
      for (var i = lowerBound(term); i < vocab.length && vocab[i].indexOf(term) === 0 && n < 200; i++, n++) {
        if (!out.has(vocab[i])) out.set(vocab[i], 0.7);
      }
    }
    if (term.length >= 4) {
      var max = term.length >= 8 ? 2 : 1;
      for (var k = 0; k < vocab.length; k++) {
        var tok = vocab[k];
        if (out.has(tok) || tok.charCodeAt(0) !== term.charCodeAt(0)) continue;
        if (Math.abs(tok.length - term.length) > max) continue;
        if (within(term, tok, max)) out.set(tok, 0.4);
      }
    }
    return out;
  }

  /* Returns { results: [{rec, score}], marks: Set of stems to highlight }. */
  function search(query) {
    var all = tokens(query);
    var terms = all.filter(function (t) { return !STOP[t]; });
    if (!terms.length) terms = all;
    if (!terms.length) return { results: [], marks: new Set() };

    var marks = new Set();
    var perTerm = terms.map(function (term, ti) {
      var matches = expand(term, ti === terms.length - 1);
      var best = new Map();
      matches.forEach(function (q, tok) {
        marks.add(tok);
        var arr = postings.get(tok) || [];
        for (var i = 0; i < arr.length; i++) {
          var id = arr[i] >> 1;
          var s = q * ((arr[i] & 1) ? W_TEXT : W_TITLE);
          if (!best.has(id) || best.get(id) < s) best.set(id, s);
        }
      });
      return best;
    });

    var phrase = norm(words(query).join(" "));
    var scored = [];
    var candidates = perTerm[0];
    candidates.forEach(function (_, id) {
      var total = 0, hits = 0;
      for (var t = 0; t < perTerm.length; t++) {
        var s = perTerm[t].get(id);
        if (s !== undefined) { total += s; hits++; }
      }
      if (hits < perTerm.length) return;
      scored.push([id, total]);
    });
    if (perTerm.length > 1 && !scored.length) {
      // Nothing has every word: show records with most of them, ranked lower.
      var seen = new Map();
      perTerm.forEach(function (m) { m.forEach(function (s, id) { var e = seen.get(id) || [0, 0]; e[0] += s; e[1]++; seen.set(id, e); }); });
      seen.forEach(function (e, id) { if (e[1] >= Math.ceil(perTerm.length / 2)) scored.push([id, e[0] * 0.5]); });
    }

    var results = scored.map(function (pair) {
      var r = recs[pair[0]], score = pair[1];
      var type = TYPES[r.y] || TYPES.S;
      if (phrase) {
        var tNorm = words(r.t).join(" ");
        if (tNorm.indexOf(phrase) !== -1) score += 6;
        if (tNorm.indexOf(phrase) === 0) score += 3;
        else if (norm(r.x || "").indexOf(phrase) !== -1) score += 2;
        else if (words(r.x || "").join(" ").indexOf(phrase) !== -1) score += 2;
      }
      if (r.tt.length) score += Math.min(2, 8 / r.tt.length) * 0.25;   // shorter titles that match are a touch better
      return { rec: r, id: pair[0], score: score * type.weight };
    });
    results.sort(function (a, b) { return b.score - a.score || a.id - b.id; });
    return { results: results.slice(0, MAX_RESULTS), marks: marks };
  }

  /* ---------- rendering ---------- */

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  /* Text with matched words wrapped in <mark>. */
  function marked(text, marks, container) {
    var re = /[\p{L}\p{N}]+/gu, last = 0, m;
    while ((m = re.exec(text))) {
      var w = stem(norm(m[0]));
      if (marks.has(w) || marks.has(norm(m[0]))) {
        if (m.index > last) container.appendChild(document.createTextNode(text.slice(last, m.index)));
        var mk = document.createElement("mark");
        mk.textContent = m[0];
        container.appendChild(mk);
        last = m.index + m[0].length;
      }
    }
    if (last < text.length) container.appendChild(document.createTextNode(text.slice(last)));
    return container;
  }

  function snippet(text, marks) {
    if (!text) return "";
    var LEN = 150;
    if (text.length <= LEN) return text;
    var re = /[\p{L}\p{N}]+/gu, m, first = -1;
    while ((m = re.exec(text))) {
      if (marks.has(stem(norm(m[0])))) { first = m.index; break; }
    }
    if (first < 0 || first < LEN * 0.4) return text.slice(0, LEN).replace(/\s+\S*$/, "") + "…";
    var start = Math.max(0, first - 40);
    var cut = text.indexOf(" ", start);
    if (cut !== -1 && cut < first) start = cut + 1;
    var end = Math.min(text.length, start + LEN);
    var piece = text.slice(start, end);
    return "…" + piece + (end < text.length ? "…" : "");
  }

  var eqObserver = null;
  var katexPromise = null;
  var macros = null;

  function loadKatex() {
    if (!katexPromise) {
      katexPromise = import(KATEX_URL).then(function (m) { return m.default || m; });
    }
    return katexPromise;
  }

  function texMacros() {
    if (macros) return macros;
    macros = {};
    try {
      var node = document.getElementById("tb-tex-macros");
      if (node) macros = JSON.parse(node.textContent) || {};
    } catch (e) { macros = {}; }
    return macros;
  }

  function drawEquation(node) {
    if (node.getAttribute("data-drawn")) return;
    node.setAttribute("data-drawn", "1");
    var tex = node.getAttribute("data-tex");
    loadKatex().then(function (katex) {
      try {
        katex.render(tex, node, {
          displayMode: true,
          throwOnError: false,
          output: "html",
          macros: Object.assign({}, texMacros())
        });
      } catch (e) {
        node.textContent = "";
        node.appendChild(el("code", "", tex));
      }
    }).catch(function () {
      node.textContent = "";
      node.appendChild(el("code", "", tex));
    });
  }

  function watchEquations() {
    if (eqObserver) eqObserver.disconnect();
    var nodes = list.querySelectorAll(".search__eq");
    if (!nodes.length) return;
    if (!("IntersectionObserver" in window)) {
      Array.prototype.forEach.call(nodes, drawEquation);
      return;
    }
    eqObserver = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          eqObserver.unobserve(entry.target);
          drawEquation(entry.target);
        }
      });
    }, { root: body, rootMargin: "120px 0px" });
    Array.prototype.forEach.call(nodes, function (n) { eqObserver.observe(n); });
  }

  var options = [];     // flat list of result anchors, in display order
  var active = -1;
  var groupSeq = 0;

  function render(found, query) {
    list.textContent = "";
    options = [];
    active = -1;
    input.setAttribute("aria-activedescendant", "");
    var results = found.results;
    if (!results.length) {
      list.hidden = true;
      input.setAttribute("aria-expanded", "false");
      return;
    }
    // Groups by type, ordered by their best result.
    var groups = {};
    results.forEach(function (r) {
      var y = TYPES[r.rec.y] ? r.rec.y : "S";
      (groups[y] = groups[y] || []).push(r);
    });
    var order = Object.keys(groups).sort(function (a, b) {
      return groups[b][0].score - groups[a][0].score || TYPES[a].order - TYPES[b].order;
    });
    var frag = document.createDocumentFragment();
    order.forEach(function (y) {
      var gid = "search-group-" + (++groupSeq);
      var group = el("div", "search__group");
      group.setAttribute("role", "group");
      group.setAttribute("aria-labelledby", gid);
      var label = el("p", "search__group-label", TYPES[y].label);
      label.id = gid;
      group.appendChild(label);
      groups[y].forEach(function (r) {
        var rec = r.rec;
        var a = document.createElement("a");
        a.className = "search__item";
        a.id = "search-opt-" + options.length;
        a.setAttribute("role", "option");
        a.setAttribute("aria-selected", "false");
        a.tabIndex = -1;
        a.href = new URL(rec.u, INDEX_URL).href;
        a.setAttribute("data-url", rec.u);
        var title = el("span", "search__result-title");
        marked(rec.t, found.marks, title);
        if (rec.d) {
          var d = el("span", "search__draft", "Draft");
          d.title = "Draft section: shown on the preview site only";
          title.appendChild(d);
        }
        a.appendChild(title);
        if (rec.b) a.appendChild(el("span", "search__crumb", rec.b));
        var snip = snippet(rec.x || "", found.marks);
        if (snip) a.appendChild(marked(snip, found.marks, el("span", "search__snippet")));
        if (rec.e && rec.e.length) {
          var eqs = el("span", "search__eqs");
          rec.e.slice(0, 2).forEach(function (tex) {
            var q = el("span", "search__eq");
            q.setAttribute("data-tex", tex);
            q.setAttribute("aria-label", "Equation");
            eqs.appendChild(q);
          });
          a.appendChild(eqs);
        }
        group.appendChild(a);
        options.push(a);
      });
      frag.appendChild(group);
    });
    list.appendChild(frag);
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    setActive(0, false);
    body.scrollTop = 0;
    watchEquations();
  }

  function setActive(i, scroll) {
    if (!options.length) return;
    if (i < 0) i = options.length - 1;
    if (i >= options.length) i = 0;
    if (active >= 0 && options[active]) options[active].setAttribute("aria-selected", "false");
    active = i;
    var o = options[i];
    o.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", o.id);
    if (scroll !== false) {
      var top = o.offsetTop - list.offsetTop, bottom = top + o.offsetHeight;
      var pad = 40;
      if (top - pad < body.scrollTop) body.scrollTop = Math.max(0, top - pad - 24);
      else if (bottom + pad > body.scrollTop + body.clientHeight) body.scrollTop = bottom + pad - body.clientHeight;
    }
  }

  function say(text) {
    statusEl.textContent = text;
  }

  var timer = null;
  var lastQuery = null;

  function run() {
    var q = input.value.trim();
    if (q === lastQuery) return;
    lastQuery = q;
    if (!q) {
      list.textContent = "";
      list.hidden = true;
      hint.hidden = false;
      options = [];
      active = -1;
      input.setAttribute("aria-expanded", "false");
      input.setAttribute("aria-activedescendant", "");
      say("");
      return;
    }
    hint.hidden = true;
    if (!recs) {
      say("Loading the search index…");
      loadIndex().then(function () { lastQuery = null; run(); }, function () {
        say("The search index could not load. Check your connection and try again.");
      });
      return;
    }
    var found = search(q);
    render(found, q);
    if (!recs.length) {
      say("There is nothing to search yet: sections appear here as they are published.");
    } else if (!found.results.length) {
      say("No results for “" + q + "”. Try a shorter word, or a word from the title.");
    } else {
      var n = found.results.length;
      say(n + (n === 1 ? " result" : " results") + " for “" + q + "”");
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(run, DEBOUNCE);
  }

  /* ---------- open / close ---------- */

  var opener = null;
  function isOpen() { return !root.hidden; }

  function open(from) {
    if (isOpen()) { input.focus(); input.select(); return; }
    opener = from || document.activeElement;
    root.hidden = false;
    document.documentElement.classList.add("search-open");
    openers.forEach(function (b) { b.setAttribute("aria-expanded", "true"); });
    input.focus();
    input.select();
    loadIndex().then(function () {
      if (input.value.trim()) { lastQuery = null; run(); }
    }, function () {
      if (input.value.trim()) say("The search index could not load. Check your connection and try again.");
    });
  }

  function close(restore) {
    if (!isOpen()) return;
    root.hidden = true;
    document.documentElement.classList.remove("search-open");
    openers.forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
    if (restore !== false && opener && typeof opener.focus === "function" && document.contains(opener)) opener.focus();
    opener = null;
  }

  openers.forEach(function (b) {
    b.setAttribute("aria-expanded", "false");
    b.addEventListener("click", function () { isOpen() ? close() : open(b); });
  });
  Array.prototype.forEach.call(root.querySelectorAll("[data-search-close]"), function (b) {
    b.addEventListener("click", function () { close(); });
  });
  Array.prototype.forEach.call(root.querySelectorAll("[data-search-chip]"), function (b) {
    b.addEventListener("click", function () {
      input.value = b.getAttribute("data-search-chip");
      input.focus();
      lastQuery = null;
      run();
    });
  });

  input.addEventListener("input", schedule);

  function isTyping(target) {
    if (!target || !target.tagName) return false;
    var tag = target.tagName.toLowerCase();
    return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
  }

  function focusables() {
    return Array.prototype.filter.call(
      dialog.querySelectorAll("input, button, [href]:not([tabindex='-1']), [tabindex]:not([tabindex='-1'])"),
      function (n) { return !n.disabled && n.offsetParent !== null && !n.closest("[hidden]"); }
    );
  }

  /* Window capture so this runs before the Contents drawer / popover Escape handlers. */
  window.addEventListener("keydown", function (event) {
    var key = event.key;
    if (!isOpen()) {
      if (key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target)) {
        event.preventDefault();
        open(document.activeElement);
      } else if ((key === "k" || key === "K") && (event.ctrlKey || event.metaKey) && !event.altKey) {
        event.preventDefault();
        open(document.activeElement);
      }
      return;
    }
    if (key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    } else if ((key === "k" || key === "K") && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      close();
    } else if (key === "ArrowDown") {
      event.preventDefault();
      if (options.length) setActive(active + 1);
    } else if (key === "ArrowUp") {
      event.preventDefault();
      if (options.length) setActive(active - 1);
    } else if (key === "Home" && event.target === input && event.ctrlKey && options.length) {
      event.preventDefault();
      setActive(0);
    } else if (key === "End" && event.target === input && event.ctrlKey && options.length) {
      event.preventDefault();
      setActive(options.length - 1);
    } else if (key === "Enter" && event.target === input) {
      event.preventDefault();
      clearTimeout(timer);
      if (input.value.trim() !== lastQuery) run();
      if (options[active]) go(options[active], event);
    } else if (key === "Tab") {
      var f = focusables();
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }
  }, true);

  /* ---------- going to a result ---------- */

  function go(a, event) {
    var url = new URL(a.getAttribute("data-url"), INDEX_URL);
    var hash = url.hash ? decodeURIComponent(url.hash.slice(1)) : "";
    var here = new URL(location.href);
    var samePage = url.pathname === here.pathname || (url.pathname.replace(/\/$/, "") === here.pathname.replace(/\/index\.html$/, "").replace(/\/$/, ""));
    if (event && (event.ctrlKey || event.metaKey || event.shiftKey || event.button === 1)) {
      window.open(url.href, "_blank", "noopener");
      return;
    }
    if (samePage && hash && document.getElementById(hash)) {
      close(false);
      history.pushState(null, "", url.hash);
      jumpTo(hash);
      return;
    }
    if (hash) {
      try { sessionStorage.setItem(HIT_KEY, hash); } catch (e) { /* the page still opens at the anchor */ }
    }
    location.href = url.href;
  }

  list.addEventListener("click", function (event) {
    var a = event.target.closest && event.target.closest(".search__item");
    if (!a) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button === 1) return;   // new tab: let the link work
    event.preventDefault();
    setActive(options.indexOf(a), false);
    go(a, null);
  });

  list.addEventListener("mousemove", function (event) {
    var a = event.target.closest && event.target.closest(".search__item");
    if (a && options[active] !== a) setActive(options.indexOf(a), false);
  });

  /* Open any collapsed Example/Exercise panel around the target, scroll to it, and flash it. */
  function jumpTo(id) {
    var target = document.getElementById(id);
    if (!target) return;
    var hidden = target.closest("[hidden]");
    if (hidden) {
      var box = hidden.closest(".box");
      var toggle = box && box.querySelector("[data-box-toggle]");
      if (toggle && toggle.getAttribute("aria-expanded") !== "true") toggle.click();
    }
    var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    target.classList.remove("search-hit");
    void target.offsetWidth;
    target.classList.add("search-hit");
    var ms = cssNum("--set-search-hit-duration", 2.4) * 1000 + 200;
    setTimeout(function () { target.classList.remove("search-hit"); }, ms);
  }

  /* Arrived from a result on another page. */
  (function onLoad() {
    var id = null;
    try {
      id = sessionStorage.getItem(HIT_KEY);
      sessionStorage.removeItem(HIT_KEY);
    } catch (e) { /* ignore */ }
    if (!id || location.hash.slice(1) !== id) return;
    var run = function () { jumpTo(id); };
    if (document.readyState === "complete") setTimeout(run, 60);
    else window.addEventListener("load", function () { setTimeout(run, 60); });
  })();
})();
