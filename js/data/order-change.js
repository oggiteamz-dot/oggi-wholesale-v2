// =============================================================================
// OGGI Wholesale v2 — CHANGE AN ORDER, AND THE FABRIC        Chat 7, Desk #778, 12 Dec 2026
// =============================================================================
// Hadi, voice note 163 (Dec 10 2026):
//   07:10  "On the cart I see ALL my orders and I can edit them right here."
//   00:50  "...what the fabric is made of."
//
// CHANGING AN ORDER (migration 147, v2_buyer_reopen_order)
//
// An order the wholesaler has not touched yet ('new') goes back INTO THE CART:
// the server puts its stock back on the shelf and marks it cancelled with a
// note for the wholesaler, and this file re-holds every line in the cart the
// same way "Reorder" does (cart.setLineQty / cart.addPack, which reserve stock
// for 15 minutes). The buyer then changes what they like and sends it again
// through the ONE order path (v2_submit_order), so the changed order is priced
// and checked by exactly the same code as the first one.
//
// A line already in the cart for the same colour and size is ADDED TO, never
// overwritten: the buyer may have been shopping before they opened the order.
//
// While the cart holds a reopened order, a marker in localStorage lets the cart
// say so ("You are changing your order from 12 Dec — send it again to place
// it"). The marker clears itself once the cart is empty (i.e. after sending).
//
// THE FABRIC (migration 147, v2_buyer_product_fabrics)
//
// Chat 4 added v2_products.material. The buyer reads return a fixed column
// list without it, so attachFabrics() asks one gated function for the fabric
// of every product this buyer may see and sets product.material on the
// shaped products. Never fatal: if it fails the cards simply show no fabric.
// =============================================================================

import { supabase, sbCall } from "../lib/supabase-client.js";
import { cart } from "./cart.js";
import { getBuyerPack } from "./prepacks.js";

const MARK = (wid) => `oggi-v2-changing-order-${wid}`;

/** The reopened order this cart is carrying, or null. */
export function changingOrder(wid) {
  try {
    const raw = localStorage.getItem(MARK(wid));
    if (!raw) return null;
    if (!cart.get(wid).length) { localStorage.removeItem(MARK(wid)); return null; }
    return JSON.parse(raw);
  } catch { return null; }
}

export function clearChangingOrder(wid) {
  try { localStorage.removeItem(MARK(wid)); } catch { /* private mode */ }
}

/**
 * Put one of the buyer's 'new' orders back into their cart.
 * Returns { ok, failures, lines, message }.
 *  - ok:false + message  the server refused (not theirs, already confirmed…);
 *                        NOTHING changed, the order is untouched.
 *  - ok:true + failures  the order is reopened; `failures` lines could not be
 *                        re-held (stock taken by someone else in between) —
 *                        the screen says so, it never hides it.
 */
export async function reopenOrderIntoCart(wid, accountId, orderId) {
  const { data, error } = await sbCall(
    supabase.rpc("v2_buyer_reopen_order", { p_account_id: accountId, p_order_id: orderId })
  );
  if (error || !data) {
    const msg = String(error?.message || "");
    return {
      ok: false, failures: 0, lines: 0,
      message: msg.includes("already started")
        ? "The wholesaler has already started on this order. Ask them to change it."
        : msg.includes("not in your account")
          ? "That order is not in your account."
          : "Could not open this order. Try again.",
    };
  }

  const locationId = data.locationId;
  const items = Array.isArray(data.items) ? data.items : [];
  let failures = 0;
  const packsDone = new Set();

  for (const item of items) {
    if (item.packId) {
      // One pack line is N rows underneath (one per component); add it once.
      const key = item.packLineId || item.packId;
      if (packsDone.has(key)) continue;
      packsDone.add(key);
      const pack = await getBuyerPack(accountId, item.packId);
      if (!pack) { failures++; continue; }
      const r = await cart.addPack(wid, pack, item.packQty || 1, locationId, undefined, { productId: pack.productId || item.productId });
      if (!r.ok) failures++;
      continue;
    }
    const existing = cart.get(wid).find((l) => !l.isPack && l.variantId === item.variantId);
    const qty = (existing ? Number(existing.qty) || 0 : 0) + (Number(item.qty) || 0);
    const r = await cart.setLineQty(wid, {
      variantId: item.variantId, productId: item.productId, locationId,
      productName: item.productName, color: item.color, colorHex: existing?.colorHex || "#999",
      size: item.size, price: item.unitPrice, imageUrl: item.imageUrl || null,
    }, qty);
    if (!r.ok) { failures++; continue; }
    if (item.buyerNote) {
      const line = cart.get(wid).find((l) => !l.isPack && l.variantId === item.variantId);
      if (line) cart.setLineNote(wid, line, item.buyerNote);
    }
  }

  // Keep the buyer's own order note, so nothing they wrote is lost.
  if (data.notes && !cart.getOrderNote(wid)) cart.setOrderNote(wid, data.notes);

  try {
    localStorage.setItem(MARK(wid), JSON.stringify({
      orderId: data.orderId, createdAt: data.createdAt, subtotal: Number(data.subtotal) || 0,
    }));
  } catch { /* private mode: the banner is a nicety, the cart itself is what matters */ }

  document.dispatchEvent(new CustomEvent("v2:cart-changed"));
  return { ok: true, failures, lines: items.length, message: "" };
}

/** product id -> fabric, for every product this buyer (or link) may see. */
export async function getFabrics(accountId, token = null) {
  if (!accountId && !token) return new Map();
  try {
    const { data } = await sbCall(
      supabase.rpc("v2_buyer_product_fabrics", { p_account_id: accountId || null, p_token: token || null })
    );
    return new Map((data || []).map((r) => [r.product_id, r.material]));
  } catch { return new Map(); }
}

/** product id -> { gallery: [{url, kind}], hideCloseups }. 173: gated like the fabric; a failure just means no extra pictures. */
export async function getMedia(accountId, token = null) {
  if (!accountId && !token) return new Map();
  try {
    const { data } = await sbCall(supabase.rpc("v2_buyer_product_media", { p_account_id: accountId || null, p_token: token || null }));
    return new Map((data || []).map((r) => [r.product_id, {
      gallery: (Array.isArray(r.gallery) ? r.gallery : []).filter((g) => g && g.url), hideCloseups: !!r.hide_closeups }]));
  } catch { return new Map(); }
}

/** Desk #944: fabrics and pictures, so a screen can ask for them together with its products. Neither ever throws. */
export const askFabrics = (accountId = null, token = null) => Promise.all([getFabrics(accountId, token), getMedia(accountId, token)]);

/** Sets product.material on already-shaped products. Returns the same array. */
export async function attachFabrics(products, { accountId = null, token = null, asked = null } = {}) {
  if (!Array.isArray(products) || !products.length) return products;
  const [byId, media] = await (asked || askFabrics(accountId, token));
  for (const p of products) {      // 173 (Desk #937): pictures that belong to the product, not to one colour
    const m = media.get(p.id);
    p.gallery = m?.gallery || [];
    p.hideCloseups = !!m?.hideCloseups;
  }
  if (byId.size) for (const p of products) if (byId.has(p.id)) p.material = byId.get(p.id);
  return products;
}
