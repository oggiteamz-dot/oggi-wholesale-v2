// OGGI Wholesale v2 — the product's MAIN photo (Recording 164, 02:44–02:58 and 26:38–27:08; Desk #826).
//
// "When the customer photographs, which one is the first photo? He picks any one — we call it the hero image. If
// he forgets, when he presses Create all the photos come up in front of him: which one is the main one?"
//
// The pick is written on every live variant of the product as extra_attrs.heroImage (the same way a colour's
// cut-out is written, js/data/cutouts.js), and the store app shows it first everywhere a product has one picture.
import { supabase, sbCall } from "../lib/supabase-client.js";

/** Every photo of a product, colour by colour, de-duplicated, and the main one if picked. */
export async function productPhotos(productId) {
  if (!productId) return { photos: [], hero: null };
  const { data, error } = await sbCall(
    supabase.from("v2_product_variants").select("id, image_url, images, extra_attrs").eq("product_id", productId).eq("archived", false)
  );
  if (error) return { photos: [], hero: null, error: error.message };
  const photos = [];
  let hero = null;
  for (const v of data || []) {
    const colour = v.extra_attrs?.color || "";
    for (const u of [v.image_url, ...(Array.isArray(v.images) ? v.images : [])]) {
      if (u && !photos.some((x) => x.url === u)) photos.push({ url: u, colour });
    }
    if (!hero && v.extra_attrs?.heroImage) hero = v.extra_attrs.heroImage;
  }
  return { photos, hero };
}

/** Saves the main photo on the product's variants (only rows that differ are written). */
export async function setMainPhoto(productId, url) {
  if (!productId || !url) return { ok: false, error: "Missing product or photo." };
  const { data: vs, error } = await sbCall(
    supabase.from("v2_product_variants").select("id, extra_attrs").eq("product_id", productId).eq("archived", false)
  );
  if (error) return { ok: false, error: error.message };
  let changed = 0;
  for (const v of vs || []) {
    if (v.extra_attrs?.heroImage === url) continue;
    const next = { ...(v.extra_attrs || {}), heroImage: url };
    const r = await sbCall(supabase.from("v2_product_variants").update({ extra_attrs: next }).eq("id", v.id));
    if (r.error) return { ok: false, error: r.error.message };
    changed++;
  }
  return { ok: true, changed };
}

/** The main photo of a shaped product (store side), or null. */
export function heroOf(product) {
  for (const v of product?.variants || []) { if (v.heroImage) return v.heroImage; if (v.extraAttrs?.heroImage) return v.extraAttrs.heroImage; }
  return null;
}
