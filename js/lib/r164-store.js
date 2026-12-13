// =============================================================================
// OGGI Wholesale v2 — Recording 164 (13 Dec 2026, Desk #826): the store app as Hadi walked it with his dad.
// =============================================================================
// Plan: "[C] BUILD PLAN — Recording 164 walkthrough (Dec 13 2026).md". Everything here is ADDED on top of
// js/views/store-app.js (gate 1: no line in js/views, js/data, js/components or js/lib is ever deleted). The old
// buttons stay in the page, hidden in the app, so the classic list keeps working exactly as before.
//
//   F1  product page reads: photo → PRICE (big, right under the photo) → model number (once) → how it's sold →
//       fabric → colours with − +                                                    (08:06–08:41, 11:03–11:23)
//   F2  a lowered price is shown (old price struck + −N%); a raised one shows nothing         (10:32–10:59)
//   F3  packs: no "Add to order" — every + puts a pack in the cart, every − takes one out     (07:35–07:52)
//   F4  size × colour sheet: colours collapsed with an arrow, several open, each + / − saves to the cart, the
//       minimum is green                                                              (17:44–19:46, 18:14)
//   F6  home: Buy it again (returning buyers) → offer (only with an offer) → Best sellers → New → Shop by
//       category → On sale → Full collection                                       (03:05–03:44, 12:44–13:10)
//   F7  flags in their own colours: New blue, Best seller amber, Sale red                     (13:13–15:21)
//   F8  "Buy it again" first, today's price, only what is still in the store                  (14:30–14:48)
//   F10 the 360° button only where the store has the add-on and the item has a 360 model       (03:58–10:27)
//
// Every cart change goes through js/data/cart.js — the same calls the old buttons made — so stock holds, prices
// and quantity breaks stay as the server checks them. Nothing here decides a price.
// =============================================================================

import { AR, t, lang } from "./i18n.js";
import { esc, money } from "./utils.js";
import { cart } from "../data/cart.js";
import { effectivePrice } from "../data/pricing.js";
import { orderColours, colourPicture } from "./colour-order.js";
import { sortSizes } from "./size-order.js";
import { listPopularNow } from "../data/popular.js";
import { listBuyItAgain } from "../data/reorder.js";
import { toast } from "../components/toast.js";
import { flyIn, flyOut, trackPending } from "./animations/r829-fly.js";   // Desk #829 (fix A): + flies into the cart, − flies back
import { listBestSellerTicks } from "../data/r829-best.js";   // Desk #829 (fix D): the wholesaler's "Best seller" tick
import { tidyTiles } from "./r831-tiles.js";   // Desk #831: fewer banners on the tile photo

Object.assign(AR, {
  "{n} in your cart": "{n} في سلتك",
  "per piece": "للقطعة",
  "Model": "الموديل",
  "Best sellers": "الأكثر مبيعاً",
  "What shops order most": "ما تطلبه المحلات أكثر",
  "Best seller": "الأكثر مبيعاً",
  "On sale": "تخفيضات",
  "Lower prices, while they last": "أسعار أقل، لفترة محدودة",
  "Buy it again": "اطلب مرة ثانية",
  "What you ordered before, at today's price": "ما طلبته من قبل، بسعر اليوم",
  "Saved in your cart": "محفوظ في سلتك",
  "In your cart: {packs} packs · {pieces} pieces": "في سلتك: {packs} طرود · {pieces} قطعة",
  "In your cart: {packs} series · {pieces} pieces": "في سلتك: {packs} سيريات · {pieces} قطعة",
  "Tap + to put it in your cart": "اضغط + لتضيفه إلى سلتك",
  "Only {n} available": "متوفر {n} فقط",
  "Could not save that just now": "تعذّر الحفظ الآن",
  "{n} pcs": "{n} قطعة",
  "Min {n} per colour": "الحد الأدنى {n} لكل لون",
  "{n} more to reach the minimum": "{n} إضافية للوصول إلى الحد الأدنى",
  "Minimum reached": "تم الوصول إلى الحد الأدنى",
  "{n} left": "متبقٍ {n}",
  "Sold out": "نفدت",
  "Total": "المجموع",
  "pieces": "قطعة",
  "Colours and sizes": "الألوان والمقاسات",
  "Open {colour}": "افتح {colour}",
});

const SENT = new WeakSet();
let popularCache = { key: "", ids: new Set(), list: [] };

// ------------------------------------------------------------------ styles --
export function ensureR164Styles() {
  if (document.getElementById("r164-css")) return;
  const l = document.createElement("link");
  l.id = "r164-css"; l.rel = "stylesheet"; l.href = "css/r164.css";
  document.head.appendChild(l);
}

// ------------------------------------------------------------------ helpers --
/** Pieces of a product in the cart, packs included — the number every quantity break counts. */
export function productPieces(lines, productId) {
  return (lines || []).reduce((n, l) => {
    if (l.productId !== productId) return n;
    if (l.isPack) return n + (l.components || []).reduce((s, c) => s + (Number(c.qtyPerPack) || 0) * (Number(l.packQty) || 0), 0);
    return n + (Number(l.qty) || 0);
  }, 0);
}

/** Packs of one pack id in the cart (several lines of the same pack add up). */
export function packsInCart(lines, packId) {
  return (lines || []).filter((l) => l.isPack && l.packId === packId).reduce((n, l) => n + (Number(l.packQty) || 0), 0);
}

/** Pieces of one variant in the cart (loose lines only). */
export function variantQty(lines, variantId) {
  const l = (lines || []).find((x) => !x.isPack && x.variantId === variantId);
  return l ? Number(l.qty) || 0 : 0;
}

/** "−12%" when the price paid is lower than the list price, else null. A raise never shows (10:56). */
export function dropOf(price, was) {
  const p = Number(price), w = Number(was);
  if (!(p > 0) || !(w > 0) || p >= w) return null;
  const pct = Math.round((1 - p / w) * 100);
  return pct >= 1 ? pct : null;
}

/** First number in a money string ("$7.50 – $9" → 7.5). */
export function moneyNumber(s) {
  const m = String(s || "").replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

/** Order of the home shelves (F6). Keys the page knows; anything else keeps its place before the foot. */
export const HOME_ORDER = ["hero", "facts", "locked", "again", "offer", "best", "fresh", "cats", "sale", "collection", "rules"];

/** Whether a product may show the 360° button (F10). */
export function allow360(product, facts) {
  const hasModel = !!(product?.variants || []).find((v) => v.model360Url || v.extraAttrs?.model360Url);
  return !!(facts?.addon360 && hasModel);
}

function flash(el, text) {
  if (!el) return;
  el.textContent = `✓ ${text}`;
  el.classList.add("is-on");
  clearTimeout(el._r164);
  el._r164 = setTimeout(() => el.classList.remove("is-on"), 1600);
}

function changed() { document.dispatchEvent(new CustomEvent("v2:cart-changed")); }

// ------------------------------------------------------------------ HOME (F6, F7, F8) --
/**
 * @param {HTMLElement} page the store app's page element (home view)
 * @param {object} api       { wid, products, offerOf, priceOf, signedOut, locked, section, rail, go }
 */
export function arrangeHome(page, api) {
  if (!page || page.dataset.r164) return;
  page.dataset.r164 = "home";
  const kids = [...page.children];
  const find = (fn) => kids.find(fn) || null;
  const has = (sel) => (el) => el.matches?.(sel) || !!el.querySelector?.(sel);
  const map = {
    hero: find(has(".sa-hero")),
    facts: find((el) => el.classList?.contains("sa-facts")),
    locked: find((el) => el.classList?.contains("sa-locked")),
    offer: find((el) => el.classList?.contains("sa-offer")),
    cats: find((el) => el.tagName === "SECTION" && !!el.querySelector(".sa-cattiles")),
    fresh: find((el) => el.tagName === "SECTION" && !!el.querySelector(":scope > .sa-rail")),
    collection: find((el) => el.dataset?.anchor === "collection"),
    rules: find((el) => el.tagName === "SECTION" && !!el.querySelector(".sa-rules")),
  };
  const extra = find((el) => el.classList?.contains("sa-extra"));
  const foot = find((el) => el.tagName === "FOOTER");
  // Desk #829 (fix D, screenshot 7): Hadi crossed out the trust strip and the big offer banner. The strip is gone from
  // the store app; the banner shows only where the wholesaler switched it on in the store builder (offer_banner) —
  // offers live in the On sale shelf, with red flags and struck-through prices on the tiles.
  if (map.facts) { map.facts.hidden = true; map.facts.classList.add("r829-off"); }
  if (map.offer && page.dataset.offerBanner !== "1") { map.offer.hidden = true; map.offer.classList.add("r829-off"); }

  // On sale (F6): every product with a live offer or a price below its list price.
  if (!api.signedOut && !api.locked) {
    const sale = (api.products || []).filter((p) => api.offerOf(p) || api.priceOf(p)?.was);
    if (sale.length) {
      const s = api.section(t("On sale"), t("Lower prices, while they last"));
      s.dataset.r164 = "sale";
      s.appendChild(api.rail(sale.slice(0, 12)));
      map.sale = s;
    }
    // Slots filled when the shop's history answers (F8 Buy it again, F6 Best sellers).
    map.again = document.createElement("div"); map.again.className = "r164-slot"; map.again.dataset.r164 = "again";
    map.best = document.createElement("div"); map.best.className = "r164-slot"; map.best.dataset.r164 = "best";
  }

  const ordered = HOME_ORDER.map((k) => map[k]).filter(Boolean);
  const rest = kids.filter((el) => !ordered.includes(el) && el !== foot);
  [...ordered, ...rest, foot].filter(Boolean).forEach((el) => page.appendChild(el));
  if (extra) extra.classList.add("r164-extra");   // the classic rails: shown only if ours stay empty

  if (api.signedOut || api.locked) return;
  const inStore = new Map((api.products || []).map((p) => [p.id, p]));

  listBuyItAgain({ limit: 20 }).then((items) => {
    const mine = [];
    for (const it of items || []) { const p = inStore.get(it.productId); if (p && it.wid === api.wid && !mine.includes(p)) mine.push(p); }
    if (!mine.length || !map.again.isConnected) return;
    const s = api.section(t("Buy it again"), t("What you ordered before, at today's price"));
    s.dataset.r164 = "again";
    s.classList.add("r164-again");
    s.appendChild(api.rail(mine.slice(0, 12)));
    map.again.replaceWith(s);
    extra?.querySelector('[data-rail="reorder"]')?.setAttribute("hidden", "");
  }).catch(() => {});

  loadPopular(api.wid, inStore).then((list) => {
    if (!map.best.isConnected) return;
    flagTiles(page);
    if (list.length < 2) { r829BestFallback(page, api, inStore, list, map, extra); return; }   // Desk #829: the ticks fill it
    if (list.length < 2) return;
    const s = api.section(t("Best sellers"), t("What shops order most"));
    s.dataset.r164 = "best";
    s.appendChild(api.rail(list.slice(0, 12)));
    map.best.replaceWith(s);
    flagTiles(page);
    extra?.querySelector('[data-rail="popular"]')?.setAttribute("hidden", "");
  }).catch(() => {});
  flagTiles(page);
}

/**
 * Desk #829 (fix D): Best sellers must show. When the order history names fewer than two products, the shelf is
 * filled with the products the wholesaler ticked as "Best seller" (migration 154), after any the history did name.
 */
export async function r829BestFallback(page, api, inStore, fromOrders, map, extra) {
  const ids = await listBestSellerTicks().catch(() => []);
  const list = [...(fromOrders || [])];
  for (const id of ids) { const p = inStore.get(id); if (p && !list.includes(p)) list.push(p); }
  ids.forEach((id) => popularCache.ids.add(id));   // the amber "Best seller" flag on every ticked tile
  if (!list.length || !map?.best?.isConnected) { flagTiles(page); return list; }
  const s = api.section(t("Best sellers"), t("What shops order most"));
  s.dataset.r164 = "best";
  s.classList.add("r829-best");
  s.appendChild(api.rail(list.slice(0, 12)));
  map.best.replaceWith(s);
  flagTiles(page);
  extra?.querySelector('[data-rail="popular"]')?.setAttribute("hidden", "");
  return list;
}

async function loadPopular(wid, inStore) {
  if (popularCache.key === wid) return popularCache.list;
  const rows = await listPopularNow({ limit: 24 }).catch(() => []);
  const list = [];
  for (const r of rows || []) { const p = inStore.get(r.productId); if (p && r.wid === wid && !list.includes(p)) list.push(p); }
  popularCache = { key: wid, ids: new Set(list.map((p) => p.id)), list };
  return list;
}

/** F7: a "Best seller" flag on every tile of a best seller that has no offer flag. */
export function flagTiles(root) {
  if (!root) return;
  root.querySelectorAll(".sa-tile").forEach((b) => {
    const ph = b.querySelector(".sa-ph");
    if (!ph) return;
    ph.querySelector(".sa-flag:not(.is-offer):not(.r164-best)")?.classList.add("r164-new");
    if (!popularCache.ids.has(b.dataset.productId) || ph.querySelector(".r164-best")) return;
    const f = document.createElement("span");
    f.className = "sa-flag r164-best";
    f.textContent = t("Best seller");
    const offer = ph.querySelector(".sa-flag.is-offer");
    if (offer) f.classList.add("is-second");
    ph.appendChild(f);
  });
  tidyTiles(root);   // Desk #831: the "how it's sold" chip off the photo, under the code
}

// ------------------------------------------------------------------ PRODUCT PAGE (F1, F2, F10) --
/**
 * @param {HTMLElement} card  the order card inside the product page
 * @param {object} p          the product
 * @param {object} o          { code, facts }
 */
export function arrangeProductPage(card, p, { code = "", facts = null } = {}) {
  if (!card || card.dataset.r164) return;
  card.dataset.r164 = "pdp";
  card.classList.add("r164-pdp");
  const photo = card.querySelector(".pc-photo");
  const h4 = card.querySelector("h4");
  const header = h4?.parentElement || null;
  if (header) header.classList.add("r164-head");

  // 1. the price, big, right under the photo
  const bar = document.createElement("div");
  bar.className = "r164-price";
  bar.setAttribute("data-testid", "r164-price");
  // 2. the model number — once (the separate code line above the name is hidden by css/r164.css)
  const model = document.createElement("div");
  model.className = "r164-model";
  model.setAttribute("data-testid", "r164-model");
  model.innerHTML = code ? `<span>${esc(t("Model"))}</span> <b>${esc(code)}</b>` : "";
  if (!code) model.hidden = true;

  function paintPrice() {
    if (!header) return;
    const strong = header.querySelector("strong");
    const was = header.querySelector("s.pc-was");
    const shown = strong ? strong.textContent.trim() : "";
    const drop = was ? dropOf(moneyNumber(shown), moneyNumber(was.textContent)) : null;
    bar.innerHTML = `<b class="r164-now">${esc(shown)}</b><small>${esc(t("per piece"))}</small>${drop
      ? `<s>${esc(was.textContent.trim())}</s><span class="r164-drop" data-testid="r164-drop">−${drop}%</span>` : ""}${
      p.isNew ? `<span class="r164-newchip">${esc(t("New"))}</span>` : ""}`;
  }
  paintPrice();
  if (header && window.MutationObserver) new MutationObserver(paintPrice).observe(header, { childList: true, subtree: true });

  const after = photo || card.firstChild;
  if (after) { after.after(bar); bar.after(model); } else card.prepend(bar, model);
  if (header) model.after(header);
  // 3. how it's sold, 4. fabric — then the colours (the card's own order below)
  const how = card.querySelector(".sa-howsold");
  const fabric = card.querySelector(".pc-fabric");
  let tail = header || model;
  if (how) { tail.after(how); tail = how; }
  if (fabric) { tail.after(fabric); }

  // F10: the 360° button only for a store that bought it, on an item that has a model.
  const holo = [...card.querySelectorAll("button")].find((b) => (b.textContent || "").trim() === "360°");
  if (holo && !allow360(p, facts)) { holo.hidden = true; holo.classList.add("r164-no360"); }
}

// ------------------------------------------------------------------ PACKS AUTO-CART (F3) --
/**
 * Every + puts one pack in the cart, every − takes one out; the number shown is what is in the cart.
 * The first pack of a row goes in through the row's own "Add pack" button (product-card.js), so its price and
 * stock hold are made exactly as before; after that the line's pack count is changed with cart.updatePackQty.
 */
export function autoCartPacks(card, packs, { wid, series = false } = {}) {
  const section = card?.querySelector(".sa-units");
  if (!section || !wid || SENT.has(section)) return false;
  SENT.add(section);
  section.classList.add("r164-auto");
  const rows = [...section.querySelectorAll(".pc-pack-row")];
  if (rows.length !== (packs || []).length) return false;
  const sum = section.querySelector(".sa-units-sum");
  const go = section.querySelector(".sa-units-go");
  if (go) { go.hidden = true; go.classList.add("r164-gone"); }
  const note = document.createElement("span");
  note.className = "r164-saved";
  note.setAttribute("aria-live", "polite");
  section.querySelector(".sa-units-bar")?.appendChild(note);

  const busy = new Set();
  const lines = () => cart.get(wid);
  const want = new Map();   // Desk #829: what the buyer has tapped to, row by row, while the cart catches up
  trackPending(() => {   // Desk #829: the badge counts the taps still on their way to the cart
    if (!section.isConnected) return 0;
    let n = 0;
    want.forEach((w, i) => { n += (w - packsInCart(lines(), packs[i].id)) * (packs[i].components || []).reduce((s, c) => s + (Number(c.qtyPerPack) || 0), 0); });
    return n;
  });

  function paint() {
    let packsN = 0, pieces = 0;
    rows.forEach((row, i) => {
      const n = packsInCart(lines(), packs[i].id);
      const input = row.querySelector("input");
      if (input && document.activeElement !== input) input.value = String(n);
      if (input && want.has(i)) input.value = String(want.get(i));   // Desk #829: the number follows every tap
      row.classList.toggle("is-picked", n > 0);
      packsN += n;
      pieces += n * (packs[i].components || []).reduce((s, c) => s + (Number(c.qtyPerPack) || 0), 0);
    });
    if (sum) sum.textContent = packsN
      ? t(series ? "In your cart: {packs} series · {pieces} pieces" : "In your cart: {packs} packs · {pieces} pieces", { packs: packsN, pieces })
      : t("Tap + to put it in your cart");
  }

  async function setPacks(i, target) {
    const pack = packs[i];
    const row = rows[i];
    if (busy.has(i)) return;
    busy.add(i);
    row.classList.add("is-busy");
    try {
      const mine = lines().filter((l) => l.isPack && l.packId === pack.id);
      const now = mine.reduce((n, l) => n + (Number(l.packQty) || 0), 0);
      target = Math.max(0, target);
      if (target === now) return;
      if (!mine.length) {
        // first pack of this row: through the row's own button
        const input = row.querySelector("input");
        const add = [...row.querySelectorAll("button.btn-primary")].pop();
        if (!input || !add) return;
        input.value = String(target);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        add.click();
        for (let k = 0; k < 200 && !add.disabled; k++) await wait(25);
        for (let k = 0; k < 400 && add.disabled; k++) await wait(25);
      } else {
        // fold every line of this pack into the first, at the new count
        const [keep, ...others] = mine;
        for (const l of others) await cart.removePack(wid, l.packLineId);
        if (target <= 0) await cart.removePack(wid, keep.packLineId);
        else {
          const r = await cart.updatePackQty(wid, keep.packLineId, target);
          if (!r.ok) {
            // updatePackQty drops the line when stock runs short — put back what the buyer had
            await cart.addPack(wid, { id: keep.packId, name: keep.packName, color: keep.packColor, price: keep.price, unitCount: keep.unitCount,
              components: (keep.components || []).map((c) => ({ ...c })) }, now, keep.locationId, undefined, { productId: keep.productId });
            toast(t("Only {n} available", { n: now }), { type: "danger" });
          }
        }
      }
      flash(note, t("Saved in your cart"));
    } catch {
      toast(t("Could not save that just now"), { type: "danger" });
    } finally {
      busy.delete(i);
      row.classList.remove("is-busy");
      paint();
      changed();
      r829Settle(i, target);   // Desk #829: a refusal flies back; taps made meanwhile are saved next
    }
  }

  // Desk #829 (fix A). Each tap counts and flies on its own: + sends the colour's picture to the cart icon, − brings
  // one back. The cart is changed by setPacks (the same calls as before); taps made while it saves are saved next.
  function r829Tap(i, delta) {
    const base = want.has(i) ? want.get(i) : packsInCart(lines(), packs[i].id);
    const next = Math.max(0, base + delta);
    if (next === base) return true;   // − at zero: nothing to take out, nothing flies
    want.set(i, next);
    if (next > base) flyIn(rows[i]); else flyOut(rows[i]);
    paint();
    if (!busy.has(i)) setPacks(i, next);
    return true;
  }
  function r829Settle(i, asked) {
    if (!want.has(i)) return;
    const have = packsInCart(lines(), packs[i].id);
    if (have !== Math.max(0, asked)) {   // the server did not take it: show what is really in the cart
      want.delete(i);
      if (have < asked) flyOut(rows[i]); else flyIn(rows[i]);
      paint();
      return;
    }
    if (want.get(i) !== have) { setTimeout(() => setPacks(i, want.get(i)), 0); return; }
    want.delete(i);
    paint();
  }

  rows.forEach((row, i) => {
    const [minus, plus] = row.querySelectorAll(".pc-step-pack");
    const input = row.querySelector("input");
    const grab = (delta) => (e) => {
      e.preventDefault(); e.stopImmediatePropagation();
      if (r829Tap(i, delta)) return;   // Desk #829
      setPacks(i, packsInCart(lines(), packs[i].id) + delta);
    };
    minus?.addEventListener("click", grab(-1), true);
    plus?.addEventListener("click", grab(1), true);
    input?.addEventListener("change", (e) => {
      e.stopImmediatePropagation();
      { const typed = Math.max(0, parseInt(input.value, 10) || 0), had = packsInCart(lines(), packs[i].id); if (typed > had) flyIn(rows[i]); else if (typed < had) flyOut(rows[i]); }   // Desk #829
      setPacks(i, Math.max(0, parseInt(input.value, 10) || 0));
    }, true);
  });
  document.addEventListener("v2:cart-changed", () => { if (section.isConnected) paint(); });
  paint();
  return true;
}

// ------------------------------------------------------------------ SIZE SHEET AS AN ACCORDION (F4) --
/**
 * Replaces the look of the size × colour sheet with one row per colour that opens with an arrow; each size has
 * − qty +, and every press is saved to the cart straight away (cart.setLineQty, the call the old pad made).
 * The old sheet stays in the page, hidden, so the card's own code keeps running untouched.
 */
export function accordionSheet(card, p, { wid, locationId, pricing = {}, currency = "$" } = {}) {
  const sheet = card?.querySelector(".os-sheet");
  if (!sheet || !wid || !locationId || card.querySelector(".r164-acc")) return false;
  const prod = orderColours(p);
  const colours = (prod.colors || []).map((c) => c.name).filter(Boolean);
  if (!colours.length) return false;
  const step = Number(p.baseUnit) > 1 ? Math.floor(Number(p.baseUnit)) : 1;
  const sizes = sortSizes([...new Set((p.variants || []).map((v) => v.size).filter(Boolean))]);
  const vAt = (c, s) => (p.variants || []).find((v) => v.color === c && (v.size || null) === (s || null));
  const open = new Set();
  const busy = new Set();
  const want = new Map();   // Desk #829: pieces tapped to, size by size, while the cart catches up
  trackPending(() => {   // Desk #829: the badge counts the taps still on their way to the cart
    if (!acc.isConnected) return 0;
    let n = 0;
    want.forEach((w, id) => { n += w - variantQty(lines(), id); });
    return n;
  });

  const acc = document.createElement("div");
  acc.className = "r164-acc";
  acc.setAttribute("data-testid", "r164-acc");
  acc.classList.add("r829-flat");   // Desk #829 (fix C): on the product page every colour is open, no arrows
  const foot = document.createElement("div");
  foot.className = "r164-acc-foot";
  const note = document.createElement("span");
  note.className = "r164-saved";
  note.setAttribute("aria-live", "polite");
  sheet.before(acc);
  acc.after(foot);
  sheet.classList.add("r164-hidden");
  card.querySelectorAll(".os-total, .os-pad, .os-hint, .pc-sheet-hint").forEach((el) => el.classList.add("r164-hidden"));
  card.classList.add("r164-has-acc");

  const lines = () => cart.get(wid);
  const colourQty = (c) => (sizes.length ? sizes : [null]).reduce((n, s) => { const v = vAt(c, s); return n + (v ? variantQty(lines(), v.id) : 0); }, 0);

  function minChip(n) {
    const min = Number(p.moqPerColour) || 0;
    if (!min) return "";
    if (n <= 0) return `<span class="r164-min">${esc(t("Min {n} per colour", { n: min }))}</span>`;
    if (n < min) return `<span class="r164-min is-short">${esc(t("{n} more to reach the minimum", { n: min - n }))}</span>`;
    return `<span class="r164-min is-met">✓ ${esc(t("Minimum reached"))}</span>`;
  }

  function paint() {
    colours.forEach((c) => open.add(c));   // Desk #829 (fix C): every colour always open on the product page
    acc.innerHTML = colours.map((c) => {
      const n = colourQty(c);
      const pic = colourPicture(prod, c);
      const isOpen = open.has(c);
      const rows = (sizes.length ? sizes : [null]).map((s) => {
        const v = vAt(c, s);
        if (!v) return "";
        const q = variantQty(lines(), v.id);
        const avail = Number(v.available) || 0;
        return `<div class="r164-size${q ? " has-qty" : ""}" data-v="${esc(v.id)}">
          <span class="r164-sz">${esc(s || "—")}</span>
          <span class="r164-av">${avail > 0 ? esc(t("{n} left", { n: avail })) : esc(t("Sold out"))}</span>
          <span class="r164-step">
            <button type="button" class="r164-b" data-d="-1" aria-label="−" ${q <= 0 ? "disabled" : ""}>−</button>
            <b class="r164-q">${q}</b>
            <button type="button" class="r164-b" data-d="1" aria-label="+" ${q + step > avail ? "disabled" : ""}>+</button>
          </span></div>`;
      }).join("");
      return `<div class="r164-col${isOpen ? " is-open" : ""}${n ? " has-qty" : ""}" data-c="${esc(c)}">
        <button type="button" class="r164-colhead" aria-expanded="${isOpen}" aria-label="${esc(t("Open {colour}", { colour: c }))}">
          ${pic.url ? `<img class="r164-cut is-${esc(pic.kind)}" src="${esc(pic.url)}" alt="" loading="lazy">` : `<i class="r164-dot"></i>`}
          <span class="r164-cn"><b>${esc(c)}</b>${minChip(n)}</span>
          <span class="r164-cq">${n ? esc(t("{n} pcs", { n })) : ""}</span>
          <span class="r164-chev" aria-hidden="true">›</span>
        </button>
        <div class="r164-sizes"${isOpen ? "" : " hidden"}>${rows}</div></div>`;
    }).join("");
    acc.querySelectorAll(".r164-dot").forEach((d, k) => { const hex = (prod.colors || []).find((x) => x.name === colours[k])?.hex; if (hex) d.style.background = hex; });
    acc.querySelectorAll("img.r164-cut").forEach((im) => im.addEventListener("error", () => im.remove(), { once: true }));
    const total = colours.reduce((n, c) => n + colourQty(c), 0);
    let value = 0;
    for (const l of lines()) if (!l.isPack && l.productId === p.id) value += (Number(l.price) || 0) * (Number(l.qty) || 0);
    foot.innerHTML = `<span>${esc(t("Total"))} <b>${total}</b> ${esc(t("pieces"))}${total ? ` · <b>${esc(money(Math.round(value * 100) / 100, currency))}</b>` : ""}</span>`;
    foot.appendChild(note);
    r829Show();   // Desk #829
  }

  async function setQty(v, qty) {
    if (busy.has(v.id)) return;
    busy.add(v.id);
    const other = productPieces(lines(), p.id) - variantQty(lines(), v.id);
    const { price } = effectivePrice({
      basePrice: v.price, productId: p.id, variantId: v.id, aggregateQty: other + qty,
      tiersByProduct: pricing.tiersByProduct, overridesByVariant: pricing.overridesByVariant,
      discountPct: pricing.discountPct, customerPct: pricing.customerPct, offersByProduct: pricing.offersByProduct,
    });
    try {
      const r = await cart.setLineQty(wid, {
        variantId: v.id, productId: p.id, locationId, productName: p.name,
        color: v.color, colorHex: v.colorHex, size: v.size, price, listPrice: v.price,
      }, qty);
      if (!r.ok) toast(t("Only {n} available", { n: v.available }), { type: "danger" });
      else flash(note, t("Saved in your cart"));
    } catch {
      toast(t("Could not save that just now"), { type: "danger" });
    } finally {
      busy.delete(v.id);
      paint();
      changed();
      r829Settle(v, qty);   // Desk #829: a refusal flies back; taps made meanwhile are saved next
    }
  }

  // Desk #829 (fix A + C). The colour rows are not buttons any more (nothing to open), every + flies the colour's
  // picture into the cart and every − flies it back; the number on screen follows each tap.
  function r829Pic(v) {
    const col = [...acc.querySelectorAll(".r164-col")].find((el) => el.dataset.c === v.color);
    return col?.querySelector(".r164-cut") || col?.querySelector(".r164-colhead") || acc;
  }
  function r829Show() {
    acc.querySelectorAll(".r164-colhead").forEach((h) => { h.tabIndex = -1; h.removeAttribute("aria-label"); h.removeAttribute("aria-expanded"); });
    want.forEach((n, id) => {
      const row = [...acc.querySelectorAll(".r164-size")].find((el) => el.dataset.v === id);
      if (!row) return;
      const q = row.querySelector(".r164-q");
      if (q) q.textContent = String(n);
      const v = (p.variants || []).find((x) => x.id === id);
      const [minus, plus] = row.querySelectorAll(".r164-b");
      if (minus) minus.disabled = n <= 0;
      if (plus && v) plus.disabled = n + step > (Number(v.available) || 0);
      row.classList.toggle("has-qty", n > 0);
    });
  }
  function r829Tap(v, b) {
    const base = want.has(v.id) ? want.get(v.id) : variantQty(lines(), v.id);
    const next = Math.max(0, Math.min(base + Number(b.dataset.d) * step, Number(v.available) || 0));
    if (next === base) return true;
    want.set(v.id, next);
    if (next > base) flyIn(r829Pic(v)); else flyOut(r829Pic(v));
    r829Show();
    if (!busy.has(v.id)) setQty(v, next);
    return true;
  }
  function r829Settle(v, asked) {
    if (!want.has(v.id)) return;
    const have = variantQty(lines(), v.id);
    if (have !== asked) {   // refused (stock, a rule): the screen shows only what is really in the cart
      want.delete(v.id);
      if (have < asked) flyOut(r829Pic(v)); else flyIn(r829Pic(v));
      paint();
      return;
    }
    if (want.get(v.id) !== have) { setTimeout(() => setQty(v, want.get(v.id)), 0); return; }
    want.delete(v.id);
  }

  acc.addEventListener("click", (e) => {
    const head = e.target.closest(".r164-colhead");
    if (head) {
      const c = head.parentElement.dataset.c;
      if (open.has(c)) open.delete(c); else open.add(c);   // several can be open; nothing moves
      paint();
      return;
    }
    const b = e.target.closest(".r164-b");
    if (!b || b.disabled) return;
    const id = b.closest(".r164-size")?.dataset.v;
    const v = (p.variants || []).find((x) => x.id === id);
    if (!v) return;
    const now = variantQty(lines(), v.id);
    const next = Math.max(0, Math.min(now + Number(b.dataset.d) * step, Number(v.available) || 0));
    if (r829Tap(v, b)) return;   // Desk #829
    if (next !== now) setQty(v, next);
  });
  // open the colours that already have pieces, so a returning buyer sees what is in the cart
  colours.forEach((c) => { if (colourQty(c) > 0) open.add(c); });
  document.addEventListener("v2:cart-changed", () => { if (acc.isConnected && !busy.size) paint(); });
  paint();
  return true;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ wording (F5) --
/** "{n} in your cart" — what the tiles say under a product that is in the cart (16:36). */
export function inCartText(n) { return n ? t("{n} in your cart", { n }) : ""; }

export { lang };
