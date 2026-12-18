// OGGI Wholesale v2 — one link, both sides (13 Dec 2026, Desk #828).
//
// Hadi: "send him a full store … to look at it from the storefront view, build it in the back end as well, so it's
// all one link." The wholesaler signs in once (#/login/wholesaler) and lands in his back end. A card on his
// Dashboard opens his store exactly as a buyer sees it (prices, offers, cart); a chip on the store takes him back.
//
// A demo store (v2_demo_stores, migration 151) opens as its demo buyer, the same session #/try/<wid> makes. A real
// store opens its storefront page (#/shop/<slug>). He stays in the store until he taps "Back to my back end", through a
// reload, after leaving the app, and in a second tab (Desk #944: js/lib/dev-auth.js); his own sign-in is never touched.
import { AR, t, applyDir } from "../lib/i18n.js";
import { esc } from "../lib/utils.js";
import { supabase } from "../lib/supabase-client.js";
import { devAuth } from "../lib/dev-auth.js";
import { toast } from "./toast.js";

export const PREVIEW_KEY = "v2:store-preview";

Object.assign(AR, {
  "See my store as a buyer": "شوف متجري متل الزبون",
  "Your store exactly as your customers see it — prices, offers, cart. Come back with one tap.": "متجرك متل ما بيشوفو زبائنك — الأسعار، العروض، السلة. بترجع بكبسة وحدة.",
  "Open my store": "افتح متجري",
  "Back to my back end": "ارجع للوحة التحكم",
  "Opening your store…": "عم يفتح متجرك…",
  "View as buyer": "شوف متل الزبون",
  "Your store could not be opened just now. Try again.": "ما قدرنا نفتح متجرك هلّأ. جرّب مرة تانية.",
});

/** Desk #944: the borrowed session says so itself. The old per-tab mark is still understood, never needed. */
export function previewOn() { if (devAuth.isPreview()) return true; try { return !!sessionStorage.getItem(PREVIEW_KEY); } catch { return false; } }

/**
 * "View as buyer" (Desk #942, 18 Dec 2026). Hadi: "opens their storefront website fully unlocked, as a buyer sees it, to
 * check everything (prices etc.) is right, without signing in to another account."
 *
 * Until now only a DEMO store could do this; a real store opened its locked page. Now the server hands the signed-in
 * wholesaler a buyer session for HIS OWN store (v2_store_preview_session, migration 176): normal prices, offers, cart.
 * It can never send an order. It lasts until he taps the way back or signs out.
 * @returns {Promise<{ok:boolean, msg?:string}>}
 */
export async function openAsBuyer({ wid, slug = "" }) {
  let row = null;
  for (const [fn, args] of [["v2_demo_buyer_session", { p_wid: wid }], ["v2_store_preview_session", {}]]) {
    try { const { data } = await supabase.rpc(fn, args); row = data?.[0]?.ok && data[0].account_id ? data[0] : null; } catch { row = null; }
    if (row) break;
  }
  if (!row || row.wid !== wid) return { ok: false, msg: t("Your store could not be opened just now. Try again.") };
  const to = slug || row.main_slug;
  if (!to) return { ok: false, msg: t("Every storefront is off, so nobody can open your shop. Switch one on.") };
  const me = devAuth.getSession();
  devAuth.adoptBuyerSession({
    previewOf: me?.previewOf || me?.actorId || null,   // Desk #944: whose preview it is
    role: "buyer", wid: row.wid, wholesalerName: row.wholesaler_name,
    actorId: row.account_id, actorLabel: row.actor_label, accountId: row.account_id, clientId: row.client_id,
    shopName: row.shop_name, discountPct: row.discount_pct, preview: true,
  });
  try { sessionStorage.setItem(PREVIEW_KEY, wid); } catch { /* private mode: the store opens, a reload comes back */ }
  window.location.hash = `#/shop/${encodeURIComponent(to)}`;
  window.location.reload();
  return { ok: true };
}

/** A "View as buyer" button. */
export function viewAsBuyerButton({ wid, slug = "", className = "btn btn-primary", label = "View as buyer" }) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = className;
  b.setAttribute("data-testid", "view-as-buyer");
  b.textContent = `👁 ${t(label)}`;
  b.addEventListener("click", async () => {
    const was = b.textContent;
    b.disabled = true; b.textContent = t("Opening your store…");
    const r = await openAsBuyer({ wid, slug });
    if (r.ok) return;
    b.disabled = false; b.textContent = was;
    toast(r.msg, { type: "error" });
  });
  return b;
}

/** On the public page, for its own wholesaler: this is the locked view, and here is the other one. */
export function mountOwnerBar(root, { wid, slug }) {
  if (!root || root.querySelector(".r942-owner")) return;
  const bar = document.createElement("div");
  bar.className = "r942-owner";
  bar.setAttribute("data-testid", "owner-bar");
  applyDir(bar);
  bar.style.cssText = "display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap;padding:8px 14px;background:#eff6ff;border-bottom:1px solid #bfdbfe;color:#1e3a8a;font-size:13px;font-weight:600";
  bar.innerHTML = `<span>${esc(t("This is what a shop sees before signing in."))}</span>`;
  const b = viewAsBuyerButton({ wid, slug });
  b.style.cssText = "min-height:38px;padding:0 16px;border-radius:99px;background:#2563eb;color:#fff;font-weight:700;border:0";
  bar.appendChild(b);
  root.prepend(bar);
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
    devAuth.dropPreview();   // Desk #942: the borrowed buyer session goes with it
    window.location.hash = "#/wholesaler";
    window.location.reload();
  });
  root.appendChild(b);
}
