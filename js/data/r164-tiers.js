// OGGI Wholesale v2 — customer tiers and seats (migration 153; Recording 164, Desk #826).
// The rules live in the database (v2_store_discount_pct prices every order with the tier); this only relays.
import { supabase, sbCall } from "../lib/supabase-client.js";

const first = (d) => (Array.isArray(d) ? d[0] : d) || null;

/** The store's five tiers: [{ tier, nameEn, nameAr, pct, customers }]. */
export async function myTiers() {
  const { data } = await sbCall(supabase.rpc("v2_my_tiers"));
  return (data || []).map((r) => ({ tier: Number(r.tier), nameEn: r.name_en, nameAr: r.name_ar, pct: Number(r.discount_pct) || 0, customers: Number(r.customers) || 0 }));
}
export async function saveTier(tier, pct) {
  const { data, error } = await sbCall(supabase.rpc("v2_save_tier", { p_tier: tier, p_pct: Number(pct) }));
  if (error) return { ok: false, msg: "Could not save that just now." };
  return first(data) || { ok: false, msg: "No answer from the server." };
}
/** Map clientId → tier (null = Default). */
export async function myClientTiers() {
  const { data } = await sbCall(supabase.rpc("v2_my_client_tiers"));
  return new Map((data || []).map((r) => [r.client_id, r.price_tier == null ? null : Number(r.price_tier)]));
}
export async function setClientTier(clientId, tier) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_client_tier", { p_client_id: clientId, p_tier: tier }));
  if (error) return { ok: false, msg: "Could not save that just now." };
  return first(data) || { ok: false, msg: "No answer from the server." };
}

/** Seats on a store's plan (the store's own, or any store for OGGI's owner). */
export async function seats(wid = null) {
  const { data } = await sbCall(supabase.rpc("v2_seats", { p_wid: wid }));
  return (data || []).map((r) => ({ code: r.code, nameEn: r.name_en, nameAr: r.name_ar, price: Number(r.monthly_price) || 0, qty: Number(r.qty) || 0, total: Number(r.line_total) || 0 }));
}
export async function setSeats(wid, code, qty) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_seats", { p_wid: wid, p_code: code, p_qty: Number(qty) }));
  if (error) return { ok: false, msg: "Could not save that just now." };
  return first(data) || { ok: false, msg: "No answer from the server." };
}

/** What a salesperson may give (owner's switch + max %), read with the rep's own account while ordering for a shop. */
export async function repRights(repAccountId) {
  if (!repAccountId) return null;
  const { data } = await sbCall(supabase.rpc("v2_sales_rights", { p_account_id: repAccountId }));
  const r = first(data);
  return r ? { allow: !!r.allow_price_changes, maxPct: Number(r.max_discount_pct) || 0 } : null;
}

/** The tier a percentage would put a price at: price × (1 − pct). Pure, for the screens. */
export function tierPrice(price, pct) {
  return Math.round(Math.max(0, Number(price) * (1 - (Number(pct) || 0) / 100)) * 100) / 100;
}
