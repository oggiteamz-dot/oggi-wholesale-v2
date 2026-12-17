// =============================================================================
// check_cutouts.mjs — colours as see-through cut-outs + the "Packing unit" list (13 Dec 2026, 00:40, Desk #778)
// =============================================================================
// Hadi sent a video of the MyStories/Moow wholesale app: "Don't change the entire website's design. Instead, follow
// this layout. Especially in the product page ... the category pages and the home page, how the colors aren't really
// color blotches. Instead, what they are transparent images of the actual colors."
//
// THE QUESTIONS
//   1. Picture of a colour: its cut-out first, else its photo, else the dot (colourPicture); a pack's cut-outs come in
//      the colour order; a product with no cut-outs is left exactly as before (hasCutouts false).
//   2. The automatic cut-out (js/lib/auto-cutout.js): a plain border is recognised and a busy one refused; the flood
//      fill clears only background JOINED to the border (a white patch inside a red item stays); the result's box and
//      the "worth showing" rule — a photo on a plain frame or a collage is refused, not "cut out"; stray specks dropped.
//   3. The packing-unit list on a real card's rows (jsdom): header ×N only when packs match; the shared packing content
//      once; every row laid out number | picture | name | − +; rows start at 0; "Add to order" presses EACH row's own
//      Add-pack button for the rows with a number — and no other — then sets them back to 0.
//   4. Quick add: only finished cut-outs (made or his own) go up; the upload keeps the file as it is (no JPEG); the
//      cut-out address lands on that colour's variants only.
//   5. Wiring: catalog.js reads cutoutUrl; tiles, the colour picker, the pack picture and the "How it's sold" table use
//      cut-outs; the store mounts the list; quickCreate saves the cut-outs; the demo seed exists for all 15 items.
//   6. Arabic for every new word.
//
// Usage:  node checks/check_cutouts.mjs     (needs checks/node_modules: jsdom)
// RED PROOF: see the bottom of this file.
// =============================================================================
import { JSDOM } from "jsdom";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://example.invalid/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.Event = dom.window.Event;
globalThis.HTMLElement = dom.window.HTMLElement;
Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: dom.window.sessionStorage, configurable: true });
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
const noop = () => chain;
const chain = new Proxy(() => chain, { get: (_, k) => (k === "then" ? undefined : k === "rpc" ? async () => ({ data: [] }) : noop), apply: () => chain });
dom.window.supabase = { createClient: () => ({ from: () => chain, rpc: async () => ({ data: [] }), auth: { getSession: async () => ({ data: {} }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, functions: { invoke: async () => ({ data: null }) }, storage: { from: () => chain } }) };

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m); } };
const read = (p) => readFileSync(join(ROOT, p), "utf8");

const { colourPicture, cutoutOf, packCutouts, hasCutouts } = await import("../js/lib/colour-order.js");
const { readBorder, maskFrom, boxOf, usable, PLAIN_SHARE, mainPiece, ONE_PIECE } = await import("../js/lib/auto-cutout.js");
const units = await import("../js/components/sa-packing-units.js");
const { readyCutouts } = await import("../js/components/qp-cutouts.js");
const { AR } = await import("../js/lib/i18n.js");

const v = (color, extra = {}) => ({ color, size: "M", ...extra });
const product = {
  colors: [{ name: "Olive" }, { name: "White" }, { name: "Navy" }],
  variants: [
    v("Navy", { colorRank: 2, imageUrl: "navy.jpg", cutoutUrl: "navy-cut.webp" }),
    v("White", { colorRank: 1, imageUrl: "white.jpg" }),
    v("Olive", { colorRank: 0, imageUrl: "olive.jpg", cutoutUrl: "olive-cut.webp" }),
    v("Beige", { colorRank: 3 }),
  ],
};

console.log("\n1. what picture a colour gets");
ok(colourPicture(product, "navy").url === "navy-cut.webp" && colourPicture(product, "Navy").kind === "cut", "1a a colour with a cut-out shows the cut-out");
ok(colourPicture(product, "White").url === "white.jpg" && colourPicture(product, "White").kind === "photo", "1b no cut-out → its photo");
ok(colourPicture(product, "Beige").kind === "dot" && colourPicture(product, "Beige").url === null, "1c neither → the dot");
ok(cutoutOf(product, "OLIVE") === "olive-cut.webp", "1d colour names match whatever the case");
const full = { color: null, components: ["Navy", "White", "Olive"].map((c) => ({ color: c, size: "M", qtyPerPack: 1 })) };
ok(packCutouts(product, full).join() === "olive-cut.webp,navy-cut.webp", "1e a pack's cut-outs come in the colour order, missing ones skipped");
ok(packCutouts(product, { color: "Navy", components: [] }).join() === "navy-cut.webp", "1f a one-colour pack shows its colour's cut-out");
ok(hasCutouts(product) && !hasCutouts({ variants: [v("Red")] }), "1g a product without cut-outs is left as it was");

console.log("\n2. the automatic cut-out");
function img(w, h, bgFn, itemBoxes, itemRGB, holeBox) {
  const boxes = Array.isArray(itemBoxes[0]) ? itemBoxes : [itemBoxes];
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let c = bgFn(x, y);
    if (boxes.some((b) => x >= b[0] && x < b[2] && y >= b[1] && y < b[3])) c = itemRGB;
    if (holeBox && x >= holeBox[0] && x < holeBox[2] && y >= holeBox[1] && y < holeBox[3]) c = bgFn(x, y);
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  return d;
}
const W = 60, H = 80;
const white = () => [246, 246, 244];
// a T-shirt shape: body plus sleeves, with a background-coloured print inside the body
const TEE = [[20, 20, 40, 70], [10, 20, 50, 32]];
const plain = img(W, H, white, TEE, [180, 30, 40], [25, 40, 35, 50]);
const b = readBorder(plain, W, H);
ok(b.plain && b.share >= PLAIN_SHARE && Math.abs(b.bg[0] - 246) < 3, `2a a white sheet is read as a plain background (share ${b.share.toFixed(2)})`);
const busy = img(W, H, (x, y) => [(x * 37) % 255, (y * 53) % 255, ((x + y) * 29) % 255], TEE, [180, 30, 40]);
ok(!readBorder(busy, W, H).plain, "2b a busy background (street, garden) is refused — no bad cut-out");
const alpha = maskFrom(plain, W, H, b.bg);
ok(alpha[0] === 0 && alpha[(60 * W) + 30] === 255 && alpha[(50 * W) + 12] === 0, "2c background cleared (beside the body too), the item kept");
ok(alpha[(45 * W) + 30] === 255, "2d a background-coloured patch INSIDE the item stays (fill only from the border)");
ok(alpha.some((a) => a > 0 && a < 255), "2e the edge is softened");
const box = boxOf(alpha, W, H);
ok(box && box.x0 === 10 && box.y0 === 20 && box.x1 === 49 && box.y1 === 69, `2f the item's box (${box && [box.x0, box.y0, box.x1, box.y1]})`);
ok(usable(box) && !usable({ share: 0.01 }) && !usable({ share: 0.95 }) && !usable(null), "2g too little or nearly all = not worth showing");
// A photo collage on a plain cream frame: the frame goes, a solid rectangle is left — that is a photo, not an item.
const framed = img(W, H, white, [6, 6, 54, 74], [120, 90, 60]);
const fa = maskFrom(framed, W, H, readBorder(framed, W, H).bg);
const fb = boxOf(fa, W, H);
ok(fb && fb.fill > 0.93 && !usable(fb), `2h a rectangle left after the frame (fill ${fb && fb.fill.toFixed(2)}) is a photo — refused`);
// A three-photo collage on a frame: the frame goes and three panels are left — several big pieces, not one item.
const collage = img(W, H, white, [[4, 4, 28, 38], [32, 4, 56, 38], [4, 42, 56, 76]], [120, 90, 60]);
const cp = mainPiece(maskFrom(collage, W, H, readBorder(collage, W, H).bg), W, H);
ok(cp.share < ONE_PIECE, `2i a collage leaves several big pieces (biggest ${(cp.share * 100).toFixed(0)}%) — refused`);
const speck = img(W, H, white, [...TEE, [2, 76, 4, 78]], [180, 30, 40]);
const sp = mainPiece(maskFrom(speck, W, H, readBorder(speck, W, H).bg), W, H);
ok(sp.share >= ONE_PIECE && sp.alpha[(77 * W) + 3] === 0 && sp.alpha[(60 * W) + 30] > 0, "2j a garment with a stray speck keeps the garment and drops the speck");

console.log("\n3. the packing-unit list on the card's own rows");
const { mountPackingUnits, piecesIn, unitLabel, commonPieces, pickedSummary, sizeLine, sharedContent } = units;
const series = (c) => ({ name: "Series 1-2-1-1-1", color: c, components: [["S", 1], ["M", 2], ["L", 1], ["XL", 1], ["XXL", 1]].map(([s, q]) => ({ color: c, size: s, qtyPerPack: q })) });
const packs = ["Olive", "White", "Navy"].map(series);
ok(piecesIn(packs[0]) === 6 && unitLabel(packs[1]) === "White" && unitLabel({ name: "Carton" }) === "Carton", "3a pieces in a pack, and its label");
ok(commonPieces(packs) === 6 && commonPieces([...packs, { components: [{ qtyPerPack: 4 }] }]) === null, "3b ×N in the header only when every pack is the same size");
ok(sizeLine({ components: [{ size: "L", qtyPerPack: 1 }, { size: "S", qtyPerPack: 1 }, { size: "M", qtyPerPack: 2 }] }) === "1×S / 2×M / 1×L", "3c packing content in size order");
ok(sharedContent(packs) === "1×S / 2×M / 1×L / 1×XL / 1×XXL" && sharedContent([packs[0], { components: [{ size: "S", qtyPerPack: 3 }] }]) === null, "3d the shared content, or none when packs differ");
ok(JSON.stringify(pickedSummary([{ n: 2, pieces: 6 }, { n: 1, pieces: 6 }])) === JSON.stringify({ packs: 3, pieces: 18 }), "3e 2 + 1 series = 3 series, 18 pieces");

// A card built the way product-card.js builds its pack rows.
const clicks = [];
function fakeCard() {
  const card = document.createElement("div");
  const section = document.createElement("div");
  packs.forEach((p) => {
    const row = document.createElement("div"); row.className = "pc-pack-row";
    const head = document.createElement("div"); head.className = "pc-pack-head";
    const pic = document.createElement("button"); pic.className = "pc-pack-pic";
    const info = document.createElement("div"); info.innerHTML = `<div>${p.name} — ${p.color}</div><div>Packing content …</div><div>$9.00 per piece</div>`;
    head.append(pic, info);
    const minus = document.createElement("button"); minus.className = "btn pc-step pc-step-pack"; minus.textContent = "−";
    const input = document.createElement("input"); input.value = "1";
    const plus = document.createElement("button"); plus.className = "btn pc-step pc-step-pack"; plus.textContent = "+";
    plus.addEventListener("click", () => { input.value = String((parseInt(input.value, 10) || 0) + 1); });
    const add = document.createElement("button"); add.className = "btn btn-primary btn-sm"; add.textContent = "Add pack";
    add.addEventListener("click", () => { clicks.push(`${p.color}×${input.value}`); add.disabled = true; setTimeout(() => { input.value = "1"; add.disabled = false; }, 5); });
    row.append(head, minus, input, plus, add);
    section.appendChild(row);
  });
  card.appendChild(section);
  document.body.appendChild(card);
  return card;
}
const card = fakeCard();
ok(mountPackingUnits(card, packs, { series: true }) === true, "3f the list is made");
const rows = [...card.querySelectorAll(".sa-unit")];
ok(card.querySelector(".sa-units-head")?.textContent.includes("×6") && card.querySelector(".sa-units-content")?.textContent.includes("2×M"), "3g header 'Packing unit ×6' and the packing content once");
const order = rows[0] && [...rows[0].children].map((c) => c.className.split(" ")[0]);
ok(order && order.join(",") === "sa-unit-qty,pc-pack-pic,sa-unit-body,btn,btn,btn", `3h each row: number | picture | name | − + (Add pack hidden) — ${order}`);
ok(rows.every((r) => r.querySelector("input").value === "0") && rows[1].querySelector(".sa-unit-name").textContent === "White", "3i rows start at 0 and are named by colour");
ok(card.querySelector(".sa-units-go").disabled, "3j nothing picked → Add to order is off");
rows[0].querySelectorAll(".pc-step-pack")[1].click(); rows[0].querySelectorAll(".pc-step-pack")[1].click();
rows[2].querySelectorAll(".pc-step-pack")[1].click();
card.querySelector(".sa-units").dispatchEvent(new Event("input", { bubbles: true }));
ok(/3 series · 18 pieces/.test(card.querySelector(".sa-units-sum").textContent) && !card.querySelector(".sa-units-go").disabled, "3k 2 Olive + 1 Navy → '3 series · 18 pieces'");
card.querySelector(".sa-units-go").click();
await new Promise((r) => setTimeout(r, 400));
ok(clicks.join(",") === "Olive×2,Navy×1", `3l Add to order pressed each picked row's OWN Add pack, and only those (${clicks.join(",")})`);
ok(rows.every((r) => r.querySelector("input").value === "0"), "3m and set every row back to 0");
ok(mountPackingUnits(fakeCard(), packs.slice(0, 2)) === false, "3n rows and packs that do not match → the card is left as it was");

console.log("\n4. Quick add cut-outs");
const st = { colours: ["Olive", "White", "Navy"], colourCuts: new Map([["olive", { status: "ok", blob: { type: "image/webp" } }], ["white", { status: "working" }], ["navy", { status: "own", blob: { type: "image/png" } }]]) };
const ready = readyCutouts(st);
ok(ready.map((r) => r.colour).join() === "Olive,Navy", "4a only finished cut-outs (made, or his own) go up, in the colour order");
const cutsData = read("js/data/cutouts.js");
ok(/upload\(path, blob, \{ contentType: type/.test(cutsData) && !/downscaleImage|toBlob\(/.test(cutsData), "4b the cut-out is uploaded as it is — never re-encoded (a JPEG would lose the see-through)");
ok(/key\(v\.extra_attrs\?\.color\) === key\(colour\)/.test(cutsData) && /cutoutUrl: url/.test(cutsData), "4c the address lands on that colour's variants only");

console.log("\n5. wiring");
ok(/cutoutUrl: v\.extra_attrs\?\.cutoutUrl/.test(read("js/data/catalog.js")), "5a catalog.js reads cutoutUrl");
const sa = read("js/views/store-app.js");
ok(/sa-cuts/.test(sa) && /colourPicture\(p, c\.name\)/.test(sa), "5b tiles (home, category, search) draw the cut-outs");
ok(/mountPackingUnits\(card,/.test(sa) && !/sa-pack-ph/.test(sa), "5c the product page mounts the packing-unit list, and 'How it's sold' has no little picture beside the series (Hadi, Recording 168, Desk #937)");
const pc = read("js/components/product-card.js");
ok(/cutoutOf\(product, c\.name\)/.test(pc) && /packCutouts\(product, pack\)/.test(pc), "5d the colour picker and the pack picture use cut-outs");
ok(/applyQuickCutouts\(wid, productId, form\)/.test(read("js/data/quick-product.js")) && /decorateCuts\(host, state, repaint\)/.test(read("js/components/qp-colour-builder.js")), "5e Quick add makes and saves the cut-outs");
const seed = read("supabase/seeds/demo_square_cutouts.sql");
const codes = [...seed.matchAll(/\('([^']+)','([a-z]{2}\d+)'\)/g)];
ok(codes.length === 15, `5f the demo seed covers all 15 items (${codes.length})`);
const cuts = ["dt49092_olive", "dt1708_gray", "dt1727_light-army", "sq73201_slate-blue"].map((f) => existsSync(join(ROOT, `design/previews/square-storefront/img-cut/${f}.webp`)));
ok(cuts.every(Boolean), "5g the demo cut-out files are in the app");

console.log("\n6. Arabic");
const strings = new Set();
for (const f of ["js/components/sa-packing-units.js", "js/components/qp-cutouts.js"]) {
  for (const m of read(f).matchAll(/\bt\(\s*(?:series \? )?"([^"]+)"(?:\s*:\s*"([^"]+)")?/g)) { strings.add(m[1]); if (m[2]) strings.add(m[2]); }
}
const missing = [...strings].filter((s) => !AR[s]);
ok(strings.size >= 10 && missing.length === 0, `6a ${strings.size} strings, every one in Arabic${missing.length ? " — missing: " + missing.join(" | ") : ""}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
// RED PROOF (13 Dec 2026): the flood fill seeded from every pixel instead of the border -> 2d fails; mountPackingUnits
// pressing every row's button -> 3l fails; colourPicture preferring the photo -> 1a fails; cutouts.js re-encoding with
// downscaleImage -> 4b fails.
