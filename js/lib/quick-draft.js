// =============================================================================
// OGGI Wholesale v2 — QUICK ADD, THE PURE HALF                  Chat 4, Desk #778
// =============================================================================
// No imports, no network, no DOM: codes, SKUs, the quick form → the draft that
// createProduct() already understands, and what a label photo filled in.
// Kept import-free so checks/check_quick_product.mjs can run it in Node
// (js/lib/supabase-client.js touches `window` at load — the same wall
// js/lib/product-reference.js and login-doors.js are split out for).
// =============================================================================

export const SIZE_PRESETS = {
  "S–XL": ["S", "M", "L", "XL"],
  "XS–XXL": ["XS", "S", "M", "L", "XL", "XXL"],
  "S–XXL": ["S", "M", "L", "XL", "XXL"],
  "36–46": ["36", "38", "40", "42", "44", "46"],
  "28–36": ["28", "30", "32", "34", "36"],
  "One size": ["One size"],
};

export const COMMON_COLOURS = [
  ["Black", "#111827"], ["White", "#FFFFFF"], ["Navy", "#1E3A5F"], ["Grey", "#9CA3AF"],
  ["Beige", "#D6C3A5"], ["Khaki", "#A3925F"], ["Olive", "#4D7C0F"], ["Brown", "#78350F"],
  ["Blue", "#2563EB"], ["Sky", "#7DD3FC"], ["Red", "#B91C1C"], ["Burgundy", "#7F1D1D"],
  ["Green", "#15803D"], ["Pink", "#EC4899"], ["Cream", "#F5E9D3"], ["Mustard", "#CA8A04"],
];

/** "  ls-01 " -> "LS-01". Spaces inside a code collapse to one; nothing else
 *  is invented. The server compares upper(btrim()), so this is display only. */
export function normaliseCode(code) {
  return String(code || "").trim().replace(/\s+/g, " ").toUpperCase().slice(0, 40);
}

/** A SKU-safe token: "Off White" -> "OFFWHI", "XL" -> "XL". */
function token(s, n) {
  return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, n) || "X";
}

/** CODE-COLOUR-SIZE. Unique per product as long as colour and size pairs
 *  are, which buildQuickDraft guarantees. */
export function makeSku(code, colour, size) {
  const base = normaliseCode(code).replace(/\s+/g, "") || "P";
  return [base, colour ? token(colour, 6) : null, size ? token(size, 5) : null].filter(Boolean).join("-");
}

const hexOf = (name) => {
  const hit = COMMON_COLOURS.find(([n]) => n.toLowerCase() === String(name || "").trim().toLowerCase());
  return hit ? hit[1] : null;
};

const uniq = (list) => {
  const seen = new Set(); const out = [];
  for (const raw of list || []) {
    const v = String(raw ?? "").trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase()); out.push(v);
  }
  return out;
};

/**
 * The basic form → the draft createProduct() already understands.
 * Every colour × every size is one variant; the price is spread onto all of
 * them exactly as the full builder does ("Applies to every colour and size").
 * Returns { ok, draft } or { ok:false, error, field }.
 */
export function buildQuickDraft(form = {}) {
  const code = normaliseCode(form.code);
  const name = String(form.name || "").trim();
  const colours = uniq(form.colours);
  const sizes = uniq(form.sizes);
  const price = form.price === "" || form.price == null ? NaN : Number(form.price);
  const qty = Math.max(0, Math.floor(Number(form.qtyEach) || 0));

  if (!code) return { ok: false, field: "code", error: "Every product starts with its code — the one on the box, the label or the invoice." };
  if (!name) return { ok: false, field: "name", error: "Give it a short name buyers will recognise." };
  if (!colours.length) return { ok: false, field: "colours", error: "Add at least one colour." };
  if (!sizes.length) return { ok: false, field: "sizes", error: "Pick the sizes it comes in." };
  if (!Number.isFinite(price) || price < 0) return { ok: false, field: "price", error: "Enter the wholesale price per piece." };
  if (colours.length * sizes.length > 200) return { ok: false, field: "sizes", error: "That is more than 200 colour and size combinations — split it into two products." };

  const variants = [];
  const skus = new Set();
  for (const c of colours) {
    for (const s of sizes) {
      let sku = makeSku(code, c, s);
      // Two colours whose first six letters match ("Light blue", "Light
      // brown") would collide; a counter keeps them apart rather than
      // silently dropping one.
      let n = 2;
      while (skus.has(sku)) sku = `${makeSku(code, c, s)}-${n++}`;
      skus.add(sku);
      variants.push({
        sku, color: c, size: s, colorHex: hexOf(c),
        price: String(Math.round(price * 100) / 100), cost: "", retailPrice: "", moqQty: 1, barcode: "",
        openingStock: qty, // opening stock for this cell — read by allocationsFor()
      });
    }
  }

  return {
    ok: true,
    draft: {
      code,
      name,
      category: String(form.category || "").trim(),
      material: String(form.material || "").trim(),
      description: "",
      sellingModel: "open",
      moqQty: 1,
      locationId: form.locationId || null,
      supplierId: null,
      barcode: "",
      photos: [],
      colourBarcodes: [],
      coloursPhotos: [],
      variants,
    },
  };
}

/** What the label reader returned → what the quick form shows. Nothing the
 *  reader did not see is filled in. */
export function labelToForm(product = {}) {
  const p = product || {};
  return {
    code: p.code ? normaliseCode(p.code) : "",
    name: p.name || "",
    category: p.category || "",
    colours: uniq(p.colours),
    sizes: uniq(p.sizes),
    price: p.price != null && Number.isFinite(Number(p.price)) ? String(p.price) : "",
    material: p.material || "",
  };
}

/** "No code on the box?" — a short one from the name and a counter, e.g.
 *  "Linen shirt", 12 products so far -> "LIN-013". Only a suggestion: the
 *  wholesaler sees it and can change it, and the server still refuses a
 *  duplicate. */
export function suggestCode(name, productCount = 0) {
  const t = String(name || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "P";
  return `${t}-${String((Number(productCount) || 0) + 1).padStart(3, "0")}`;
}
