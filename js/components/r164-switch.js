// OGGI Wholesale v2 — one link, both sides (13 Dec 2026, Desk #828).
//
// Hadi: "send him a full store … to look at it from the storefront view, build it in the back end as well, so it's
// all one link." The wholesaler signs in once (#/login/wholesaler) and lands in his back end. A card on his
// Dashboard opens his store exactly as a buyer sees it (prices, offers, cart); a chip on the store takes him back.
//
// A demo store (v2_demo_stores, migration 151) opens as its demo buyer, the same session #/try/<wid> makes. A real
// store opens its storefront page (#/shop/<slug>). While he looks at the store, sessionStorage keeps the switch
// for this tab only, so a reload stays in the store until he taps "Back to my back end"; his own sign-in is never
// touched.
import { AR, t, applyDir } from "../lib/i18n.js";
import { esc } from "../lib/utils.js";
import { supabase } from "../lib/supabase-client.js";
import { devAuth } from "../lib/dev-auth.js";

export const PREVIEW_KEY = "v2:store-preview";

Object.assign(AR, {
  "See my store as a buyer": "شوف متجري متل الزبون",
  "Your store exactly as your customers see it — prices, offers, cart. Come back with one tap.": "متجرك متل ما بيشوفو زبائنك — الأسعار، العروض، السلة. بترجع بكبسة وحدة.",
  "Open my store": "افتح متجري",
  "Back to my back end": "ارجع للوحة التحكم",
  "Opening your store…": "عم يفتح متجرك…",
});

export function previewOn() { try { return !!sessionStorage.getItem(PREVIEW_KEY); } catch { return false; } }

/** Dashboard card: "See my store as a buyer". */
export function seeMyStoreCard({ wid, mainSlug = "" }) {
  const card = document.createElement("div");
  card.className = "card r164-seestore";
  card.setAttribute("data-testid", "r164-seestore");
  card.style.cssText = "padding:16px;margin-bottom:12px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;border:2px solid #2563eb;background:#eff6ff";
  applyDir(card);
  card.innerHTML = `<div style="flex:1;min-width:200px"><strong style="font-size:16px">🛍 ${esc(t("See my store as a buyer"))}</strong>
    <p style="margin:4px 0 0;font-size:13px;color:var(--text-secondary,#555)">${esc(t("Your store exactly as your customers see it — prices, offers, cart. Come back with one tap."))}</p></div>
    <button type="button" class="btn btn-primary" style="min-height:44px">${esc(t("Open my store"))}</button>`;
  const btn = card.querySelector("button");
  btn.addEventListener("click", async () => {
    btn.disabled = true; btn.textContent = t("Opening your store…");
    let row = null;
    try { const { data } = await supabase.rpc("v2_demo_buyer_session", { p_wid: wid }); row = data?.[0] || null; } catch { row = null; }
    if (row?.ok && row.account_id) {
      devAuth.adoptBuyerSession({
        role: "buyer", wid: row.wid, wholesalerName: row.wholesaler_name,
        actorId: row.account_id, actorLabel: row.actor_label, accountId: row.account_id, clientId: row.client_id,
        shopName: row.shop_name, discountPct: row.discount_pct,
      });
      try { sessionStorage.setItem(PREVIEW_KEY, wid); } catch { /* private mode: the store opens, a reload comes back */ }
      window.location.hash = `#/${row.main_slug ? `shop/${row.main_slug}` : "buyer"}`;
      window.location.reload();
      return;
    }
    // a real store: its storefront page, as anyone with the link sees it
    window.location.hash = mainSlug ? `#/shop/${encodeURIComponent(mainSlug)}` : "#/wholesaler/storefronts";
  });
  return card;
}

/** The chip on the store that takes the wholesaler back (only while he is looking at his own store). */
export function mountBackChip(root) {
  if (!root || !previewOn() || root.querySelector(".r164-back")) return;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "r164-back";
  b.setAttribute("data-testid", "r164-back");
  b.textContent = `← ${t("Back to my back end")}`;
  b.style.cssText = "position:fixed;top:calc(64px + env(safe-area-inset-top,0px));inset-inline-start:50%;transform:translateX(-50%);z-index:60;background:#111;color:#fff;border-radius:99px;padding:9px 16px;font-weight:700;font-size:13px;box-shadow:0 6px 20px rgba(0,0,0,.25)";
  b.addEventListener("click", () => {
    try { sessionStorage.removeItem(PREVIEW_KEY); } catch { /* ignore */ }
    window.location.hash = "#/wholesaler";
    window.location.reload();
  });
  root.appendChild(b);
}
