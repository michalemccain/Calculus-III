/**
 * Collapsible table of contents (desktop sidebar and phone drawer) and help tips.
 * Keyboard: Enter/Space toggles, Escape closes, Tab moves focus.
 * Touch: tap to toggle; tap outside to close.
 * Mouse: click to toggle; optional hover is not used (avoids touch conflicts).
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
   *  - 1100px and wider: the sidebar is persistent; the button collapses it
   *    (slides it left) and restores it. The choice is remembered in
   *    localStorage; a tiny script in <head> re-applies it before first paint.
   *  - Narrower: the sidebar is an off-canvas drawer; the button opens it.
   *    The drawer always starts closed on a new page and is not remembered.
   */

  const STORAGE_KEY = "tb-toc-collapsed";
  const root = document.documentElement;
  const toc = $("#toc");
  const tocToggle = $("[data-toc-toggle]");
  const tocClose = $("[data-toc-close]");
  const tocBackdrop = $("[data-toc-backdrop]");
  const desktopQuery = window.matchMedia("(min-width: 1100px)");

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

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape") return;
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
