// =============================================================================
// OGGI Wholesale v2 — STOREFRONTS (data)            Chat 6, Desk #778, 12 Dec 2026
// =============================================================================
// Brief section B. A wholesaler runs several storefronts (one per brand, or
// women-only / men-only). Migration 146. Since 174 (Desk #937) each one has its
// OWN products: everything in the store, or the ones the wholesaler picked.
//
//   #/shop/<slug>   the storefront. The MAIN one's slug is the wholesaler code,
//                   so #/shop/sq opens Square.
//
// Every read here is a gated database function. Nothing reads a table.
// A storefront only ever NARROWS what a buyer can see — the gate is still
// v2_buyer_catalogs(), inside v2_storefront_product_ids().
// =============================================================================

import { supabase, sbCall } from "../lib/supabase-client.js";
import { listCatalogs } from "./catalogs.js";
import { shapeGoods } from "../lib/store-visitor.js";   // Desk #942

/** The storefront's own address inside this app. */
export function storefrontHash(slug) {
  return `#/shop/${encodeURIComponent(slug || "")}`;
}

/** The full link a wholesaler copies and sends. */
export function storefrontUrl(slug) {
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}${storefrontHash(slug)}`;
}

/** Public facts. null when there is no such (shown) storefront. */
export async function storefrontFacts(slug) {
  if (!slug) return null;
  const { data } = await sbCall(supabase.rpc("v2_storefront_facts", { p_slug: slug }));
  const r = Array.isArray(data) ? data[0] : null;
  if (!r) return null;
  return {
    id: r.id,
    wid: r.wid,
    slug: r.slug,
    name: r.name,
    tagline: r.tagline || "",
    wholesalerName: r.wholesaler_name || "",
    brandName: r.brand_name || "",
    isMain: !!r.is_main,
    heroUrl: r.hero_url || "",
    heroMediaType: r.hero_media_type === "video" ? "video" : "image",
    heroCta: r.hero_cta || "",
    heroProductId: r.hero_product_id || null,
    showBeforeApproval: !!r.show_before_approval,
    accessMode: r.access_mode || "closed",
    storeToken: r.store_token || "",
    currency: r.currency || "$",
    siblingCount: Number(r.sibling_count) || 0,
  };
}

/** The same store's other storefronts ("Our other shops"). */
export async function storefrontSiblings(slug) {
  if (!slug) return [];
  const { data } = await sbCall(supabase.rpc("v2_storefront_siblings", { p_slug: slug }));
  return (data || []).map((r) => ({
    slug: r.slug, name: r.name, heroUrl: r.hero_url || "",
    heroMediaType: r.hero_media_type === "video" ? "video" : "image", isMain: !!r.is_main,
  }));
}

/** Products before approval: names, photos, categories. NEVER a price —
 *  the function has no price column. Empty unless the storefront allows it. */
export async function storefrontPreview(slug) {
  if (!slug) return [];
  const { data } = await sbCall(supabase.rpc("v2_storefront_preview", { p_slug: slug }));
  return (data || []).map((r) => ({
    id: r.product_id, name: r.name, category: r.category || "",
    imageUrl: r.image_url || "", colours: Number(r.colours) || 0,
  }));
}

/** Desk #942 (176): the same goods with every colour, every picture, sizes and fabric. Still never a price.
 *  Falls back to the short list if the server does not know the newer question. */
export async function storefrontGoods(slug) {
  if (!slug) return [];
  const { data, error } = await sbCall(supabase.rpc("v2_storefront_goods", { p_slug: slug }));
  if (error || !Array.isArray(data)) return (await storefrontPreview(slug)).map((p) => ({ ...p, primaryImage: p.imageUrl, colors: [], sizes: [], variants: [] }));
  return shapeGoods(data);
}

/** The banner's button (176): what it says and what it opens. to: collection | category | product | offer | signup */
export async function setStorefrontButton({ id, text = "", to = "collection", key = null }) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_storefront_button", { p_id: id, p_text: text || null, p_to: to, p_key: key || null }));
  const r = Array.isArray(data) ? data[0] : null;
  if (error || !r) return { ok: false, msg: error?.message || "Could not save. Check your connection and try again." };
  return { ok: !!r.ok, msg: r.msg };
}

/** The storefront a sign-up link belongs to (177), or null. */
export async function storefrontForSignup(token) {
  if (!token) return null;
  const { data } = await sbCall(supabase.rpc("v2_storefront_for_signup", { p_token: token }));
  return typeof data === "string" && data ? data : null;
}

/** For a signed-in buyer: the ids of the products this storefront shows them. */
export async function storefrontProductIds(slug, accountId) {
  if (!slug || !accountId) return [];
  const { data } = await sbCall(
    supabase.rpc("v2_storefront_product_ids", { p_slug: slug, p_account_id: accountId })
  );
  return (data || []).map((r) => r.product_id);
}

/** B2. The app opened on a custom domain: which storefront? null if none. */
export async function storefrontByHost(host) {
  if (!host) return null;
  const { data } = await sbCall(supabase.rpc("v2_storefront_by_host", { p_host: host }));
  if (typeof data === "string") return data || null;
  return null;
}

// ------------------------------------------------------------ wholesaler side

export async function myStorefronts() {
  const { data } = await sbCall(supabase.rpc("v2_my_storefronts"));
  return (data || []).map((r) => ({
    id: r.id, slug: r.slug, name: r.name, tagline: r.tagline || "",
    brandId: r.brand_id || null, brandName: r.brand_name || "",
    isMain: !!r.is_main, active: !!r.active, sortOrder: r.sort_order,
    heroUrl: r.hero_url || "", heroMediaType: r.hero_media_type === "video" ? "video" : "image",
    heroCta: r.hero_cta || "", heroProductId: r.hero_product_id || null,
    showBeforeApproval: !!r.show_before_approval, customDomain: r.custom_domain || "",
    catalogIds: r.catalog_ids || [], productCount: Number(r.product_count) || 0,
    updatedAt: r.updated_at,
  }));
}

/** Create (id null) or change. catalogIds null = leave the catalogues alone;
 *  [] = the whole store. */
export async function saveStorefront({ id = null, name, slug = null, tagline = null, brandId = null,
  catalogIds = null, showBeforeApproval = null, customDomain = null, active = null }) {
  const { data, error } = await sbCall(supabase.rpc("v2_save_storefront", {
    p_id: id, p_name: name, p_slug: slug, p_tagline: tagline, p_brand_id: brandId,
    p_catalog_ids: catalogIds, p_show_before_approval: showBeforeApproval,
    p_custom_domain: customDomain, p_active: active,
  }));
  const r = Array.isArray(data) ? data[0] : null;
  if (error || !r) return { ok: false, msg: error?.message || "Could not save. Check your connection and try again." };
  return { ok: !!r.ok, msg: r.msg, id: r.storefront_id, slug: r.slug };
}

export async function setStorefrontHero({ id, url, mediaType = "image", cta = "", productId = null }) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_storefront_hero", {
    p_id: id, p_url: url || null, p_media_type: mediaType, p_cta: cta || null, p_product_id: productId || null,
  }));
  const r = Array.isArray(data) ? data[0] : null;
  if (error || !r) return { ok: false, msg: error?.message || "Could not save the hero." };
  return { ok: !!r.ok, msg: r.msg };
}

export async function setMainStorefront(id) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_main_storefront", { p_id: id }));
  const r = Array.isArray(data) ? data[0] : null;
  if (error || !r) return { ok: false, msg: error?.message || "Could not change the main storefront." };
  return { ok: !!r.ok, msg: r.msg };
}

// ------------------------------------------------ what a storefront shows (174)

/** { whole, products: [ids in order], pinned: [ids] }. whole = everything in the store. */
export async function storefrontPicks(id) {
  const { data } = await sbCall(supabase.rpc("v2_storefront_picks", { p_id: id }));
  return { whole: data?.whole !== false, products: data?.products || [], pinned: data?.pinned || [] };
}

export async function setStorefrontProducts(id, { whole, products = [], pinned = [] }) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_storefront_products", {
    p_id: id, p_whole: !!whole, p_products: products, p_pinned: pinned,
  }));
  const r = Array.isArray(data) ? data[0] : null;
  if (error || !r) return { ok: false, msg: error?.message || "Could not save. Check your connection and try again." };
  return { ok: !!r.ok, msg: r.msg, count: Number(r.product_count) || 0 };
}

/** On or off. Any storefront, the main one too. */
export async function setStorefrontActive(id, active) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_storefront_active", { p_id: id, p_active: !!active }));
  const r = Array.isArray(data) ? data[0] : null;
  if (error || !r) return { ok: false, msg: error?.message || "Could not save. Check your connection and try again." };
  return { ok: !!r.ok, msg: r.msg };
}

/** "Show in": every storefront, and whether this product is on it. productId null = a product not made yet. */
export async function productStorefronts(productId = null) {
  const { data } = await sbCall(supabase.rpc("v2_product_storefronts", { p_product: productId }));
  return (data || []).map((r) => ({ id: r.id, name: r.name, slug: r.slug, isMain: !!r.is_main, active: !!r.active, whole: !!r.whole, shown: !!r.shown }));
}

export async function setProductStorefronts(productId, ids) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_product_storefronts", { p_product: productId, p_ids: ids }));
  return { ok: !error && data === true };
}

/** Where a store opens: its main storefront, or the first one that is on. null = none. */
export async function homeStorefront(wid) {
  if (!wid) return null;
  const { data } = await sbCall(supabase.rpc("v2_home_storefront", { p_wid: wid }));
  return typeof data === "string" && data ? data : null;
}

/** The wholesaler switched every storefront off. */
export async function storeClosed(wid) {
  const { data } = await sbCall(supabase.rpc("v2_store_closed", { p_wid: wid }));
  return data === true;
}

/** An old catalogue link (#/c/…) → the storefront that took its place. */
export async function storefrontForToken(token) {
  if (!token) return null;
  const { data } = await sbCall(supabase.rpc("v2_storefront_for_token", { p_token: token }));
  return typeof data === "string" && data ? data : null;
}

/** Storefronts as the product lists behind them: [{ id, name }] — for a price change or a share link that takes "a group
 *  of products". One that shows everything is the store's full list. */
export async function storefrontLists(wid) {
  const [sfs, { rows }] = await Promise.all([myStorefronts(), listCatalogs(wid)]);
  const all = rows.find((c) => c.isDefault)?.id || null;
  return sfs.map((s) => ({ id: s.catalogIds[0] || all, name: s.name, whole: !s.catalogIds.length })).filter((x) => x.id);
}

/** Which storefronts each product is on, for a whole list of products at once: (productId) => [storefronts].
 *  memberships is catalogMembership(wid) — a picked storefront keeps its products in a list of its own. */
export function storefrontsOf(storefronts, memberships) {
  return (productId) => {
    const lists = new Set((memberships.get(productId) || []).map((c) => c.id));
    return (storefronts || []).filter((s) => !s.catalogIds.length || s.catalogIds.some((id) => lists.has(id)));
  };
}

// ------------------------------------------------------------ shop by category

/** B4. The categories a list of products actually has, biggest first, each
 *  with its count. Uses the wholesaler's own words ("Linen shirts"), so a
 *  buyer sees the same names the wholesaler typed. Empty and blank → none. */
export function categoriesOf(products) {
  const counts = new Map();
  for (const p of products || []) {
    const raw = String(p?.category || "").trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    const e = counts.get(key) || { key, label: raw, count: 0 };
    e.count += 1;
    counts.set(key, e);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Products in one category (key from categoriesOf). null/"" = all. */
export function inCategory(products, key) {
  if (!key) return products || [];
  return (products || []).filter((p) => String(p?.category || "").trim().toLowerCase() === key);
}
