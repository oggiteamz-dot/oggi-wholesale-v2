// =============================================================================
// check_store_app.mjs — the store as an app + every item's selling rule (12 Dec 2026, Desk #778 follow-up)
// =============================================================================
// Hadi, 22:25: "I want it to be like a full-on app. We had a good design with a hero banner and different
// categories ... that was just a filter. I don't like this. Also give it different rules. Each item has one of
// the different rules ... per pack, per colour, per size."
//
// THE QUESTIONS
//   1. Rules: does describeRule() name every way of selling from the product's own data and packs —
//      Any amount, Units of N, Min N per colour, Min N pieces, Series 1-2-1-1-1, Full series, By colour,
//      By size, Carton of N — and say plainly when a pack-only item has no packs?
//   2. "How ordering works" lists each rule a store uses once, in a fixed order.
//   3. Pack contents stay left-to-right inside an Arabic sentence (isolate marks).
//   4. The billboard: the storefront's own picture/video first, then up to four products with photos, one per
//      category before any repeats. Category TILES carry a photo and a count, never the same product twice.
//   5. The app never prices on its own: the product page wraps the SAME order card (ctx.makeCard →
//      renderProductCard in buyer.js) and tiles price through effectivePrice().
//   6. Nothing removed: buyer.js still builds the classic list after the app branch, and "Classic list" brings it
//      back; the visitor page in storefronts.js likewise.
//   7. Arabic: every English string the app and the rules draw has an Arabic line.
//   8. The OGGI console furniture is hidden ONLY while the store is open (body.sa-on / body.sa-chrome).
//
// Usage:  node checks/check_store_app.mjs     (needs checks/node_modules: jsdom)
//
// RED PROOF (12 Dec 2026): describeRule's by-size branch removed -> 1f fails ("Carton of 4" instead of
// "By size · 4 pcs"); heroSlides' one-per-category pass removed -> 4b fails; the isolate marks removed from
// packContentsText -> 3 fails; makeCard dropped from buyer.js -> 5a fails.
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

// A do-nothing database: this gate reads no data; it only needs the modules to load.
const noop = () => chain;
const chain = new Proxy(() => chain, { get: (_, k) => (k === "then" ? undefined : k === "rpc" ? async () => ({ data: [] }) : noop), apply: () => chain });
dom.window.supabase = { createClient: () => ({ from: () => chain, rpc: async () => ({ data: [] }), auth: { getSession: async () => ({ data: {} }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, functions: { invoke: async () => ({ data: null }) }, storage: { from: () => chain } }) };

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m); } };
const read = (p) => readFileSync(join(ROOT, p), "utf8");

const { describeRule, rulesInUse, curveOf, packContentsText } = await import("../js/lib/store-rules.js");
await import("../js/lib/store-app-ar.js");
const { AR } = await import("../js/lib/i18n.js");

// ---------------------------------------------------------------- fixtures --
const SIZES = ["S", "M", "L", "XL", "XXL"];
const comp = (color, size, q = 1) => ({ color, size, qtyPerPack: q });
const seriesBox = (color, w) => ({ name: `Series ${w.join("-")}`, color, components: SIZES.map((s, i) => comp(color, s, w[i])) });
const colourPack = (color, q = 1) => ({ name: "Colour pack", color, components: SIZES.map((s) => comp(color, s, q)) });
const sizePack = (size, colours) => ({ name: `Size ${size}`, color: null, components: colours.map((c) => comp(c, size)) });

console.log("\n1. every way of selling is named from the product's own data");
ok(describeRule({ sellingModel: "open" }, []).short === "Any amount", "1a open → Any amount");
ok(describeRule({ sellingModel: "open", baseUnit: 6 }, []).short === "Units of 6", "1b base unit 6 → Units of 6");
ok(describeRule({ sellingModel: "open", moqPerColour: 12 }, []).short === "Any amount", "1c an old per-colour minimum is not shown (Desk #942: MOQ removed)");
ok(describeRule({ sellingModel: "open", moqQty: 24 }, []).short === "Any amount", "1d nor an old product minimum");
const r1 = describeRule({ sellingModel: "ratio" }, [seriesBox("Black", [1, 2, 1, 1, 1]), seriesBox("White", [1, 2, 1, 1, 1])]);
ok(r1.short === "Series 1-2-1-1-1" && r1.pieces === 6 && r1.kind === "series-box", `1e ratio → ${r1.short}, 6 pieces`);
const r2 = describeRule({ sellingModel: "prepack" }, SIZES.map((s) => sizePack(s, ["Black", "Bone", "Green", "White"])));
ok(r2.kind === "by-size" && r2.short === "By size · 4 pcs", `1f one size × every colour → ${r2.short}`);
const r3 = describeRule({ sellingModel: "prepack" }, [colourPack("Army", 2), colourPack("Navy", 2)]);
ok(r3.kind === "by-colour" && r3.short === "By colour · 10 pcs", `1g one colour × every size → ${r3.short}`);
const carton = { name: "Mixed carton", components: ["Black", "Navy"].flatMap((c) => [comp(c, "S"), comp(c, "M", 2), comp(c, "L", 2), comp(c, "XL")]) };
const r4 = describeRule({ sellingModel: "prepack" }, [carton]);
ok(r4.kind === "carton" && r4.short === "Carton of 12", `1h mixed carton → ${r4.short}`);
const full = { name: "Full series", components: ["Beige", "Navy"].flatMap((c) => SIZES.map((s) => comp(c, s))) };
const r5 = describeRule({ sellingModel: "series" }, [full]);
ok(r5.kind === "full-series" && r5.short === "Full series · 10 pcs" && /2 colours/.test(r5.long), `1i full series → ${r5.short}`);
const r6 = describeRule({ sellingModel: "ratio" }, []);
ok(r6.kind === "bundle-missing" && /not set up/.test(r6.long), "1j pack-only item with no packs says so, never a fake rule");
ok(curveOf(seriesBox("X", [1, 2, 2, 1, 1]).components.reverse()).text === "1-2-2-1-1", "1k the curve is read in shop size order, not stored order");

console.log("\n2. How ordering works: each rule once, fixed order");
const prods = [{ id: "a", sellingModel: "ratio" }, { id: "b", sellingModel: "open" }, { id: "c", sellingModel: "ratio" }, { id: "d", sellingModel: "open", baseUnit: 6 }];
const packs = new Map([["a", [seriesBox("B", [1, 2, 1, 1, 1])]], ["c", [seriesBox("W", [1, 2, 1, 1, 1])]]]);
const used = rulesInUse(prods, packs).map((r) => r.kind);
ok(JSON.stringify(used) === JSON.stringify(["any", "units", "series-box"]), `2 rules in use = ${used.join(", ")}`);

console.log("\n3. pack contents keep their order inside Arabic");
const txt = packContentsText(seriesBox("B", [1, 2, 1, 1, 1]));
ok(txt.startsWith("⁦") && txt.endsWith("⁩") && txt.includes("S1 M2 L1 XL1 XXL1"), "3 contents wrapped in a left-to-right isolate");

console.log("\n4. billboard and category tiles");
const { heroSlides, categoryTiles, productCode, coverOf } = await import("../js/views/store-app.js");
const P = (id, cat, img, extra = {}) => ({ id, name: id, category: cat, primaryImage: img, variants: [{ sku: `${id.toUpperCase()}-BLK-S` }], ...extra });
const list = [P("t1", "Tees", "t1.jpg"), P("t2", "Tees", "t2.jpg"), P("t3", "Tees", "t3.jpg"), P("j1", "Jeans", "j1.jpg"), P("x1", "Shirts", null), P("s2", "Shirts", "s2.jpg")];
const slides = heroSlides(list, { heroUrl: "hero.mp4", heroMediaType: "video" });
ok(slides[0].kind === "media" && slides[0].mediaType === "video", "4a the storefront's own video is the first slide");
const cats = slides.filter((s) => s.kind === "product").map((s) => s.product.category);
ok(cats.slice(0, 3).sort().join() === "Jeans,Shirts,Tees", `4b one product per category before any repeat (${cats.join(", ")})`);
ok(slides.filter((s) => s.kind === "product").every((s) => s.url) && slides.length <= 5, "4c only products with a photo, at most four");
const tiles = categoryTiles(list);
ok(tiles.length === 3 && tiles.every((t) => t.image), "4d a tile per category, each with a photo");
ok(new Set(tiles.map((t) => t.image)).size === tiles.length, "4e no two tiles show the same picture");
ok(tiles.find((t) => t.label === "Shirts").image === "s2.jpg", "4f a category whose first item has no photo uses one that has");
ok(productCode(list[0]) === "T1" && coverOf(list[4]) === null, "4g code from the SKU; no photo → null, never a broken image");

console.log("\n5. the app never prices on its own");
const buyer = read("js/views/buyer.js");
const app = read("js/views/store-app.js");
const branch = buyer.indexOf("if (storeAppWanted()) {");
ok(branch > 0 && /makeCard: \(product\) => renderProductCard\(/.test(buyer.slice(branch, branch + 2500)), "5a the product page is the SAME order card (renderProductCard)");
ok(/effectivePrice\(\{/.test(app) && !/v2_submit_order|supabase\.rpc/.test(app), "5b tiles price through effectivePrice(); no order or RPC of its own");
ok(/priceCart\(lines, pricingCtx\)/.test(app), "5c the order pill totals through priceCart(), like the cart");

console.log("\n6. nothing removed");
ok(branch > 0 && buyer.indexOf("renderCatalogToolbar({", branch) > branch, "6a the classic list is still built after the app branch");
// 18 Dec 2026, Desk #937: "no old pages" — the way back to the classic list is gone (REMOVALS-APPROVED.md).
ok(!/data-classic/.test(app) && /export function storeAppWanted\(\) \{\s*return true;/.test(app), "6b the store always opens as the app; no Classic list button");
ok(/Back to the store app/.test(buyer), "6c the classic list has a way back to the app");
const sf = read("js/views/storefronts.js");
ok(sf.indexOf("if (storeAppWanted()) {") > 0 && sf.indexOf("renderStorefrontHero({ facts, actions })") > sf.indexOf("if (storeAppWanted()) {"), "6d the visitor page is kept behind the app branch");

console.log("\n7. Arabic for every string drawn");
const strings = new Set();
for (const src of [app, read("js/lib/store-rules.js")]) {
  for (const m of src.matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)) strings.add(JSON.parse(`"${m[1]}"`));
}
const missing = [...strings].filter((s) => !Object.prototype.hasOwnProperty.call(AR, s));
ok(missing.length === 0, `7 ${strings.size} strings, ${missing.length} without Arabic${missing.length ? ": " + missing.slice(0, 6).join(" | ") : ""}`);

console.log("\n8. the console furniture steps aside only for the store");
const css = read("css/store-app.css");
const hides = css.split("}").filter((r) => /#topbar|#bottomnav|#sidenav/.test(r) && /display:\s*none/.test(r));
ok(hides.length >= 2 && hides.every((r) => /body\.sa-(on|chrome)/.test(r)), "8a every rule that hides #topbar/#bottomnav is scoped to body.sa-on or body.sa-chrome");
ok(/document\.body\.classList\.remove\("sa-on"\)/.test(app) && /removeChrome\(\)/.test(app), "8b the classes come off when the buyer leaves the store");

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
