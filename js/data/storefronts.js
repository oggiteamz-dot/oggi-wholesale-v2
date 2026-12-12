// =============================================================================
// OGGI Wholesale v2 — STOREFRONTS (data)            Chat 6, Desk #778, 12 Dec 2026
// =============================================================================
// Brief section B. A wholesaler runs several storefronts (one per brand, or
// women-only / men-only). Each one is a shop window over catalogues the
// wholesaler picks; none picked = the whole store. Migration 146.
//
//   #/shop/<slug>   the storefront. The MAIN one's slug is the wholesaler code,
//                   so #/shop/sq opens Square.
//
// Every read here is a gated database function. Nothing reads a table.
// A storefront only ever NARROWS what a buyer can see — the gate is still
// v2_buyer_catalogs(), inside v2_storefront_product_ids().
// =============================================================================

import { supabase, sbCall } from "../lib/supabase-client.js";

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
