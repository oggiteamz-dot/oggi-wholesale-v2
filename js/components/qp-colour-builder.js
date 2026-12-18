// OGGI Wholesale v2 — Quick add, colour by colour.                           13 Dec 2026, Desk #778 follow-up
//
// Hadi, 00:15: "I want each colour to be programmed as its own image, and the wholesaler to be able to, whenever he's
// creating the actual product, to say, okay, this is the first colour, this is the second colour, this is the third,
// and to program the whole thing."
//
// Two pieces mounted into the Quick add sheet (js/views/quick-product.js, inserted lines only):
//   mountColourCards — every chosen colour as a row: its own photo (tap the square: camera or gallery), its number in
//                      the order (Colour 1, 2, 3 …), ↑ ↓ to move it, ✕ to drop it. The order here is the order buyers see,
//                      because the colours are created in it and products-admin.js records it as colorRank.
//   mountSellPick    — "How do you sell it?" right in the sheet: Any amount · By series (the size curve) · By colour pack
//                      · By size pack · Full series. Create makes the product, the photos and the packs in one go
//                      (js/data/quick-product.js applyQuickSelling).
//
// State lives on the sheet's own `state` object: state.colours (the order), state.colourPhotos (Map colour→File),
// state.sell ({ mode, curve }).
import { pic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";
import { COMMON_COLOURS } from "../lib/quick-draft.js";
import { packsForSelling } from "../lib/colour-order.js";
import "../lib/colour-order-ar.js";
import { decorateCuts } from "./qp-cutouts.js";   // 13 Dec 2026, 00:40: each colour's see-through cut-out

function ensureStyles() {
  if (document.getElementById("qp-colours-css")) return;
  const l = document.createElement("link");
  l.id = "qp-colours-css";
  l.rel = "stylesheet";
  l.href = "css/qp-colours.css";
  document.head.appendChild(l);
}

const key = (c) => String(c || "").trim().toLowerCase();
const hexOf = (c) => (COMMON_COLOURS.find(([n]) => key(n) === key(c)) || [])[1] || "#c9c4bb";

/** One preview URL per File, made once and kept (so repaints do not leak object URLs). */
const previews = new WeakMap();
function previewOf(file) {
  if (!file) return null;
  if (!previews.has(file)) { try { previews.set(file, URL.createObjectURL(file)); } catch { return null; } }
  return previews.get(file);
}

export function ensureQuickState(state) {
  if (!(state.colourPhotos instanceof Map)) state.colourPhotos = new Map();
  if (!state.sell || typeof state.sell !== "object") state.sell = { mode: "open", curve: {} };
  if (!state.sell.curve) state.sell.curve = {};
  return state;
}

/**
 * @param {HTMLElement} host   the .qp-colour-cards slot
 * @param {object} state      the Quick add state
 * @param {Function} repaint  re-draws the whole sheet (keeps typed values)
 */
export function mountColourCards(host, state, repaint) {
  if (!host) return;
  ensureStyles();
  ensureQuickState(state);
  const list = state.colours || [];
  if (!list.length) { host.innerHTML = ""; host.closest(".qp-sheet")?.classList.remove("qp-has-cards"); return; }
  host.closest(".qp-sheet")?.classList.add("qp-has-cards");
  host.innerHTML = `
    <div class="qpc-head"><b>${esc(t("Your colours, in order"))}</b><span>${esc(t("Tap a square to add that colour's photo. ↑ ↓ set the order buyers see."))}</span></div>
    <ol class="qpc-list">${list.map((c, i) => {
      const f = state.colourPhotos.get(key(c));
      const u = previewOf(f);
      return `<li class="qpc-row" data-i="${i}">
        <button type="button" class="qpc-photo${u ? " has-photo" : ""}" data-photo="${i}" aria-label="${esc(t("Photo for {colour}", { colour: c }))}">
          ${u ? `<img src="${esc(pic(u, "thumb"))}" alt="">` : `<span class="qpc-plus" aria-hidden="true">＋</span><small>${esc(t("Photo"))}</small>`}
        </button>
        <span class="qpc-name"><i style="background:${esc(hexOf(c))}"></i><span><small>${esc(t("Colour {n}", { n: i + 1 }))}</small><b>${esc(t(c))}</b></span></span>
        <span class="qpc-moves">
          <button type="button" class="qpc-mv" data-up="${i}" aria-label="${esc(t("Move up"))}" ${i === 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="qpc-mv" data-down="${i}" aria-label="${esc(t("Move down"))}" ${i === list.length - 1 ? "disabled" : ""}>↓</button>
          <button type="button" class="qpc-mv is-x" data-x="${i}" aria-label="${esc(t("Remove"))}">✕</button>
        </span>
      </li>`;
    }).join("")}</ol>
    <input type="file" class="qpc-file" accept="image/*" hidden>
    <p class="qpc-note">${esc(t("{a} of {b} colours have a photo.", { a: list.filter((c) => state.colourPhotos.get(key(c))).length, b: list.length }))}</p>`;

  decorateCuts(host, state, repaint);   // 13 Dec 2026, 00:40: the cut-out line under each colour
  const file = host.querySelector(".qpc-file");
  let target = null;
  host.querySelectorAll("[data-photo]").forEach((b) => b.addEventListener("click", () => {
    target = list[Number(b.dataset.photo)];
    file.click();
  }));
  file.addEventListener("change", () => {
    const f = file.files && file.files[0];
    file.value = "";
    if (f && target) { state.colourPhotos.set(key(target), f); state.onPhoto?.(f); repaint(); }
  });
  const swap = (a, b) => { const x = list[a]; list[a] = list[b]; list[b] = x; repaint(); };
  host.querySelectorAll("[data-up]").forEach((b) => b.addEventListener("click", () => { const i = Number(b.dataset.up); if (i > 0) swap(i, i - 1); }));
  host.querySelectorAll("[data-down]").forEach((b) => b.addEventListener("click", () => { const i = Number(b.dataset.down); if (i < list.length - 1) swap(i, i + 1); }));
  host.querySelectorAll("[data-x]").forEach((b) => b.addEventListener("click", () => {
    const i = Number(b.dataset.x);
    state.colourPhotos.delete(key(list[i]));
    list.splice(i, 1);
    repaint();
  }));
}

const MODES = [
  ["open", "Any amount", "Buyers pick any number of each size and colour."],
  ["ratio", "By series", "One series = one colour in a set size mix, e.g. 1 S, 2 M, 1 L."],
  ["by-colour", "By colour pack", "One pack = one colour in every size."],
  ["by-size", "By size pack", "One pack = one size in every colour."],
  ["series", "Full series", "One pack = every colour in every size."],
];

/** What one unit of the chosen way of selling holds, in words — the line under the choices. */
export function sellSummary(mode, colours, sizes, curve = {}) {
  const packs = packsForSelling(mode, colours, sizes, curve);
  if (mode === "open") return t("No packs: buyers choose sizes and colours freely.");
  if (mode === "series") {
    const n = (colours || []).length * (sizes || []).length;
    return n ? t("One series = {n} pieces: every colour in every size.", { n }) : "";
  }
  if (!packs.length) return mode === "ratio" ? t("Give at least one size a number.") : "";
  const p = packs[0];
  const n = p.cells.reduce((s, c) => s + c.qty, 0);
  const line = mode === "by-size"
    ? (colours || []).join(", ")
    : p.cells.map((c) => `${c.size}${c.qty}`).join(" ");
  return t("{count} packs · each {n} pieces ({line})", { count: packs.length, n, line });
}

/**
 * @param {HTMLElement} host  the .qp-sell-pick slot
 */
export function mountSellPick(host, state, repaint) {
  if (!host) return;
  ensureStyles();
  ensureQuickState(state);
  const sizes = state.sizes || [];
  const s = state.sell;
  // A sensible starting curve: 1 of each, 2 of the second size (S1 M2 L1 …) — the trade's usual series.
  if (s.mode === "ratio") sizes.forEach((z, i) => { if (s.curve[z] == null) s.curve[z] = i === 1 && sizes.length > 2 ? 2 : 1; });
  host.innerHTML = `
    <div class="pf-label">${esc(t("How do you sell it?"))}</div>
    <div class="qpc-modes">${MODES.map(([k, l, d]) => `
      <button type="button" class="qpc-mode${s.mode === k ? " is-on" : ""}" data-mode="${k}"><b>${esc(t(l))}</b><span>${esc(t(d))}</span></button>`).join("")}
    </div>
    ${s.mode === "ratio" && sizes.length ? `<div class="qpc-curve" aria-label="${esc(t("Pieces of each size in one series"))}">${sizes.map((z) => `
      <label><span>${esc(z)}</span><input class="input" type="number" min="0" max="99" step="1" inputmode="numeric" data-size="${esc(z)}" value="${esc(String(s.curve[z] ?? 1))}"></label>`).join("")}
    </div>` : ""}
    <p class="qpc-sum" role="status">${esc(sellSummary(s.mode, state.colours, sizes, s.curve))}</p>
    <p class="qp-err" data-for="sell" hidden></p>`;
  host.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { s.mode = b.dataset.mode; repaint(); }));
  host.querySelectorAll("[data-size]").forEach((inp) => inp.addEventListener("input", () => {
    s.curve[inp.dataset.size] = Math.max(0, Math.floor(Number(inp.value) || 0));
    const sum = host.querySelector(".qpc-sum");
    if (sum) sum.textContent = sellSummary(s.mode, state.colours, sizes, s.curve);
  }));
}
