// =============================================================================
// OGGI Wholesale v2 — QUICK ADD: A PRODUCT STARTS WITH ITS CODE   Chat 4, Desk #778
// =============================================================================
// Hadi, Recording 162 (14:03–31:00): "90% of our customers only have a phone.
// Take a photo, type the basics, done." "Create the product first and give it
// its ID — the code on the box, the label, the invoice — before any photo is
// uploaded or generated." "Type a code: if it exists it opens, if not it is
// created." "Pricing rules: everything in this group +10%, in one tap."
//
// This file is the data half. It never re-implements product creation: the
// quick path builds the SAME draft the full builder sends and hands it to
// createProduct(), so a product made in fifteen seconds is exactly the
// product the long form would have made — same variants, same SKUs rules,
// same default catalog, same stock receive. Only the code (v2_products.
// source_ref, one per store since migration 144) and the fabric are new.
//
// The pure helpers (normaliseCode, makeSku, buildQuickDraft, labelToForm,
// suggestCode) take no network and are exercised by
// checks/check_quick_product.mjs.
// =============================================================================

import { supabase, sbCall } from "../lib/supabase-client.js";
import { createProduct } from "./products-admin.js";
import { uploadProductImage } from "./uploads.js";   // Desk #942
import { createPack } from "./prepacks.js";   // 13 Dec 2026: packs made from Quick add
import { packsForSelling } from "../lib/colour-order.js";
import { applyQuickCutouts } from "./cutouts.js";   // 13 Dec 2026, 00:40: each colour's see-through cut-out

export {
  SIZE_PRESETS, COMMON_COLOURS, normaliseCode, makeSku, buildQuickDraft, labelToForm, suggestCode,
} from "../lib/quick-draft.js";
import { normaliseCode, buildQuickDraft, labelToForm } from "../lib/quick-draft.js";

// ---------------------------------------------------------------- network --

/** Escape % _ \ so an ilike becomes a case-insensitive EXACT match. */
const likeExact = (s) => String(s).replace(/[\\%_]/g, (m) => "\\" + m);

/**
 * Type a code → the product, or null.
 * Looks at the product code first (what is on the box), then a variant SKU,
 * then a barcode at any of the three tiers — so a scanned label opens its
 * product too. Only this wholesaler's products.
 */
export async function findProductByCode(wid, code) {
  const c = String(code || "").trim();
  if (!wid || !c) return null;

  const { data: byRef } = await sbCall(
    supabase.from("v2_products").select("id, name, source_ref, archived")
      .eq("wid", wid).ilike("source_ref", likeExact(c)).limit(2)
  );
  if (byRef && byRef.length) return { id: byRef[0].id, name: byRef[0].name, via: "code" };

  const { data: bySku } = await sbCall(
    supabase.from("v2_product_variants").select("product_id, sku, v2_products!inner(id, wid, name)")
      .eq("v2_products.wid", wid).ilike("sku", likeExact(c)).limit(1)
  );
  if (bySku && bySku.length) return { id: bySku[0].product_id, name: bySku[0].v2_products?.name, via: "sku" };

  const { data: resolved } = await sbCall(supabase.rpc("v2_resolve_barcode", { p_wid: wid, p_code: c }));
  if (resolved && resolved.length) {
    const vid = resolved[0].variant_id;
    const { data: v } = await sbCall(supabase.from("v2_product_variants").select("product_id").eq("id", vid).maybeSingle());
    if (v?.product_id) return { id: v.product_id, name: resolved[0].product_name, via: "barcode" };
  }
  return null;
}

/** The two columns the full editor needs that getProductForEdit() does not
 *  select. Kept here so that function's select list is never edited. */
export async function getCodeAndMaterial(productId) {
  if (!productId) return { code: "", material: "" };
  const { data } = await sbCall(
    supabase.from("v2_products").select("source_ref, material").eq("id", productId).maybeSingle()
  );
  return { code: data?.source_ref || "", material: data?.material || "" };
}

/** How many products this store has — for the first-time guide and the
 *  suggested code. */
export async function countProducts(wid) {
  // Not through sbCall(): it returns { data, error } and drops `count`, which
  // made every store look empty (the guide showed on a store with 40 products,
  // and every suggested code was -001). Found on the 360px walk, 12 Dec.
  try {
    const { count, error } = await supabase.from("v2_products")
      .select("id", { count: "exact", head: true }).eq("wid", wid);
    if (error) { console.error("[supabase]", error); return 0; }
    return count || 0;
  } catch (err) {
    console.error("[supabase] unexpected", err);
    return 0;
  }
}

/** Categories this store already uses, most used first — the quick form
 *  offers them so "Linen shirts" is typed once, not misspelt twice. */
export async function usedCategories(wid) {
  const { data } = await sbCall(supabase.from("v2_products").select("category").eq("wid", wid).not("category", "is", null));
  const counts = new Map();
  (data || []).forEach((r) => {
    const k = String(r.category || "").trim();
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  });
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

// Desk #942 (18 Dec 2026): a colour's photo goes up the moment it is added, so Create does not wait for it.
const early = new WeakMap();
export function startQuickUpload(wid, state, file) {
  if (!file || early.has(file) || !globalThis.crypto?.randomUUID) return;
  state.draftId ||= crypto.randomUUID();
  early.set(file, uploadProductImage({ file, wid, productId: state.draftId }).catch(() => null));
}
const quickUploader = async (o) => {
  const sent = early.has(o.file) ? await early.get(o.file) : null;
  return sent?.ok ? sent : uploadProductImage(o);
};

/**
 * Create from the quick form. Never blocks on photos or AI: none are sent.
 * Returns createProduct()'s answer plus { productId, code }.
 */
export async function quickCreate(wid, form) {
  const built = buildQuickDraft(form);
  if (!built.ok) return built;
  // 13 Dec 2026 (Desk #778): each colour's own photo goes up with the product, tied to that colour only; the colours
  // are created in the order the wholesaler set, which createProduct() records as the colour order.
  const colourPhotos = quickColourPhotos(form);
  if (colourPhotos.files.length) { built.draft.photos = colourPhotos.files; built.draft.coloursPhotos = colourPhotos.coloursPhotos; }
  const sellCheck = checkQuickSelling(form);
  if (!sellCheck.ok) return sellCheck;
  if (form.draftId) built.draft.id = form.draftId;
  const res = await createProduct(wid, built.draft, { uploader: quickUploader });
  if (!res.ok) {
    const msg = String(res.error || "");
    if (/v2_products_code_per_store_uq|duplicate key/i.test(msg) && /code|source_ref|v2_products_code/i.test(msg)) {
      return { ok: false, field: "code", error: `Another product already has the code ${built.draft.code}. Type it in the box above to open it, or use a different code.` };
    }
    return res;
  }
  // createProduct() returns the id under a few historical names; find it
  // by code when it does not, which is exact now that codes are unique.
  let productId = res.productId || res.product?.id || res.id || null;
  if (!productId) {
    const found = await findProductByCode(wid, built.draft.code);
    productId = found?.id || null;
  }
  // 13 Dec 2026: how it sells, chosen in the sheet — the product's rule and its packs, made now.
  const sold = productId ? await applyQuickSelling(wid, productId, form) : { ok: true, sold: false };
  res.sold = !!sold.sold;
  // 13 Dec 2026, 00:40 (Desk #778): each colour's cut-out goes up with the product, so buyers see the item, not a dot.
  if (productId) {
    const cuts = await applyQuickCutouts(wid, productId, form);
    res.cutouts = cuts.saved;
    if (!cuts.ok) { res.variantsFailed = [...(res.variantsFailed || []), "cutouts"]; res.message = res.message || "The product was made, but a colour's cut-out could not be saved."; }
  }
  if (!sold.ok) { res.sold = false; res.variantsFailed = [...(res.variantsFailed || []), "packs"]; res.message = sold.error; }
  return { ...res, productId, code: built.draft.code };
}

/** "How do you sell it?" — the first-time guide's last question. */
export async function setSellingModel(productId, model) {
  if (!["open", "prepack", "series", "ratio"].includes(model)) return { ok: false, error: "Unknown way of selling." };
  const { error } = await sbCall(
    supabase.from("v2_products").update({ selling_model: model, updated_at: new Date().toISOString() }).eq("id", productId)
  );
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** Read one label / box / invoice line. Same function the catalogue import
 *  uses, in its single-product mode. Honest when AI is not switched on. */
export async function readLabel(file) {
  const b64 = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { const s = String(r.result || ""); const i = s.indexOf(","); resolve(i >= 0 ? s.slice(i + 1) : s); };
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  const { data, error } = await supabase.functions.invoke("extract-catalog-from-image", {
    body: { imageBase64: b64, mimeType: file.type || "image/jpeg", mode: "label" },
  });
  if (error) return { ok: false, reason: "network_error", message: "Could not reach the label reader. Type the details instead." };
  // The live function's "not configured" text is written for a developer
  // (secrets, project settings). A wholesaler on a phone gets one plain line.
  if (data?.reason === "not_configured") {
    return { ok: false, reason: "not_configured", message: "AI reading isn't switched on yet. Type the details instead — everything else works. (Needs an AI key on the project.)" };
  }
  if (!data?.ok) return { ok: false, reason: data?.reason || "unknown", message: data?.message || "The label could not be read." };
  // The live function before its label mode existed answers with catalogue
  // ROWS; turn the first product's rows into one product rather than failing.
  if (data.product) return { ok: true, form: labelToForm(data.product) };
  if (Array.isArray(data.rows) && data.rows.length) {
    const first = data.rows[0];
    const same = data.rows.filter((r) => (r.product_name || "") === (first.product_name || ""));
    return {
      ok: true,
      form: labelToForm({
        code: first.sku ? String(first.sku).split(/[-_ ]/)[0] : null,
        name: first.product_name, colours: same.map((r) => r.color), sizes: same.map((r) => r.size),
        price: first.price,
      }),
    };
  }
  return { ok: false, reason: "empty", message: "Nothing readable was found on that photo." };
}

// ------------------------------------------------- pricing for a group --

export async function previewGroupPrice(wid, pct, { category = null, catalogId = null, includeArchived = false } = {}) {
  const { data, error } = await sbCall(supabase.rpc("v2_group_price_preview", {
    p_wid: wid, p_pct: pct, p_category: category || null, p_catalog_id: catalogId || null, p_include_archived: includeArchived,
  }));
  if (error) return { ok: false, error: error.message };
  const r = Array.isArray(data) ? data[0] : data;
  return {
    ok: true,
    variantCount: r?.variant_count || 0, productCount: r?.product_count || 0,
    minBefore: r?.min_before, maxBefore: r?.max_before, minAfter: r?.min_after, maxAfter: r?.max_after,
    skippedArchived: r?.skipped_archived || 0,
  };
}

export async function applyGroupPrice(wid, pct, { category = null, catalogId = null, includeArchived = false } = {}) {
  const { data, error } = await sbCall(supabase.rpc("v2_group_price_apply", {
    p_wid: wid, p_pct: pct, p_category: category || null, p_catalog_id: catalogId || null, p_include_archived: includeArchived,
  }));
  if (error) return { ok: false, error: error.message };
  const r = Array.isArray(data) ? data[0] : data;
  return { ok: true, batchId: r?.batch_id, variantCount: r?.variant_count || 0 };
}


// ------------------------------------------------- 13 Dec 2026, Desk #778 --
// Quick add, colour by colour: each colour's photo, and how it sells (js/components/qp-colour-builder.js).

/** The colour photos as createProduct() takes them: the files in colour order, and which file is which colour's. */
export function quickColourPhotos(form = {}) {
  const map = form.colourPhotos instanceof Map ? form.colourPhotos : new Map();
  const files = [];
  const coloursPhotos = [];
  for (const c of form.colours || []) {
    const f = map.get(String(c || "").trim().toLowerCase());
    if (!f) { coloursPhotos.push({ colour: String(c).trim(), photoIndexes: [] }); continue; }
    files.push(f);
    coloursPhotos.push({ colour: String(c).trim(), photoIndexes: [files.length - 1] });
  }
  return { files, coloursPhotos };
}

/** A series needs at least one size with a number in it. */
export function checkQuickSelling(form = {}) {
  const mode = form.sell?.mode || "open";
  if (mode !== "ratio") return { ok: true };
  const packs = packsForSelling("ratio", form.colours, form.sizes, form.sell?.curve || {});
  return packs.length ? { ok: true } : { ok: false, field: "sell", error: "Give at least one size a number in the series." };
}

const MODEL_OF = { ratio: "ratio", "by-colour": "prepack", "by-size": "prepack", series: "series" };

/** Sets the product's way of selling and makes its packs (one per colour, or per size). The full series is made by
 *  the database itself when the product becomes 'series'. Any amount needs nothing. */
export async function applyQuickSelling(wid, productId, form = {}) {
  const mode = form.sell?.mode || "open";
  const model = MODEL_OF[mode];
  if (!model) return { ok: true, sold: false };
  const { data: vs, error: vErr } = await sbCall(
    supabase.from("v2_product_variants").select("id, extra_attrs").eq("product_id", productId).eq("archived", false)
  );
  if (vErr) return { ok: false, error: "The product was made, but its packs could not be: " + vErr.message };
  const idOf = new Map((vs || []).map((v) => [`${String(v.extra_attrs?.color || "").toLowerCase()}|${String(v.extra_attrs?.size || "").toLowerCase()}`, v.id]));
  const packs = packsForSelling(mode, form.colours, form.sizes, form.sell?.curve || {});
  if (mode === "ratio") {
    const sizes = (form.sizes || []).filter(Boolean);
    await sbCall(supabase.from("v2_products").update({
      ratio_curve: { sizes, weights: sizes.map((z) => Math.max(0, Math.floor(Number(form.sell?.curve?.[z] ?? 1)) || 0)) },
    }).eq("id", productId));
  }
  for (const p of packs) {
    const components = p.cells
      .map((c) => ({ variantId: idOf.get(`${String(c.colour).toLowerCase()}|${String(c.size).toLowerCase()}`), qtyPerPack: c.qty }))
      .filter((c) => c.variantId && c.qtyPerPack > 0);
    if (!components.length) continue;
    const r = await createPack(wid, productId, { name: p.name, color: p.color, components });
    if (!r.ok) return { ok: false, error: "The product was made, but one of its packs could not be." };
  }
  const set = await setSellingModel(productId, model);
  if (!set.ok) return { ok: false, error: set.error };
  return { ok: true, sold: true };
}
