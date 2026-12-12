// =============================================================================
// OGGI Wholesale v2 — PLANS & PER-ITEM PRICES (data)   Chat 10, Desk #778, 12 Dec 2026
// =============================================================================
// Brief section I, voice note 163 (28:29–32:40): three subscriptions — Desk only,
// website only, Desk + website — and the Desk paid per item by how many images.
//
// Every price is a ROW in the database (migration 150), never a number in this
// file: v2_plans and v2_generation_pricing. The OGGI owner edits them on
// #/owner/plans and the next screen that opens shows the new numbers.
//
// The locks themselves are in the database (v2_has_module). Nothing here decides
// what a store may do; this file only reads what the server says and asks it to
// change things on the owner's behalf.
// =============================================================================

import { supabase, sbCall } from "../lib/supabase-client.js";

export const MODULES = ["desk", "website"];

// ------------------------------------------------------------------ readers
let plansCache = null;
let pricingCache = null;

/** The plans, cheapest first. Public: it is a price list. */
export async function getPlans({ fresh = false } = {}) {
  if (plansCache && !fresh) return plansCache;
  const { data, error } = await sbCall(supabase.rpc("v2_plans_list"));
  if (error) throw new Error(error.message || "Could not load the plans");
  plansCache = (data || []).map((p) => ({ ...p, monthly_price: Number(p.monthly_price), unlocks: p.unlocks || [] }));
  return plansCache;
}

/** The one row of per-item generation prices. */
export async function getGenerationPricing({ fresh = false } = {}) {
  if (pricingCache && !fresh) return pricingCache;
  const { data, error } = await sbCall(supabase.rpc("v2_generation_pricing_get"));
  if (error) throw new Error(error.message || "Could not load the prices");
  const row = (Array.isArray(data) ? data[0] : data) || {};
  pricingCache = {
    small_max_images: Number(row.small_max_images ?? 6),
    small_price: Number(row.small_price ?? 4),
    large_max_images: Number(row.large_max_images ?? 10),
    large_price: Number(row.large_price ?? 6),
    extra_per_image: Number(row.extra_per_image ?? 1),
    currency: row.currency || "$",
    updated_at: row.updated_at || null,
  };
  return pricingCache;
}

/** The price of ONE item with `images` images — the same arithmetic as the
 *  database's v2_generation_quote (checks/check_plans_client.mjs holds them
 *  together). For showing a price before sending; the server records the real one. */
export function quoteFor(images, p) {
  const n = Math.max(1, Math.floor(Number(images) || 1));
  if (n <= p.small_max_images) return p.small_price;
  if (n <= p.large_max_images) return p.large_price;
  return p.large_price + (n - p.large_max_images) * p.extra_per_image;
}

/** A whole request: one price per item, by how many images each item gets. */
export function quoteItems(imageCounts, p) {
  const per = imageCounts.map((n) => quoteFor(n, p));
  return { per, total: Math.round(per.reduce((a, b) => a + b, 0) * 100) / 100 };
}

/** "$4" or "$3.50" — whole numbers without decimals. */
export function price(n, currency = "$") {
  const v = Number(n) || 0;
  return `${currency}${Number.isInteger(v) ? v : v.toFixed(2)}`;
}

/** The signed-in wholesaler's plan. */
export async function getMyPlan() {
  const { data, error } = await sbCall(supabase.rpc("v2_my_plan"));
  if (error) throw new Error(error.message || "Could not load your plan");
  return data || null;
}

let myPlanPromise = null;
/** One shared read per screen-load for the small checks ("is the Desk in my plan?"). */
export function myPlanOnce() {
  if (!myPlanPromise) myPlanPromise = getMyPlan().catch(() => null);
  return myPlanPromise;
}
export function forgetMyPlan() { myPlanPromise = null; }

/** Does this plan unlock `module`? A plan we could not read counts as yes, so a
 *  network blip never hides a screen — the server is the lock, not this. */
export function planHas(plan, module) {
  if (!plan || !Array.isArray(plan.unlocks)) return true;
  return plan.unlocks.includes(module);
}

export async function getMyCharges(limit = 100) {
  const { data, error } = await sbCall(supabase.rpc("v2_my_generation_charges", { p_limit: limit }));
  if (error) throw new Error(error.message || "Could not load your items");
  return data || [];
}

/** OGGI owner: every store's plan and this month's quoted items. */
export async function getOwnerPlansOverview() {
  const { data, error } = await sbCall(supabase.rpc("v2_owner_plans_overview"));
  if (error) throw new Error(error.message || "Could not load the stores' plans");
  const byWid = new Map();
  (data || []).forEach((r) => byWid.set(r.wid, { ...r, month_quoted: Number(r.month_quoted), all_quoted: Number(r.all_quoted) }));
  return byWid;
}

let overviewPromise = null;
/** The owner's Wholesalers page asks once for all its cards. */
export function ownerOverviewOnce({ fresh = false } = {}) {
  if (!overviewPromise || fresh) overviewPromise = getOwnerPlansOverview().catch(() => new Map());
  return overviewPromise;
}

// ------------------------------------------------------------------ writers
function firstRow(data) { return Array.isArray(data) ? data[0] : data; }

export async function setWholesalerPlan(wid, plan) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_wholesaler_plan", { p_wid: wid, p_plan: plan }));
  if (error) return { ok: false, error: error.message || "Could not reach the server" };
  const row = firstRow(data);
  overviewPromise = null;
  return { ok: !!row?.ok, error: row?.error || "" };
}

export async function savePlan(plan) {
  const { data, error } = await sbCall(supabase.rpc("v2_save_plan", { p: plan }));
  if (error) return { ok: false, error: error.message || "Could not reach the server" };
  const row = firstRow(data);
  plansCache = null;
  return { ok: !!row?.ok, error: row?.error || "" };
}

export async function saveGenerationPricing(p) {
  const { data, error } = await sbCall(supabase.rpc("v2_save_generation_pricing", { p }));
  if (error) return { ok: false, error: error.message || "Could not reach the server" };
  const row = firstRow(data);
  pricingCache = null;
  return { ok: !!row?.ok, error: row?.error || "" };
}

/** WhatsApp with the upgrade request already written. No number: WhatsApp asks
 *  who to send it to (the same pattern as invitations and share links). */
export function upgradeLink(storeName, planName) {
  const text = `Hi OGGI — ${storeName || "our store"} would like to move to the "${planName}" plan.`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
