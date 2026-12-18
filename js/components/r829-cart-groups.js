// =============================================================================
// OGGI Wholesale v2 — the cart: one card per product, closed until you open it       Desk #829 (fix C), 13 Dec 2026
// =============================================================================
// Hadi, Recording 164 (17:16–17:53): one product with many lines (S, M, L each on its own card) is put together in
// one card with an arrow that opens it. The R164 build put the arrows on the product page by mistake; they live here.
//
//   closed (default when a product has 2+ lines): photo · name · model code · the colours as small circles ·
//           total pieces · total price · ⌄
//   open:   every line (colour / size / pack, − qty +, price, note box) under the header; the arrow turns ⌃
//
// Several cards can be open at once; which ones stay open is remembered while the cart redraws (every − / + redraws
// it), so a quantity change inside an open card never closes it. Opening keeps the header under the finger.
// A product with one line is drawn open, with no arrow. The lines, steppers, notes and their handlers are the cart's
// own (js/views/buyer.js) — this only adds the header and the open / closed state. Nothing is removed.
// =============================================================================

import { makeCartPhotoOpen } from "./cart-extras.js";   // Desk #944
import { pic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { esc } from "../lib/utils.js";
import { t, AR, lang } from "../lib/i18n.js";
import { getBuyerStore } from "../data/catalog.js";

Object.assign(AR, {
  "{n} pieces": "{n} قطعة",
  "{n} lines": "{n} بنود",
  "Show the lines of {name}": "اعرض بنود {name}",
  "Hide the lines of {name}": "أخفِ بنود {name}",
});

const OPEN = new Set();                 // "<wid>|<productId>" of the cards the buyer opened
const FACTS = new Map();                // accountId -> Promise<Map(productId -> { code, colours[{name,hex,url}] })>

export function ensureR829Styles() {
  if (document.getElementById("r829-css")) return;
  const l = document.createElement("link");
  l.id = "r829-css"; l.rel = "stylesheet"; l.href = "css/r829.css";
  document.head.appendChild(l);
}

/** The product's code as the trade reads it ("SQ33922-BLACK-S" → "SQ33922"); same rule as the store app. */
export function codeOf(p) {
  const sku = (p?.variants || []).map((v) => v.sku).find(Boolean);
  return sku ? String(sku).split(/[-_ ]/)[0].toUpperCase() : "";
}

/** Product facts the header needs (code, colour circles), one store read per account, cached. */
export function productFacts(accountId) {
  if (!accountId) return Promise.resolve(new Map());
  if (!FACTS.has(accountId)) {
    FACTS.set(accountId, getBuyerStore(accountId).then((list) => {
      const m = new Map();
      for (const p of list || []) {
        const colours = [];
        for (const v of p.variants || []) {
          if (!v.color || colours.some((c) => c.name === v.color)) continue;
          colours.push({ name: v.color, hex: v.colorHex || null });
        }
        m.set(p.id, { code: codeOf(p), colours });
      }
      return m;
    }).catch(() => new Map()));
  }
  return FACTS.get(accountId);
}

/** Pieces and money of the lines of one product, from the cart's own priced lines. */
export function groupTotals(current, priced, productId) {
  let pieces = 0, total = 0;
  (current || []).forEach((l, i) => {
    if ((l.productId || "") !== productId) return;
    const p = priced?.[i];
    pieces += p ? Number(p.units) || 0 : (l.isPack ? 0 : Number(l.qty) || 0);
    total += p ? Number(p.lineTotal) || 0 : 0;
  });
  return { pieces, total: Math.round(total * 100) / 100 };
}

/** The colours in a product's cart lines, in the order they appear. */
export function groupColours(current, productId) {
  const out = [];
  for (const l of current || []) {
    if ((l.productId || "") !== productId) continue;
    const name = l.isPack ? l.packColor : l.color;
    if (name && !out.some((c) => c.name === name)) out.push({ name, hex: l.colorHex || null });
  }
  return out;
}

/**
 * Makes every .cart-group in the list collapsible. Call right after groupCartLines(list).
 * @param {HTMLElement} list
 * @param {object} o { wid, accountId, current (cart lines), priced (priceCart(...).lines), currency, photos }
 */
export function collapseCartGroups(list, { wid = "", accountId = "", current = [], priced = [], currency = "$", photos = null } = {}) {
  if (!list) return 0;
  ensureR829Styles();
  let made = 0;
  for (const g of list.querySelectorAll(":scope > .cart-group")) {
    if (g.dataset.r829) continue;
    const firstLine = g.querySelector(".cart-line");
    const pid = firstLine?.dataset.productId || "";
    const n = g.querySelectorAll(".cart-line").length;
    g.dataset.r829 = "1";
    g.classList.add("r829-group");
    if (n < 2) { g.classList.add("is-single"); continue; }   // one line: drawn open, no arrow
    made++;
    const key = `${wid}|${pid}`;
    const name = firstLine?.dataset.productName || g.querySelector(".cart-group-head")?.textContent || "";
    const { pieces, total } = groupTotals(current, priced, pid);
    const colours = groupColours(current, pid);
    const lineForPhoto = (current || []).find((l) => (l.productId || "") === pid);
    const photo = (photos && lineForPhoto && photos.forLine?.(lineForPhoto)) || firstLine?.querySelector(".cart-thumb img")?.src || "";

    const head = document.createElement("button");
    head.type = "button";
    head.className = "r829-head";
    head.setAttribute("data-testid", "r829-head");
    const bodyId = `r829-body-${Math.random().toString(36).slice(2, 9)}`;
    head.setAttribute("aria-controls", bodyId);
    head.innerHTML = `
      <span class="r829-ph">${photo ? `<img src="${esc(pic(photo, "thumb"))}" alt="" loading="lazy" decoding="async">` : `<i aria-hidden="true">🧵</i>`}</span>
      <span class="r829-mid">
        <b class="r829-name">${esc(name)}</b>
        <span class="r829-code" hidden></span>
        <span class="r829-dots">${colours.slice(0, 8).map((c) => `<i title="${esc(c.name)}" data-c="${esc(c.name)}"${c.hex ? ` style="background:${esc(c.hex)}"` : ""}></i>`).join("")}${colours.length > 8 ? `<em>+${colours.length - 8}</em>` : ""}</span>
      </span>
      <span class="r829-sum"><b class="r829-total"><bdi>${esc(currency)}${total.toFixed(2)}</bdi></b><small>${esc(t("{n} pieces", { n: pieces }))} · ${esc(t("{n} lines", { n }))}</small></span>
      <span class="r829-arrow" aria-hidden="true"></span>`;
    head.querySelectorAll(".r829-ph img").forEach((im) => im.addEventListener("error", () => im.remove(), { once: true }));

    makeCartPhotoOpen(head.querySelector(".r829-ph"), lineForPhoto, photos, name);   // Desk #944

    const body = document.createElement("div");
    body.className = "r829-body";
    body.id = bodyId;
    [...g.children].forEach((c) => { if (!c.classList.contains("cart-group-head")) body.appendChild(c); });
    g.appendChild(head);
    g.appendChild(body);

    const paint = () => {
      const isOpen = OPEN.has(key);
      g.classList.toggle("is-open", isOpen);
      body.hidden = !isOpen;
      head.setAttribute("aria-expanded", String(isOpen));
      head.setAttribute("aria-label", t(isOpen ? "Hide the lines of {name}" : "Show the lines of {name}", { name }));
    };
    head.addEventListener("click", () => {
      // keep the header where the finger is: measure, toggle, then scroll back by however much it moved
      const before = head.getBoundingClientRect().top;
      if (OPEN.has(key)) OPEN.delete(key); else OPEN.add(key);
      paint();
      const moved = head.getBoundingClientRect().top - before;
      if (moved) window.scrollBy(0, moved);
    });
    paint();

    // the code and real colour circles, once the store read answers (the header works without them)
    productFacts(accountId).then((facts) => {
      const f = facts.get(pid);
      if (!f || !head.isConnected) return;
      const c = head.querySelector(".r829-code");
      if (f.code && c) { c.textContent = f.code; c.hidden = false; }
      head.querySelectorAll(".r829-dots i").forEach((dot) => {
        if (dot.style.background) return;
        const hex = f.colours.find((x) => x.name === dot.dataset.c)?.hex;
        if (hex) dot.style.background = hex;
      });
    }).catch(() => {});
  }
  if (lang() === "ar") list.classList.add("r829-rtl");
  return made;
}

/** Which cards are open (for the gate). */
export function openCards() { return [...OPEN]; }
