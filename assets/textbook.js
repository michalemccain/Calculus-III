/**
 * Accessible table-of-contents drawer and help tips.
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

  /* ---------- Table of contents (mobile / tablet) ---------- */

  const toc = $("#toc");
  const tocToggle = $("[data-toc-toggle]");
  const tocClose = $("[data-toc-close]");
  const tocBackdrop = $("[data-toc-backdrop]");
  const desktopQuery = window.matchMedia("(min-width: 1100px)");

  function isDesktop() {
    return desktopQuery.matches;
  }

  function setTocOpen(open) {
    if (!toc || !tocToggle) return;
    if (isDesktop()) open = false;
    document.body.classList.toggle("toc-open", open);
    tocToggle.setAttribute("aria-expanded", String(open));
    if (tocBackdrop) tocBackdrop.hidden = !open;
    if (open) {
      (tocClose || toc.querySelector("a")).focus();
    } else if (document.activeElement && toc.contains(document.activeElement)) {
      tocToggle.focus();
    }
  }

  function tocIsOpen() {
    return document.body.classList.contains("toc-open");
  }

  if (tocToggle) {
    tocToggle.addEventListener("click", function () {
      setTocOpen(!tocIsOpen());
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
    });
  }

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
