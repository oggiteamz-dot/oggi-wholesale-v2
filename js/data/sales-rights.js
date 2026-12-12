// =============================================================================
// OGGI Wholesale v2 — WHAT A SALESPERSON MAY DO WITH MONEY     Chat 3, Desk #778
// =============================================================================
// Migration 143. Hadi, Recording 163: "the salesperson can change quantities
// (and price, within what the owner allows) … and can place an order for a
// customer."
//
// Every rule here lives in the DATABASE. This module only relays: it never
// decides whether a price is allowed, because a rule a browser enforces is a
// rule anyone with the browser's console can skip. The screens use rights()
// only to decide what to SHOW — a field the server would refuse anyway is
// hidden, so nobody types into a box that cannot work.
//
// "Owner" in the brief = the WHOLESALER (the store's owner). OGGI's own
// `owner` role is not involved anywhere in this file.
// =============================================================================

import { supabase, sbCall } from "../lib/supabase-client.js";
import { salesAccountId } from "./sales-reads.js";

const first = (data) => (Array.isArray(data) ? data[0] : data) || null;

/** The signed-in salesperson's own limits:
 *  { allowPriceChanges, maxDiscountPct, actorLabel, wholesalerName } or null. */
export async function myRights() {
  const id = salesAccountId();
  if (!id) return null;
  const { data } = await sbCall(supabase.rpc("v2_sales_rights", { p_account_id: id }));
  const r = first(data);
  if (!r) return null;
  return {
    allowPriceChanges: !!r.allow_price_changes,
    maxDiscountPct: Number(r.max_discount_pct) || 0,
    actorLabel: r.actor_label || "",
    wholesalerName: r.wholesaler_name || "",
    wid: r.wid,
  };
}

/** The salesperson adds a shop (with a login made for it). */
export async function addShop({ shopName, ownerName, phone, sells, discountPct = 0, buyerKind = null }) {
  const id = salesAccountId();
  if (!id) return { ok: false, msg: "Sign in again." };
  const { data, error } = await sbCall(supabase.rpc("v2_sales_create_client", {
    p_account_id: id, p_shop_name: shopName, p_owner_name: ownerName, p_phone: phone,
    p_sells: sells, p_discount_pct: discountPct || 0, p_buyer_kind: buyerKind,
  }));
  if (error) return { ok: false, msg: "Could not add this shop just now." };
  return first(data) || { ok: false, msg: "No answer from the server." };
}

export async function setShopDiscount(clientId, pct) {
  const id = salesAccountId();
  if (!id) return { ok: false, msg: "Sign in again." };
  const { data, error } = await sbCall(supabase.rpc("v2_sales_set_client_discount", {
    p_account_id: id, p_client_id: clientId, p_discount_pct: pct,
  }));
  if (error) return { ok: false, msg: "Could not save that just now." };
  return first(data) || { ok: false, msg: "No answer from the server." };
}

/** The shop's buyer session, so the salesperson walks the same store at the
 *  same prices the customer would see. */
export async function actAs(clientId) {
  const id = salesAccountId();
  if (!id) return { ok: false, msg: "Sign in again." };
  const { data, error } = await sbCall(supabase.rpc("v2_sales_act_as", { p_account_id: id, p_client_id: clientId }));
  if (error) return { ok: false, msg: "Could not open the store for this shop." };
  return first(data) || { ok: false, msg: "No answer from the server." };
}

// ---------------------------------------------------------- the owner side --

/** Owner (wholesaler session) only: every salesperson and their limits. */
export async function listSalesRights() {
  const { data } = await sbCall(supabase.rpc("v2_team_sales_rights"));
  return (data || []).map((r) => ({
    id: r.id, username: r.username, actorLabel: r.actor_label, active: r.active,
    allowPriceChanges: !!r.allow_price_changes, maxDiscountPct: Number(r.max_discount_pct) || 0,
  }));
}

export async function saveSalesRights(accountId, allow, maxPct) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_sales_rights", {
    p_account_id: accountId, p_allow: !!allow, p_max_discount_pct: Number(maxPct) || 0,
  }));
  if (error) return { ok: false, msg: "Could not save that just now." };
  return first(data) || { ok: false, msg: "No answer from the server." };
}

/** Every live product of the rep's store, with its photo, list price and what
 *  this shop pays now if a negotiated price exists (migration 143). */
export async function shopPriceList(clientId) {
  const id = salesAccountId();
  if (!id) return [];
  const { data } = await sbCall(supabase.rpc("v2_sales_price_list", { p_account_id: id, p_client_id: clientId }));
  return (data || []).map((r) => ({
    variantId: r.variant_id, productId: r.product_id, productName: r.product_name || "Product",
    sku: r.sku, color: r.color, size: r.size, listPrice: Number(r.list_price) || 0,
    images: [r.image_url, ...(Array.isArray(r.images) ? r.images : [])].filter(Boolean),
    overrideId: r.override_id || null,
    overridePrice: r.override_price == null ? null : Number(r.override_price),
    overrideNote: r.override_note || "", overrideBy: r.override_by || "",
  }));
}
