// OGGI Wholesale v2 — #/try/<wid>: open a DEMO store as its buyer, no password
// (12 Dec 2026, Desk #778 follow-up — Hadi: "Just let me test out the actual app").
//
// Works only for stores listed in v2_demo_stores (migration 151); every real store
// keeps its sign-in. The server hands back the same session a password sign-in
// writes, and devAuth.adoptBuyerSession stores it the same way, under the same key.
import { supabase } from "../lib/supabase-client.js";
import { devAuth } from "../lib/dev-auth.js";
import { t, applyDir } from "../lib/i18n.js";
import { esc } from "../lib/utils.js";

export async function tryDemoView(root, wid, onSignedIn) {
  const box = document.createElement("div");
  box.id = "public-outlet";
  box.style.cssText = "min-height:70vh;display:flex;align-items:center;justify-content:center;padding:24px";
  applyDir(box);
  box.innerHTML = `<div class="card" style="max-width:420px;width:100%;padding:24px;border-radius:20px;text-align:center">
    <div style="font-size:34px">🛍</div>
    <h3 style="margin:12px 0 6px">${esc(t("Opening the store as a buyer…"))}</h3></div>`;
  root.appendChild(box);

  const { data, error } = await supabase.rpc("v2_demo_buyer_session", { p_wid: decodeURIComponent(wid || "") });
  const row = data?.[0];
  if (!error && row?.ok && row.account_id) {
    devAuth.adoptBuyerSession({
      role: "buyer", wid: row.wid, wholesalerName: row.wholesaler_name,
      actorId: row.account_id, actorLabel: row.actor_label,
      accountId: row.account_id, clientId: row.client_id,
      shopName: row.shop_name, discountPct: row.discount_pct,
    });
    // 12 Dec (later): no reload. The app is already loaded; a reload fetched all ~170
    // modules a second time and doubled the wait. Like the sign-in form, hand the new
    // session to mountShell, which draws the buyer's store in place.
    const target = `#/${row.main_slug ? `shop/${row.main_slug}` : "buyer"}`;
    history.replaceState(null, "", `${window.location.pathname}${target}`);
    if (typeof onSignedIn === "function") { box.remove(); onSignedIn(devAuth.getSession()); return; }
    window.location.replace(`${window.location.pathname}#/${row.main_slug ? `shop/${row.main_slug}` : "buyer"}`);
    window.location.reload();
    return;
  }
  box.querySelector(".card").innerHTML = `<div style="font-size:34px">🔒</div>
    <h3 style="margin:12px 0 6px">${esc(t("This store needs a sign-in."))}</h3>
    <button type="button" class="btn btn-primary" style="min-height:44px">${esc(t("Sign in"))}</button>`;
  box.querySelector("button").addEventListener("click", () => {
    window.location.replace(`${window.location.pathname}#/`);
    window.location.reload();
  });
}
