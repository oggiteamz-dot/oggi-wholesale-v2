// OGGI Wholesale v2 — the product page's packs as a "Packing unit" list (13 Dec 2026, 00:40, Desk #778).
//
// Hadi sent a video of the MyStories/Moow wholesale app: "Don't follow the design ... follow this layout, especially
// in the product page." There, under the product details, the packs are one short list:
//
//     Packing unit                                  ×12
//     2   [cut-out]  BLANC     €6  €14.50         −  +
//     ×12
//     1   [cut-out]  PYTHON    €6  €14.50         −  +
//
// and one button at the bottom puts everything chosen in the cart.
//
// This lays the order card's OWN pack rows out that way inside the store app. It moves elements; it builds no second
// buying path: every pack still goes into the cart through the row's own "Add pack" button (product-card.js), so
// prices, stock holds and quantity breaks stay exactly as they were. The buttons are hidden, and the one
// "Add to order" button presses them, one after another, for every row with a number.
import { t } from "../lib/i18n.js";
import { esc } from "../lib/utils.js";
import "../lib/sa-packing-units-ar.js";

/** Pieces in one pack, from its components. */
export function piecesIn(pack) {
  return (pack?.components || []).reduce((n, c) => n + (Number(c.qtyPerPack) || 0), 0);
}

/** "Navy" for a one-colour pack, otherwise the pack's own name. */
export function unitLabel(pack) {
  return pack?.color ? String(pack.color) : String(pack?.name || "");
}

/** "1×S / 2×M / 1×L" — the pieces of each size in one pack, sizes in their usual order. */
const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL"];
export function sizeLine(pack) {
  const by = new Map();
  for (const c of pack?.components || []) {
    const s = String(c.size || "—");
    by.set(s, (by.get(s) || 0) + (Number(c.qtyPerPack) || 0));
  }
  const pos = (s) => { const i = SIZE_ORDER.indexOf(s.toUpperCase()); return i >= 0 ? i : 100 + (parseFloat(s) || 0); };
  return [...by.entries()].sort((a, b) => pos(a[0]) - pos(b[0])).map(([s, n]) => `${n}×${s}`).join(" / ");
}

/** The one packing-content line every pack shares, or null when they differ. */
export function sharedContent(packs) {
  const lines = [...new Set((packs || []).map(sizeLine))];
  return lines.length === 1 && lines[0] ? lines[0] : null;
}

/** The header's ×N: only when every pack holds the same number of pieces. */
export function commonPieces(packs) {
  const ns = [...new Set((packs || []).map(piecesIn))];
  return ns.length === 1 && ns[0] > 0 ? ns[0] : null;
}

/** "3 packs · 21 pieces" for what is picked now. */
export function pickedSummary(picks) {
  const packs = picks.reduce((n, p) => n + p.n, 0);
  const pieces = picks.reduce((n, p) => n + p.n * p.pieces, 0);
  return { packs, pieces };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Lays out the card's pack rows as the packing-unit list.
 * @param {HTMLElement} card   the order card (renderProductCard)
 * @param {Array} packs        the same packs, in the same order, the card drew
 * @param {object} [o]
 * @param {boolean} [o.series] the product sells by the series (wording only)
 * @returns {boolean} whether the list was made
 */
export function mountPackingUnits(card, packs, { series = false } = {}) {
  const rows = [...card.querySelectorAll(".pc-pack-row")];
  if (!rows.length || rows.length !== (packs || []).length) return false;
  const section = rows[0].parentElement;
  section.classList.add("sa-units");
  section.setAttribute("data-testid", "sa-units");

  const common = commonPieces(packs);
  const head = document.createElement("div");
  head.className = "sa-units-head";
  head.innerHTML = `<b>${esc(t("Packing unit"))}</b>${common ? `<span class="sa-units-x" title="${esc(t("One pack is {n} pieces.", { n: common }))}">×${common}</span>` : ""}`;
  section.insertBefore(head, rows[0]);
  // Every pack the same inside (one series per colour)? Say what is in one pack once, under the header, as the video
  // does in its details table — and keep each row to the colour and its price.
  const shared = sharedContent(packs);
  if (shared) {
    const sub = document.createElement("p");
    sub.className = "sa-units-content";
    sub.innerHTML = `<span>${esc(t("Packing content"))}</span> <bdi>${esc(shared)}</bdi>`;
    head.after(sub);
    section.classList.add("is-same-content");
  }

  const controls = rows.map((row, i) => {
    const pack = packs[i];
    const pieces = piecesIn(pack);
    const input = row.querySelector("input");
    const minus = row.querySelectorAll(".pc-step-pack")[0];
    const plus = row.querySelectorAll(".pc-step-pack")[1];
    const add = [...row.querySelectorAll("button.btn-primary")].pop();
    const pic = row.querySelector(".pc-pack-pic");
    const info = row.querySelector(".pc-pack-head > div:not(.pc-pack-pic)") || [...row.children].find((c) => c.tagName === "DIV" && !c.classList.contains("pc-pack-head"));
    if (!input || !minus || !plus || !add || !info) return null;

    row.classList.add("sa-unit");
    const qty = document.createElement("div");
    qty.className = "sa-unit-qty";
    qty.innerHTML = `<small>×${pieces}</small>`;
    qty.insertBefore(input, qty.firstChild);
    input.setAttribute("inputmode", "numeric");
    const body = document.createElement("div");
    body.className = "sa-unit-body";
    body.innerHTML = `<b class="sa-unit-name">${esc(unitLabel(pack))}</b>`;
    body.appendChild(info);
    const headEl = row.querySelector(".pc-pack-head");
    row.insertBefore(qty, row.firstChild);
    if (pic) row.insertBefore(pic, qty.nextSibling);
    row.insertBefore(body, (pic || qty).nextSibling);
    if (headEl && !headEl.children.length) headEl.remove();
    add.classList.add("sa-unit-add");

    // Start at nothing, as in the video: the buyer counts up.
    input.value = "0";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return { row, pack, pieces, input, add };
  }).filter(Boolean);
  if (!controls.length) return false;

  const bar = document.createElement("div");
  bar.className = "sa-units-bar";
  bar.innerHTML = `<span class="sa-units-sum" aria-live="polite"></span><button type="button" class="sa-btn is-solid sa-units-go" data-testid="sa-units-go">${esc(t("Add to order"))}</button>`;
  section.appendChild(bar);
  const sum = bar.querySelector(".sa-units-sum");
  const go = bar.querySelector(".sa-units-go");

  const picks = () => controls.map((c) => ({ ...c, n: Math.max(0, parseInt(c.input.value, 10) || 0) }));
  function paint() {
    const s = pickedSummary(picks());
    sum.textContent = s.packs
      ? t(series ? "{packs} series · {pieces} pieces" : "{packs} packs · {pieces} pieces", s)
      : t("Pick how many of each colour");
    go.disabled = !s.packs;
    controls.forEach((c) => c.row.classList.toggle("is-picked", (parseInt(c.input.value, 10) || 0) > 0));
  }
  section.addEventListener("input", paint);
  section.addEventListener("click", (e) => { if (e.target.closest(".pc-step-pack")) setTimeout(paint, 0); });
  paint();

  go.addEventListener("click", async () => {
    const chosen = picks().filter((c) => c.n > 0);
    if (!chosen.length) return;
    go.disabled = true;
    go.textContent = t("Adding…");
    for (const c of chosen) {
      c.add.click();                       // the row's own Add pack: same price, stock and cart path as before
      for (let i = 0; i < 200 && c.add.disabled !== false; i++) await wait(50);
      for (let i = 0; i < 200 && c.add.disabled; i++) await wait(50);
      c.input.value = "0";
      c.input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    go.textContent = t("Added to your order");
    go.classList.add("is-done");
    await wait(1400);
    go.textContent = t("Add to order");
    go.classList.remove("is-done");
    paint();
  });
  return true;
}
