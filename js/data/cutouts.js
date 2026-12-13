// OGGI Wholesale v2 — saving a colour's see-through cut-out.                 13 Dec 2026, 00:40, Desk #778
//
// A cut-out is the item alone on a transparent background (WebP or PNG). It goes into the same product-photo bucket as
// the photos, under the wholesaler's own folder (the storage rules check it), and its address is written on every
// variant of that colour as extra_attrs.cutoutUrl — which js/data/catalog.js reads and the store shows instead of a dot.
// The file is uploaded as it is: no re-encoding, because a JPEG would lose the transparency.
import { supabase, sbCall } from "../lib/supabase-client.js";

const BUCKET = "v2-product-img";
const key = (c) => String(c || "").trim().toLowerCase();

/** Uploads one cut-out and records it on the colour's variants. */
export async function saveColourCutout(wid, productId, colour, blob) {
  if (!wid || !productId || !colour || !blob) return { ok: false, error: "Missing product, colour or file." };
  const type = blob.type === "image/png" ? "image/png" : "image/webp";
  const path = `${wid}/${productId}/cut-${crypto.randomUUID()}.${type === "image/png" ? "png" : "webp"}`;
  const up = await sbCall(supabase.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false, cacheControl: "31536000" }));
  if (up.error) return { ok: false, error: up.error.message || "The cut-out could not be uploaded." };
  const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  const { data: vs, error } = await sbCall(
    supabase.from("v2_product_variants").select("id, extra_attrs").eq("product_id", productId).eq("archived", false)
  );
  if (error) return { ok: false, error: error.message };
  const mine = (vs || []).filter((v) => key(v.extra_attrs?.color) === key(colour));
  for (const v of mine) {
    const r = await sbCall(supabase.from("v2_product_variants").update({ extra_attrs: { ...(v.extra_attrs || {}), cutoutUrl: url } }).eq("id", v.id));
    if (r.error) return { ok: false, error: r.error.message };
  }
  return { ok: true, url, variants: mine.length };
}

/** Quick add: every ready cut-out of the sheet, after the product is made. */
export async function applyQuickCutouts(wid, productId, form = {}) {
  const map = form.colourCuts instanceof Map ? form.colourCuts : new Map();
  const ready = (form.colours || []).map((c) => {
    const e = map.get(key(c));
    return e && (e.status === "ok" || e.status === "own") && e.blob ? { colour: String(c).trim(), blob: e.blob } : null;
  }).filter(Boolean);
  let saved = 0;
  for (const r of ready) {
    const s = await saveColourCutout(wid, productId, r.colour, r.blob);
    if (s.ok) saved++;
  }
  return { ok: saved === ready.length, saved, wanted: ready.length };
}

// ---- 13 Dec 2026, Desk #823: the full product editor (existing products) ---------------------------------------

/** The wholesaler a product belongs to (the cut-out goes under that wholesaler's folder). */
export async function widOfProduct(productId) {
  if (!productId) return null;
  const { data } = await sbCall(supabase.from("v2_products").select("wid").eq("id", productId).maybeSingle());
  return data?.wid || null;
}

/** Puts a cut-out address on a colour's variants, or takes it off (url null). Only rows that differ are written. */
export async function setColourCutoutUrl(productId, colour, url) {
  if (!productId || !colour) return { ok: false, error: "Missing product or colour." };
  const { data: vs, error } = await sbCall(
    supabase.from("v2_product_variants").select("id, extra_attrs").eq("product_id", productId).eq("archived", false)
  );
  if (error) return { ok: false, error: error.message };
  const mine = (vs || []).filter((v) => key(v.extra_attrs?.color) === key(colour));
  let changed = 0;
  for (const v of mine) {
    const now = v.extra_attrs?.cutoutUrl || null;
    if ((now || null) === (url || null)) continue;
    const next = { ...(v.extra_attrs || {}) };
    if (url) next.cutoutUrl = url; else delete next.cutoutUrl;
    const r = await sbCall(supabase.from("v2_product_variants").update({ extra_attrs: next }).eq("id", v.id));
    if (r.error) return { ok: false, error: r.error.message };
    changed++;
  }
  return { ok: true, changed };
}
