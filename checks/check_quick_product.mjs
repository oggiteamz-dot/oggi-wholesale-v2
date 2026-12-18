#!/usr/bin/env node
// =============================================================================
// check_quick_product.mjs — Chat 4 (Desk #778), 12 Dec 2026
// =============================================================================
// THE QUESTIONS, in Hadi's words (Recording 162, 14:03–31:00):
//   "Create the product first and give it its ID / code."
//   "Basic form only: code, name, colours, sizes, wholesale price, category."
//   "Photograph the label … and the fields fill themselves."
//
// What a Quick add sends must be EXACTLY the draft the long builder sends —
// one variant per colour × size, the price on every one, the opening stock
// in the field createProduct() reads (`openingStock`), SKUs unique — or a
// product made in fifteen seconds is a different, worse product.
//
// RED PROOFS (12 Dec 2026), each applied to js/lib/quick-draft.js, the gate
// run, then reverted:
//   * opening stock written as `qty` instead of `openingStock`  -> Q5 fails
//     (this was the real first draft: createProduct() would have silently
//      created every product with zero stock)
//   * the SKU collision counter removed                          -> Q4 fails
//   * labelToForm filling a missing price with 0                 -> Q8 fails
//   * the code requirement dropped                               -> Q1 fails
// =============================================================================
import {
  normaliseCode, makeSku, buildQuickDraft, labelToForm, suggestCode, SIZE_PRESETS,
} from "../js/lib/quick-draft.js";

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log("  ✓ " + msg); } else { fail++; console.log("  ✗ " + msg); } };

console.log("Quick add — a product starts with its code");

// Q1 — the code is required; name, colours, sizes, price too; each names its field
{
  const r = buildQuickDraft({ code: "", name: "Shirt", colours: ["Black"], sizes: ["M"], price: 10 });
  ok(!r.ok && r.field === "code", "Q1 no code → refused, and the code field is the one named");
  ok(buildQuickDraft({ code: "A1", name: "", colours: ["Black"], sizes: ["M"], price: 10 }).field === "name", "Q1b no name → name");
  ok(buildQuickDraft({ code: "A1", name: "S", colours: [], sizes: ["M"], price: 10 }).field === "colours", "Q1c no colour → colours");
  ok(buildQuickDraft({ code: "A1", name: "S", colours: ["Black"], sizes: [], price: 10 }).field === "sizes", "Q1d no size → sizes");
  ok(buildQuickDraft({ code: "A1", name: "S", colours: ["Black"], sizes: ["M"], price: "" }).field === "price", "Q1e no price → price");
  ok(buildQuickDraft({ code: "A1", name: "S", colours: ["Black"], sizes: ["M"], price: 0 }).ok, "Q1f a price of 0 is allowed (samples, gifts)");
}

// Q2 — the code is normalised for display; the server compares upper(btrim())
ok(normaliseCode("  sg3286b ") === "SG3286B", "Q2 '  sg3286b ' → 'SG3286B'");
ok(normaliseCode("art   4471") === "ART 4471", "Q2b inner spaces collapse to one");

// Q3 — every colour × size is one variant, price on all, minimum order 1
{
  const r = buildQuickDraft({ code: "ls-01", name: "Linen shirt", category: "Linen shirts",
    colours: ["Khaki", "White"], sizes: SIZE_PRESETS["S–XXL"], price: "7.5" });
  const v = r.draft?.variants || [];
  ok(r.ok && v.length === 10, "Q3 2 colours × 5 sizes = 10 variants");
  ok(v.every((x) => x.price === "7.5" && !("moqQty" in x)), "Q3b price 7.50 on every variant, and no minimum (Desk #942: MOQ removed)");
  ok(r.draft.code === "LS-01" && r.draft.sellingModel === "open" && !("moqQty" in r.draft), "Q3c the draft carries the code; sells loose; no minimum");
  ok(v.some((x) => x.color === "Khaki" && x.size === "XXL" && x.colorHex), "Q3d a known colour gets its swatch colour");
}

// Q4 — SKUs are unique even when colour names share their first letters
{
  const r = buildQuickDraft({ code: "P1", name: "x", colours: ["Light blue", "Light brown"], sizes: ["M"], price: 1 });
  const skus = r.draft.variants.map((v) => v.sku);
  ok(new Set(skus).size === skus.length, `Q4 'Light blue' and 'Light brown' get different SKUs (${skus.join(", ")})`);
  ok(makeSku("ls 01", "Off White", "XL") === "LS01-OFFWHI-XL", "Q4b SKU = CODE-COLOUR-SIZE, SKU-safe");
}

// Q5 — opening stock goes where createProduct() reads it
{
  const r = buildQuickDraft({ code: "P1", name: "x", colours: ["Black"], sizes: ["M", "L"], price: 1, qtyEach: "12" });
  ok(r.draft.variants.every((v) => v.openingStock === 12), "Q5 'In stock, each' = openingStock on every variant (allocationsFor reads openingStock)");
  const z = buildQuickDraft({ code: "P1", name: "x", colours: ["Black"], sizes: ["M"], price: 1 });
  ok(z.draft.variants[0].openingStock === 0, "Q5b left empty → 0, never invented");
}

// Q6 — duplicates typed twice collapse; nothing is silently dropped
{
  const r = buildQuickDraft({ code: "P1", name: "x", colours: ["Black", "black", " Black "], sizes: ["M", "m"], price: 1 });
  ok(r.draft.variants.length === 1, "Q6 'Black, black, Black' × 'M, m' = one variant");
}

// Q7 — a product too big for one screen is refused in words
ok(buildQuickDraft({ code: "P1", name: "x", colours: Array.from({ length: 21 }, (_, i) => `C${i}`),
  sizes: Array.from({ length: 10 }, (_, i) => `S${i}`), price: 1 }).field === "sizes", "Q7 21 × 10 = 210 combinations → split it");

// Q8 — a label fills only what it saw
{
  const f = labelToForm({ code: " sg3286b", name: "Linen shirt", colours: ["Khaki", "khaki", "Navy"], sizes: ["S", "M"], price: null, material: "100% linen" });
  ok(f.code === "SG3286B" && f.name === "Linen shirt", "Q8 code and name copied, code normalised");
  ok(f.price === "" && f.category === "", "Q8b no price and no category on the label → left empty, never 0");
  ok(f.colours.length === 2 && f.material === "100% linen", "Q8c colours de-duplicated; fabric kept");
  ok(JSON.stringify(labelToForm(null)) === JSON.stringify({ code: "", name: "", category: "", colours: [], sizes: [], price: "", material: "" }), "Q8d an empty answer fills nothing");
}

// Q9 — "No code? Make one"
ok(suggestCode("Linen shirt", 12) === "LIN-013", "Q9 'Linen shirt', 12 products → LIN-013");
ok(suggestCode("", 0) === "P-001", "Q9b nothing to go on → P-001");

console.log("----------------------------------------------------------------");
if (fail) { console.log(` ✗ FAIL — ${fail} of ${pass + fail} assertions failed.`); process.exit(1); }
console.log(` ✓ PASS — ${pass} assertions.`);
