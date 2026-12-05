/**
 * Collapsible table of contents (desktop sidebar and phone drawer),
 * click-to-toggle section subsections, and help tips.
 * Keyboard: Enter/Space toggles, Escape closes, Tab moves focus.
 * Touch: tap to toggle; tap outside to close.
 * Mouse: click to toggle. Hover is never used to expand sections.
 */
(function () {
  "use strict";

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function $$(sel, root) {
    return Array.from((root || document).querySelectorAll(sel));
  }

  /* ---------- Table of contents ----------
   * One toggle button (data-toc-toggle) serves both layouts:
   *  - 1200px and wider: the sidebar is persistent and pinned; the Contents
   *    button collapses it (slides it left) and restores it. Default is open.
   *    The choice is remembered in localStorage; a tiny script in <head>
   *    re-applies it before first paint so there is no flash.
   *  - Narrower: the sidebar is an off-canvas drawer; the button opens it.
   *    The drawer always starts closed on a new page and is not remembered.
   */

  const STORAGE_KEY = "tb-toc-collapsed";
  const root = document.documentElement;
  const toc = $("#toc");
  const tocToggle = $("[data-toc-toggle]");
  const tocClose = $("[data-toc-close]");
  const tocBackdrop = $("[data-toc-backdrop]");
  const desktopQuery = window.matchMedia("(min-width: 1200px)");

  function isDesktop() {
    return desktopQuery.matches;
  }

  function tocIsOpen() {
    return document.body.classList.contains("toc-open");
  }

  function tocIsCollapsed() {
    return root.classList.contains("toc-collapsed");
  }

  function storedCollapsed() {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === "1";
    } catch (e) {
      return false;
    }
  }

  function storeCollapsed(collapsed) {
    try {
      window.localStorage.setItem(STORAGE_KEY, collapsed ? "1" : "0");
    } catch (e) {
      /* Private mode or storage blocked: the choice just lasts for this page. */
    }
  }

  // aria-expanded and the label always describe what the button will do next.
  function syncTocToggle() {
    if (!tocToggle) return;
    const expanded = isDesktop() ? !tocIsCollapsed() : tocIsOpen();
    tocToggle.setAttribute("aria-expanded", String(expanded));
    tocToggle.setAttribute("aria-label", expanded ? "Hide navigation" : "Show navigation");
  }

  function setTocCollapsed(collapsed, persist) {
    root.classList.toggle("toc-collapsed", collapsed);
    if (persist) storeCollapsed(collapsed);
    if (collapsed && toc && tocToggle && toc.contains(document.activeElement)) {
      tocToggle.focus();
    }
    syncTocToggle();
  }

  function setTocOpen(open) {
    if (!toc || !tocToggle) return;
    if (isDesktop()) open = false;
    document.body.classList.toggle("toc-open", open);
    if (tocBackdrop) tocBackdrop.hidden = !open;
    syncTocToggle();
    if (open) {
      (tocClose || toc.querySelector("a")).focus();
    } else if (document.activeElement && toc.contains(document.activeElement)) {
      tocToggle.focus();
    }
  }

  if (tocToggle) {
    tocToggle.addEventListener("click", function () {
      if (isDesktop()) setTocCollapsed(!tocIsCollapsed(), true);
      else setTocOpen(!tocIsOpen());
    });
  }
  if (tocClose) {
    tocClose.addEventListener("click", function () {
      setTocOpen(false);
    });
  }
  if (tocBackdrop) {
    tocBackdrop.addEventListener("click", function () {
      setTocOpen(false);
    });
  }

  if (desktopQuery.addEventListener) {
    desktopQuery.addEventListener("change", function () {
      if (isDesktop()) setTocOpen(false);
      syncTocToggle();
    });
  }

  // Another tab changed the choice, or the page came back from the
  // back/forward cache: follow the stored state.
  window.addEventListener("storage", function (event) {
    if (event.key === STORAGE_KEY) setTocCollapsed(storedCollapsed(), false);
  });
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) setTocCollapsed(storedCollapsed(), false);
  });

  syncTocToggle();

  /* ---------- Contents section toggles ----------
   * Each section row is a button (▸ closed, ▾ open). Click, Enter, or Space
   * opens or closes its subsections (Introduction first). Hover does not open
   * anything. The current section starts open; others start closed, except
   * sections the reader already opened, which are remembered in localStorage.
   */
  const SECTION_STORAGE_KEY = "tb-toc-sections-open";

  function sectionId(el) {
    return el.getAttribute("data-toc-section");
  }

  function loadOpenSections() {
    try {
      const raw = window.localStorage.getItem(SECTION_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed)) {
        return new Set(parsed.filter(function (id) { return typeof id === "string"; }));
      }
    } catch (e) {
      /* Private mode or storage blocked. */
    }
    return null;
  }

  function saveOpenSections() {
    const ids = $$(".toc__section.is-open[data-toc-section]").map(sectionId).filter(Boolean);
    try {
      window.localStorage.setItem(SECTION_STORAGE_KEY, JSON.stringify(ids));
    } catch (e) {
      /* Private mode or storage blocked: the choice just lasts for this page. */
    }
  }

  function setSectionOpen(section, open, persist) {
    section.classList.toggle("is-open", open);
    const btn = $("[data-toc-section-toggle]", section);
    const panel = $(".toc__subsections-wrap", section);
    if (btn) btn.setAttribute("aria-expanded", String(open));
    if (panel) {
      if (open) panel.removeAttribute("inert");
      else panel.setAttribute("inert", "");
    }
    if (persist) saveOpenSections();
  }

  function initSectionToggles() {
    const sections = $$("#toc .toc__section[data-toc-section]");
    if (!sections.length) return;
    const stored = loadOpenSections();
    sections.forEach(function (section) {
      const isCurrent = section.classList.contains("is-current-section");
      const open = isCurrent || !!(stored && stored.has(sectionId(section)));
      setSectionOpen(section, open, false);
      const btn = $("[data-toc-section-toggle]", section);
      if (btn) {
        btn.addEventListener("click", function () {
          setSectionOpen(section, !section.classList.contains("is-open"), true);
          syncExpandAllButton();
        });
      }
    });
  }

  function tocSections() {
    return $$("#toc .toc__section[data-toc-section]");
  }

  function allTocSectionsOpen() {
    const sections = tocSections();
    return sections.length > 0 && sections.every(function (section) {
      return section.classList.contains("is-open");
    });
  }

  function syncExpandAllButton() {
    const btn = $("[data-toc-expand-all]");
    if (!btn) return;
    const collapse = allTocSectionsOpen();
    const label = collapse ? "Collapse all" : "Expand all";
    btn.textContent = label;
    btn.setAttribute("aria-label", collapse ? "Collapse all sections" : "Expand all sections");
  }

  /* Expand or collapse every section at once. Collapse all leaves the
     current page's section open so the current item stays visible.
     After the change, the sidebar scroll is adjusted so that item stays
     in the same place in the viewport (the main page is not scrolled). */
  function expandOrCollapseAll() {
    const sections = tocSections();
    if (!sections.length) return;
    const collapse = allTocSectionsOpen();
    const toc = document.getElementById("toc");
    const current = toc && (
      toc.querySelector("[aria-current='page']") ||
      toc.querySelector("li.is-current") ||
      toc.querySelector("li.is-current-section")
    );
    const anchor = (current && current.closest("li.toc__section[data-toc-section]")) || current;
    const before = (anchor && toc)
      ? anchor.getBoundingClientRect().top - toc.getBoundingClientRect().top
      : 0;

    sections.forEach(function (section) {
      if (collapse && section.classList.contains("is-current-section")) {
        setSectionOpen(section, true, false);
        return;
      }
      setSectionOpen(section, !collapse, false);
    });
    saveOpenSections();
    syncExpandAllButton();

    if (toc && anchor) {
      const after = anchor.getBoundingClientRect().top - toc.getBoundingClientRect().top;
      toc.scrollTop += after - before;
    }
  }

  initSectionToggles();
  syncExpandAllButton();

  const expandAllBtn = $("[data-toc-expand-all]");
  if (expandAllBtn) {
    expandAllBtn.addEventListener("click", function () {
      expandOrCollapseAll();
    });
  }

  /* Re-apply the sidebar scroll after section open state is final, in case
     heights changed slightly after the early inline restore. */
  (function restoreTocScrollLate() {
    var toc = document.getElementById("toc");
    if (!toc) return;
    try {
      var raw = sessionStorage.getItem("tb-toc-scroll");
      var saved = raw ? JSON.parse(raw) : null;
      if (saved && typeof saved.top === "number") toc.scrollTop = saved.top;
    } catch (e) {}
  })();

  window.addEventListener("storage", function (event) {
    if (event.key !== SECTION_STORAGE_KEY) return;
    const stored = loadOpenSections();
    $$("#toc .toc__section[data-toc-section]").forEach(function (section) {
      const isCurrent = section.classList.contains("is-current-section");
      const open = isCurrent || !!(stored && stored.has(sectionId(section)));
      setSectionOpen(section, open, false);
    });
    syncExpandAllButton();
  });

  /* ---------- Example and Exercise boxes: Show / Hide the solution ----------
   * The solution is in the HTML inside a [hidden] panel. The button is a real
   * <button> with aria-expanded and aria-controls. Opening a panel announces
   * it to figures (resize + tb:reveal) so any interactive figure inside lays
   * out at its real size instead of the 0 it had while display:none.
   * Exercises use "Show Solution" / "Hide Solution"; Examples keep "Show" / "Hide".
   */

  function setBoxOpen(btn, panel, open) {
    panel.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    const name = btn.getAttribute("data-box-name") || "example";
    const verb = open ? "Hide" : "Show";
    btn.setAttribute("aria-label", verb + " solution for " + name);
    const text = $(".box__toggle-text", btn);
    const icon = $(".box__toggle-icon", btn);
    const card = btn.closest(".box");
    const isExercise = !!(card && card.classList.contains("box--exercise"));
    if (text) text.textContent = isExercise ? verb + " Solution" : verb;
    if (icon) icon.textContent = open ? "\u25be" : "\u25b8";
    if (card) card.classList.toggle("is-open", open);
    if (open) {
      panel.dispatchEvent(new CustomEvent("tb:reveal", { bubbles: true }));
      window.dispatchEvent(new Event("resize"));
    }
  }

  function boxPanel(btn) {
    return document.getElementById(btn.getAttribute("aria-controls"));
  }

  $$("[data-box-toggle]").forEach(function (btn) {
    const panel = boxPanel(btn);
    if (!panel) return;
    btn.addEventListener("click", function () {
      setBoxOpen(btn, panel, panel.hidden);
    });
  });

  // A link or address-bar #hash that points inside a closed solution opens it.
  function revealHash() {
    if (!window.location.hash) return;
    let target = null;
    try {
      target = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
    } catch (e) {
      return;
    }
    const panel = target && target.closest(".example__more, .exercise__more, .box__more");
    if (!panel || !panel.hidden) return;
    const btn = document.querySelector('[data-box-toggle][aria-controls="' + panel.id + '"]');
    if (btn) {
      setBoxOpen(btn, panel, true);
      target.scrollIntoView();
    }
  }
  window.addEventListener("hashchange", revealHash);
  revealHash();

  /* ---------- Help tips ---------- */

  function closeTip(tip) {
    const btn = $(".help-tip__btn", tip);
    const panel = $(".help-tip__panel", tip);
    if (!btn || !panel) return;
    btn.setAttribute("aria-expanded", "false");
    panel.hidden = true;
  }

  function openTip(tip) {
    $$(".help-tip").forEach(function (other) {
      if (other !== tip) closeTip(other);
    });
    const btn = $(".help-tip__btn", tip);
    const panel = $(".help-tip__panel", tip);
    if (!btn || !panel) return;
    btn.setAttribute("aria-expanded", "true");
    panel.hidden = false;
  }

  function toggleTip(tip) {
    const btn = $(".help-tip__btn", tip);
    const expanded = btn && btn.getAttribute("aria-expanded") === "true";
    if (expanded) closeTip(tip);
    else openTip(tip);
  }

  $$(".help-tip").forEach(function (tip) {
    const btn = $(".help-tip__btn", tip);
    if (!btn) return;
    btn.addEventListener("click", function (event) {
      event.preventDefault();
      toggleTip(tip);
    });
  });

  // Hover opens an inline term popup on fine pointers; it stays hidden
  // until then. Touch devices use tap only.
  if (window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    $$(".help-tip--term").forEach(function (tip) {
      tip.addEventListener("mouseenter", function () { openTip(tip); });
      tip.addEventListener("mouseleave", function () { closeTip(tip); });
    });
  }

  document.addEventListener("click", function (event) {
    $$(".help-tip").forEach(function (tip) {
      if (!tip.contains(event.target)) closeTip(tip);
    });
  });

  /* ---------- Reader text size (Aa) ----------
   * Steps and the default come from tokens.css (--set-reader-scale-*).
   * The value is stored in localStorage and applied in <head> before paint.
   * No keyboard shortcuts: they would clash with browser zoom.
   */
  const TEXT_SIZE_KEY = "tb-reader-scale";
  const textSizeRoot = $("[data-text-size]");
  const textSizeToggle = $("[data-text-size-toggle]");
  const textSizePopover = $("[data-text-size-popover]");
  const textSizeValue = $("[data-text-size-value]");
  const textSizeDec = $("[data-text-size-dec]");
  const textSizeInc = $("[data-text-size-inc]");
  const textSizeReset = $("[data-text-size-reset]");

  function readerSteps() {
    const cs = getComputedStyle(document.documentElement);
    const steps = [];
    for (let i = 1; i <= 9; i++) {
      const raw = cs.getPropertyValue("--set-reader-scale-" + i).trim();
      if (!raw) break;
      const n = parseFloat(raw);
      if (!isFinite(n) || n <= 0) break;
      steps.push(n);
    }
    return steps.length ? steps : [0.9, 1, 1.12, 1.25, 1.4];
  }

  function readerDefault() {
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--set-reader-scale-default").trim();
    const n = parseFloat(raw);
    return isFinite(n) && n > 0 ? n : 1;
  }

  function nearestReaderStep(value, steps) {
    let best = steps[0];
    let dist = Math.abs(value - best);
    for (let i = 1; i < steps.length; i++) {
      const d = Math.abs(value - steps[i]);
      if (d < dist) {
        best = steps[i];
        dist = d;
      }
    }
    return best;
  }

  function currentReaderScale(steps) {
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--reader-scale").trim();
    const n = parseFloat(raw);
    if (isFinite(n) && n > 0) return nearestReaderStep(n, steps);
    return readerDefault();
  }

  function formatReaderScale(scale) {
    return Math.round(scale * 100) + "%";
  }

  function storeReaderScale(scale) {
    try {
      window.localStorage.setItem(TEXT_SIZE_KEY, String(scale));
    } catch (e) {
      /* Private mode or storage blocked: the choice just lasts for this page. */
    }
  }

  function applyReaderScale(scale, persist) {
    const steps = readerSteps();
    scale = nearestReaderStep(scale, steps);
    document.documentElement.style.setProperty("--reader-scale", String(scale));
    if (persist) storeReaderScale(scale);
    const def = readerDefault();
    const idx = steps.indexOf(scale);
    if (textSizeValue) textSizeValue.textContent = formatReaderScale(scale);
    if (textSizeDec) {
      textSizeDec.classList.toggle("is-disabled", idx <= 0);
      textSizeDec.disabled = idx <= 0;
    }
    if (textSizeInc) {
      textSizeInc.classList.toggle("is-disabled", idx < 0 || idx >= steps.length - 1);
      textSizeInc.disabled = idx < 0 || idx >= steps.length - 1;
    }
    if (textSizeReset) {
      const atDefault = Math.abs(scale - def) < 0.001;
      textSizeReset.classList.toggle("is-disabled", atDefault);
      textSizeReset.disabled = atDefault;
    }
    if (textSizeToggle) {
      textSizeToggle.setAttribute("aria-label", "Text size, currently " + formatReaderScale(scale));
    }
  }

  function textSizeIsOpen() {
    return textSizePopover && !textSizePopover.hidden;
  }

  function setTextSizeOpen(open) {
    if (!textSizePopover || !textSizeToggle) return;
    textSizePopover.hidden = !open;
    textSizeToggle.setAttribute("aria-expanded", String(open));
    if (open) {
      const focusable = textSizePopover.querySelector("button:not([disabled])");
      if (focusable) focusable.focus();
    } else {
      textSizeToggle.focus();
    }
  }

  if (textSizeRoot) {
    applyReaderScale(currentReaderScale(readerSteps()), false);

    if (textSizeToggle) {
      textSizeToggle.addEventListener("click", function (event) {
        event.stopPropagation();
        setTextSizeOpen(!textSizeIsOpen());
      });
    }
    if (textSizeDec) {
      textSizeDec.addEventListener("click", function () {
        const steps = readerSteps();
        const idx = steps.indexOf(currentReaderScale(steps));
        if (idx > 0) applyReaderScale(steps[idx - 1], true);
      });
    }
    if (textSizeInc) {
      textSizeInc.addEventListener("click", function () {
        const steps = readerSteps();
        const idx = steps.indexOf(currentReaderScale(steps));
        if (idx >= 0 && idx < steps.length - 1) applyReaderScale(steps[idx + 1], true);
      });
    }
    if (textSizeReset) {
      textSizeReset.addEventListener("click", function () {
        applyReaderScale(readerDefault(), true);
      });
    }

    document.addEventListener("click", function (event) {
      if (textSizeIsOpen() && !textSizeRoot.contains(event.target)) {
        setTextSizeOpen(false);
      }
    });

    window.addEventListener("storage", function (event) {
      if (event.key === TEXT_SIZE_KEY) {
        const steps = readerSteps();
        const n = parseFloat(event.newValue);
        applyReaderScale(isFinite(n) && n > 0 ? n : readerDefault(), false);
      }
    });
  }

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
    if (textSizeIsOpen()) {
      event.preventDefault();
      setTextSizeOpen(false);
      return;
    }
    if (tocIsOpen()) {
      event.preventDefault();
      setTocOpen(false);
      return;
    }
    const openTips = $$('.help-tip__btn[aria-expanded="true"]');
    if (openTips.length) {
      event.preventDefault();
      openTips.forEach(function (btn) {
        const tip = btn.closest(".help-tip");
        if (tip) {
          closeTip(tip);
          btn.focus();
        }
      });
    }
  });
})();
