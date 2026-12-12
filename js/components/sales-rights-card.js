// =============================================================================
// OGGI Wholesale v2 — THE OWNER SETS EACH SALESPERSON'S LIMITS   Chat 3, #778
// =============================================================================
// Rendered inside Team & Buyers (js/views/wholesaler.js teamView). Migration
// 143: per salesperson, "Can change prices" (off by default) and "Max
// discount %" (0 by default). The database enforces both on every price write
// a salesperson makes; this card only reads and saves them.
// =============================================================================

import { esc } from "../lib/utils.js";
import { toast } from "./toast.js";
import { listSalesRights, saveSalesRights } from "../data/sales-rights.js";

export async function renderSalesRightsCard(outlet) {
  const reps = await listSalesRights();
  const card = document.createElement("section");
  card.className = "card sx-owner-rights";
  card.setAttribute("data-testid", "sales-rights-admin");
  card.innerHTML = `
    <h2>Salespeople &amp; prices</h2>
    <p>Choose who may change a shop's prices or give a discount, and how far below
       your list price they may go. Customers can never change prices.</p>`;
  if (!reps.length) {
    card.insertAdjacentHTML("beforeend",
      `<p class="sx-hint">No salespeople yet. Create a <strong>sales</strong> login above and it appears here.</p>`);
    outlet.appendChild(card);
    return card;
  }
  reps.forEach((r) => {
    const row = document.createElement("div");
    row.className = "sx-owner-row";
    row.innerHTML = `
      <div class="sx-owner-who">
        <strong>${esc(r.actorLabel || r.username)}</strong>
        <small>@${esc(r.username)}${r.active ? "" : " · disabled"}</small>
      </div>
      <label class="sx-switch">
        <input type="checkbox" ${r.allowPriceChanges ? "checked" : ""} aria-label="Can change prices">
        <span>Can change prices</span>
      </label>
      <label class="sx-owner-max">
        <span>Max discount</span>
        <input class="input" type="number" inputmode="decimal" min="0" max="100" step="0.5"
               value="${esc(String(r.maxDiscountPct))}" ${r.allowPriceChanges ? "" : "disabled"} aria-label="Max discount %">
        <span>%</span>
      </label>
      <button class="btn btn-primary btn-sm" type="button">Save</button>`;
    const box = row.querySelector('input[type="checkbox"]');
    const max = row.querySelector('input[type="number"]');
    box.addEventListener("change", () => { max.disabled = !box.checked; });
    row.querySelector("button").addEventListener("click", async () => {
      const res = await saveSalesRights(r.id, box.checked, box.checked ? Number(max.value || 0) : 0);
      toast(res?.ok ? `${r.actorLabel || r.username}: saved` : (res?.msg || "Could not save"),
            { type: res?.ok ? "success" : "danger" });
    });
    card.appendChild(row);
  });
  outlet.appendChild(card);
  return card;
}
