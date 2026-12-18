// OGGI Wholesale v2 — wholesaler-side pricing admin (Batch 6)
import { supabase, sbCall } from "../lib/supabase-client.js";

/** Everything one product's pricing panel needs in one call: its
 * quantity prices, and its variants' retail price and barcode. */
export async function getProductPricing(productId) {
  const [{ data: tiers }, { data: variants }] = await Promise.all([
    sbCall(supabase.from("v2_pricing_tiers").select("*").eq("product_id", productId).order("min_qty", { ascending: true })),
    sbCall(supabase.from("v2_product_variants").select("id, sku, price, retail_price, extra_attrs, reorder_point, reorder_qty, lead_time_days, barcode, image_url, images").eq("product_id", productId).eq("archived", false)),
  ]);
  return {
    tiers: (tiers || []).map((t) => ({ id: t.id, minQty: t.min_qty, unitPrice: Number(t.unit_price) })),
    variants: (variants || []).map((v) => ({
      id: v.id, sku: v.sku, price: Number(v.price ?? 0),
      retailPrice: v.retail_price != null ? Number(v.retail_price) : null,
      color: v.extra_attrs?.color, size: v.extra_attrs?.size,
      // Batch 9: reorder-point automation fields, all nullable -- a SKU
      // with none of these set never generates a reorder suggestion.
      reorderPoint: v.reorder_point, reorderQty: v.reorder_qty, leadTimeDays: v.lead_time_days,
      // Batch 10: the real scannable barcode (UPC/EAN or an internal
      // warehouse label), separate from the SKU string -- see
      // migrations/016 for why these are kept distinct.
      barcode: v.barcode,
      // Batch 13: product photography for the hologram/360 viewer. imageUrl
      // is a single hero shot; images is an ordered array of {url} frames
      // for a true drag-to-rotate 360 view once real multi-angle photos
      // exist for this SKU (see js/lib/animations/product-hologram.js).
      imageUrl: v.image_url, images: Array.isArray(v.images) ? v.images : [],
    })),
  };
}

/**
 * Set how a product may be ordered. CR-0001, 24 Aug 2026.
 *
 * A targeted single-column update, deliberately NOT updateProduct(): that
 * takes a whole draft (name, images, the variant grid) and rewrites the row
 * from it. Sending a partial draft through it is how a product loses its
 * photos because someone only meant to change one flag.
 *
 * Values are unchanged from what the server already enforces --
 * v2_enforce_selling_model (migration 063) rejects loose lines for 'series',
 * 'prepack' and 'ratio' with identical logic. The order-setup panel writes
 * only 'open' or 'prepack'; the other two keep working for products already
 * set to them, and nothing is ever re-classified behind a wholesaler's back.
 */
export async function setSellingModel(productId, model) {
  if (!["open", "prepack", "ratio", "series"].includes(model)) {
    return { error: { message: `Unknown selling model "${model}"` } };
  }
  return sbCall(
    supabase.from("v2_products")
      .update({ selling_model: model, updated_at: new Date().toISOString() })
      .eq("id", productId)
  );
}

export async function addTier(productId, minQty, unitPrice) {
  return sbCall(supabase.from("v2_pricing_tiers").insert({ product_id: productId, min_qty: minQty, unit_price: unitPrice }));
}

export async function removeTier(tierId) {
  return sbCall(supabase.from("v2_pricing_tiers").delete().eq("id", tierId));
}

export async function setVariantRetailPrice(variantId, retailPrice) {
  return sbCall(supabase.from("v2_product_variants").update({
    retail_price: retailPrice === "" || retailPrice == null ? null : retailPrice,
    updated_at: new Date().toISOString(),
  }).eq("id", variantId));
}

/** Batch 10: the real scannable barcode for this SKU, used by the mobile
 * receive-scan and pick-scan screens (js/views/mobile-ops.js). null clears
 * it. The unique-when-set index on the column (migrations/016) means a
 * duplicate barcode across two SKUs fails here with a real Postgres
 * uniqueness error rather than silently overwriting the other SKU's
 * assignment. */
export async function setVariantBarcode(variantId, barcode) {
  return sbCall(supabase.from("v2_product_variants").update({
    barcode: barcode === "" || barcode == null ? null : barcode.trim(),
    updated_at: new Date().toISOString(),
  }).eq("id", variantId));
}

/** Batch 9: per-SKU reorder-point automation settings. All three fields are
 * optional/independent -- a wholesaler can set just a reorder point without
 * a reorder qty (the reorder-suggestions report falls back to a computed
 * suggestion, see js/data/inventory-intelligence.js) or just a lead time
 * for reference without opting into the reorder feature at all. */
export async function setVariantReorderSettings(variantId, { reorderPoint, reorderQty, leadTimeDays }) {
  return sbCall(supabase.from("v2_product_variants").update({
    reorder_point: reorderPoint === "" || reorderPoint == null ? null : reorderPoint,
    reorder_qty: reorderQty === "" || reorderQty == null ? null : reorderQty,
    lead_time_days: leadTimeDays === "" || leadTimeDays == null ? null : leadTimeDays,
    updated_at: new Date().toISOString(),
  }).eq("id", variantId));
}

/** Batch 13: save this SKU's photo(s) for the hologram/360 viewer.
 * `urls` is an ordered array of image URLs typed/pasted by the wholesaler,
 * one per physical angle they have a real photo for (front, 3/4, back,
 * etc.) -- as few as zero (clears imagery back to the generated
 * placeholder) or one (single hero shot, tilt-only viewer) or many (true
 * drag-to-rotate 360). The first URL doubles as image_url (used anywhere
 * in the app that just wants a single representative photo, e.g. a future
 * catalog thumbnail) so that column never silently drifts out of sync
 * with images[0]. */
export async function setVariantImages(variantId, urls) {
  const cleaned = (urls || []).map((u) => u.trim()).filter(Boolean);
  return sbCall(supabase.from("v2_product_variants").update({
    image_url: cleaned[0] || null,
    images: cleaned.map((url) => ({ url })),
    updated_at: new Date().toISOString(),
  }).eq("id", variantId));
}
