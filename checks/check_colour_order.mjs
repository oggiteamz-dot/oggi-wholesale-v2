// =============================================================================
// check_colour_order.mjs — each colour its own picture, in the wholesaler's order (13 Dec 2026, Desk #778)
// =============================================================================
// Hadi, 00:15, on a series item: "The colours are written again, they're not shown. I want each colour to be
// programmed as its own image, and the wholesaler ... to say: this is the first colour, this is the second, this is
// the third, and to program the whole thing."
//
// THE QUESTIONS
//   1. Order: colorRank on the variants decides the colour order; unranked colours keep coming after, as first seen.
//   2. Packs: one-colour packs follow the colour order; one-size packs go S → XXL; the rest after.
//   3. Pictures: a one-colour pack shows THAT colour's photo; a several-colour pack shows its colours' photos
//      (up to four) in the colour order.
//   4. New products: rankFor() numbers colours 0,1,2 in the order the wholesaler put them; products-admin.js writes it
//      on create AND on update; catalog.js reads it back.
//   5. Quick add: each colour's photo goes to that colour (quickColourPhotos); the ways of selling make the right packs
//      (packsForSelling), and a series with no numbers is refused (checkQuickSelling).
//   6. Wiring: the order card (product-card.js) and the store app use the order and the pictures; Quick add mounts
//      the colour cards and the sell picker; quickCreate applies the selling.
//   7. Arabic: every English string the new parts draw has an Arabic line.
//
// Usage:  node checks/check_colour_order.mjs     (needs checks/node_modules: jsdom)
//
// RED PROOF (13 Dec 2026): colourRanks' sort removed -> 1a fails; packPhotos' colour sort removed -> 3b fails;
// the colorRank line dropped from products-admin.js update path -> 4c fails; quickColourPhotos indexing by
// position instead of by colour -> 5a fails.
// =============================================================================
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://example.invalid/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.CustomEvent = dom.window.CustomEvent;
Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: dom.window.sessionStorage, configurable: true });
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
const noop = () => chain;
const chain = new Proxy(() => chain, { get: (_, k) => (k === "then" ? undefined : k === "rpc" ? async () => ({ data: [] }) : noop), apply: () => chain });
dom.window.supabase = { createClient: () => ({ from: () => chain, rpc: async () => ({ data: [] }), auth: { getSession: async () => ({ data: {} }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, functions: { invoke: async () => ({ data: null }) }, storage: { from: () => chain } }) };

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m); } };
const read = (p) => readFileSync(join(ROOT, p), "utf8");

const { colourRanks, orderColours, orderPacks, packPhotos, photoOfColour, rankFor, packsForSelling } = await import("../js/lib/colour-order.js");
const { quickColourPhotos, checkQuickSelling } = await import("../js/data/quick-product.js");
const { AR } = await import("../js/lib/i18n.js");

const SIZES = ["S", "M", "L", "XL", "XXL"];
const v = (color, size, colorRank, imageUrl) => ({ color, size, colorRank, imageUrl });
const product = {
  colors: [{ name: "Navy" }, { name: "Beige" }, { name: "Olive" }, { name: "White" }],
  variants: [
    v("Navy", "S", 2, "navy.jpg"), v("Beige", "S", 3, "beige.jpg"), v("Olive", "S", 0, "olive.jpg"), v("White", "S", 1, "white.jpg"),
    v("Navy", "M", 2), v("Olive", "M", 0),
  ],
};

console.log("\n1. the wholesaler's colour order");
ok([...colourRanks(product).keys()].join(",") === "olive,white,navy,beige", "1a ranks follow colorRank, not the read order");
ok(orderColours(product).colors.map((c) => c.name).join(",") === "Olive,White,Navy,Beige", "1b colours shown Olive, White, Navy, Beige");
ok(product.colors[0].name === "Navy", "1c the original product is not changed");
const mixed = { colors: [{ name: "Red" }, { name: "Blue" }, { name: "Green" }], variants: [v("Red", "S", null), v("Blue", "S", 0), v("Green", "S", null)] };
ok(orderColours(mixed).colors.map((c) => c.name).join(",") === "Blue,Red,Green", "1d unranked colours come after, as first seen");
ok(orderColours({ colors: [{ name: "A" }] }).colors.length === 1, "1e one colour: nothing to order");

console.log("\n2. packs in a sensible order");
const comp = (color, size, q = 1) => ({ color, size, qtyPerPack: q });
const byColour = ["Beige", "Navy", "White", "Olive"].map((c) => ({ name: "Series", color: c, components: SIZES.map((s) => comp(c, s)) }));
ok(orderPacks(product, byColour).map((p) => p.color).join(",") === "Olive,White,Navy,Beige", "2a one-colour packs follow the colour order");
const bySize = ["XL", "S", "XXL", "M", "L"].map((s) => ({ name: `Size ${s}`, color: null, components: ["Olive", "Navy"].map((c) => comp(c, s)) }));
ok(orderPacks(product, bySize).map((p) => p.components[0].size).join(",") === "S,M,L,XL,XXL", "2b one-size packs go S → XXL");
const full = { name: "Full series", color: null, components: ["Navy", "Olive"].flatMap((c) => SIZES.map((s) => comp(c, s))) };
ok(orderPacks(product, [full, byColour[0]])[1] === full, "2c a several-colour, several-size pack comes after");

console.log("\n3. each pack shows its colour");
ok(packPhotos(product, byColour[1]).join() === "navy.jpg", "3a a Navy pack shows the Navy photo");
ok(packPhotos(product, full).join() === "olive.jpg,navy.jpg", "3b the full series shows its colours' photos in the colour order");
ok(packPhotos(product, { color: null, components: ["Olive", "White", "Navy", "Beige", "Olive"].map((c) => comp(c, "S")) }, 3).length === 3, "3c at most `max` photos");
ok(photoOfColour({ imagesByColor: new Map([["White", ["w1.jpg", "w2.jpg"]]]) }, "white") === "w1.jpg", "3d the colour's own gallery wins, case-insensitive");
ok(packPhotos(product, { color: "Pink", components: [] }).length === 0, "3e a colour with no photo shows nothing (no wrong photo)");

console.log("\n4. new products keep the order");
const draft = ["Olive", "White", "Navy"].flatMap((c) => SIZES.map((s) => ({ color: c, size: s })));
ok(rankFor(draft, "olive") === 0 && rankFor(draft, "White") === 1 && rankFor(draft, "Navy") === 2, "4a rankFor numbers colours 0,1,2 as the wholesaler put them");
ok(rankFor(draft, "Pink") === null, "4b an unknown colour has no rank");
const admin = read("js/data/products-admin.js");
ok(/colorRank:\s*rankFor\(variants,\s*v\.color\)/.test(admin) && /colorRank:\s*rankFor\(wanted,\s*v\.color\)/.test(admin), "4c products-admin.js writes colorRank on create AND update");
ok(/colorRank:\s*v\.extra_attrs\?\.colorRank/.test(read("js/data/catalog.js")), "4d catalog.js reads colorRank back");

console.log("\n5. Quick add, colour by colour");
const fO = { name: "o.jpg" }, fN = { name: "n.jpg" };
const qp = quickColourPhotos({ colours: ["Olive", "White", "Navy"], colourPhotos: new Map([["navy", fN], ["olive", fO]]) });
ok(qp.files[0] === fO && qp.files[1] === fN && qp.coloursPhotos[2].photoIndexes[0] === 1 && qp.coloursPhotos[1].photoIndexes.length === 0,
  "5a each photo goes to its own colour; a colour with no photo gets none");
const ratio = packsForSelling("ratio", ["Olive", "White"], SIZES, { S: 1, M: 2, L: 2, XL: 1, XXL: 1 });
ok(ratio.length === 2 && ratio[0].name === "Series 1-2-2-1-1" && ratio[0].color === "Olive" && ratio[0].cells.reduce((a, c) => a + c.qty, 0) === 7,
  "5b series: one pack per colour, 7 pieces each");
ok(packsForSelling("by-colour", ["Olive", "White", "Navy"], SIZES).length === 3, "5c by colour: one pack per colour");
const bs = packsForSelling("by-size", ["Olive", "White", "Navy"], SIZES);
ok(bs.length === 5 && bs[0].color === null && bs[0].cells.length === 3, "5d by size: one pack per size, every colour in it");
ok(packsForSelling("open", ["A"], SIZES).length === 0 && packsForSelling("series", ["A"], SIZES).length === 0, "5e any amount / full series make no packs here");
ok(packsForSelling("ratio", ["A"], ["S", "M"], { S: 0, M: 3 })[0].cells.length === 1, "5f a size set to 0 is left out of the series");
ok(!checkQuickSelling({ colours: ["A"], sizes: ["S"], sell: { mode: "ratio", curve: { S: 0 } } }).ok, "5g a series with no numbers is refused");
ok(checkQuickSelling({ colours: ["A"], sizes: ["S"], sell: { mode: "open" } }).ok, "5h any amount needs nothing");

console.log("\n6. wiring");
const card = read("js/components/product-card.js");
ok(/product = orderColours\(product\)/.test(card) && /orderPacks\(product, packs\)/.test(card) && /packPhotos\(/.test(card), "6a the order card uses the order and the pictures");
const sa = read("js/views/store-app.js");   // 17 Dec 2026, Desk #937: no little photo beside the series any more (REMOVALS-APPROVED.md)
ok(/orderPacks\(/.test(sa) && /orderColours\(/.test(sa), "6b the store app uses them too");
const qv = read("js/views/quick-product.js");
ok(/mountColourCards\(/.test(qv) && /mountSellPick\(/.test(qv) && /qp-colour-cards/.test(qv) && /qp-sell-pick/.test(qv), "6c Quick add mounts the colour cards and the sell picker");
const qd = read("js/data/quick-product.js");
ok(/quickColourPhotos\(form\)/.test(qd) && /applyQuickSelling\(wid, productId, form\)/.test(qd) && /checkQuickSelling\(form\)/.test(qd), "6d quickCreate attaches the photos and applies the selling");

console.log("\n7. Arabic");
const strings = new Set();
for (const f of ["js/components/qp-colour-builder.js"]) {
  for (const m of read(f).matchAll(/\bt\(\s*"([^"]+)"/g)) strings.add(m[1]);
}
const missing = [...strings].filter((s) => !AR[s]);
ok(strings.size >= 10 && missing.length === 0, `7a ${strings.size} strings, every one in Arabic${missing.length ? " — missing: " + missing.join(" | ") : ""}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
