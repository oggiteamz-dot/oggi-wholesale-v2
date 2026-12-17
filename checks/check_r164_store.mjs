// GATE — Recording 164 (13 Dec 2026, Desk #826): the store app as Hadi walked it.
// Plan: "[C] BUILD PLAN — Recording 164 walkthrough (Dec 13 2026).md". Proves, on a bare DOM (no database):
//   F1 product page order: photo → price → model → header → how it's sold → fabric; code shown once
//   F2 a lowered price shows −N%, a raised one shows nothing
//   F3 packs: + / − change what is in the cart; no "Add to order"
//   F4 the size sheet as colours with arrows; several open; each + saves; green minimum
//   F5 "in your cart"
//   F6 home order; On sale shelf; F7 best-seller flag; F10 360° hidden without the add-on; F11 main photo first
// Red-proved: see GATE-EVIDENCE.md (Desk #826).
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://example.invalid/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.Event = dom.window.Event;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.MutationObserver = dom.window.MutationObserver;
Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: dom.window.sessionStorage, configurable: true });
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
if (!globalThis.crypto?.randomUUID) globalThis.crypto = { randomUUID: () => Math.random().toString(36).slice(2) };

const noop = () => chain;
const chain = new Proxy(() => chain, { get: (_, k) => (k === "then" ? undefined : noop), apply: () => chain });
const reservations = [];
dom.window.supabase = { createClient: () => ({
  from: () => chain,
  rpc: async (name, args) => {
    if (name === "v2_reserve_stock") { const id = "r" + reservations.length; reservations.push(args); return { data: { id, expires_at: "2099-01-01" } }; }
    return { data: [] };
  },
  auth: { getSession: async () => ({ data: {} }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  functions: { invoke: async () => ({ data: null }) }, storage: { from: () => chain },
}) };

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m); } };
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const R = await import("../js/lib/r164-store.js");
const { cart } = await import("../js/data/cart.js");
const { AR } = await import("../js/lib/i18n.js");

console.log("\n1. price change (F2) and counting");
ok(R.dropOf(7.5, 8.5) === 12, "1a 7.50 against 8.50 → −12%");
ok(R.dropOf(9, 8) === null, "1b a raised price shows nothing");
ok(R.dropOf(8, 8) === null, "1c the same price shows nothing");
ok(R.moneyNumber("$7.50 – $9.00") === 7.5, "1d first number of a price range");
const lines = [
  { isPack: true, packId: "P1", productId: "A", packQty: 2, components: [{ qtyPerPack: 1 }, { qtyPerPack: 2 }] },
  { isPack: true, packId: "P1", productId: "A", packQty: 1, components: [{ qtyPerPack: 1 }, { qtyPerPack: 2 }] },
  { variantId: "V1", productId: "A", qty: 4 },
];
ok(R.packsInCart(lines, "P1") === 3, "1e two lines of one pack add up (3 packs)");
ok(R.productPieces(lines, "A") === 13, "1f pieces of the product, packs included (9 + 4)");
ok(R.variantQty(lines, "V1") === 4, "1g loose pieces of one variant");

console.log("\n2. home order (F6) and flags (F7)");
ok(JSON.stringify(R.HOME_ORDER) === JSON.stringify(["hero", "facts", "locked", "again", "offer", "best", "fresh", "cats", "sale", "collection", "rules"]),
  "2a Buy it again → offer → Best sellers → New → Shop by category → On sale → Full collection");
{
  const page = document.createElement("div");
  page.innerHTML = `<section class="sa-hero"></section><div class="sa-facts"></div>
    <section id="cats"><div class="sa-cattiles"></div></section><button class="sa-offer"></button>
    <section id="fresh"><div class="sa-rail"></div></section><div class="sa-extra"></div>
    <section id="coll" data-anchor="collection"></section><section id="rules"><div class="sa-rules"></div></section><footer></footer>`;
  const mk = (title) => { const s = document.createElement("section"); s.className = "sa-sec"; s.innerHTML = `<h2>${title}</h2>`; return s; };
  const rail = (list) => { const r = document.createElement("div"); r.className = "sa-rail"; r.dataset.n = list.length; return r; };
  const products = [{ id: "A" }, { id: "B" }, { id: "C" }];
  R.arrangeHome(page, { wid: "w", products, offerOf: (p) => (p.id === "A" ? { pct: 10 } : null), priceOf: (p) => (p.id === "B" ? { was: 9 } : null),
    signedOut: true, locked: false, section: mk, rail, go: () => {} });
  const order = [...page.children].map((el) => el.id || el.className.split(" ")[0] || el.tagName);
  ok(order.indexOf("sa-offer") < order.indexOf("fresh") && order.indexOf("fresh") < order.indexOf("cats"), `2b offer → New → categories (${order.join(" ")})`);
  ok(order.indexOf("cats") < order.indexOf("coll") && order.at(-1) === "FOOTER", "2c categories before Full collection, foot last");
  const page2 = document.createElement("div");
  page2.innerHTML = `<section class="sa-hero"></section><section id="cats"><div class="sa-cattiles"></div></section><section id="coll" data-anchor="collection"></section><footer></footer>`;
  R.arrangeHome(page2, { wid: "w", products, offerOf: (p) => (p.id === "A" ? { pct: 10 } : null), priceOf: (p) => (p.id === "B" ? { was: 9 } : null),
    signedOut: false, locked: false, section: mk, rail, go: () => {} });
  const sale = page2.querySelector('[data-r164="sale"]');
  ok(!!sale && sale.querySelector(".sa-rail")?.dataset.n === "2", "2d On sale shelf holds the offer item and the lowered item (2)");
  const kids = [...page2.children];
  ok(kids.indexOf(sale) > kids.indexOf(page2.querySelector("#cats")) && kids.indexOf(sale) < kids.indexOf(page2.querySelector("#coll")), "2e On sale sits after categories, before Full collection");
  const page3 = document.createElement("div");
  page3.innerHTML = `<section class="sa-hero"></section><section id="cats"><div class="sa-cattiles"></div></section><section id="coll" data-anchor="collection"></section>`;
  R.arrangeHome(page3, { wid: "w", products, offerOf: () => null, priceOf: () => null, signedOut: false, locked: false, section: mk, rail, go: () => {} });
  ok(!page3.querySelector('[data-r164="sale"]'), "2f no sale → no On sale shelf");
  const tiles = document.createElement("div");
  tiles.innerHTML = `<button class="sa-tile" data-product-id="A"><span class="sa-ph"><span class="sa-flag">New</span></span></button>`;
  R.flagTiles(tiles);
  ok(tiles.querySelector(".sa-flag").classList.contains("r164-new"), "2g the New flag gets its own colour class");
  ok(/r164-new\{background:#2563eb/.test(read("css/r164.css").replace(/\s/g, "")) && /r164-best\{background:#f59e0b/.test(read("css/r164.css").replace(/\s/g, "")),
    "2h New is blue, Best seller amber");
}

console.log("\n3. product page order (F1) and 360° (F10)");
{
  const card = document.createElement("div");
  card.innerHTML = `<div class="pc-photo"></div><div><span class="sa-code sa-pdp-code">DT1727</span><h4>Trousers</h4><div><span><strong>$7.50</strong></span> <s class="pc-was">$8.50</s></div></div>
    <div class="pc-fabric">Cotton</div><div class="swatches"><button>360°</button></div><div class="sa-howsold"></div>`;
  R.arrangeProductPage(card, { id: "A", isNew: true, variants: [] }, { code: "DT1727", facts: null });
  const k = [...card.children].map((el) => el.className.split(" ")[0] || el.tagName);
  ok(k[0] === "pc-photo" && k[1] === "r164-price" && k[2] === "r164-model" && k[3] === "r164-head", `3a photo → price → model → name (${k.slice(0, 6).join(" ")})`);
  ok(k[4] === "sa-howsold" && k[5] === "pc-fabric", "3b then how it's sold, then fabric");
  ok(card.querySelector(".r164-price .r164-drop")?.textContent === "−12%", "3c the lowered price shows −12%");
  ok(card.querySelector(".r164-model b")?.textContent === "DT1727", "3d the model number, once, after the price");
  ok(/\.r164-pdp\.sa-pdp-code\{display:none\}/.test(read("css/r164.css").replace(/\s/g, "")), "3e the second code line is hidden");
  ok([...card.querySelectorAll("button")].find((b) => b.textContent === "360°").hidden === true, "3f 360° hidden without the add-on");
  ok(R.allow360({ variants: [{ model360Url: "x" }] }, { addon360: true }) === true && R.allow360({ variants: [{ model360Url: "x" }] }, {}) === false,
    "3g 360° only with the add-on AND a model");
}

console.log("\n4. size sheet as colours that open (F4), each + saves");
{
  const p = { id: "A", name: "Trousers", moqPerColour: 12, colors: [{ name: "Beige", hex: "#ddc" }, { name: "Army", hex: "#565" }],
    variants: [
      { id: "b-s", color: "Beige", size: "S", available: 10, price: 7.5 }, { id: "b-m", color: "Beige", size: "M", available: 10, price: 7.5 },
      { id: "a-s", color: "Army", size: "S", available: 10, price: 7.5 },
    ] };
  const card = document.createElement("div");
  card.innerHTML = `<div class="os-sheet"></div><div class="os-total"></div>`;
  document.body.appendChild(card);
  const made = R.accordionSheet(card, p, { wid: "w1", locationId: "L1", pricing: {} });
  ok(made && card.querySelector(".os-sheet").classList.contains("r164-hidden"), "4a the old table is hidden, the accordion drawn");
  // Desk #829 (Hadi's review of R164): the collapsing moved OFF the product page and onto the cart — every colour is
  // drawn open here with no arrow. The old "all closed" assertion is replaced by the corrected decision (fix C).
  ok(card.querySelectorAll(".r164-col").length === 2 && card.querySelectorAll(".r164-col.is-open").length === 2 && card.querySelector(".r164-acc.r829-flat"), "4b one row per colour, every colour open (Desk #829: no accordion on the product page)");
  card.querySelectorAll(".r164-colhead")[0].click();
  card.querySelectorAll(".r164-colhead")[1].click();
  ok(card.querySelectorAll(".r164-col.is-open").length === 2, "4c several colours open at once");
  ok([...card.querySelectorAll(".r164-col")].map((c) => c.dataset.c).join() === "Beige,Army", "4d opening does not move a colour");
  card.querySelector('.r164-size[data-v="b-m"] .r164-b[data-d="1"]').click();
  await wait(50);
  ok(cart.get("w1").some((l) => l.variantId === "b-m" && l.qty === 1), "4e one + put the piece in the cart, no button to press");
  ok(card.querySelector('.r164-col[data-c="Beige"] .r164-min.is-short') !== null, "4f under the minimum the chip is the green 'more to reach' one");
  ok(/r164-min\.is-short\{background:#dcfce7;color:#15803d/.test(read("css/r164.css").replace(/\s/g, "")), "4g the minimum is green, not red");
  card.querySelector('.r164-size[data-v="b-m"] .r164-b[data-d="-1"]').click();
  await wait(50);
  ok(!cart.get("w1").some((l) => l.variantId === "b-m" && l.qty > 0), "4h one − took it out again");
}

console.log("\n5. packs: + / − go straight to the cart (F3)");
{
  const pack = { id: "PK", name: "Series 1-2-1", color: "Olive", price: 36, unitCount: 4, components: [{ variantId: "v1", qtyPerPack: 1 }, { variantId: "v2", qtyPerPack: 3 }] };
  const card = document.createElement("div");
  card.innerHTML = `<div class="sa-units"><div class="pc-pack-row"><button class="pc-step-pack">−</button><input value="0"><button class="pc-step-pack">+</button>
    <button class="btn btn-primary">Add pack</button></div><div class="sa-units-bar"><span class="sa-units-sum"></span><button class="sa-units-go">Add to order</button></div></div>`;
  document.body.appendChild(card);
  const add = card.querySelector(".btn-primary");
  add.addEventListener("click", async () => {
    add.disabled = true;
    await cart.addPack("w2", pack, parseInt(card.querySelector("input").value, 10) || 0, "L1", undefined, { productId: "A" });
    add.disabled = false;
  });
  R.autoCartPacks(card, [pack], { wid: "w2" });
  ok(card.querySelector(".sa-units-go").hidden === true, "5a the 'Add to order' button is gone");
  const [minus, plus] = card.querySelectorAll(".pc-step-pack");
  plus.click(); await wait(400);
  ok(R.packsInCart(cart.get("w2"), "PK") === 1, "5b + put one pack in the cart");
  plus.click(); await wait(200);
  ok(R.packsInCart(cart.get("w2"), "PK") === 2 && cart.get("w2").filter((l) => l.packId === "PK").length === 1, "5c + again → 2 packs on one line");
  minus.click(); await wait(200);
  ok(R.packsInCart(cart.get("w2"), "PK") === 1, "5d − took one out");
  minus.click(); await wait(200);
  ok(R.packsInCart(cart.get("w2"), "PK") === 0, "5e − to zero empties the line");
  ok(/In your cart/.test(card.querySelector(".sa-units-sum").textContent) || /Tap \+/.test(card.querySelector(".sa-units-sum").textContent), "5f the bar says what is in the cart");
}

console.log("\n6. wording, wiring, main photo");
const sa = read("js/views/store-app.js");
ok(R.inCartText(32) === "32 in your cart" && AR["{n} in your cart"], "6a '32 in your cart' (EN + AR)");
ok(/el\.textContent = inCartText\(n\);/.test(sa), "6b the tiles' count uses it");
ok(/arrangeHome\(page,/.test(sa) && /autoCartPacks\(card,/.test(sa) && /accordionSheet\(card, p,/.test(sa) && /arrangeProductPage\(card, p,/.test(sa), "6c the store app calls all four");
ok(/const hero = heroOf\(p\); if \(hero\) return hero;/.test(sa), "6d the main photo is the cover");
ok(/heroImage: v\.extra_attrs\?\.heroImage/.test(read("js/data/catalog.js")), "6e the catalogue reads the main photo");
ok(/mountMainPhoto\(mp, res\.productId, \{ ask: true/.test(read("js/views/quick-product.js")), "6f Quick add asks 'which one is the main photo?' after Create");
// 17 Dec 2026, Desk #937: in the full form the first picture IS the main photo ("Make main"), and saving writes it — one way, not two.
ok(/main\.textContent = "Make main"/.test(read("js/components/product-form.js")) && /setMainPhoto\(productId, gallery\[0\]\.url\)/.test(read("js/data/products-admin.js")), "6g the full form picks it with 'Make main', and saving writes it");
ok(/locationId: location\.id,/.test(read("js/views/buyer.js")), "6h the buyer store passes its location to the sheet");

console.log("\n7. tiers, seats, the salesperson's item discount (migration 153)");
{
  const T = await import("../js/data/r164-tiers.js");
  ok(T.tierPrice(42, 10) === 37.8 && T.tierPrice(9.99, 0) === 9.99 && T.tierPrice(5, 100) === 0, "7a tier price = price × (1 − %), rounded to cents, never below 0");
  const mig = read("supabase/migrations/153_customer_tiers_and_seats.sql");
  ok(/greatest\(coalesce\(c\.discount_pct, 0\), coalesce\(t\.discount_pct, 0\)\)/.test(mig), "7b the bigger of personal and tier discount — never both");
  ok(/v_cust_pct := wholesale_v2\.v2_client_customer_pct\(p_client_id\);/.test(mig), "7c every order is priced with it (v2_store_discount_pct)");
  ok(/\('extra_sales', 'Extra salesperson', '[^']+', 20, 1\)/.test(mig) && /\('extra_owner', 'Extra owner \/ manager', '[^']+', 30, 2\)/.test(mig), "7d extra salesperson $20, extra owner $30");
  ok(/Bronze','Silver','Gold','Platinum','Diamond/.test(mig), "7e five tiers, Bronze → Diamond, plus Default (null)");
  ok(/tiersCard\(\)\); decorateClientTiers\(list\)/.test(read("js/views/wholesaler.js")), "7f Clients screen: tier card + a tier on every customer");
  ok(/seatsCard\(\)/.test(read("js/views/plans.js")) && /ownerSeatsEditor\(w\.wid\)/.test(read("js/views/owner.js")), "7g seats on My plan and on OGGI's store cards");
  ok(/mountRepItemDiscount\(card, p, \{ rep, clientId: ses\.clientId/.test(sa), "7h ordering for a shop, the salesperson gets 'Discount on this item'");
  ok(/setOverride\(rep\.accountId, clientId, v\.id, price/.test(read("js/components/r164-tiers.js")), "7i saved as the shop's negotiated price (server re-checks the owner's cap)");
  ok(/Members-only prices/.test(read("js/views/store-access.js")) && /members-only website/.test(read("js/views/store-access.js")), "7j the visibility switch in Hadi's words");
}

console.log("\n8. one link, both sides (Desk #828)");
{
  const S = await import("../js/components/r164-switch.js");
  const root = document.createElement("div");
  S.mountBackChip(root);
  ok(!root.querySelector(".r164-back"), "8a no 'Back to my back end' chip for an ordinary buyer");
  sessionStorage.setItem(S.PREVIEW_KEY, "demo-square");
  S.mountBackChip(root);
  ok(!!root.querySelector(".r164-back"), "8b the chip shows while the wholesaler looks at his own store");
  sessionStorage.removeItem(S.PREVIEW_KEY);
  ok(/sessionStorage\.getItem\("v2:store-preview"\)/.test(read("js/lib/dev-auth.js")) && /if \(l0 && l0\.role === "buyer"\) return l0;/.test(read("js/lib/dev-auth.js")), "8c a reload keeps him in the store until he taps back");
  ok(/seeMyStoreCard\(\{ wid \}\)/.test(read("js/views/wholesaler.js")) && /mountBackChip\(root\)/.test(sa), "8d Dashboard card + chip are wired");
}

console.log(`\n${fail ? "✗ FAIL" : "✓ PASS"} — ${pass} assertions${fail ? `, ${fail} failed` : ""}.`);
process.exit(fail ? 1 : 0);
