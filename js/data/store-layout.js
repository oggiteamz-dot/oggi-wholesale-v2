// OGGI Wholesale v2 — reading and saving a storefront's layout, and the store checklist.   13 Dec 2026, Desk #823
// The database side is migration 152 (v2_storefront_layout, v2_set_storefront_layout, v2_store_readiness).
import { supabase, sbCall } from "../lib/supabase-client.js";
import { normaliseLayout, layoutForSave } from "../lib/store-layout.js";

/** The layout the shop window uses. Never throws: a store with no layout (or a network blip) gets {}. */
export async function storefrontLayout(slug) {
  if (!slug) return normaliseLayout(null);
  try {
    const { data, error } = await sbCall(supabase.rpc("v2_storefront_layout", { p_slug: slug }));
    if (error) return normaliseLayout(null);
    return normaliseLayout(data);
  } catch { return normaliseLayout(null); }
}

/** Saves the whole layout of one storefront (the builder always sends everything). */
export async function saveStorefrontLayout(id, layout) {
  const { data, error } = await sbCall(supabase.rpc("v2_set_storefront_layout", { p_id: id, p_layout: layoutForSave(layout) }));
  if (error) return { ok: false, msg: "Could not save. Check the connection and try again." };
  const r = Array.isArray(data) ? data[0] : data;
  return r ? { ok: !!r.ok, msg: r.msg || "" } : { ok: false, msg: "No answer from the server." };
}

/** The store checklist counts for this wholesaler (or, for the owner, any wholesaler). null when not allowed. */
export async function storeReadiness(wid = null) {
  const { data, error } = await sbCall(supabase.rpc("v2_store_readiness", { p_wid: wid }));
  if (error) return null;
  return (Array.isArray(data) ? data[0] : data) || null;
}

/**
 * The products the store builder offers: this wholesaler's live products (only those in the storefront's catalogues
 * when it has some), each with its photos, its colours' cut-outs and its category. Light: no stock, no prices.
 */
export async function builderProducts(wid, catalogIds = []) {
  if (!wid) return [];
  const { data: rows } = await sbCall(
    supabase.from("v2_products").select("id, name, category, archived, created_at").eq("wid", wid).eq("archived", false)
      .order("created_at", { ascending: false })
  );
  let products = rows || [];
  if (catalogIds?.length && products.length) {
    const { data: links } = await sbCall(
      supabase.from("v2_catalog_products").select("product_id").in("catalog_id", catalogIds)
    );
    const inIt = new Set((links || []).map((l) => l.product_id));
    products = products.filter((p) => inIt.has(p.id));
  }
  if (!products.length) return [];
  const ids = products.map((p) => p.id);
  const variants = [];
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await sbCall(
      supabase.from("v2_product_variants").select("product_id, image_url, images, extra_attrs, archived")
        .in("product_id", ids.slice(i, i + 150)).eq("archived", false)
    );
    variants.push(...(data || []));
  }
  const byProduct = new Map();
  for (const v of variants) {
    const e = byProduct.get(v.product_id) || { photos: [], cuts: [] };
    for (const u of [v.image_url, ...(Array.isArray(v.images) ? v.images : [])]) {
      const s = String(u || "").trim();
      if (s && !e.photos.includes(s)) e.photos.push(s);
    }
    const c = String(v.extra_attrs?.cutoutUrl || "").trim();
    if (c && !e.cuts.includes(c)) e.cuts.push(c);
    byProduct.set(v.product_id, e);
  }
  return products.map((p) => ({
    id: p.id, name: p.name, category: String(p.category || "").trim(),
    photos: byProduct.get(p.id)?.photos || [], cuts: byProduct.get(p.id)?.cuts || [],
  }));
}
