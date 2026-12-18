// OGGI Wholesale v2 — reusable empty-state block.
// Every unfinished view (there are many, at Batch 0) renders one of these
// instead of a blank page, so the shell is honest about what's not built
// yet rather than looking broken.

import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";
import { readFailedHere } from "../lib/net.js";

/** Desk #944 (18 Dec 2026). The same card, for a screen that could not be loaded: never "No products yet" when the truth
 *  is that the connection dropped. "Try again" is heard by js/components/connection-bar.js. */
export function didNotLoad() {
  const el = document.createElement("div");
  el.className = "empty-state card";
  el.setAttribute("data-testid", "did-not-load");
  el.innerHTML = `
    <div class="empty-icon">📶</div>
    <h4>${esc(t("This did not load"))}</h4>
    <p>${esc(t("Your connection dropped for a moment, so we could not get it. Nothing was lost."))}</p>
    <button type="button" class="btn btn-primary" style="min-height:44px;margin-top:12px">${esc(t("Try again"))}</button>`;
  el.querySelector("button").addEventListener("click", () => document.dispatchEvent(new CustomEvent("v2:try-again")));
  return el;
}

export function emptyState({ icon = "🚧", title, body }) {
  if (readFailedHere()) return didNotLoad();   // Desk #944: "nothing here" is only said when we really looked
  const el = document.createElement("div");
  el.className = "empty-state card";
  el.innerHTML = `
    <div class="empty-icon">${icon}</div>
    <h4>${title}</h4>
    <p>${body}</p>
  `;
  return el;
}
