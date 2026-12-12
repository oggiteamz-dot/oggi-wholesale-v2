// =============================================================================
// CHECK: colours as photos, fabric, one-tap series, the cart as product cards,
//        and the order details sheet          Chat 7 (Desk #778, batch 219), 12 Dec 2026
// =============================================================================
// Hadi, voice note 163 (Dec 10 2026):
//   04:51  "a small photo of the item in each colour -- tap it to pick, tap the
//           small photo again and it opens big"
//   00:50  "...what the fabric is made of"
//   09:46  "Add series" -- instead of going in and building it
//   07:10  "On the cart I see all my orders and I can edit them right here"
//   07:18  "In the order you see the pictures of every item"
// And the brief's locked look: products are cards, never rows, and every
// screen that shows a product shows its image.
//
// Renders the real components into a real DOM (jsdom) and asks what a buyer
// would see. Nothing here touches the network.
//
//   node checks/check_buyer_cart_and_colours.mjs
// =============================================================================
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "https://check.local/", pretendToBeVisual: true,
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Node = dom.window.Node;
globalThis.Event = dom.window.Event;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.localStorage = dom.window.localStorage;
globalThis.getComputedStyle = dom.window.getComputedStyle;
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
if (!dom.window.crypto?.randomUUID) dom.window.crypto = { randomUUID: () => "00000000-0000-4000-8000-000000000000" };
dom.window.supabase = { createClient: () => ({ from: () => ({}), rpc: () => ({}) }) };

const { renderProductCard } = await import("../js/components/product-card.js");
const { decorateCartRow, addCartStepper, groupCartLines, openOrderDetails } = await import("../js/components/cart-extras.js");

const pass = [], fail = [];
const ok = (c, m) => (c ? pass : fail).push(m);
const text = (el) => (el && el.textContent != null ? el.textContent : "");

const RED = "https://cdn.test/red-1.webp";
const RED2 = "https://cdn.test/red-2.webp";
const BLUE = "https://cdn.test/blue-1.webp";

function makeProduct(over = {}) {
  const variants = [
    { id: "v-r-s", sku: "R-S", price: 8, color: "Red", colorHex: "#c00", size: "S", available: 100, moqQty: 1, imageUrl: RED, images: [RED, RED2] },
    { id: "v-r-m", sku: "R-M", price: 8, color: "Red", colorHex: "#c00", size: "M", available: 100, moqQty: 1, imageUrl: RED, images: [] },
    { id: "v-b-s", sku: "B-S", price: 8, color: "Blue", colorHex: "#00c", size: "S", available: 100, moqQty: 1, imageUrl: BLUE, images: [] },
    { id: "v-g-s", sku: "G-S", price: 8, color: "Green", colorHex: "#0a0", size: "S", available: 100, moqQty: 1, imageUrl: null, images: [] },
  ];
  return {
    id: "p1", name: "Linen Shirt", description: "", createdAt: new Date().toISOString(),
    sellingModel: "open", isNew: false, lowStock: false, outOfStock: false, minPrice: 8, maxPrice: 8,
    colors: [{ name: "Red", hex: "#c00" }, { name: "Blue", hex: "#00c" }, { name: "Green", hex: "#0a0" }],
    sizes: ["S", "M"], variants, moqQty: 1, moqReorderQty: null, moqPerColour: null, baseUnit: 1,
    imagesByColor: new Map([["Red", [RED, RED2]], ["Blue", [BLUE]]]), primaryImage: RED,
    ...over,
  };
}
function render(over = {}, opts = {}) {
  localStorage.clear();
  const card = renderProductCard({
    product: makeProduct(over), wid: "wtest", locationId: "loc1", currency: "$",
    tiers: [], overridesByVariant: new Map(), packs: [], onCartChange: () => {}, ...opts,
  });
  document.body.innerHTML = "";
  document.body.appendChild(card);
  return card;
}

// --------------------------------------------------- 1. colours as photos ----
{
  const card = render();
  const sws = [...card.querySelectorAll(".swatch-row .color-swatch")];
  ok(sws.length === 3, `three colour swatches are drawn (got ${sws.length})`);
  const red = sws.find((s) => s.dataset.colour === "Red");
  const green = sws.find((s) => s.dataset.colour === "Green");
  ok(red && red.classList.contains("pc-swatch-photo"), "a colour WITH a photo becomes a photo tile");
  ok(red && red.querySelector("img.pc-swatch-img")?.getAttribute("src") === RED, "the tile shows that colour's own first photo");
  ok(red && red.querySelector(".pc-swatch-dot"), "the colour dot stays as a corner mark on a photo tile");
  ok(green && !green.classList.contains("pc-swatch-photo") && !green.querySelector("img"),
    "a colour with NO photo stays the plain dot (no empty frame, no borrowed picture)");
  ok(red && red.getAttribute("aria-pressed") === "true", "the first colour starts picked (aria-pressed)");
  const hint = card.querySelector(".pc-swatch-hint");
  ok(hint && text(hint).includes("Red") && /tap again/i.test(text(hint)), `the line under the colours names the picked one and says tap again (got "${text(hint)}")`);

  // A dead photo turns the tile back into the dot.
  const img = red?.querySelector("img.pc-swatch-img");
  img?.dispatchEvent(new dom.window.Event("error"));
  ok(!!img && !red.classList.contains("pc-swatch-photo") && !red.querySelector("img"), "a photo that fails to load falls back to the plain colour dot");
}
{
  // Second tap on the picked colour opens the big viewer; the first tap on another just picks it.
  const card = render();
  let sws = [...card.querySelectorAll(".swatch-row .color-swatch")];
  (sws.find((s) => s.dataset.colour === "Blue") || sws[1])?.click();
  ok(!document.querySelector(".pv-backdrop"), "the FIRST tap on a colour only picks it — no viewer opens");
  sws = [...card.querySelectorAll(".swatch-row .color-swatch")];
  const blue = sws.find((s) => s.dataset.colour === "Blue");
  ok(blue?.getAttribute("aria-pressed") === "true", "after one tap, that colour is the picked one");
  ok(card.querySelector(".pc-photo img")?.getAttribute("src") === BLUE, "the big photo follows the picked colour");
  blue?.click();
  const viewer = document.querySelector(".pv-backdrop");
  ok(!!viewer, "a SECOND tap on the picked colour opens the big photo viewer");
  ok(viewer && [...viewer.querySelectorAll(".pv-slide img")].map((i) => i.getAttribute("src")).join(",") === BLUE,
    "the viewer shows THAT colour's photos");
  const dead = viewer?.querySelector(".pv-slide img");
  dead?.dispatchEvent(new dom.window.Event("error"));
  ok(!document.querySelector(".pv-backdrop"), "a viewer whose only photo is dead closes itself instead of showing a torn image");
}
{
  // The in-cart count on each colour.
  localStorage.clear();
  localStorage.setItem("oggi-v2-cart-wtest", JSON.stringify([
    { variantId: "v-r-s", productId: "p1", color: "Red", size: "S", qty: 3, price: 8 },
    { variantId: "v-r-m", productId: "p1", color: "Red", size: "M", qty: 2, price: 8 },
  ]));
  const card = renderProductCard({
    product: makeProduct(), wid: "wtest", locationId: "loc1", currency: "$",
    tiers: [], overridesByVariant: new Map(), packs: [], onCartChange: () => {},
  });
  const red = card.querySelector('.color-swatch[data-colour="Red"]');
  const blue = card.querySelector('.color-swatch[data-colour="Blue"]');
  ok(text(red?.querySelector(".pc-swatch-count")) === "5", `the Red tile says 5 in the cart (got "${text(red?.querySelector(".pc-swatch-count"))}")`);
  ok(!blue?.querySelector(".pc-swatch-count"), "a colour with nothing in the cart shows no count");
}

// --------------------------------------------------------------- 2. fabric ---
{
  const withFabric = render({ material: "100% linen" });
  ok(text(withFabric.querySelector(".pc-fabric .pc-fabric-v")) === "100% linen", "the fabric shows on the card when the wholesaler typed one");
  const none = render({ material: null });
  ok(!none.querySelector(".pc-fabric"), "no fabric typed = no empty Fabric line");
  const evil = render({ material: '<img src=x onerror="alert(1)">' });
  ok(!evil.querySelector(".pc-fabric img"), "the fabric text is escaped, never HTML");
}

// ------------------------------------------------------ 3. one-tap series ----
{
  const pack = { id: "pk1", name: "Khaki series", color: "Khaki", unitCount: 6,
    components: [
      { variantId: "v-r-s", qtyPerPack: 1, size: "S", color: "Khaki" },
      { variantId: "v-r-m", qtyPerPack: 2, size: "M", color: "Khaki" },
    ] };
  const card = render({ sellingModel: "series" }, { packs: [pack] });
  const input = card.querySelector('input[aria-label="How many of Khaki series"]');
  ok(input && input.value === "1", `the series box starts at ONE, so one tap adds one (got "${input?.value}")`);
  const btn = [...card.querySelectorAll("button")].find((b) => /Add series/.test(b.textContent));
  ok(!!btn, "a series product's button says Add series");
  const prepack = render({ sellingModel: "prepack" }, { packs: [{ ...pack, name: "Carton" }] });
  ok([...prepack.querySelectorAll("button")].some((b) => b.textContent === "Add pack"), "a prepack still says Add pack");
}

// ------------------------------------------- 4. the cart as product cards ----
{
  const list = document.createElement("div");
  list.className = "card";
  const lines = [
    { variantId: "a", productId: "p1", productName: "Linen Shirt", color: "Red", colorHex: "#c00", size: "S", qty: 2 },
    { variantId: "b", productId: "p2", productName: "Plain Tee", color: "White", colorHex: "#eee", size: "M", qty: 1 },
    { variantId: "c", productId: "p1", productName: "Linen Shirt", color: "Red", colorHex: "#c00", size: "M", qty: 4 },
  ];
  const photos = { forLine: (l) => (l.productId === "p1" ? RED : null) };
  let changes = 0;
  for (const line of lines) {
    const row = document.createElement("div");
    row.style.cssText = "display:flex;";
    row.innerHTML = `<span class="dot"></span><div><div>${line.productName}</div><div>${line.color} · ${line.size}</div></div>`;
    decorateCartRow(row, line, photos);
    const qty = document.createElement("input");
    qty.type = "number"; qty.value = String(line.qty);
    qty.addEventListener("change", () => { changes++; });
    const total = document.createElement("div"); total.textContent = "$1.00";
    const rm = document.createElement("button"); rm.textContent = "Remove";
    row.appendChild(qty); row.appendChild(total); row.appendChild(rm);
    addCartStepper(row, qty);
    list.appendChild(row);
    const note = document.createElement("div"); note.className = "cart-note"; note.dataset.for = line.variantId;
    list.appendChild(note);
  }
  groupCartLines(list);
  const groups = [...list.querySelectorAll(":scope > .cart-group")];
  ok(groups.length === 2, `two products = two cards (got ${groups.length})`);
  ok(groups[0].querySelectorAll(".cart-line").length === 2, "both Linen Shirt lines sit in ONE card, even though another product was added between them");
  ok(groups[0].querySelectorAll(".cart-note").length === 2, "each line keeps its own note box, inside its product's card");
  ok(text(groups[0].querySelector(".cart-group-head")) === "Linen Shirt", "a card with several lines names the product once at the top");
  const rows = [...list.querySelectorAll(".cart-line")];
  ok(rows.every((r) => r.querySelector(".cart-thumb")), "EVERY cart line has a picture frame (the gate)");
  ok(rows[0].querySelector(".cart-thumb img")?.getAttribute("src") === RED, "the line shows its product's photo");
  const tee = rows.find((r) => r.dataset.productId === "p2");
  ok(tee && tee.querySelector(".cart-thumb-empty") && !tee.querySelector("img"), "a line with no photo shows the honest placeholder, not a broken image");
  ok(!list.querySelector(".dot"), "the old colour dot is replaced by the photo");
  const step = rows[0].querySelector(".cart-stepper");
  ok(step && step.querySelectorAll("button.cart-step").length === 2 && step.querySelector("input"), "the quantity sits between − and + buttons");
  const plus = step ? [...step.querySelectorAll("button")][1] : null;
  plus?.click();
  ok(step?.querySelector("input")?.value === "3" && changes === 1, "+ raises the box by one and fires the box's OWN change handler (stock + price path unchanged)");
  const minus = step ? [...step.querySelectorAll("button")][0] : null;
  for (let i = 0; i < 4; i++) minus?.click();
  ok(step?.querySelector("input")?.value === "0", "− never goes below zero");
  ok(rows[0].querySelector(".cart-total") && rows[0].querySelector(".cart-remove"), "the line total and remove are placed by the card layout");
}

// ------------------------------------------------ 5. the order details sheet --
{
  document.body.innerHTML = "";
  const order = {
    id: "o1", status: "confirmed", subtotal: 60, createdAt: new Date().toISOString(), notes: "before Thursday",
    items: [
      { productName: "Linen Shirt", color: "Red", size: "S", qty: 2, unitPrice: 10, lineTotal: 20, imageUrl: RED },
      { isPack: true, productName: "Khaki series", packQty: 1, lineTotal: 40, _expectWhat: "Khaki: S×1 · M×2",
        components: [{ color: "Khaki", size: "S", qty: 1, imageUrl: BLUE }, { color: "Khaki", size: "M", qty: 2, imageUrl: null }] },
    ],
  };
  const sheet = openOrderDetails(order, { currency: "$" });
  const lines = [...sheet.querySelectorAll(".od-line")];
  ok(lines.length === 2, "the sheet lists every item");
  ok(lines.every((l) => l.querySelector(".cart-thumb")), "every item in the order has a picture (07:18)");
  ok(lines[0].querySelector("img")?.getAttribute("src") === RED && lines[1].querySelector("img")?.getAttribute("src") === BLUE,
    "each item shows ITS photo; a pack shows its first photographed piece");
  ok(text(lines[1]?.querySelector(".od-what")) === "Khaki: S×1 · M×2", `a pack's contents read by colour, sizes with counts (got "${text(lines[1]?.querySelector(".od-what"))}")`);
  ok(/5 pieces/.test(text(sheet.querySelector(".od-foot"))), `the foot counts the pieces (got "${text(sheet.querySelector(".od-foot"))}")`);
  ok(!sheet.querySelector(".od-change"), "a confirmed order offers no Change button");
  ok(text(sheet).includes("before Thursday"), "the buyer's own order note is on the sheet");
  sheet.querySelector(".od-close")?.click();
  ok(!document.body.contains(sheet), "✕ closes the sheet");
  const newOrder = openOrderDetails({ ...order, status: "new" }, { currency: "$", wid: "wtest", accountId: "acc" });
  ok(!!newOrder.querySelector(".od-change"), "an order still waiting for the wholesaler offers Change this order");
}

console.log("----------------------------------------------------------------");
pass.forEach((m) => console.log(`  ✓ ${m}`));
fail.forEach((m) => console.log(`  ✗ ${m}`));
console.log("----------------------------------------------------------------");
if (fail.length) { console.log(` ✗ FAIL — ${fail.length} of ${pass.length + fail.length} assertions failed.`); process.exit(1); }
console.log(` ✓ PASS — all ${pass.length} assertions held.`);
process.exit(0);
