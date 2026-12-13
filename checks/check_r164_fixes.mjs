// GATE — R164 corrections (13 Dec 2026, Desk #829): what Hadi found wrong after reviewing the Recording 164 build.
// Plan: "[C] FIX PLAN + BUILD PROMPT — R164 corrections (Dec 13 2026).md". On a bare DOM (no database), proves:
//   A  every + flies a copy of the colour's picture into the cart icon; every − flies one back out; the badge counts
//      the taps on their way; rapid taps each count; a refused change flies back; reduced motion = bump only
//   B  nothing floats over the colours: the "In your cart: … pieces" card and the size sheet's foot are hidden
//   C  no accordion on the product page (every colour open, no arrow); the CART's product cards collapse instead
//   D  home: no trust strip, no big offer banner (unless switched on); Best sellers shows from the wholesaler's ticks
// Red-proved: see checks/GATE-EVIDENCE.md (Desk #829).
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://example.invalid/" });
const W = dom.window;
globalThis.window = W;
globalThis.document = W.document;
globalThis.CustomEvent = W.CustomEvent;
globalThis.Event = W.Event;
globalThis.HTMLElement = W.HTMLElement;
globalThis.MutationObserver = W.MutationObserver;
globalThis.CSS = { escape: (s) => String(s) };
Object.defineProperty(globalThis, "localStorage", { value: W.localStorage, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: W.sessionStorage, configurable: true });
Object.defineProperty(globalThis, "navigator", { value: W.navigator, configurable: true });
if (!globalThis.crypto?.randomUUID) globalThis.crypto = { randomUUID: () => Math.random().toString(36).slice(2) };

// layout + Web Animations stand-ins (jsdom has neither): every element is a 40×40 box; animate() records the flight
let reduced = false;
W.matchMedia = (q) => ({ matches: reduced && /reduce/.test(q), addEventListener() {}, removeEventListener() {} });
W.HTMLElement.prototype.getBoundingClientRect = function () { return { left: 100, top: 300, right: 140, bottom: 340, width: 40, height: 40 }; };
const flights = [];
W.HTMLElement.prototype.animate = function (frames, opts) {
  const a = { frames, opts, el: this, onfinish: null, oncancel: null };
  flights.push(a);
  setTimeout(() => a.onfinish?.(), 5);
  return a;
};

// the database: reserve stock always works, except for a variant named "nostock"; v2_best_seller_ids answers ticks
const noop = () => chain;
const chain = new Proxy(() => chain, { get: (_, k) => (k === "then" ? undefined : noop), apply: () => chain });
let TICKS = [];
let rpcSlow = 0;
W.supabase = { createClient: () => ({
  from: () => chain,
  rpc: async (name, args) => {
    if (rpcSlow) await new Promise((r) => setTimeout(r, rpcSlow));
    if (name === "v2_reserve_stock") {
      if (args && JSON.stringify(args).includes("nostock")) return { data: null, error: { message: "Not enough stock" } };
      return { data: { id: "r" + Math.random(), expires_at: "2099-01-01" } };
    }
    if (name === "v2_best_seller_ids") return { data: TICKS };
    return { data: [] };
  },
  auth: { getSession: async () => ({ data: {} }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  functions: { invoke: async () => ({ data: null }) }, storage: { from: () => chain },
}) };

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m); } };
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const squash = (s) => s.replace(/\s+/g, "");

const F = await import("../js/lib/animations/r829-fly.js");
const R = await import("../js/lib/r164-store.js");
const G = await import("../js/components/r829-cart-groups.js");
const { cart } = await import("../js/data/cart.js");
const { devAuth } = await import("../js/lib/dev-auth.js");

// the store app's chrome: a top bar with the cart icon and its badge
const shell = document.createElement("div");
shell.className = "sa";
shell.innerHTML = `<header class="sa-top"><button class="sa-icon sa-bag" data-act="bag"><span class="sa-badge" hidden data-r829-truth="0"></span></button></header>
  <nav class="sa-tabs"><button class="sa-tab" data-tab="bag"><span class="sa-badge" hidden data-r829-truth="0"></span></button></nav><main class="sa-main"></main>`;
document.body.appendChild(shell);
const main = shell.querySelector(".sa-main");
const ghosts = () => document.querySelectorAll(".r829-ghost").length;

console.log("\nA. + flies into the cart, − flies back (size sheet)");
{
  const p = { id: "A", name: "Trousers", moqPerColour: 6, colors: [{ name: "Beige", hex: "#ddc" }, { name: "Army", hex: "#565" }],
    variants: [
      { id: "b-s", color: "Beige", size: "S", available: 20, price: 7.5, imageUrl: "https://x.invalid/beige.jpg" },
      { id: "b-m", color: "Beige", size: "M", available: 20, price: 7.5 },
      { id: "a-s", color: "Army", size: "S", available: 20, price: 7.5 },
    ] };
  const card = document.createElement("div");
  card.innerHTML = `<div class="os-sheet"></div><div class="os-total"></div>`;
  main.appendChild(card);
  R.accordionSheet(card, p, { wid: "wA", locationId: "L1", pricing: {} });
  const plus = () => card.querySelector('.r164-size[data-v="b-s"] .r164-b[data-d="1"]');
  const minus = () => card.querySelector('.r164-size[data-v="b-s"] .r164-b[data-d="-1"]');

  flights.length = 0;
  plus().click();
  ok(ghosts() === 1, "A1 one + puts one flying copy on the screen");
  const f = flights[0];
  ok(f && f.frames.length >= 3 && /translate3d/.test(f.frames[0].transform), "A2 the copy moves on a keyframe path (transform)");
  ok(f && Number(f.frames.at(-1).transform.match(/scale\(([\d.]+)\)/)[1]) <= 0.25 && f.frames.at(-1).opacity < 0.2, "A3 it shrinks to about 20% and fades as it lands");
  ok(f && f.frames.every((k) => Object.keys(k).every((x) => ["transform", "opacity", "offset"].includes(x))), "A4 only transform and opacity move (smooth on a cheap phone)");
  ok(f && f.opts.duration >= 400 && f.opts.duration <= 600, `A5 about half a second (${f?.opts.duration} ms)`);
  ok(/cubic-bezier/.test(f?.opts.easing || ""), "A6 eased, not linear");
  await wait(80);
  ok(ghosts() === 0, "A7 the copy is gone after it lands");
  ok(shell.querySelector(".sa-top .sa-bag").classList.contains("r829-bump"), "A8 the cart icon bumps");
  ok(cart.get("wA").some((l) => l.variantId === "b-s" && l.qty === 1), "A9 the piece is really in the cart");

  // rapid taps: three + in a row while the server is slow — each flies, each counts
  rpcSlow = 60;
  flights.length = 0;
  plus().click(); plus().click(); plus().click();
  ok(flights.length === 3, `A10 three quick taps, three flights (${flights.length})`);
  ok(card.querySelector('.r164-size[data-v="b-s"] .r164-q').textContent === "4", "A11 the number follows every tap at once (4)");
  F.refreshBadges();
  ok(shell.querySelector(".sa-top .sa-badge").textContent === "3", "A12 the badge already counts the taps still on their way (0 in cart yet + 3)");
  await wait(800);
  rpcSlow = 0;
  ok(cart.get("wA").find((l) => l.variantId === "b-s")?.qty === 4, "A13 all three taps reached the cart (4 pieces)");

  // −: a copy leaves the cart icon and flies back into the row
  flights.length = 0;
  minus().click();
  const back = flights[0];
  ok(back && Number(back.frames[0].transform.match(/scale\(([\d.]+)\)/)[1]) <= 0.25 && Number(back.frames.at(-1).transform.match(/scale\(([\d.]+)\)/)[1]) === 1, "A14 − flies a small copy out of the cart and grows it into the row");
  await wait(60);
  ok(cart.get("wA").find((l) => l.variantId === "b-s")?.qty === 3, "A15 − took one out of the cart");

  // reduced motion: no flight, only the bump
  reduced = true;
  flights.length = 0;
  plus().click();
  ok(flights.length === 0 && ghosts() === 0, "A16 reduced motion: nothing flies");
  ok(shell.querySelector(".sa-top .sa-bag").classList.contains("r829-bump"), "A17 reduced motion: the cart icon still bumps");
  reduced = false;
  await wait(60);
  ok(F.MAX_IN_AIR === 4, "A18 at most four copies in the air at once");

  // a refusal (no stock): the screen never shows something that is not in the cart — the copy flies back
  const q = { id: "Q", name: "Tee", colors: [{ name: "Red" }], variants: [{ id: "nostock", color: "Red", size: "M", available: 9, price: 5 }] };
  const c2 = document.createElement("div");
  c2.innerHTML = `<div class="os-sheet"></div>`;
  main.appendChild(c2);
  R.accordionSheet(c2, q, { wid: "wQ", locationId: "L1", pricing: {} });
  flights.length = 0;
  c2.querySelector('.r164-b[data-d="1"]').click();
  await wait(120);
  const sc = (k) => Number(k.transform.match(/scale\(([\d.]+)\)/)[1]);
  ok(flights.length === 2 && sc(flights[0].frames[0]) === 1 && sc(flights[1].frames[0]) <= 0.25, "A19 refused by the server: it flew in, then flies back out");
  ok(!cart.get("wQ").some((l) => l.qty > 0) && c2.querySelector(".r164-q").textContent === "0", "A20 …and the row shows 0 again, the truth");
}

console.log("\nA'. packs: + flies in, − flies out, a refusal flies back");
{
  const pack = { id: "PK", name: "Series 1-2-1", color: "Olive", price: 36, unitCount: 4, components: [{ variantId: "v1", qtyPerPack: 1 }, { variantId: "v2", qtyPerPack: 3 }] };
  const card = document.createElement("div");
  card.innerHTML = `<div class="sa-units"><div class="pc-pack-row"><div class="pc-pack-pic"><img src="https://x.invalid/olive.png"></div><button class="pc-step-pack">−</button><input value="0"><button class="pc-step-pack">+</button>
    <button class="btn btn-primary">Add pack</button></div><div class="sa-units-bar"><span class="sa-units-sum"></span><button class="sa-units-go">Add to order</button></div></div>`;
  main.appendChild(card);
  const add = card.querySelector(".btn-primary");
  add.addEventListener("click", async () => {
    add.disabled = true;
    await cart.addPack("wP", pack, parseInt(card.querySelector("input").value, 10) || 0, "L1", undefined, { productId: "P" });
    add.disabled = false;
  });
  R.autoCartPacks(card, [pack], { wid: "wP" });
  const [minus, plus] = card.querySelectorAll(".pc-step-pack");
  flights.length = 0;
  plus.click();
  ok(flights.length === 1 && flights[0].el.querySelector("img")?.src.includes("olive"), "A'1 + flies the colour's own picture");
  await wait(400);
  ok(R.packsInCart(cart.get("wP"), "PK") === 1, "A'2 one pack in the cart");
  flights.length = 0;
  minus.click();
  ok(flights.length === 1, "A'3 − flies one back");
  await wait(300);
  ok(R.packsInCart(cart.get("wP"), "PK") === 0, "A'4 the pack is out of the cart");
  flights.length = 0;
  minus.click();
  ok(flights.length === 0, "A'5 − at zero: nothing to take out, nothing flies");
}

console.log("\nB. nothing floats over the colours");
{
  const css = squash(read("css/r164.css"));
  ok(/\.sa\.sa-units-bar,\.sa\.r164-auto\.sa-units-bar,\.sa\.r164-acc-foot\{display:none!important\}/.test(css), "B1 the 'In your cart: … pieces' card and the size sheet's foot are hidden in the store app");
  ok(/\.sa-units-bar\{position:sticky/.test(squash(read("css/store-app.css"))), "B2 (the old sticky card is still in the code — add-only — so B1 is what keeps it off the colours)");
  ok(/body\.sa-on\.r829-flying\.toast-stack\.toast-success\{display:none!important\}/.test(css), "B3 no green 'added' toast over the tab bar while the flight says it");
}

console.log("\nC. no accordion on the product page; the cart's cards collapse");
{
  const p = { id: "C", name: "Shirt", moqPerColour: 6, colors: [{ name: "Navy" }, { name: "Olive" }, { name: "White" }],
    variants: ["Navy", "Olive", "White"].map((c) => ({ id: c, color: c, size: "M", available: 9, price: 9 })) };
  const card = document.createElement("div");
  card.innerHTML = `<div class="os-sheet"></div>`;
  main.appendChild(card);
  R.accordionSheet(card, p, { wid: "wC", locationId: "L1", pricing: {} });
  ok(card.querySelectorAll(".r164-col").length === 3 && card.querySelectorAll(".r164-col.is-open").length === 3, "C1 every colour is open");
  ok(card.querySelectorAll(".r164-sizes[hidden]").length === 0, "C2 no colour's sizes are hidden");
  card.querySelector(".r164-colhead").click();
  ok(card.querySelectorAll(".r164-col.is-open").length === 3, "C3 tapping a colour's name does not close it");
  ok(card.querySelector(".r164-acc").classList.contains("r829-flat") && /\.sa\.r164-acc\.r829-flat\.r164-chev\{display:none!important\}/.test(squash(read("css/r164.css"))), "C4 no arrow");
  ok([...card.querySelectorAll(".r164-colhead")].every((h) => !h.hasAttribute("aria-expanded")), "C5 nothing announces itself as something to open");
  ok(/min\.is-short\{background:#dcfce7;color:#15803d/.test(squash(read("css/r164.css"))), "C6 the minimum stays green");

  // the cart
  const list = document.createElement("div");
  list.className = "card cart-list";
  const line = (pid, name, extra) => { const r = document.createElement("div"); r.className = "cart-line"; r.dataset.productId = pid; r.dataset.productName = name; r.innerHTML = `<div class="cart-thumb"><img src="https://x.invalid/${pid}.jpg"></div><div class="cart-info">${extra}</div>`; return r; };
  const groupOf = (pid, name, n) => {
    const g = document.createElement("section"); g.className = "cart-group" + (n > 1 ? " cart-group-multi" : "");
    const h = document.createElement("div"); h.className = "cart-group-head"; h.textContent = name; g.appendChild(h);
    for (let i = 0; i < n; i++) { g.appendChild(line(pid, name, `size ${i}`)); const note = document.createElement("div"); note.className = "cart-note"; g.appendChild(note); }
    list.appendChild(g);
  };
  groupOf("P1", "Linen Shirt", 3);
  groupOf("P2", "Tee", 1);
  groupOf("P3", "Chinos", 2);
  document.body.appendChild(list);
  const current = [
    { productId: "P1", color: "Navy", colorHex: "#123", size: "S", qty: 2 }, { productId: "P1", color: "Navy", colorHex: "#123", size: "M", qty: 3 },
    { productId: "P1", color: "Olive", colorHex: "#560", size: "L", qty: 1 }, { productId: "P2", color: "White", size: "M", qty: 6 },
    { productId: "P3", isPack: true, packColor: "Beige", packQty: 2 }, { productId: "P3", color: "Black", size: "32", qty: 4 },
  ];
  const priced = [{ units: 2, lineTotal: 18 }, { units: 3, lineTotal: 27 }, { units: 1, lineTotal: 9 }, { units: 6, lineTotal: 30 }, { units: 12, lineTotal: 96 }, { units: 4, lineTotal: 40 }];
  const made = G.collapseCartGroups(list, { wid: "wK", accountId: "", current, priced, currency: "$" });
  const [g1, g2, g3] = list.querySelectorAll(".cart-group");
  ok(made === 2, "C7 the two products with 2+ lines get a collapsible card");
  ok(!g1.classList.contains("is-open") && g1.querySelector(".r829-body").hidden, "C8 closed by default");
  const head = g1.querySelector(".r829-head");
  ok(head && head.querySelector(".r829-ph img") && /Linen Shirt/.test(head.textContent), "C9 header: photo and name");
  ok(head.querySelectorAll(".r829-dots i").length === 2 && head.querySelector('.r829-dots i[data-c="Navy"]').style.background, "C10 header: one circle per colour");
  ok(/\$54\.00/.test(head.textContent) && /6 pieces/.test(head.textContent), "C11 header: total price ($54.00) and total pieces (6)");
  ok(head.querySelector(".r829-arrow") && head.getAttribute("aria-expanded") === "false", "C12 header: an arrow, announced as closed");
  ok(head.querySelector(".r829-code") !== null, "C13 header: a place for the model code (filled when the store read answers)");
  ok(g2.classList.contains("is-single") && !g2.querySelector(".r829-head"), "C14 a product with one line is drawn open, with no arrow");
  head.click();
  ok(g1.classList.contains("is-open") && !g1.querySelector(".r829-body").hidden && head.getAttribute("aria-expanded") === "true", "C15 one tap opens it");
  ok(g1.querySelector(".r829-body").querySelectorAll(".cart-line").length === 3 && g1.querySelector(".r829-body .cart-note"), "C16 open: every line and its note box");
  g3.querySelector(".r829-head").click();
  ok(g1.classList.contains("is-open") && g3.classList.contains("is-open"), "C17 several can be open at once");
  // the cart redraws on every − / + : the open ones stay open
  list.innerHTML = "";
  groupOf("P1", "Linen Shirt", 3); groupOf("P3", "Chinos", 2);
  G.collapseCartGroups(list, { wid: "wK", current, priced: [{ units: 2, lineTotal: 18 }, { units: 4, lineTotal: 36 }, { units: 1, lineTotal: 9 }, { units: 6, lineTotal: 30 }, { units: 12, lineTotal: 96 }, { units: 4, lineTotal: 40 }], currency: "$" });
  ok(list.querySelector(".cart-group").classList.contains("is-open"), "C18 a quantity change does not close the card");
  ok(/\$63\.00/.test(list.querySelector(".r829-head").textContent) && /7 pieces/.test(list.querySelector(".r829-head").textContent), "C19 …and its header totals follow it ($63.00, 7 pieces)");
  list.querySelector(".r829-head").click();
  ok(!list.querySelector(".cart-group").classList.contains("is-open"), "C20 tap again closes it");
  const bv = read("js/views/buyer.js");
  ok(/groupCartLines\(list\);[^\n]*\n\s*collapseCartGroups\(list,/.test(bv), "C21 the cart screen calls it right after grouping the lines");
}

console.log("\nD. home: no trust strip, no big offer banner, Best sellers shows");
{
  TICKS = ["T1", "T2", "T3"];
  devAuth.getSession = () => ({ accountId: "acc-1" });
  const page = document.createElement("div");
  page.innerHTML = `<section class="sa-hero"></section><div class="sa-facts">Wholesale only</div>
    <section id="cats"><div class="sa-cattiles"></div></section><button class="sa-offer">Launch offer −10%</button>
    <section id="fresh"><div class="sa-rail"></div></section><div class="sa-extra"></div>
    <section id="coll" data-anchor="collection"></section><footer></footer>`;
  main.appendChild(page);
  const mk = (title) => { const s = document.createElement("section"); s.className = "sa-sec"; s.innerHTML = `<h2>${title}</h2>`; return s; };
  const rail = (list) => { const r = document.createElement("div"); r.className = "sa-rail"; r.dataset.n = list.length; list.forEach((p) => { const b = document.createElement("button"); b.className = "sa-tile"; b.dataset.productId = p.id; b.innerHTML = `<span class="sa-ph"></span>`; r.appendChild(b); }); return r; };
  const products = [{ id: "T1" }, { id: "T2" }, { id: "T3" }, { id: "X" }];
  R.arrangeHome(page, { wid: "w", products, offerOf: (p) => (p.id === "X" ? { pct: 10 } : null), priceOf: () => null, signedOut: false, locked: false, section: mk, rail, go: () => {} });
  ok(page.querySelector(".sa-facts").hidden && page.querySelector(".sa-facts").classList.contains("r829-off"), "D1 the 'Wholesale only / ways to buy / Confirmed fast' strip is gone");
  ok(page.querySelector(".sa-offer").hidden, "D2 the big offer banner is gone (not switched on)");
  ok(/\.sa\.r829-off\{display:none!important\}/.test(squash(read("css/r164.css"))), "D3 …and hidden for real (css beats the class's display)");
  await wait(60);
  const best = page.querySelector('[data-r164="best"]');
  ok(best && /Best sellers/.test(best.textContent) && best.querySelector(".sa-rail")?.dataset.n === "3", "D4 Best sellers shows from the wholesaler's ticks when there is no order history (3)");
  const names = [...page.children].map((el) => el.dataset?.r164 || el.id || el.className.split(" ")[0]).filter((x) => !/sa-facts|sa-offer|r164-slot/.test(x));
  const at = (k) => names.indexOf(k);
  ok(at("best") > -1 && at("best") < at("fresh") && at("fresh") < at("cats") && at("cats") < at("sale") && at("sale") < at("coll"), `D5 Best sellers → New → Shop by category → On sale → Full collection (${names.join(" ")})`);
  ok(best.querySelector(".sa-tile .r164-best"), "D6 the ticked tiles carry the amber 'Best seller' flag");
  const page2 = document.createElement("div");
  page2.dataset.offerBanner = "1";
  page2.innerHTML = `<section class="sa-hero"></section><button class="sa-offer"></button><footer></footer>`;
  R.arrangeHome(page2, { wid: "w2", products: [], offerOf: () => null, priceOf: () => null, signedOut: false, locked: false, section: mk, rail, go: () => {} });
  ok(!page2.querySelector(".sa-offer").hidden, "D7 a wholesaler who switches the banner on still gets it");
  const sa = read("js/views/store-app.js");
  ok(/page\.dataset\.offerBanner = facts\?\.offerBanner === true/.test(sa) && /offer_banner === true/.test(sa), "D8 the store app passes the switch (offer_banner, off by default)");
  const mig = read("supabase/migrations/154_best_seller_tick_and_offer_banner_off.sql");
  ok(/add column if not exists best_seller boolean not null default false/.test(mig) && /'offer_banner'\]/.test(mig), "D9 migration 154: the tick, and the layout keeps offer_banner");
  ok(/v2_account_can_act\(p_account_id\)/.test(mig) && /p\.wid = v_wid/.test(mig), "D10 the ticks are read for the buyer's own store and set only by the product's own wholesaler");
  ok(/mountBestTick\(bestTickHost\(el/.test(read("js/components/product-form.js")) && /bestSellersPart\(products\)/.test(read("js/components/store-builder.js")), "D11 the tick is in the product editor and the store builder");
}

console.log(`\n${fail ? "✗ FAIL" : "✓ PASS"} — ${pass + fail} assertions${fail ? `, ${fail} failed` : ""}.`);
process.exit(fail ? 1 : 0);
