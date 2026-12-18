// OGGI Wholesale v2 — sub-tabs for a screen that holds more than one view
// of the same thing (Batch 6)
//
// WHY THIS EXISTS
// ---------------
// Hadi asked for Products to become a sub-tab of Inventory. The two screens
// were already showing the SAME products, from the same product-tile
// component, with the same card facts -- they differed only in which figures
// were shown and which buttons the card offered. Two doors into one room, and
// the wholesaler had to know in advance which door had the button they wanted.
//
// A tab is not a navigation item. Deliberately different from js/lib/nav-config
// on three points, each of which is a rule rather than a preference:
//
//   1. THE TAB IS IN THE URL. Reload, back, forward and a pasted link all land
//      where the reader was. A tab held only in a variable looks identical
//      until someone refreshes, at which point their work location silently
//      resets -- and they blame themselves.
//   2. EVERY TAB IS A REAL ROUTE. So router.matches() sees them, the boot guard
//      sees them, and a deep link from anywhere else in the app cannot rot.
//   3. THE PANES DO NOT SHARE STATE. Each paints into its own host and is
//      re-run on switch. A half-torn-down pane leaking listeners into its
//      successor is the classic tab bug, and the cheapest defence is not to
//      keep anything between them.

import { esc } from "../lib/utils.js";
import { router } from "../lib/router.js";
import { navIcon } from "../lib/icons.js";

/**
 * @param {object}  opts
 * @param {Array}   opts.tabs     [{ key, label, path, render(host) }]
 * @param {string}  opts.active   key of the tab to show
 * @returns {{ el: HTMLElement, paint: Function }}
 */
export function renderSubTabs({ tabs, active, params = {} }) {
  const wrap = document.createElement("div");
  wrap.className = "sub-tabs-wrap";

  const bar = document.createElement("div");
  // Desk #942 (18 Dec 2026): nine tabs wrapped inside a pill-shaped strip made one big oval on the Honor Fold, with the
  // first tab cut off by its round corners. Many tabs are a plain grid of tiles instead; a few stay a strip.
  bar.className = "sub-tabs" + (tabs.length > 5 ? " sub-tabs-many" : "");
  bar.setAttribute("role", "tablist");
  wrap.appendChild(bar);

  const host = document.createElement("div");
  host.className = "sub-tab-pane";
  wrap.appendChild(host);

  const current = tabs.find((t) => t.key === active) || tabs[0];

  tabs.forEach((t) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sub-tab" + (t.key === current.key ? " sub-tab-active" : "");
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(t.key === current.key));
    // DRAWN, NOT EMOJI (18 Sep 2026). Same reasoning as the navigation: an
    // emoji is somebody else's artwork and renders as a different drawing on
    // every operating system, so this strip looked like nine borrowed stickers
    // sitting under a carefully set page title. navIcon is keyed by the tab's
    // route -- which every tab already has, by rule 2 above -- and returns null
    // for anything it does not know, so an unlisted tab keeps its emoji and
    // nothing can render as a blank square.
    const drawn = navIcon(t.path);
    btn.innerHTML = drawn
      ? `<span class="sub-tab-icon" aria-hidden="true">${drawn}</span>${esc(t.label)}`
      : `${t.icon ? `<span aria-hidden="true">${esc(t.icon)}</span> ` : ""}${esc(t.label)}`;
    // Navigating rather than swapping in place: rule 1 above. The route
    // registration is what actually renders the pane.
    btn.addEventListener("click", () => {
      if (t.key === current.key) return;
      router.go(t.path);
    });
    bar.appendChild(btn);
  });

  async function paint() {
    host.innerHTML = "";
    // params are the ROUTE's params (a product id, say). Passed through rather
    // than closed over, so a pane that wants them gets them and one that does
    // not can keep its one-argument signature.
    await current.render(host, params);
  }

  // ---- the phone problem, Batch 8B ---------------------------------------
  //
  // Three tabs fitted. NINE do not: roughly 900px of labels on a 360px screen,
  // which is the narrow end of the phones actually in use. The strip has always
  // scrolled sideways, but two things were missing and both are the difference
  // between "organised" and "hidden":
  //
  //   1. Nothing said it scrolled. A row that ends flush at the screen edge
  //      looks finished. The ::after fade in css/brand.css says otherwise.
  //   2. The ACTIVE tab could be off-screen. Land on /wholesaler/intelligence
  //      -- the ninth tab -- and the ninth pane paints while the strip still
  //      shows tabs one to four, none of them selected. The reader sees a
  //      screen with no indication of where they are.
  //
  // scrollIntoView with `inline: "center"` rather than a scrollLeft assignment:
  // the offsets are not known until layout, and reading them here forces one.
  function revealActive() {
    const el = bar.querySelector(".sub-tab-active");
    if (!el || typeof el.scrollIntoView !== "function") return;
    // `block: "nearest"` so bringing a tab into view horizontally never scrolls
    // the PAGE vertically -- which would jump the reader away from the content
    // they just navigated to.
    el.scrollIntoView({ inline: "center", block: "nearest" });
    syncEdges();
  }

  /**
   * Which edges are "there is more this way".
   *
   * A right-hand fade alone was the first version of this, and a screenshot of
   * the real nine-tab strip showed why it is not enough: land on the NINTH tab
   * and the strip auto-scrolls to the end, so the right fade correctly
   * disappears -- and now nothing at all suggests that tabs one to five exist
   * behind you. The reader sees four tabs, one of them selected, and no reason
   * to think there are five more.
   *
   * So both edges, each shown only when there is actually content that way.
   * A fade that is always on is decoration; a fade that means something is an
   * affordance.
   */
  function syncEdges() {
    // 1px of slack: sub-pixel layout makes an exact comparison flicker the
    // fade on and off at the ends of the scroll.
    const atStart = bar.scrollLeft <= 1;
    const atEnd = bar.scrollLeft >= bar.scrollWidth - bar.clientWidth - 1;
    wrap.classList.toggle("has-more-left", !atStart);
    wrap.classList.toggle("has-more-right", !atEnd);
  }
  bar.addEventListener("scroll", syncEdges, { passive: true });
  // The strip's width changes with the window, and a strip that fits at 900px
  // does not fit at 360px. Guarded because jsdom has no ResizeObserver.
  if (typeof ResizeObserver === "function") new ResizeObserver(syncEdges).observe(bar);

  // After the element is in the document and has been laid out. Called by the
  // caller's append order in practice, so a microtask is enough.
  queueMicrotask(revealActive);

  return { el: wrap, paint, activeKey: current.key, revealActive };
}
