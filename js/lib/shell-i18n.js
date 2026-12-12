// =============================================================================
// OGGI Wholesale v2 — ARABIC FOR THE OLDER SCREENS          Chat 10, Desk #778, 12 Dec 2026
// =============================================================================
// Census §0.4: "Chat 10 sweeps the older screens that are still English-only."
//
// The older screens (Dashboard, Orders, Clients, Catalogs, Inventory, the
// product form, the buyer's catalogue, cart and orders, the salesperson's
// screens, the warehouse and finance desks…) were written in English, line by
// line, long before js/lib/i18n.js existed. Rewriting each line through t()
// would edit hundreds of lines Gate 1 (check_no_feature_loss.sh) protects —
// and rewriting is exactly how features have been lost here before.
//
// So this does what Chat 2 did for the sign-in and join pages, for the whole
// signed-in app: AFTER a screen draws itself in English, translateDom() swaps
// every text it knows for its Arabic line (exact matches only, so a sentence
// carrying a shop's name is never half-translated). The dictionary is the one
// AR table in js/lib/i18n.js.
//
//   * the screen area (#view-outlet) is drawn right-to-left in Arabic;
//   * the menus (sidebar, phone bar, top bar) get Arabic words but keep their
//     place — moving them would move every thumb-learned button at once;
//   * every page title gets the "العربية / English" button, so the choice is
//     one tap away on every screen, not hidden in a settings page;
//   * the OGGI owner's console is left in English (Hadi works in English, and
//     no customer sees it) — decided on Desk #778.
// =============================================================================

import { lang, translateDom, langToggle } from "./i18n.js";

const OWNER_ONLY = /^#\/owner(\/|$)/;

function paintOutlet(outlet) {
  const ar = lang() === "ar" && !OWNER_ONLY.test(window.location.hash || "");
  outlet.setAttribute("dir", ar ? "rtl" : "ltr");
  outlet.setAttribute("lang", ar ? "ar" : "en");
  if (ar) translateDom(outlet);
  // the language button on every page title (screens that draw their own are left alone)
  if (!OWNER_ONLY.test(window.location.hash || "") && !outlet.querySelector("[data-lang-toggle]")) {
    const actions = outlet.querySelector(".page-header .page-actions");
    if (actions) {
      const b = langToggle(() => window.location.reload());
      b.setAttribute("data-shell-lang", "");
      actions.appendChild(b);
    }
  }
}

/** Call once after the shell is drawn. Safe to call when any part is missing. */
export function bilingualShell(root = document) {
  const outlet = root.getElementById ? root.getElementById("view-outlet") : null;
  const menus = ["sidenav", "bottomnav", "topbar"].map((id) => root.getElementById?.(id)).filter(Boolean);
  const paintMenus = () => { if (lang() === "ar") menus.forEach((m) => translateDom(m)); };

  let queued = false;
  const paint = () => {
    queued = false;
    if (outlet) paintOutlet(outlet);
    paintMenus();
  };
  const schedule = () => {
    if (queued) return;
    queued = true;
    (typeof requestAnimationFrame === "function" ? requestAnimationFrame : (f) => setTimeout(f, 0))(paint);
  };
  paint();
  if (typeof MutationObserver !== "undefined") {
    const mo = new MutationObserver(schedule);
    if (outlet) mo.observe(outlet, { childList: true, subtree: true, characterData: true });
    menus.forEach((m) => mo.observe(m, { childList: true, subtree: true }));
  }
  window.addEventListener("hashchange", schedule);
  return paint;
}
