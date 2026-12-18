// =============================================================================
// check_store_layout.mjs — the wholesaler builds the store app (13 Dec 2026, Desk #823)
// =============================================================================
// Hadi, 14:54: "prep everything for me, the different views, and make sure the views are able to build this."
//
// THE QUESTIONS
//   1. The layout (js/lib/store-layout.js): an empty layout changes NOTHING (same slides, same categories, every
//      shelf on); chosen banner products come in the chosen order with their own headline, skip products that are
//      gone, and the storefront's own picture can be switched off; categories take the shop's name, order, cover and
//      hidden flag; the save shape drops empty values; the checklist lines and score.
//   2. The product editor's colour order (js/components/pf-colour-cuts.js): variants sorted by colorRank (stable,
//      unranked last); moving a colour; seeding the cut-outs a product already has.
//   3. Wiring: the store app reads the layout (loads it, wraps the hero/category pickers, applies headlines, hides
//      switched-off shelves); the storefront page mounts the builder; the editor sorts before rebuilding colours,
//      decorates every row, saves pending cut-outs; the Dashboard and the owner page show the checklist; the
//      wholesaler editor passes colorRank and cutoutUrl; migration 152 exists with the three functions.
//   4. Arabic for every new word.
//
// Usage:  node checks/check_store_layout.mjs
// RED PROOF: see the bottom of this file.
// =============================================================================
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m); } };

// i18n.js touches window/localStorage on import in places; give it the minimum.
globalThis.window ??= globalThis;
globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.document ??= { documentElement: { setAttribute() {}, lang: "en", dir: "ltr" }, querySelectorAll: () => [] };

const L = await import(join(ROOT, "js/lib/store-layout.js"));

console.log("\n1. The layout");
const coverOf = (p) => p.photo || null;
const products = [
  { id: "a", name: "Tee A", category: "Tops", photo: "https://x/a.jpg" },
  { id: "b", name: "Pants B", category: "Trousers", photo: "https://x/b.jpg" },
  { id: "c", name: "Kid C", category: "Kids", photo: "https://x/c.jpg" },
  { id: "d", name: "No photo", category: "Kids", photo: null },
];
const facts = { heroUrl: "https://x/hero.mp4", heroMediaType: "video" };
const auto = (list, f) => [ ...(f?.heroUrl ? [{ kind: "media", url: f.heroUrl }] : []), ...list.filter(coverOf).slice(0, 2).map((p) => ({ kind: "product", product: p, url: coverOf(p) })) ];

let s = L.layoutHeroSlides(products, facts, auto, coverOf);
ok(JSON.stringify(s) === JSON.stringify(auto(products, facts)), "1a no layout → exactly the automatic slides");
s = L.layoutHeroSlides(products, { ...facts, layout: {} }, auto, coverOf);
ok(JSON.stringify(s) === JSON.stringify(auto(products, facts)), "1b empty layout → exactly the automatic slides");
s = L.layoutHeroSlides(products, { ...facts, layout: { slides: [{ p: "c", title: "Kids week" }, { p: "zz" }, { p: "d" }, { p: "a" }] } }, auto, coverOf);
ok(s.length === 3 && s[0].kind === "media" && s[1].product.id === "c" && s[2].product.id === "a",
  "1c chosen slides in the chosen order after the picture; gone and photo-less products skipped");
ok(s[1].title === "Kids week" && s[2].title === "", "1d each slide carries its own headline");
s = L.layoutHeroSlides(products, { ...facts, layout: { media: false, slides: [{ p: "b" }] } }, auto, coverOf);
ok(s.length === 1 && s[0].product.id === "b", "1e the storefront's own picture can be switched off");
s = L.layoutHeroSlides(products, { ...facts, layout: { media: false, slides: [] } }, auto, coverOf);
ok(s.every((x) => x.kind === "product"), "1f picture off + no chosen products → automatic products, no picture");
s = L.layoutHeroSlides(products, { ...facts, layout: { slides: [{ p: "zz" }] } }, auto, coverOf);
ok(s.length === 3 && s[0].kind === "media", "1g every chosen product gone → back to automatic, not an empty banner");
ok(L.normaliseLayout({ slides: Array.from({ length: 9 }, (_, i) => ({ p: "p" + i })) }).slides.length === L.MAX_SLIDES, "1h at most 6 slides");

const cats = [{ key: "tops", label: "Tops", count: 5 }, { key: "trousers", label: "Trousers", count: 3 }, { key: "kids", label: "Kids", count: 2 }];
ok(JSON.stringify(L.arrangeCategories(cats, null)) === JSON.stringify(cats) && JSON.stringify(L.arrangeCategories(cats, {})) === JSON.stringify(cats),
  "1i no layout → categories untouched");
const lay = { cats: { kids: { rank: 0, label: "Little ones", cover: "https://x/k.jpg" }, tops: { rank: 1 }, trousers: { hidden: true } } };
const ac = L.arrangeCategories(cats, lay);
ok(ac.map((c) => c.key).join() === "kids,tops" && ac[0].label === "Little ones", "1j shop's order and name; hidden category left out");
const at = L.arrangeTiles(cats.map((c) => ({ ...c, image: "auto-" + c.key })), lay);
ok(at[0].image === "https://x/k.jpg" && at[1].image === "auto-tops", "1k the shop's cover replaces the automatic photo, only where set");
ok(L.arrangeCategories(cats, { cats: { trousers: { rank: 0 } } }).map((c) => c.key).join() === "trousers,tops,kids", "1l ranked first, the rest in the store's order");
ok(L.normaliseLayout({ cats: { x: { cover: "http://bad" } } }).cats.x.cover === "", "1m a cover that is not https is dropped");

ok(!L.sectionOff(null, "offer") && !L.sectionOff({}, "fresh"), "1n every shelf is on by default");
ok(L.sectionOff({ sections: { fresh: false } }, "fresh") && !L.sectionOff({ sections: { fresh: false } }, "offer"), "1o a switched-off shelf, only that one");

const saved = L.layoutForSave({ slides: [{ p: "a", title: "", sub: "x" }], cats: { tops: { label: "", rank: 2 }, kids: {} }, sections: { howto: false } });
ok(!("title" in saved.slides[0]) && saved.slides[0].sub === "x", "1p save drops an empty headline");
ok(saved.cats.tops.rank === 2 && !("label" in saved.cats.tops) && !("kids" in saved.cats), "1q save drops empty category fields and empty categories");
ok(saved.sections.howto === false && saved.sections.offer === true && saved.media === true, "1r save sends every shelf and the picture switch");

const r = { products: 15, with_photo: 15, with_category: 14, categories: 4, colours: 43, colours_with_photo: 43, colours_with_cutout: 40,
  colour_products_unordered: 1, pack_products: 8, pack_products_without_packs: 0, storefronts: 3, storefronts_with_hero: 3, storefronts_with_slides: 0, category_covers: 0 };
const lines = L.readinessLines(r);
const by = Object.fromEntries(lines.map((l) => [l.key, l]));
ok(by.photos.done && !by.cats.done && !by.cutouts.done && !by.order.done && by.packs.done && by.banner.done && !by.covers.done,
  "1s checklist: each line done or not from the counts");
ok(L.readinessScore(lines) === Math.round(lines.filter((l) => l.done).length / lines.length * 100) && L.readinessScore([]) === 0, "1t checklist score");
ok(lines.every((l) => ["products", "packs", "storefronts"].includes(l.fix)), "1u every line says where to fix it");

console.log("\n2. The product editor's colour order");
const src = read("js/components/pf-colour-cuts.js");
// pure helpers, without the DOM imports: evaluate just their source
const pure = src.slice(src.indexOf("const key ="), src.indexOf("function ensureStyles")) + "\n" +
  src.slice(src.indexOf("export function sortByColourRank"), src.indexOf("async function photoBlob"));
const mod = await import("data:text/javascript," + encodeURIComponent(pure));
const vs = [{ color: "Navy", size: "S" }, { color: "Black", size: "S", colorRank: 0 }, { color: "Navy", size: "M", colorRank: 2 }, { color: "Red", size: "S" }, { color: "Black", size: "M" }];
ok(mod.sortByColourRank(vs).map((v) => v.color + v.size).join() === "BlackS,BlackM,NavyS,NavyM,RedS", "2a sorted by colorRank, every size of a colour together, unranked last");
const plain = [{ color: "B" }, { color: "A" }];
ok(mod.sortByColourRank(plain) === plain, "2b nothing ranked → the very same list (no change)");
const list = ["a", "b", "c"];
ok(mod.moveItem(list, 2, -1) && list.join() === "a,c,b" && !mod.moveItem(list, 0, -1) && list.join() === "a,c,b", "2c move a colour; the first cannot go up");
const st = mod.createCutState();
mod.seedCuts(st, [{ id: 1, name: "Navy" }, { id: 2, name: "Red" }], [{ color: "navy", cutoutUrl: "https://x/n.webp" }, { color: "Red" }]);
ok(st.get(1)?.url === "https://x/n.webp" && st.get(1).status === "saved" && !st.has(2), "2d the cut-outs a product already has are matched by colour name");
const cols = [{ id: 1, name: "Navy" }, { id: 2, name: "Red" }, { id: 3, name: "Green" }];
const phs = [{ id: "p1", url: "https://x/red.jpg" }, { id: "p2", url: "https://x/navy.jpg" }, { id: "p3", url: "https://x/navy-back.jpg" }];
mod.seedColourPhotos(cols, phs, [{ color: "navy", imageUrl: "https://x/navy.jpg", images: ["https://x/navy.jpg", "https://x/navy-back.jpg"] }, { color: "Red", imageUrl: "https://x/red.jpg" }, { color: "Green" }]);
ok((cols[0].photoIds || []).join() === "p2,p3" && cols[0].photoId === "p2" && (cols[1].photoIds || []).join() === "p1" && !cols[2].photoIds,
  "2e an edit opens each colour with ITS photos (by address); a colour with none stays empty — Save no longer empties them");

console.log("\n3. Wiring");
const app = read("js/views/store-app.js");
ok(/rawStorefrontLayout\(facts\.slug\)/.test(app) && /facts\.layout = normaliseLayout\(row\)/.test(app), "3a the store app loads the storefront's layout");
ok(/const heroSlides = \(list, f\) => layoutHeroSlides\(/.test(app) && /const categoriesOf = \(list\) => arrangeCategories\(/.test(app) && /const categoryTiles = \(list\) => arrangeTiles\(/.test(app),
  "3b the store app wraps the banner and category pickers with the layout");
ok(/if \(s\.title\) h\.textContent = s\.title/.test(app), "3c a slide's own headline is shown");
ok(["offer", "fresh", "collection", "howto", "others"].every((k) => app.includes(`sectionOff(facts?.layout, "${k}")`)), "3d every home shelf can be switched off");
const sfv = read("js/views/storefronts.js");
ok(/share\.after\(renderStoreBuilder\(\{ sf, wid \}\)\)/.test(sfv), "3e the storefront page mounts the store builder");
const sb = read("js/components/store-builder.js");
ok(/saveStorefrontLayout\(sf\.id/.test(sb) && /viewAsBuyerButton\(\{ wid, slug: sf\.slug/.test(sb), "3f the builder saves the layout and opens the storefront as a buyer");
const pf = read("js/components/product-form.js");
ok(pf.indexOf("initial.variants = sortByColourRank(initial.variants)") > -1 &&
   pf.indexOf("initial.variants = sortByColourRank(initial.variants)") < pf.indexOf("// Rebuild colours and the grid from the variants."),
  "3g the editor sorts the variants BEFORE it rebuilds the colours (no reshuffle on save)");
ok(/decorateColourRow\(row, c, idx, cutCtx\)/.test(pf) && /applyPendingCuts\(cutState, colours, savedProductId\)/.test(pf) && /allCutsButton\(cutCtx\)/.test(pf),
  "3h every colour row gets ↑↓ and its cut-out; pending cut-outs are saved after create");
const wh = read("js/views/wholesaler.js");
ok(/colorRank: v\.extra_attrs\?\.colorRank \?\? null/.test(wh) && /cutoutUrl: v\.extra_attrs\?\.cutoutUrl \|\| null/.test(wh), "3i the editor gets each variant's colour rank and cut-out");
ok(/renderStoreChecklist\(\{ compact: true \}\)/.test(read("js/components/dashboard-tools.js")) && /dashboardTools\(/.test(wh), "3j the Dashboard shows the store checklist");
ok(/renderStoreChecklist\(\{ wid, compact: true, owner: true \}\)/.test(read("js/views/owner-wholesaler-detail.js")), "3k the owner sees each wholesaler's checklist");
ok(/seedColourPhotos\(colours, photos, initial\?\.variants\)/.test(pf) && /imageUrl: v\.image_url \|\| null/.test(wh), "3n the editor gets each colour's photos and ticks them before it paints");
const mig = "supabase/migrations/152_the_wholesaler_builds_the_store_app.sql";
ok(existsSync(join(ROOT, mig)) && ["v2_storefront_layout", "v2_set_storefront_layout", "v2_store_readiness"].every((f) => read(mig).includes(`function wholesale_v2.${f}(`)),
  "3l migration 152 has the layout read, the layout save and the checklist");
ok(/v_wid is null or not exists \(select 1 from wholesale_v2\.v2_storefronts s where s\.id = p_id and s\.wid = v_wid\)/.test(read(mig)),
  "3m only the storefront's own wholesaler can save its layout");

console.log("\n4. Arabic");
const { AR } = await import(join(ROOT, "js/lib/i18n.js"));
await import(join(ROOT, "js/lib/store-builder-ar.js"));
await import(join(ROOT, "js/lib/store-visitor-ar.js"));
await import(join(ROOT, "js/lib/store-app-ar.js")).catch(() => {});
const strings = new Set();
for (const f of ["js/components/store-builder.js", "js/components/store-checklist.js", "js/components/pf-colour-cuts.js"]) {
  for (const m of read(f).matchAll(/\bt\("([^"]+)"/g)) strings.add(m[1]);
}
for (const l of lines) strings.add(l.label);
for (const m of sb.matchAll(/\["([^"]+)", "([^"]+)"\]/g)) { strings.add(m[1]); strings.add(m[2]); }
for (const m of read("js/components/store-checklist.js").matchAll(/\["#[^"]+", "([^"]+)"\]/g)) strings.add(m[1]);
const missing = [...strings].filter((x) => !AR[x]);
ok(strings.size >= 40 && missing.length === 0, `4a ${strings.size} strings, every one in Arabic${missing.length ? " — missing: " + missing.join(" | ") : ""}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
// RED PROOF (13 Dec 2026): layoutHeroSlides ignoring the chosen order (sorting slides by product id) -> 1c fails;
// arrangeCategories keeping hidden categories -> 1j fails; sortByColourRank sorting unranked colours first -> 2a fails;
// the sortByColourRank line moved after the colour rebuild in product-form.js -> 3g fails.
