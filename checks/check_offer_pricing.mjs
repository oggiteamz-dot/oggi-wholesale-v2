// =============================================================================
// CHECK: offers price the same in the browser as on the invoice  (Chat 5, 145)
// =============================================================================
// Hadi, Recordings 162/163: "A catalog can be an offer: a discount on chosen
// items, from one date to another." "Haj Zahed gets 5%." Customer % + offer %
// -- "there must be a combine choice." Brief: off (default) = bigger wins,
// on = they add up. The cart must say which one applied.
//
// The server (v2_effective_unit_price, migration 145) is the price. This file
// pins js/data/pricing.js to the SAME worked examples checks/check_offers.sql
// runs against the real database, and fails if the two tables drift: every
// expected number below must also appear in check_offers.sql.
//
// It also asserts the screens are wired: the card badge, the "which discount
// applied" line in the cart, the offer panel with its combine switch, the
// "+ New offer" button, the per-item %, and the Stock chips + "Not on display".
//
//   node checks/check_offer_pricing.mjs
// =============================================================================
import { readFileSync } from "node:fs";

globalThis.window = { supabase: { createClient: () => ({ from: () => ({}), rpc: () => ({}) }) } };
const { effectivePrice, applyOfferPct, appliedDiscount, appliedDiscountText, formatOfferDay } =
  await import("../js/data/pricing.js");
const { offerStatus, offerProblem, isOnDisplay } = await import("../js/data/catalogs.js");
const { priceLine } = await import("../js/data/line-pricing.js").catch(() => ({}));

const pass = [], fail = [];
const ok = (c, m) => (c ? pass : fail).push(m);

const P = "prod-1", V = "var-1", V2 = "var-2";
const tiers = new Map([[P, [{ minQty: 12, unitPrice: 80 }]]]);
const overrides = new Map([[V2, 71]]);
const offer = (pct, combine = false, endsOn = "2026-12-31") => new Map([[P, { pct, combine, name: "Eid offer", endsOn }]]);
const price = (o) => effectivePrice({
  basePrice: 100, productId: P, variantId: V, aggregateQty: 1,
  tiersByProduct: tiers, overridesByVariant: overrides, ...o,
}).price.toFixed(2);

// label, got, expected -- the same cases, the same numbers, as check_offers.sql
const CASES = [
  ["Haj Zahed 5% + 6% offer, combine OFF -> bigger wins", price({ discountPct: 5, customerPct: 5, offersByProduct: offer(6) }), "94.00"],
  ["Haj Zahed 5% + 6% offer, combine ON -> 11%",          price({ discountPct: 5, customerPct: 5, offersByProduct: offer(6, true) }), "89.00"],
  ["customer 10% beats a 6% offer when not combined",      price({ discountPct: 10, customerPct: 10, offersByProduct: offer(6) }), "90.00"],
  ["a customer with no rate gets the offer",               price({ discountPct: 0, customerPct: 0, offersByProduct: offer(6) }), "94.00"],
  ["a product not in the offer is untouched",              price({ discountPct: 5, customerPct: 5, offersByProduct: new Map() }), "95.00"],
  ["a negotiated price wins, no offer on top", effectivePrice({ basePrice: 100, productId: P, variantId: V2, aggregateQty: 1,
     tiersByProduct: tiers, overridesByVariant: overrides, discountPct: 5, customerPct: 5, offersByProduct: offer(6) }).price.toFixed(2), "71.00"],
  ["quantity break first, then the offer", effectivePrice({ basePrice: 100, productId: P, variantId: V, aggregateQty: 12,
     tiersByProduct: tiers, overridesByVariant: overrides, discountPct: 5, customerPct: 5, offersByProduct: offer(6) }).price.toFixed(2), "75.20"],
  ["store dial 7 + customer 5 = 12 beats offer 6",         price({ discountPct: 12, customerPct: 5, offersByProduct: offer(6) }), "88.00"],
  ["an item's own 12% beats the normal 5%",                price({ discountPct: 5, customerPct: 5, offersByProduct: offer(12) }), "88.00"],
  ["two live offers: the server sends the bigger (8%)",    price({ discountPct: 5, customerPct: 5, offersByProduct: offer(8) }), "92.00"],
  ["no offers map at all: exactly the old price",          price({ discountPct: 5, customerPct: 5 }), "95.00"],
];
CASES.forEach(([label, got, want]) => ok(got === want, `${label}: ${got} (want ${want})`));

// The two tables are one table.
const sql = readFileSync("checks/check_offers.sql", "utf8");
["94.00", "89.00", "90.00", "95.00", "71.00", "75.20", "88.00", "92.00"].forEach((n) =>
  ok(sql.includes(`'${n}'`), `check_offers.sql pins ${n} too — the browser and the database are tested on the same numbers`));
ok(/Haj Zahed/.test(sql) && /combine OFF/.test(sql) && /combine ON/.test(sql), "the brief's own test (Haj Zahed, both ways) is in the SQL gate");

// The one stacking rule.
ok(applyOfferPct(5, 6, false) === 6, "applyOfferPct: off -> bigger wins (6)");
ok(applyOfferPct(5, 6, true) === 11, "applyOfferPct: on -> add up (11)");
ok(applyOfferPct(10, 6, false) === 10, "applyOfferPct: the customer's 10 beats the offer's 6");
ok(applyOfferPct(5, 0, true) === 5, "applyOfferPct: a 0% offer changes nothing");

// The struck-through "was" price is the price WITHOUT the offer (the buyer is meant to see it).
const r = effectivePrice({ basePrice: 100, productId: P, variantId: V, aggregateQty: 1, tiersByProduct: tiers,
  overridesByVariant: overrides, discountPct: 0, customerPct: 0, offersByProduct: offer(6) });
ok(r.listPrice === 100 && r.price === 94, `the card shows 100 struck through, 94 to pay (${r.listPrice} -> ${r.price})`);

// A silent store dial of 5% and a 6% offer that wins: the "was" is the full
// list price (21.45), so the badge's −6% is exactly the cut the buyer reads.
const r2 = effectivePrice({ basePrice: 21.45, productId: P, variantId: V, aggregateQty: 1, tiersByProduct: new Map(),
  overridesByVariant: overrides, discountPct: 5, customerPct: 0, offersByProduct: offer(6) });
ok(r2.price === 20.16 && r2.listPrice === 21.45, `offer won over a silent 5% dial: 21.45 struck, 20.16 to pay (${r2.listPrice} -> ${r2.price})`);
const r3 = effectivePrice({ basePrice: 21.45, productId: P, variantId: V, aggregateQty: 1, tiersByProduct: new Map(),
  overridesByVariant: overrides, discountPct: 5, customerPct: 0 });
ok(r3.listPrice === r3.price, "no offer: the silent dial still never shows as a strike-through");

// Which discount applied -- the words in the cart.
const w = (o) => appliedDiscountText(effectivePrice({ basePrice: 100, productId: P, variantId: V, aggregateQty: 1,
  tiersByProduct: tiers, overridesByVariant: overrides, ...o }).applied);
ok(w({ discountPct: 5, customerPct: 5, offersByProduct: offer(6) }) === "Offer −6% applied · ends 31 Dec", `off, offer bigger: "${w({ discountPct: 5, customerPct: 5, offersByProduct: offer(6) })}"`);
ok(w({ discountPct: 5, customerPct: 5, offersByProduct: offer(6, true) }) === "Your 5% + offer 6% combined · ends 31 Dec", "on: says both, combined");
ok(w({ discountPct: 10, customerPct: 10, offersByProduct: offer(6) }) === "Your 10% discount applied (better than the 6% offer)", "customer bigger: says the customer's rate won");
ok(w({ discountPct: 5, customerPct: 5 }) === "Your 5% discount applied", "no offer: the customer's own rate");
ok(w({ discountPct: 0, customerPct: 0 }) === "", "nothing to say: says nothing");
ok(appliedDiscount({ source: "override", offer: { pct: 6 } }).kind === null, "a negotiated price names no discount");
ok(formatOfferDay("2026-12-31") === "31 Dec" && formatOfferDay("2027-01-05") === "5 Jan", "an offer's last day reads as a calendar day");
if (priceLine) {
  const pl = priceLine({ variantId: V, productId: P, qty: 2, price: 94, listPrice: 100 },
    { productId: P, aggregateQty: 2, basePriceFor: () => 100, tiersByProduct: tiers, overridesByVariant: overrides,
      discountPct: 5, customerPct: 5, offersByProduct: offer(6) });
  ok(pl.lineTotal === 188 && pl.applied?.kind === "offer", `a cart line is priced with the offer and says so (${pl.lineTotal}, ${pl.applied?.kind})`);
}

// Where an offer stands.
const today = "2026-12-12";
const base = { kind: "offer", active: true, offerPct: 6 };
ok(offerStatus({ ...base, endsOn: "2026-12-15" }, today).state === "live", "live with an end date");
ok(/ends in 3 days/.test(offerStatus({ ...base, endsOn: "2026-12-15" }, today).text), "says how many days are left");
ok(/last day today/.test(offerStatus({ ...base, endsOn: today }, today).text), "says when today is the last day");
ok(offerStatus({ ...base, startsOn: "2026-12-13" }, today).state === "upcoming", "a future start is upcoming");
ok(offerStatus({ ...base, endsOn: "2026-12-11" }, today).state === "ended", "a past end has ended");
ok(offerStatus({ ...base, active: false }, today).state === "off", "switched off");
ok(offerStatus({ ...base, offerPct: 0 }, today).state === "draft", "no % yet is a draft");
ok(offerStatus({ kind: "normal" }, today).state === "normal", "a normal catalog has no offer status");
ok(offerProblem({ offerPct: 150 }) && offerProblem({ offerPct: 5, startsOn: "2026-12-20", endsOn: "2026-12-19" }) && !offerProblem({ offerPct: 6 }),
  "the same limits the database checks, said in words");
ok(isOnDisplay([{ active: false }]) === false && isOnDisplay([{ active: true }]) === true && isOnDisplay([]) === false,
  "on display = in at least one catalog that is switched on");

// The screens are wired.
const card = readFileSync("js/components/product-card.js", "utf8");
const buyer = readFileSync("js/views/buyer.js", "utf8");
const whs = readFileSync("js/views/wholesaler.js", "utf8");
const pricing = readFileSync("js/data/pricing.js", "utf8");
ok(/v2_offers_for/.test(pricing) && /offersByProduct/.test(pricing), "the pricing context asks the server for live offers");
ok(/pc-offer-badge/.test(card) && /ends \$\{formatOfferDay/.test(card), "the product card shows the offer badge with its last day");
ok(/pc-applied/.test(card), "the card's quantity box says which discount applied");
ok((buyer.match(/cart-applied/g) || []).length >= 2, "every cart line (loose and pack) says which discount applied");
ok((buyer.match(/offersByProduct/g) || []).length >= 6, "the grid, the order bar, the cart and the share link all pass offers to the price");
// 18 Dec 2026, Desk #937: offers have a screen of their own (js/views/offers.js); check_storefront_screens.mjs drives it.
const ofr = readFileSync("js/views/offers.js", "utf8");
ok(/Combine with customer discounts/.test(ofr) && /updateCatalogOffer\(/.test(ofr), "the offers screen has the % and the combine switch");
ok(/id="offer-start"/.test(ofr) && /id="offer-end"/.test(ofr), "with a first day and a last day");
ok(/New offer/.test(ofr), "and a New offer button");
ok(/setProductOfferPct\(/.test(ofr) && /This item's own %/.test(ofr), "each item in an offer can carry its own %");
ok(!/cat-discount/.test(whs + ofr), "the old discount box that priced nothing (since 122) is gone");
ok((whs.match(/markDisplay\(/g) || []).length >= 3 && (whs.match(/notOnDisplayFilter\(/g) || []).length >= 3,
  "Products and Stock both show the storefront chips, the red mark and the Not on display filter");
ok(/Not on display/.test(whs), "the red mark says Not on display");

console.log(pass.map((m) => "  ✓ " + m).join("\n"));
if (fail.length) {
  console.log(fail.map((m) => "  ✗ " + m).join("\n"));
  console.log(`\n ✗ FAIL — ${fail.length} of ${pass.length + fail.length} assertions failed.`);
  process.exit(1);
}
console.log(`\n ✓ PASS — ${pass.length} assertions. Offers price the same in the browser as on the invoice.`);
