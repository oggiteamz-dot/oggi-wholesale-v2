// OGGI Wholesale v2 — THE STORE AS AN APP.                                   12 Dec 2026, Desk #778 follow-up
//
// Hadi, 22:25: "I want it to be like a full-on app. We had a good design with a hero banner and different ...
// categories that go into the filters. And that was just a filter. I don't like this."
//
// "The good design" is the 10 Dec Square preview (design/previews/square-storefront/): a billboard, category
// TILES that open their own page, a "new this week" rail, the full collection, "how ordering works", and a phone
// tab bar. What shipped on 12 Dec was the old buyer catalogue with a hero on top and categories as filter pills:
// one 27,000px column of order cards under the OGGI console header.
//
// This module is that design, made real, for every store and every storefront:
//   Home · Category pages · Product page · Search · Categories · Me — with its own top bar and tab bar, the phone's
//   back button moving between them, and the OGGI console furniture hidden while the store is open.
//
// WHAT IT DOES NOT DO: price, reserve stock, or build an order line. The product page wraps the SAME order card the
// old catalogue used (renderProductCard, handed in by buyer.js as ctx.makeCard), so there is still exactly one copy
// of pricing, packs, stock holds and minimums. Tiles price through the same effectivePrice() the card, the cart and
// the server use. The old long list is one tap away ("Classic list" in Me) — nothing was removed to make room.
import { pic as sized } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { t, applyDir, lang, setLang, translateDom } from "../lib/i18n.js";
import { esc, money } from "../lib/utils.js";
import { cart } from "../data/cart.js";
import { effectivePrice, formatOfferDay } from "../data/pricing.js";
import { priceCart } from "../data/line-pricing.js";
import { piecesInCart } from "../components/order-bar.js";
import { categoriesOf, inCategory, storefrontSiblings, storefrontFacts } from "../data/storefronts.js";
import { defaultCatalogFilters, distinctColorsAndSizes, filterAndSortCatalog } from "../data/catalog-filter.js";
import { describeRule, rulesInUse } from "../lib/store-rules.js";
import { orderColours, orderPacks } from "../lib/colour-order.js";   // 13 Dec 2026, Desk #778
import { colourPicture, hasCutouts } from "../lib/colour-order.js";   // 13 Dec 2026, 00:40: colours as cut-outs
import { mountPackingUnits } from "../components/sa-packing-units.js";   // 13 Dec 2026, 00:40: the "Packing unit" list
import { devAuth } from "../lib/dev-auth.js";
import "../lib/store-app-ar.js";
import { layoutHeroSlides, arrangeCategories, arrangeTiles, sectionOff, normaliseLayout } from "../lib/store-layout.js";   // 13 Dec 2026, Desk #823: the wholesaler's layout
import { colourPictures, swipePhotos, visitorPage, bannerPictures, playBanner } from "../lib/store-visitor.js";   // Desk #942
import { rawStorefrontLayout } from "../data/r829-best.js";   // Desk #829
import { refreshBadges } from "../lib/animations/r829-fly.js";   // Desk #829: the badge follows the taps
import { watchArPatterns } from "../lib/r829-ar.js";   // Desk #829: Arabic for the lines that carry a number
import { categoriesOf as baseCategoriesOf } from "../data/storefronts.js";   // 13 Dec 2026, Desk #823: the layout wraps it in mount
import { ensureR164Styles, arrangeHome, flagTiles, arrangeProductPage, autoCartPacks, accordionSheet, inCartText } from "../lib/r164-store.js";   // 13 Dec 2026, Desk #826 (Recording 164)
import { heroOf } from "../data/r164-hero.js";   // Desk #826: the main photo
import { mountRepItemDiscount } from "../components/r164-tiers.js";   // Desk #826: the salesperson's discount on one item
import { setClientOverride } from "../data/client-pricing.js";   // Desk #826
import { mountBackChip } from "../components/r164-switch.js";   // Desk #828: back to the back end

const CLASSIC_KEY = "v2:store-classic";

/** Should the buyer's store open as the app? Always, since 18 Dec 2026 (Desk #937): "Square Wholesale is the main thing,
 *  no old pages". The "Classic list" button that could turn it off for a tab is gone from the Me menu. */
export function storeAppWanted() {
  return true;
}

/** Back to the app from the classic list (the link at the top of the classic list). */
export function leaveClassicList() {
  try { sessionStorage.removeItem(CLASSIC_KEY); } catch { /* private mode */ }
}

function ensureStyles() {
  if (document.getElementById("store-app-css")) return;
  const l = document.createElement("link");
  l.id = "store-app-css";
  l.rel = "stylesheet";
  l.href = "css/store-app.css";
  document.head.appendChild(l);
  const v = document.createElement("link");   // Desk #942: pictures you swipe, and the page without prices
  v.id = "store-visitor-css"; v.rel = "stylesheet"; v.href = "css/store-visitor.css";
  document.head.appendChild(v);
}

// ------------------------------------------------------------------ helpers --

/** The product's code as the trade reads it, from its first SKU ("SQ33922-BLACK-S" → "SQ33922"). */
export function productCode(p) {
  const sku = (p?.variants || []).map((v) => v.sku).find(Boolean);
  if (!sku) return "";
  return String(sku).split(/[-_ ]/)[0].toUpperCase();
}

/** Every photo of a product, colour by colour, de-duplicated. */
export function photosOf(p) {
  const out = [];
  const add = (u) => { if (u && !out.includes(u)) out.push(u); };
  if (p?.imagesByColor && typeof p.imagesByColor.forEach === "function") p.imagesByColor.forEach((urls) => (urls || []).forEach(add));
  add(p?.primaryImage);
  add(p?.imageUrl);
  (p?.gallery || []).forEach((g) => { if (!(p.hideCloseups && g.kind === "closeup")) add(g.url); });   // 173: the item's own pictures
  return out;
}

/** The first photo, or null. */
export function coverOf(p) {
  const hero = heroOf(p); if (hero) return hero;   // Recording 164 (Desk #826): the main photo the wholesaler picked comes first
  return photosOf(p)[0] || null;
}

/** The hero slides: the storefront's own picture or video first, then up to four products — pinned ones first,
 *  then one per category, each with a photo — so the billboard shows the range, not four tees. */
export function heroSlides(products, facts) {
  const slides = [];
  if (facts?.heroUrl) slides.push({ kind: "media", url: facts.heroUrl, mediaType: facts.heroMediaType || "image" });
  const withPhoto = (products || []).filter((p) => coverOf(p));
  const picked = [];
  withPhoto.filter((p) => p.highlighted).forEach((p) => { if (picked.length < 4 && !picked.includes(p)) picked.push(p); });
  const seenCats = new Set(picked.map((p) => String(p.category || "").toLowerCase()));
  for (const p of withPhoto) {
    if (picked.length >= 4) break;
    const k = String(p.category || "").toLowerCase();
    if (seenCats.has(k) || picked.includes(p)) continue;
    seenCats.add(k);
    picked.push(p);
  }
  for (const p of withPhoto) { if (picked.length >= 4) break; if (!picked.includes(p)) picked.push(p); }
  picked.forEach((p) => slides.push({ kind: "product", product: p, url: coverOf(p) }));
  return slides;
}

/** Category tiles: each category with its count and a photo, never the same product twice when it can be helped. */
export function categoryTiles(products) {
  const used = new Set();
  return categoriesOf(products).map((c) => {
    const inCat = inCategory(products, c.key).filter((p) => coverOf(p));
    const pick = inCat.find((p) => !used.has(p.id)) || inCat[0] || null;
    if (pick) used.add(pick.id);
    return { ...c, image: pick ? coverOf(pick) : null };
  });
}

// 13 Dec 2026, Desk #823: the automatic pickers, kept under their own names — mount wraps them with the layout.
const baseHeroSlides = heroSlides;
const baseCategoryTiles = categoryTiles;

/** Pieces of one product already in the order. */
function piecesInOrder(wid, p) {
  return cart.get(wid).reduce((n, l) => {
    if (l.isPack) return n + (l.productId === p.id ? (l.components || []).reduce((s, c) => s + c.qtyPerPack * l.packQty, 0) : 0);
    return n + (l.productId === p.id ? (l.qty || 0) : 0);
  }, 0);
}

const icon = {
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
  home: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  grid: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>',
  search: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  bag: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M6 7h12l-1 13H7L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0"/></svg>',
  me: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  filter: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
  arrow: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  close: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  lock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
};

// ============================================================ store chrome --
// The cart, My orders, Saved and My account are the buyer's existing screens (buyer.js). Opened FROM the store,
// they keep the store's own top bar and tab bar, so the buyer never drops out of the app into the OGGI console.
const CHROME_PATHS = /^#\/buyer\/(cart|orders|favourites|account)(\/|$)/;
const PENDING_KEY = "v2:store-open";

function removeChrome() {
  document.body.classList.remove("sa-chrome");
  document.getElementById("sa-chrome")?.remove();
}

function showChrome({ storeName, storeHash, wid }) {
  ensureStyles();
  removeChrome();
  document.body.classList.add("sa-chrome");
  const el = document.createElement("div");
  el.id = "sa-chrome";
  el.className = "sa sa-chrome-root";
  applyDir(el);
  const toStore = (view) => {
    try { if (view) sessionStorage.setItem(PENDING_KEY, view); } catch { /* private mode */ }
    window.location.hash = storeHash;
  };
  const here = (location.hash || "").replace(/^#/, "");
  const tab = (key, ico, label, on) => `<button type="button" class="sa-tab${on ? " is-on" : ""}" data-tab="${key}">${ico}<span>${esc(label)}</span>${key === "bag" ? '<span class="sa-badge" hidden></span>' : ""}</button>`;
  el.innerHTML = `<header class="sa-top"><button type="button" class="sa-icon sa-back" aria-label="${esc(t("Back"))}">${icon.back}</button>
      <button type="button" class="sa-brand"><bdi>${esc(storeName)}</bdi></button>
      <span class="sa-top-actions"><button type="button" class="sa-icon" data-tab="search" aria-label="${esc(t("Search"))}">${icon.search}</button><span class="sa-icon-gap"></span></span></header>
    <nav class="sa-tabs" aria-label="${esc(t("Store"))}">${tab("home", icon.home, t("Home"), false)}${tab("cats", icon.grid, t("Categories"), false)}${tab("search", icon.search, t("Search"), false)}${tab("bag", icon.bag, t("Order"), /^\/buyer\/cart/.test(here))}${tab("me", icon.me, t("Me"), /^\/buyer\/(orders|favourites|account)/.test(here))}</nav>`;
  el.querySelector(".sa-back").addEventListener("click", () => { if (history.length > 1) history.back(); else toStore(); });
  el.querySelector(".sa-brand").addEventListener("click", () => toStore());
  el.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.tab;
    if (k === "home") return toStore();
    if (k === "cats") return toStore("cats");
    if (k === "search") return toStore("search");
    if (k === "bag") { window.location.hash = "#/buyer/cart"; return; }
    if (k === "me") { window.location.hash = "#/buyer/orders"; }
  }));
  const paint = () => {
    const n = piecesInCart(cart.get(wid));
    const b = el.querySelector(".sa-badge");
    if (b) { b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n); }
  };
  paint();
  document.body.appendChild(el);
  const onCart = () => paint();
  document.addEventListener("v2:cart-changed", onCart);
  const onHash = () => {
    const h = location.hash || "";
    if (CHROME_PATHS.test(h)) { showChrome({ storeName, storeHash, wid }); return; }
    document.removeEventListener("v2:cart-changed", onCart);
    window.removeEventListener("hashchange", onHash);
    removeChrome();
  };
  window.addEventListener("hashchange", onHash, { once: true });
}

// ===================================================================== mount --

/**
 * @param {HTMLElement} outlet
 * @param {object} ctx
 *   wid, storeName, currency, storefront (storefrontFacts or null), products, packsByProduct (Map),
 *   pricing { tiersByProduct, overridesByVariant, discountPct, customerPct, offersByProduct },
 *   makeCard(product) → the old order card (signed-in only),
 *   signedOut (bool) + signUpHref + signIn() for a visitor, locked (bool: visitor may not see goods),
 *   accessMode, extraHome(slot) — optional async shelves (Buy it again, Popular) from buyer.js.
 */
export async function mountStoreApp(outlet, ctx) {
  ensureStyles();
  ensureR164Styles();   // Desk #826
  removeChrome();
  outlet.innerHTML = "";
  document.body.classList.add("sa-on");

  let facts = ctx.storefront || null;
  if (!facts && ctx.wid) facts = await storefrontFacts(ctx.wid).catch(() => null);
  if (facts && facts.wid !== ctx.wid) facts = null;
  // 13 Dec 2026, Desk #823 — the storefront's layout (banner, category names/covers/order, shelves). Empty = as before.
  // Desk #944: one read for both (it was asked twice, one after the other).
  if (facts) {
    const row = await (ctx.layoutRow || rawStorefrontLayout(facts.slug));
    if (!facts.layout) facts.layout = normaliseLayout(row);
    facts.offerBanner = row?.sections?.offer_banner === true;   // Desk #829: big offer banner only when switched on
  }
  const heroSlides = (list, f) => layoutHeroSlides(list, f, baseHeroSlides, coverOf);
  const categoryTiles = (list) => arrangeTiles(baseCategoryTiles(list), facts?.layout);
  const categoriesOf = (list) => arrangeCategories(baseCategoriesOf(list), facts?.layout);
  const slugKey = facts?.slug || ctx.wid || "store";
  const storeName = facts?.name || ctx.storeName || "";
  const currency = ctx.currency || facts?.currency || "$";
  const products = ctx.products || [];
  const packsByProduct = ctx.packsByProduct || new Map();
  // 13 Dec 2026 (Desk #778): every product's packs in the wholesaler's colour order (one-size packs S → XXL).
  for (const [pid, list] of packsByProduct) { const prod = products.find((x) => x.id === pid); if (prod && Array.isArray(list)) packsByProduct.set(pid, orderPacks(prod, list)); }
  const pricing = ctx.pricing || {};
  const signedOut = !!ctx.signedOut;

  const root = document.createElement("div");
  root.className = "sa";
  root.setAttribute("data-testid", "store-app");
  applyDir(root);
  outlet.appendChild(root);

  // ------------------------------------------------------------ frame --
  mountBackChip(root);   // Desk #828: a wholesaler looking at his own store gets a way back
  const top = document.createElement("header");
  top.className = "sa-top";
  const main = document.createElement("main");
  main.className = "sa-main";
  const tabs = document.createElement("nav");
  tabs.className = "sa-tabs";
  tabs.setAttribute("aria-label", t("Store"));
  const pill = document.createElement("button");
  pill.type = "button";
  pill.className = "sa-orderpill";
  pill.setAttribute("data-testid", "sa-orderpill");
  root.append(top, main, pill, tabs);

  // ------------------------------------------------------------ state --
  const initial = history.state && history.state.sa === slugKey ? history.state : null;
  let state = initial || { sa: slugKey, view: "home" };
  if (!initial) history.replaceState({ ...state }, "", location.href);
  // Opened from the store chrome on the cart / orders screens: Categories or Search go straight there.
  let pending = null;
  try { pending = sessionStorage.getItem(PENDING_KEY); sessionStorage.removeItem(PENDING_KEY); } catch { /* private mode */ }
  if (pending === "cats" || pending === "search") {
    state = { sa: slugKey, view: pending, q: "" };
    history.replaceState({ ...state }, "", location.href);
  }
  // Desk #944: opened from a photo in the cart: straight to that item.
  if (pending?.startsWith("pdp:") && products.some((p) => p.id === pending.slice(4))) {
    state = { sa: slugKey, view: "pdp", id: pending.slice(4) };
    history.replaceState({ ...state }, "", location.href);
  }
  const filtersByView = new Map();

  function go(view, params = {}) {
    // remember where we were on the page we are leaving
    try { history.replaceState({ ...state, y: window.scrollY }, "", location.href); } catch { /* ignore */ }
    state = { sa: slugKey, view, ...params };
    history.pushState({ ...state }, "", location.href);
    render(true);
  }
  function back() {
    if (state.view === "home") return;
    history.back();
  }
  const onPop = (e) => {
    if (!root.isConnected) return;
    if (e.state && e.state.sa === slugKey) { state = e.state; render(false); }
  };
  window.addEventListener("popstate", onPop);

  const onCart = () => { paintBag(); paintPill(); main.querySelectorAll("[data-inorder]").forEach(paintInOrder); };
  document.addEventListener("v2:cart-changed", onCart);

  let heroTimer = null;
  const teardown = () => {
    window.removeEventListener("popstate", onPop);
    document.removeEventListener("v2:cart-changed", onCart);
    window.removeEventListener("hashchange", onHash);
    clearInterval(heroTimer);
    document.body.classList.remove("sa-on");
  };
  const storeHash = facts?.slug ? `#/shop/${encodeURIComponent(facts.slug)}` : "#/buyer";
  const onHash = () => {
    const h = location.hash || "";
    if (!root.isConnected || !(/^#\/(buyer\/?$|shop\/)/.test(h))) {
      teardown();
      if (!signedOut && CHROME_PATHS.test(h)) showChrome({ storeName, storeHash, wid: ctx.wid });
    }
  };
  window.addEventListener("hashchange", onHash);

  // ------------------------------------------------------------ top bar --
  function paintTop() {
    const showBack = state.view !== "home";
    top.innerHTML = `
      ${showBack ? `<button type="button" class="sa-icon sa-back" aria-label="${esc(t("Back"))}" data-testid="sa-back">${icon.back}</button>` : `<span class="sa-icon-gap"></span>`}
      <button type="button" class="sa-brand" data-testid="sa-brand"><bdi>${esc(storeName)}</bdi></button>
      <span class="sa-top-actions">
        <button type="button" class="sa-icon" data-act="search" aria-label="${esc(t("Search"))}">${icon.search}</button>
        <button type="button" class="sa-icon sa-bag" data-act="bag" aria-label="${esc(t("My order"))}">${icon.bag}<span class="sa-badge" hidden></span></button>
      </span>`;
    top.querySelector(".sa-back")?.addEventListener("click", back);
    top.querySelector(".sa-brand").addEventListener("click", () => { if (state.view !== "home") go("home"); else window.scrollTo({ top: 0, behavior: "smooth" }); });
    top.querySelector('[data-act="search"]').addEventListener("click", () => go("search", { q: "" }));
    top.querySelector('[data-act="bag"]').addEventListener("click", openBag);
    paintBag();
  }
  function paintBag() {
    const b = top.querySelector(".sa-badge");
    const tb = tabs.querySelector(".sa-badge");
    const n = signedOut ? 0 : piecesInCart(cart.get(ctx.wid));
    [b, tb].forEach((x) => { if (!x) return; x.hidden = !n; x.textContent = n > 99 ? "99+" : String(n); });
    [b, tb].forEach((x) => { if (x) x.dataset.r829Truth = String(n); }); refreshBadges();   // Desk #829: + taps still on their way
  }
  function openBag() {
    if (signedOut) { window.location.hash = ctx.signUpHref || "#/"; return; }
    window.location.hash = "#/buyer/cart";
  }

  // ------------------------------------------------------------ tab bar --
  function paintTabs() {
    const cur = state.view === "cat" || state.view === "cats" ? "cats" : state.view === "search" ? "search" : state.view === "home" ? "home" : "";
    const tab = (key, ico, label, extra = "") => `<button type="button" class="sa-tab${cur === key ? " is-on" : ""}" data-tab="${key}" ${cur === key ? 'aria-current="page"' : ""}>${ico}<span>${esc(label)}</span>${extra}</button>`;
    tabs.innerHTML =
      tab("home", icon.home, t("Home")) +
      tab("cats", icon.grid, t("Categories")) +
      tab("search", icon.search, t("Search")) +
      tab("bag", icon.bag, signedOut ? t("Sign up") : t("Order"), '<span class="sa-badge" hidden></span>') +
      tab("me", icon.me, signedOut ? t("Sign in") : t("Me"));
    tabs.querySelectorAll(".sa-tab").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.tab;
      if (k === "home") return state.view === "home" ? window.scrollTo({ top: 0, behavior: "smooth" }) : go("home");
      if (k === "cats") return go("cats");
      if (k === "search") return go("search", { q: "" });
      if (k === "bag") return openBag();
      if (k === "me") return signedOut ? ctx.signIn?.() : openMe();
    }));
    paintBag();
  }

  // ------------------------------------------------------------ order pill --
  const pricingCtx = {
    basePriceFor: (vid) => {
      for (const p of products) { const v = (p.variants || []).find((x) => x.id === vid); if (v) return v.price || 0; }
      return 0;
    },
    tiersByProduct: pricing.tiersByProduct, overridesByVariant: pricing.overridesByVariant,
    discountPct: pricing.discountPct, customerPct: pricing.customerPct, offersByProduct: pricing.offersByProduct,
  };
  function paintPill() {
    if (signedOut) { pill.hidden = true; return; }
    const lines = cart.get(ctx.wid);
    const pieces = piecesInCart(lines);
    pill.hidden = !pieces;
    if (!pieces) return;
    let total = 0;
    try { total = priceCart(lines, pricingCtx).subtotal; } catch { total = 0; }
    pill.innerHTML = `<span><b>${esc(String(pieces))}</b> ${esc(t("pieces"))} · <b>${esc(money(total, currency))}</b></span><span class="sa-pill-go">${esc(t("Review order"))} ${icon.arrow}</span>`;
  }
  pill.addEventListener("click", openBag);

  // ------------------------------------------------------------ pieces --
  function priceOf(p) {
    const prices = (p.variants || []).filter((v) => v.price > 0).map((v) => effectivePrice({
      basePrice: v.price, productId: p.id, variantId: v.id, aggregateQty: 0,
      tiersByProduct: pricing.tiersByProduct, overridesByVariant: pricing.overridesByVariant,
      discountPct: pricing.discountPct, customerPct: pricing.customerPct, offersByProduct: pricing.offersByProduct,
    }));
    if (!prices.length) return null;
    const lo = Math.min(...prices.map((x) => x.price));
    const hi = Math.max(...prices.map((x) => x.price));
    const was = Math.min(...prices.map((x) => x.listPrice));
    return { lo, hi, was: was > lo ? was : null };
  }
  function offerOf(p) {
    const o = pricing.offersByProduct?.get?.(p.id);
    return o && o.pct > 0 ? o : null;
  }
  function ruleOf(p) { return describeRule(p, packsByProduct.get(p.id) || []); }
  function paintInOrder(el) {
    const p = products.find((x) => x.id === el.dataset.inorder);
    const n = p && !signedOut ? piecesInOrder(ctx.wid, p) : 0;
    el.hidden = !n;
    el.textContent = n ? t("{n} in your order", { n }) : "";
    el.textContent = inCartText(n);   // Recording 164 (16:36): "in your cart", not "in your order"
  }

  function tile(p, { wide = false } = {}) {
    p = orderColours(p);   // 13 Dec 2026: the colour dots in the wholesaler's order
    const b = document.createElement("div");   // Desk #942: not a <button> — its pictures are swiped, and a button swallows that
    b.setAttribute("role", "button"); b.tabIndex = 0;
    b.addEventListener("keydown", (e) => { if (e.target === b && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); b.click(); } });
    b.className = `sa-tile${wide ? " is-wide" : ""}`;
    b.dataset.productId = p.id;
    const img = coverOf(p);
    const offer = signedOut ? null : offerOf(p);
    const rule = signedOut ? null : ruleOf(p);
    const pr = signedOut ? null : priceOf(p);
    const code = productCode(p);
    const colours = (p.colors || []).slice(0, 5);
    const more = (p.colors || []).length - colours.length;
    const priceHtml = signedOut
      ? `<span class="sa-lockline">${icon.lock} ${esc(t("Sign up for prices"))}</span>`
      : pr
        ? `<span class="sa-price"><b>${esc(money(pr.lo, currency))}</b>${pr.hi > pr.lo ? `–${esc(money(pr.hi, currency))}` : ""} <small>${esc(t("per piece"))}</small>${pr.was ? ` <s>${esc(money(pr.was, currency))}</s>` : ""}</span>`
        : "";
    b.innerHTML = `
      <span class="sa-ph">${img ? `<img src="${esc(sized(img, "tile"))}" alt="" loading="lazy" decoding="async">` : `<span class="sa-ph-empty" aria-hidden="true">${esc((p.name || "?").charAt(0))}</span>`}
        ${offer ? `<span class="sa-flag is-offer">−${esc(String(Number.isInteger(offer.pct) ? offer.pct : offer.pct.toFixed(1)))}%</span>` : p.isNew ? `<span class="sa-flag">${esc(t("New"))}</span>` : ""}
        ${rule ? `<span class="sa-rule" data-kind="${esc(rule.kind)}">${esc(rule.short)}</span>` : ""}
      </span>
      <span class="sa-tmeta">
        ${code ? `<span class="sa-code">${esc(code)}</span>` : ""}
        <span class="sa-nm">${esc(p.name)}</span>
        ${priceHtml}
        ${colours.length ? `<span class="sa-sw">${colours.map((c) => `<i style="background:${esc(c.hex || "#ccc")}" title="${esc(c.name)}" data-colour="${esc(c.name)}"></i>`).join("")}${more > 0 ? `<em>+${more}</em>` : ""}</span>` : ""}
        <span class="sa-inorder" data-inorder="${esc(p.id)}" hidden></span>
      </span>`;
    // 13 Dec 2026, 00:40 (Desk #778, Hadi's video of the Moow app): under the photo, each colour as a see-through
    // cut-out of the item itself instead of a dot. A colour with no cut-out shows its photo, small; one with neither
    // keeps its dot. The dots row stays in the page for screen readers and the old look, hidden while cut-outs show.
    if (hasCutouts(p)) {
      const all = p.colors || [];
      const shown = all.slice(0, 4);
      const row = document.createElement("span");
      row.className = "sa-cuts";
      row.setAttribute("data-testid", "sa-cuts");
      row.innerHTML = shown.map((c) => {
        const pic = colourPicture(p, c.name);
        return pic.url
          ? `<img class="sa-cut is-${pic.kind}" src="${esc(sized(pic.url, "thumb"))}" alt="${esc(c.name)}" title="${esc(c.name)}" data-colour="${esc(c.name)}" loading="lazy" decoding="async">`
          : `<i class="sa-cut is-dot" style="background:${esc(c.hex || "#ccc")}" title="${esc(c.name)}" data-colour="${esc(c.name)}"></i>`;
      }).join("") + (all.length > shown.length ? `<em>+${all.length - shown.length}</em>` : "");
      row.querySelectorAll("img.sa-cut").forEach((im) => im.addEventListener("error", () => im.remove(), { once: true }));
      const meta = b.querySelector(".sa-tmeta");
      if (meta) meta.insertBefore(row, meta.firstChild);
      b.querySelector(".sa-sw")?.setAttribute("hidden", "");
      b.classList.add("has-cuts");
    }
    // Desk #942. Hadi: "you don't see the prices, you still can swipe between the different colors." The picture is a strip:
    // the main one, then one per colour. Desk #944, in a shelf that itself slides ("New this week"): a swipe on the picture
    // moves only this item's pictures, a swipe on the name or price moves the shelf (css .sv-track: overscroll-behavior).
    // An item with one picture has no strip, so there the picture moves the shelf too.
    const strip = swipePhotos(b, colourPictures(p, img), { label: p.name });
    const img0 = strip ? null : b.querySelector(".sa-ph img");
    if (img0) img0.addEventListener("error", () => { img0.replaceWith(Object.assign(document.createElement("span"), { className: "sa-ph-empty", textContent: (p.name || "?").charAt(0) })); }, { once: true });
    paintInOrder(b.querySelector("[data-inorder]"));
    b.addEventListener("click", () => go("pdp", { id: p.id }));
    return b;
  }

  function grid(list) {
    const g = document.createElement("div");
    g.className = "sa-grid";
    g.setAttribute("data-testid", "sa-grid");
    list.forEach((p) => g.appendChild(tile(p)));
    return g;
  }

  function padded(el) { el.classList.add("sa-pad"); return el; }

  function rail(list) {
    const r = document.createElement("div");
    r.className = "sa-rail";
    list.forEach((p) => r.appendChild(tile(p, { wide: true })));
    return r;
  }

  function section(title, sub = "", actionLabel = "", onAction = null) {
    const s = document.createElement("section");
    s.className = "sa-sec";
    s.innerHTML = `<div class="sa-sh"><div><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ""}</div>${actionLabel ? `<button type="button" class="sa-lnk">${esc(actionLabel)}</button>` : ""}</div>`;
    if (onAction && actionLabel) s.querySelector(".sa-lnk").addEventListener("click", onAction);
    return s;
  }

  // ------------------------------------------------------------ HOME --
  function viewHome() {
    const frag = document.createDocumentFragment();

    // 1. the billboard
    const slides = heroSlides(products, facts);
    // Desk #942. "The banner's button has no link and no function at all." It does what the wholesaler chose — everything, a
    // category, an item, the offer, or signing up. A choice that has nothing behind it (an offer that ended, a hidden
    // shelf) opens the whole collection, so the button always does something.
    const cta = facts?.layout?.cta || null;
    const buttonEverywhere = !!cta && !slides.some((s) => s.kind === "media");   // no picture of its own: the button sits on the products
    const ctaText = () => facts?.heroCta || (cta?.to === "offer" ? t("Shop the offer") : cta?.to === "signup" && signedOut ? t("Sign up") : t("Shop the collection"));
    const everything = () => {
      const s = main.querySelector('[data-anchor="collection"]');
      if (s && !s.hidden) s.scrollIntoView({ behavior: "smooth", block: "start" }); else go("all");
    };
    const pressButton = () => {
      if (ctx.locked || (cta?.to === "signup" && signedOut)) { window.location.hash = ctx.signUpHref || "#/"; return; }
      if (cta?.to === "category" && categoriesOf(products).some((c) => c.key === cta.key)) return go("cat", { key: cta.key });
      if (cta?.to === "product" && products.some((p) => p.id === cta.key)) return go("pdp", { id: cta.key });
      if (cta?.to === "offer" && listFor("offer").length) return go("offer");
      everything();
    };
    const hero = document.createElement("section");
    hero.className = "sa-hero";
    hero.setAttribute("data-testid", "sa-hero");
    hero.innerHTML = `<div class="sa-hero-track">${slides.map((s, i) => {
      if (s.kind === "media") {
        return `<div class="sa-slide" data-i="${i}">${s.mediaType === "video"
          ? `<video src="${esc(s.url)}" muted playsinline loop autoplay preload="auto" aria-hidden="true"></video>`
          : `<img src="${esc(sized(s.url, "page"))}" alt="">`}
          <div class="sa-slide-text"><span class="sa-kick">${esc(facts?.wholesalerName || storeName)}</span>
            <h1>${esc(storeName)}</h1>${facts?.tagline ? `<p>${esc(facts.tagline)}</p>` : ""}
            <span class="sa-cta" data-go="button" data-testid="sa-hero-button">${esc(ctaText())}</span></div></div>`;
      }
      const p = s.product;
      return `<div class="sa-slide" data-i="${i}" data-pid="${esc(p.id)}">${bannerPictures(p, s.url).map((u, k) => (k ? `<img class="sv-rot" data-src="${esc(sized(u, "page"))}" alt="">` : `<img class="sv-rot on" src="${esc(sized(u, "page"))}" alt="" ${i > 1 ? 'loading="lazy"' : ""}>`)).join("")}
        <div class="sa-slide-text"><span class="sa-kick">${esc(p.category || t("New in"))}</span>
          <h1>${esc(p.name)}</h1><span class="sa-cta" data-go="${buttonEverywhere ? "button" : "pdp"}">${esc(buttonEverywhere ? ctaText() : t("View this piece"))}</span></div></div>`;
    }).join("")}</div>
      ${slides.length > 1 ? `<div class="sa-dots">${slides.map((_, i) => `<button type="button" aria-label="${esc(t("Slide {n}", { n: i + 1 }))}" data-dot="${i}"${i === 0 ? ' class="on"' : ""}></button>`).join("")}</div>` : ""}`;
    if (!slides.length) {
      hero.classList.add("is-plain");
      hero.innerHTML = `<div class="sa-slide is-plain"><div class="sa-slide-text"><h1>${esc(storeName)}</h1>${facts?.tagline ? `<p>${esc(facts.tagline)}</p>` : ""}${cta ? `<span class="sa-cta" data-go="button" data-testid="sa-hero-button">${esc(ctaText())}</span>` : ""}</div></div>`;
    }
    frag.appendChild(hero);
    // 13 Dec 2026, Desk #823: a banner slide can carry the shop's own headline and line under it.
    slides.forEach((s, i) => {
      if (s.kind !== "product" || (!s.title && !s.sub)) return;
      const box = hero.querySelector(`.sa-slide[data-i="${i}"] .sa-slide-text`);
      const h = box?.querySelector("h1");
      if (!h) return;
      if (s.title) h.textContent = s.title;
      if (s.sub) { const line = document.createElement("p"); line.textContent = s.sub; h.after(line); }
    });
    const track = hero.querySelector(".sa-hero-track");
    if (track) {
      const dots = [...hero.querySelectorAll("[data-dot]")];
      const at = () => Math.round(Math.abs(track.scrollLeft) / Math.max(track.clientWidth, 1));
      track.addEventListener("scroll", () => { const i = at(); dots.forEach((d, j) => d.classList.toggle("on", i === j)); }, { passive: true });
      dots.forEach((d) => d.addEventListener("click", () => {
        const i = Number(d.dataset.dot);
        track.scrollTo({ left: (lang() === "ar" ? -1 : 1) * i * track.clientWidth, behavior: "smooth" });
      }));
      clearInterval(heroTimer);
      heroTimer = playBanner(track, { slideCount: slides.length, dir: lang() === "ar" ? -1 : 1 });   // Desk #942: every picture of every banner product
      track.querySelectorAll(".sa-slide").forEach((el) => el.addEventListener("click", (e) => {
        if (e.target.closest('[data-go="button"]')) return pressButton();
        if (el.dataset.pid) return go("pdp", { id: el.dataset.pid });
        pressButton();
      }));
      track.querySelectorAll("video").forEach((v) => { v.muted = true; const pr = v.play?.(); if (pr?.catch) pr.catch(() => {}); });
    }

    hero.querySelector(".is-plain [data-go]")?.addEventListener("click", pressButton);

    // 2. trust strip
    const facts3 = document.createElement("div");
    facts3.className = "sa-facts";
    const rules = signedOut ? [] : rulesInUse(products, packsByProduct);
    facts3.innerHTML = `
      <span><b>${esc(t("Wholesale only"))}</b>${esc(t("For shops and boutiques"))}</span>
      <span><b>${esc(rules.length > 1 ? t("{n} ways to buy", { n: rules.length }) : t("Real-time stock"))}</b>${esc(rules.length > 1 ? t("Series, packs, by colour, by size") : t("What you see is on the shelf"))}</span>
      <span><b>${esc(t("Confirmed fast"))}</b>${esc(t("The store confirms every order"))}</span>`;
    frag.appendChild(facts3);

    if (ctx.locked) {
      const lock = document.createElement("section");
      lock.className = "sa-locked";
      lock.setAttribute("data-testid", "sa-locked");
      lock.innerHTML = `<div class="sa-locked-ic">${icon.lock}</div><h2>${esc(t("Sign up to see the goods"))}</h2>
        <p>${esc(ctx.accessMode === "open"
          ? t("{store} is open: sign up and start ordering straight away.", { store: storeName })
          : t("{store} checks every new shop before letting it in. Sign up now — you will see their goods as soon as they approve you.", { store: storeName }))}</p>
        <a class="sa-btn is-solid" href="${esc(ctx.signUpHref || "#/")}">${esc(t("Sign up to order"))}</a>
        <button type="button" class="sa-btn">${esc(t("I have an account"))}</button>`;
      lock.querySelector("button").addEventListener("click", () => ctx.signIn?.());
      frag.appendChild(lock);
    }

    else if (signedOut) {   // Desk #942: the way in is on the page, not only in the bar at the bottom
      const join = document.createElement("section");
      join.className = "sa-locked sa-join";
      join.setAttribute("data-testid", "sa-join");
      join.innerHTML = `<h2>${esc(t("Wholesale prices"))}</h2><p>${esc(ctx.accessMode === "open"
        ? t("{store} is open to every shop: sign up and start ordering straight away.", { store: storeName })
        : t("Sign up and {store} will let you in to see prices and order.", { store: storeName }))}</p>
        <span class="sv-btns"><a class="sa-btn is-solid" href="${esc(ctx.signUpHref || "#/")}">${esc(t("Sign up to order"))}</a><button type="button" class="sa-btn">${esc(t("I have an account"))}</button></span>`;
      join.querySelector("button").addEventListener("click", () => ctx.signIn?.());
      frag.appendChild(join);
    }

    // 3. shop by category — TILES that open a page, not a filter
    const cats = categoryTiles(products);
    if (cats.length) {
      const s = section(t("Shop by category"), t("{n} styles, ready to order", { n: products.length }), cats.length > 4 ? t("See all") : "", () => go("cats"));
      const g = document.createElement("div");
      g.className = "sa-cattiles";
      g.setAttribute("data-testid", "sa-cattiles");
      cats.slice(0, 6).forEach((c) => g.appendChild(catTile(c)));
      s.appendChild(g);
      frag.appendChild(s);
    }

    // 4. the live offer
    const offered = signedOut ? [] : products.filter((p) => offerOf(p));
    if (offered.length) {
      const o = offerOf(offered[0]);
      const ban = document.createElement("button");
      ban.type = "button";
      ban.className = "sa-offer";
      ban.setAttribute("data-testid", "sa-offer");
      const img = coverOf(offered[0]);
      ban.innerHTML = `${img ? `<img src="${esc(sized(img, "page"))}" alt="" loading="lazy">` : ""}<span class="sa-offer-text"><span class="sa-kick">${esc(o.name || t("Offer"))}</span>
        <strong>−${esc(String(Number.isInteger(o.pct) ? o.pct : o.pct.toFixed(1)))}%</strong>
        <span>${esc(t("{n} styles", { n: offered.length }))}${o.endsOn ? ` · ${esc(t("ends {day}", { day: formatOfferDay(o.endsOn) }))}` : ""}</span>
        <span class="sa-cta">${esc(t("Shop the offer"))}</span></span>`;
      ban.addEventListener("click", () => go("offer"));
      frag.appendChild(ban);
      if (sectionOff(facts?.layout, "offer")) ban.remove();   // 13 Dec 2026, Desk #823
    }

    // 5. new this week
    const fresh = [...products].filter((p) => p.isNew).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 10);
    const railList = fresh.length >= 3 ? fresh : products.slice(0, 10);
    if (railList.length && !ctx.locked) {
      const s = section(fresh.length >= 3 ? t("New this week") : t("Picked for you"), t("Just photographed, first come first served"));
      s.appendChild(rail(railList));
      if (sectionOff(facts?.layout, "fresh")) s.hidden = true;   // 13 Dec 2026, Desk #823
      frag.appendChild(s);
    }

    // 6. the shelves buyer.js knows how to fill (Buy it again, Popular) — absent when empty
    if (ctx.extraHome && !signedOut) {
      const slot = document.createElement("div");
      slot.className = "sa-extra";
      frag.appendChild(slot);
      try { ctx.extraHome(slot, (id) => go("pdp", { id })); } catch { /* a shelf that fails is a shelf that is absent */ }
    }

    // 7. the full collection
    if (products.length && !ctx.locked) {
      const s = section(t("Full collection"), t("{n} styles", { n: products.length }), t("Filter & sort"), () => openFilters("home", () => render(false)));
      s.dataset.anchor = "collection";
      if (sectionOff(facts?.layout, "collection")) s.hidden = true;   // 13 Dec 2026, Desk #823
      s.appendChild(grid(applyFilters("home", products)));
      frag.appendChild(s);
    }

    // 8. how ordering works — from the rules this store really uses
    if (rules.length) {
      const s = section(t("How ordering works"), t("Every item says how it is sold. These are the ways in this store."));
      const ol = document.createElement("div");
      ol.className = "sa-rules";
      ol.setAttribute("data-testid", "sa-rules");
      ol.innerHTML = rules.map((r) => `<div class="sa-rulecard"><span class="sa-rule" data-kind="${esc(r.kind)}">${esc(r.short)}</span><p>${esc(r.long)}</p></div>`).join("");
      s.appendChild(ol);
      if (sectionOff(facts?.layout, "howto")) s.hidden = true;   // 13 Dec 2026, Desk #823
      frag.appendChild(s);
    }

    // 9. our other shops
    if (facts?.siblingCount) {
      const slot = document.createElement("div");
      frag.appendChild(slot);
      storefrontSiblings(facts.slug).then((list) => {
        if (!list?.length || !slot.isConnected) return;
        if (sectionOff(facts?.layout, "others")) return;   // 13 Dec 2026, Desk #823
        const s = section(t("Our other shops"));
        const r = document.createElement("div");
        r.className = "sa-shops";
        r.innerHTML = list.map((x) => `<a class="sa-shop" href="#/shop/${encodeURIComponent(x.slug)}">
          <span class="sa-shop-media">${!x.heroUrl ? `<span class="sa-ph-empty">${esc((x.name || "?").charAt(0))}</span>`
            : x.heroMediaType === "video" ? `<video src="${esc(x.heroUrl)}#t=0.5" muted playsinline preload="metadata" aria-hidden="true"></video>`
            : `<img src="${esc(sized(x.heroUrl, "tile"))}" alt="" loading="lazy">`}</span><span><bdi>${esc(x.name)}</bdi></span></a>`).join("");
        s.appendChild(r);
        slot.replaceWith(s);
      }).catch(() => {});
    }

    // 10. foot
    const foot = document.createElement("footer");
    foot.className = "sa-foot";
    foot.innerHTML = `<strong><bdi>${esc(storeName)}</bdi></strong><span>${esc(t("Store by OGGI Wholesale"))}</span>`;
    frag.appendChild(foot);
    return frag;
  }

  function catTile(c) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "sa-cattile";
    b.dataset.cat = c.key;
    b.innerHTML = `${c.image ? `<img src="${esc(sized(c.image, "tile"))}" alt="" loading="lazy">` : `<span class="sa-ph-empty">${esc(c.label.charAt(0))}</span>`}
      <span class="sa-cattile-text"><b>${esc(c.label)}</b><small>${esc(t("{n} styles", { n: c.count }))}</small></span>`;
    b.addEventListener("click", () => go("cat", { key: c.key }));
    return b;
  }

  // ------------------------------------------------------------ filters --
  function filtersFor(key) {
    if (!filtersByView.has(key)) filtersByView.set(key, defaultCatalogFilters());
    return filtersByView.get(key);
  }
  function applyFilters(key, list) {
    const f = filtersFor(key);
    return filterAndSortCatalog(list, f);
  }
  function activeFilterCount(key) {
    const f = filtersFor(key);
    return f.colors.size + f.sizes.size + (f.inStockOnly ? 1 : 0) + (f.sort !== "newest" ? 1 : 0);
  }
  function openFilters(key, onDone) {
    const f = filtersFor(key);
    const { colors, sizes } = distinctColorsAndSizes(products);
    const back = document.createElement("div");
    back.className = "sa-sheet-back";
    applyDir(back);
    back.innerHTML = `<div class="sa-sheet" role="dialog" aria-modal="true" aria-label="${esc(t("Filter & sort"))}">
      <div class="sa-sheet-head"><h3>${esc(t("Filter & sort"))}</h3><button type="button" class="sa-icon" data-x aria-label="${esc(t("Close"))}">${icon.close}</button></div>
      <div class="sa-sheet-body">
        <p class="sa-sheet-label">${esc(t("Sort"))}</p>
        <div class="sa-chips">${[["newest", t("Newest first")], ["price-asc", t("Price: low to high")], ["price-desc", t("Price: high to low")], ["name-asc", t("Name A–Z")]]
          .filter(([k]) => !signedOut || !k.startsWith("price")).map(([k, l]) => `<button type="button" class="sa-chip${f.sort === k ? " is-on" : ""}" data-sort="${k}">${esc(l)}</button>`).join("")}</div>
        ${colors.length ? `<p class="sa-sheet-label">${esc(t("Colour"))}</p><div class="sa-chips">${colors.map((c) => `<button type="button" class="sa-chip sa-chip-colour${f.colors.has(c.name) ? " is-on" : ""}" data-colour="${esc(c.name)}"><i style="background:${esc(c.hex || "#ccc")}"></i>${esc(c.name)}</button>`).join("")}</div>` : ""}
        ${sizes.length ? `<p class="sa-sheet-label">${esc(t("Size"))}</p><div class="sa-chips">${sizes.map((s) => `<button type="button" class="sa-chip${f.sizes.has(s) ? " is-on" : ""}" data-size="${esc(s)}">${esc(s)}</button>`).join("")}</div>` : ""}
        ${signedOut ? "" : `<p class="sa-sheet-label">${esc(t("Show"))}</p>
        <div class="sa-chips"><button type="button" class="sa-chip${f.inStockOnly ? " is-on" : ""}" data-flag="inStockOnly">${esc(t("In stock only"))}</button></div>`}
      </div>
      <div class="sa-sheet-foot"><button type="button" class="sa-btn" data-clear>${esc(t("Clear"))}</button><button type="button" class="sa-btn is-solid" data-done></button></div>
    </div>`;
    const doneBtn = back.querySelector("[data-done]");
    const count = () => { doneBtn.textContent = t("Show {n} styles", { n: filterAndSortCatalog(key === "home" ? products : listFor(key), f).length }); };
    back.querySelectorAll("[data-sort]").forEach((b) => b.addEventListener("click", () => {
      f.sort = b.dataset.sort; back.querySelectorAll("[data-sort]").forEach((x) => x.classList.toggle("is-on", x === b)); count();
    }));
    back.querySelectorAll("[data-colour]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.colour; f.colors.has(k) ? f.colors.delete(k) : f.colors.add(k); b.classList.toggle("is-on"); count();
    }));
    back.querySelectorAll("[data-size]").forEach((b) => b.addEventListener("click", () => {
      const k = b.dataset.size; f.sizes.has(k) ? f.sizes.delete(k) : f.sizes.add(k); b.classList.toggle("is-on"); count();
    }));
    back.querySelectorAll("[data-flag]").forEach((b) => b.addEventListener("click", () => {
      f[b.dataset.flag] = !f[b.dataset.flag]; b.classList.toggle("is-on"); count();
    }));
    const close = () => { back.classList.add("is-out"); setTimeout(() => back.remove(), 200); };
    back.querySelector("[data-clear]").addEventListener("click", () => { filtersByView.set(key, defaultCatalogFilters()); close(); onDone(); });
    doneBtn.addEventListener("click", () => { close(); onDone(); });
    back.querySelector("[data-x]").addEventListener("click", close);
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    count();
    root.appendChild(back);
  }
  function listFor(key) {
    if (key === "offer") return products.filter((p) => offerOf(p));
    if (key.startsWith("cat:")) return inCategory(products, key.slice(4));
    return products;
  }

  // ------------------------------------------------------------ CATEGORY / OFFER --
  function viewList(key, title, sub) {
    const frag = document.createDocumentFragment();
    const head = document.createElement("div");
    head.className = "sa-pagehead";
    const base = listFor(key);
    const shown = applyFilters(key, base);
    const n = activeFilterCount(key);
    head.innerHTML = `<h1>${esc(title)}</h1><p>${esc(sub || t("{n} styles", { n: base.length }))}</p>`;
    frag.appendChild(head);
    if (key.startsWith("cat:")) {
      const cats = categoriesOf(products);
      if (cats.length > 1) {
        const hop = document.createElement("div");
        hop.className = "sa-hop";
        hop.innerHTML = cats.map((c) => `<button type="button" class="sa-chip${("cat:" + c.key) === key ? " is-on" : ""}" data-k="${esc(c.key)}">${esc(c.label)}</button>`).join("");
        hop.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
          if (("cat:" + b.dataset.k) === key) return;
          state = { sa: slugKey, view: "cat", key: b.dataset.k };
          history.replaceState({ ...state }, "", location.href);
          render(false);
        }));
        frag.appendChild(hop);
        requestAnimationFrame(() => hop.querySelector(".is-on")?.scrollIntoView({ block: "nearest", inline: "center" }));
      }
    }
    if (!ctx.locked) {   // Desk #942: a visitor filters by colour and size too
      const bar = document.createElement("div");
      bar.className = "sa-listbar";
      bar.innerHTML = `<span>${esc(t("{n} shown", { n: shown.length }))}</span><button type="button" class="sa-filterbtn">${icon.filter}${esc(t("Filter & sort"))}${n ? `<b>${n}</b>` : ""}</button>`;
      bar.querySelector("button").addEventListener("click", () => openFilters(key, () => render(false)));
      frag.appendChild(bar);
    }
    frag.appendChild(shown.length ? padded(grid(shown)) : emptyNote(t("Nothing matches. Clear a filter to see more.")));
    return frag;
  }

  function emptyNote(text) {
    const p = document.createElement("p");
    p.className = "sa-empty";
    p.textContent = text;
    return p;
  }

  function viewCats() {
    const frag = document.createDocumentFragment();
    const head = document.createElement("div");
    head.className = "sa-pagehead";
    head.innerHTML = `<h1>${esc(t("Categories"))}</h1><p>${esc(t("{n} styles", { n: products.length }))}</p>`;
    frag.appendChild(head);
    const g = document.createElement("div");
    g.className = "sa-cattiles is-all";
    g.setAttribute("data-testid", "sa-allcats");
    categoryTiles(products).forEach((c) => g.appendChild(catTile(c)));
    frag.appendChild(g.children.length ? g : emptyNote(t("This store has not sorted its goods into categories yet.")));
    const all = document.createElement("button");
    all.type = "button";
    all.className = "sa-btn sa-allbtn";
    all.textContent = t("Everything ({n})", { n: products.length });
    all.addEventListener("click", () => go("home"));
    frag.appendChild(all);
    return frag;
  }

  // ------------------------------------------------------------ SEARCH --
  function viewSearch() {
    const frag = document.createDocumentFragment();
    const box = document.createElement("div");
    box.className = "sa-searchbox";
    box.innerHTML = `${icon.search}<input type="search" enterkeyhint="search" autocomplete="off" placeholder="${esc(t("Search name or code"))}" aria-label="${esc(t("Search name or code"))}">`;
    const input = box.querySelector("input");
    input.value = state.q || "";
    const results = document.createElement("div");
    const paint = () => {
      const q = input.value.trim();
      results.innerHTML = "";
      if (!q) {
        const cats = categoriesOf(products);
        if (cats.length) {
          const s = section(t("Browse"));
          const chips = document.createElement("div");
          chips.className = "sa-chips";
          chips.innerHTML = cats.map((c) => `<button type="button" class="sa-chip" data-k="${esc(c.key)}">${esc(c.label)} <small>${c.count}</small></button>`).join("");
          chips.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => go("cat", { key: b.dataset.k })));
          s.appendChild(chips);
          results.appendChild(s);
        }
        return;
      }
      const ql = q.toLowerCase();
      const hits = products.filter((p) => [p.name, p.category, productCode(p), ...(p.variants || []).map((v) => v.sku)]
        .some((x) => String(x || "").toLowerCase().includes(ql)));
      const head = document.createElement("p");
      head.className = "sa-searchcount";
      head.textContent = t("{n} results", { n: hits.length });
      results.appendChild(head);
      results.appendChild(hits.length ? padded(grid(hits)) : emptyNote(t("Nothing found for “{q}”.", { q })));
    };
    let tmr = null;
    input.addEventListener("input", () => {
      clearTimeout(tmr);
      tmr = setTimeout(() => { state = { ...state, q: input.value }; try { history.replaceState({ ...state }, "", location.href); } catch { /* ignore */ } paint(); }, 120);
    });
    frag.append(box, results);
    paint();
    requestAnimationFrame(() => { if (!state.q) input.focus({ preventScroll: true }); });
    return frag;
  }

  // ------------------------------------------------------------ PRODUCT --
  function viewProduct(id) {
    const p = products.find((x) => x.id === id);
    const frag = document.createDocumentFragment();
    if (!p) { frag.appendChild(emptyNote(t("That item is not in this store any more."))); return frag; }
    const wrap = document.createElement("div");
    wrap.className = "sa-pdp";
    wrap.setAttribute("data-testid", "sa-pdp");

    if (signedOut || !ctx.makeCard) {
      wrap.classList.add("is-visitor");   // Desk #942: the whole item, every colour — only the price is missing
      wrap.appendChild(visitorPage(p, { storeName, signUpHref: ctx.signUpHref || "#/", signIn: ctx.signIn, open: ctx.accessMode === "open", lockIcon: icon.lock }));
      frag.appendChild(wrap);
    } else {
      const rule = ruleOf(p);
      const card = ctx.makeCard(p);
      card.classList.add("sa-card");
      // "How it's sold", right where the buying starts: under the colours, above the size sheet / packs.
      const ruleBox = document.createElement("div");
      ruleBox.className = "sa-howsold";
      ruleBox.setAttribute("data-testid", "sa-howsold");
      ruleBox.innerHTML = `<div class="sa-howsold-head"><span>${esc(t("How it's sold"))}</span><span class="sa-rule" data-kind="${esc(rule.kind)}">${esc(rule.short)}</span></div>
        <p>${esc(rule.long)}</p>${rule.example ? packPicture(rule.example) : ""}`;
      // 17 Dec 2026, Desk #937 (Recording 168): the little picture beside the series is gone — the series reads as it is,
      // a dot, the colour's name and its sizes. The big pictures are right above.
      const hook = card.querySelector(".pc-swatch-hint");
      if (hook) hook.after(ruleBox); else card.insertBefore(ruleBox, card.children[2] || null);
      // The card's own one-line note ("Sold in ratio packs — …") says less than the box above; the app hides it.
      const old = ruleBox.nextElementSibling;
      if (old && (p.sellingModel || "open") !== "open" && /^Sold /.test(old.textContent || "")) old.classList.add("sa-oldnote");
      const code = productCode(p);
      if (code) {
        const c = document.createElement("span");
        c.className = "sa-code sa-pdp-code";
        c.textContent = code;
        card.querySelector("h4")?.before(c);
      }
      // 13 Dec 2026, 00:40 (Hadi's Moow video): the packs as one "Packing unit" list — number, cut-out, colour, price,
      // − + — with a single "Add to order" at the bottom. It lays out the card's own rows; buying is unchanged.
      mountPackingUnits(card, orderPacks(p, packsByProduct.get(p.id) || []), { series: p.sellingModel === "ratio" || p.sellingModel === "series" });
      // Recording 164 (Desk #826): every + / − saves to the cart (no "Add to order"), the size sheet as colours that open,
      // and the page reads photo → price → model → how it's sold → fabric → colours. js/lib/r164-store.js.
      autoCartPacks(card, orderPacks(p, packsByProduct.get(p.id) || []), { wid: ctx.wid, series: p.sellingModel === "ratio" || p.sellingModel === "series" });
      accordionSheet(card, p, { wid: ctx.wid, locationId: ctx.locationId, pricing, currency });
      arrangeProductPage(card, p, { code, facts });
      { const rep = devAuth.actingRep?.(); const ses = devAuth.getSession?.() || {}; if (rep && ses.clientId) mountRepItemDiscount(card, p, { rep, clientId: ses.clientId, shopName: ses.shopName || "", setOverride: setClientOverride, currency }).catch(() => {}); }   // Recording 164 (00:56–02:01)
      wrap.appendChild(card);
      frag.appendChild(wrap);
    }

    const more = inCategory(products, String(p.category || "").trim().toLowerCase()).filter((x) => x.id !== p.id).slice(0, 10);
    if (more.length) {
      const s = section(t("More in {cat}", { cat: p.category }));
      s.appendChild(rail(more));
      frag.appendChild(s);
    }
    return frag;
  }

  /** One pack drawn as a small size × colour picture, so "1-2-1-1-1" is something you can see. */
  function packPicture(pack) {
    const sizes = [];
    const colours = [];
    const q = new Map();
    for (const c of pack.components || []) {
      const s = c.size || "—"; const k = c.color || "—";
      if (!sizes.includes(s)) sizes.push(s);
      if (!colours.includes(k)) colours.push(k);
      q.set(`${k}|${s}`, (q.get(`${k}|${s}`) || 0) + (Number(c.qtyPerPack) || 0));
    }
    const order = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL"];
    sizes.sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || String(a).localeCompare(String(b), undefined, { numeric: true }));
    const hexOf = (name) => {
      for (const p of products) { const c = (p.colors || []).find((x) => x.name === name); if (c?.hex) return c.hex; }
      return "#ccc";
    };
    const rows = colours.slice(0, 6).map((k) => `<tr><th><i style="background:${esc(hexOf(k))}"></i>${esc(k)}</th>${sizes.map((s) => `<td>${q.get(`${k}|${s}`) || ""}</td>`).join("")}</tr>`).join("");
    const extra = colours.length > 6 ? `<p class="sa-muted">${esc(t("+{n} more colours", { n: colours.length - 6 }))}</p>` : "";
    return `<div class="sa-pack"><p class="sa-pack-title">${esc(t("One {name}", { name: "\u2068" + (pack.name || t("pack")) + "\u2069" }))}${pack.color ? ` — <bdi>${esc(pack.color)}</bdi>` : ""}</p>
      <table><thead><tr><th></th>${sizes.map((s) => `<th>${esc(s)}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>${extra}</div>`;
  }

  // ------------------------------------------------------------ ME --
  function openMe() {
    const back = document.createElement("div");
    back.className = "sa-sheet-back";
    applyDir(back);
    const session = devAuth.getSession?.() || {};
    back.innerHTML = `<div class="sa-sheet" role="dialog" aria-modal="true" aria-label="${esc(t("Me"))}">
      <div class="sa-sheet-head"><h3><bdi>${esc(session.shopName || session.actorLabel || t("My shop"))}</bdi></h3><button type="button" class="sa-icon" data-x aria-label="${esc(t("Close"))}">${icon.close}</button></div>
      <div class="sa-menu">
        <a href="#/buyer/orders">${esc(t("My orders"))}</a>
        <a href="#/buyer/favourites">${esc(t("Saved"))}</a>
        <a href="#/buyer/account">${esc(t("My account"))}</a>
        <button type="button" data-lang>${esc(lang() === "ar" ? "English" : "العربية")}</button>
        <button type="button" data-out class="is-danger">${esc(t("Sign out"))}</button>
      </div></div>`;
    const close = () => { back.classList.add("is-out"); setTimeout(() => back.remove(), 200); };
    back.querySelector("[data-x]").addEventListener("click", close);
    back.addEventListener("click", (e) => { if (e.target === back) close(); });
    back.querySelectorAll(".sa-menu a").forEach((a) => a.addEventListener("click", close));
    back.querySelector("[data-lang]").addEventListener("click", () => { setLang(lang() === "ar" ? "en" : "ar"); close(); applyDir(root); paintTop(); paintTabs(); paintPill(); render(false); });
    back.querySelector("[data-out]").addEventListener("click", async () => {
      close(); teardown();
      try { await devAuth.logout(); } catch { /* signed out anyway */ }
      window.location.hash = "#/"; window.location.reload();
    });
    root.appendChild(back);
  }

  // ------------------------------------------------------------ render --
  function render(forward) {
    clearInterval(heroTimer);
    paintTop();
    paintTabs();
    paintPill();
    root.dataset.view = state.view;
    const v = state.view;
    let content;
    if (v === "cat") {
      const c = categoriesOf(products).find((x) => x.key === state.key);
      content = viewList(`cat:${state.key}`, c?.label || t("Category"));
    } else if (v === "offer") {
      const o = products.map(offerOf).find(Boolean);
      content = viewList("offer", o?.name || t("Offer"), o ? t("−{pct}% on every style here{ends}", { pct: o.pct, ends: o.endsOn ? ` · ${t("ends {day}", { day: formatOfferDay(o.endsOn) })}` : "" }) : "");
    } else if (v === "all") content = viewList("all", t("Full collection"));   // Desk #942
    else if (v === "cats") content = viewCats();
    else if (v === "search") content = viewSearch();
    else if (v === "pdp") content = viewProduct(state.id);
    else content = viewHome();
    const page = document.createElement("div");
    page.className = `sa-page${forward === true ? " is-in" : forward === false ? " is-back" : ""}`;
    page.appendChild(content);
    main.innerHTML = "";
    main.appendChild(page);
    // The order card is an older screen written in English; in Arabic its known lines are swapped in place.
    if (lang() === "ar") { try { translateDom(page); } catch { /* English stays */ } }
    if (lang() === "ar") { try { watchArPatterns(page); } catch { /* English stays */ } }   // Desk #829: "$4.28 per piece", "+1 more", "Offer −10%"
    // Recording 164 (Desk #826): the home shelves in Hadi's order, and the flags in their own colours.
    page.dataset.offerBanner = facts?.offerBanner === true ? "1" : "";   // Desk #829: the big offer banner only when switched on
    if (v === "home") { try { arrangeHome(page, { wid: ctx.wid, products, offerOf, priceOf, signedOut, locked: !!ctx.locked, section, rail, go }); } catch { /* the page as before */ } }
    try { flagTiles(page); } catch { /* flags as before */ }
    const y = forward ? 0 : Number(state.y) || 0;
    requestAnimationFrame(() => window.scrollTo(0, y));
  }

  render(null);
  return { teardown, go: (v, p) => go(v, p) };
}
