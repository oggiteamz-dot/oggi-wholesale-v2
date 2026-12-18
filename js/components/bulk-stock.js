// OGGI Wholesale v2 — how much of each?  Series × boxes.                     17 Dec 2026, Desk #937
//
// Hadi, on the call after Recording 168: "We put in: this is how much we have, this is the ratio, this is the
// multiplier." … "Yes, and if they have a different ratio for the next colour, they just change the ratio."
// Recording 168 (19:02–19:30, 21:22–21:45): type the series once, times the number of boxes, duplicate it to the next
// colour, and compare the total with the invoice; one box short? take 1 off that size.
//
//   Pieces on the invoice [240]   ▓▓▓▓▓▓▓▓░░ 180 of 240
//   ● Black    36 [1] 37 [2] 38 [2] 39 [1]   × [10] boxes  = 60     [Copy to Navy ↓] [Copy to all]
//
// It only FILLS the form's own cells; every size stays editable by hand below, and the counter adds up those cells —
// so a size changed by hand is counted. The invoice check warns, it never blocks: sometimes the invoice is wrong.
import { esc } from "../lib/utils.js";

const whole = (v) => { const n = parseInt(String(v ?? "").replace(/[^0-9]/g, ""), 10); return Number.isFinite(n) && n > 0 ? n : 0; };

/** Series × boxes → pieces per size. Sizes the series does not name get 0. */
export function seriesTimesBoxes(series, boxes, sizes) {
  const b = whole(boxes);
  return Object.fromEntries((sizes || []).map((s) => [s, whole(series?.[s]) * b]));
}

/** What the invoice line says: { state: "none"|"short"|"ok"|"over", diff, text } */
export function invoiceState(entered, invoice) {
  const inv = whole(invoice);
  if (!inv) return { state: "none", diff: 0, text: `${entered} piece${entered === 1 ? "" : "s"}` };
  const diff = inv - entered;
  if (diff === 0) return { state: "ok", diff, text: `${entered} of ${inv} — matches the invoice` };
  return diff > 0
    ? { state: "short", diff, text: `${entered} of ${inv} — ${diff} still to enter` }
    : { state: "over", diff, text: `${entered} of ${inv} — ${-diff} too many` };
}

/**
 * @param {object} o
 * @param {() => Array} o.colours   the form's colours ({ id, name, hex, sizes, cells })
 * @param {"qty"|"add"|(() => "qty"|"add")} o.field  which number of a cell it fills: opening stock, or pieces to add on an edit.
 *   A function since Desk #942: a new product becomes an edit the moment it is first saved.
 * @param {() => void} o.onFill     redraw the form's own cells
 * @param {() => void} o.onCount    the total or the invoice changed
 */
export function createBulkStock({ colours, field: fieldOf = "qty", onFill = () => {}, onCount = () => {} }) {
  const el = document.createElement("div");
  el.className = "bks";
  el.setAttribute("data-testid", "bulk-stock");
  const series = new Map();      // colour id -> { ratio: {size: n}, boxes }
  let invoice = "";
  const field = () => (typeof fieldOf === "function" ? fieldOf() : fieldOf);
  const of = (c) => { if (!series.has(c.id)) series.set(c.id, { ratio: {}, boxes: "" }); return series.get(c.id); };
  const piecesOf = (c) => c.sizes.reduce((n, s) => n + (Number(c.cells[s]?.[field()]) || 0), 0);
  const entered = () => colours().reduce((n, c) => n + piecesOf(c), 0);

  function fill(c) {
    const s = of(c);
    const ready = whole(s.boxes) && c.sizes.some((z) => whole(s.ratio[z]));
    if (!ready && !s.filled) return;      // nothing typed here yet: the cells are the person's own, leave them
    s.filled = !!ready;                   // emptied again: what this box put in the cells goes with it
    const got = seriesTimesBoxes(s.ratio, s.boxes, c.sizes);
    c.sizes.forEach((z) => { c.cells[z] = { ...(c.cells[z] || { sku: "", barcode: "" }), [field()]: got[z] }; });
  }
  function copy(from, to) {
    const a = of(from);
    to.forEach((c) => { series.set(c.id, { ratio: { ...a.ratio }, boxes: a.boxes }); fill(c); });
    onFill();
    paint();
  }

  function paintCount() {
    const st = invoiceState(entered(), invoice);
    const line = el.querySelector(".bks-count");
    if (!line) return;
    line.dataset.state = st.state;
    line.querySelector("span").textContent = st.text;
    const inv = whole(invoice);
    line.querySelector("i").style.width = inv ? `${Math.min(100, Math.round((entered() / inv) * 100))}%` : "0%";
    colours().forEach((c) => { const t = el.querySelector(`[data-bks-total="${c.id}"]`); if (t) t.textContent = `= ${piecesOf(c)}`; });
    onCount();
  }

  function paint() {
    const list = colours().filter((c) => c.sizes.length);
    el.innerHTML = "";
    el.hidden = !list.length;
    if (!list.length) return;
    el.innerHTML = `
      <div class="bks-head">
        <div><strong>${field() === "add" ? "Add stock" : "How much of each?"}</strong>
          <p>Type one box — how many of each size — and how many boxes. Optional: you can sell without entering any.</p></div>
        <label class="bks-inv"><span>Pieces on the invoice</span>
          <input class="input" data-bks-invoice inputmode="numeric" autocomplete="off" placeholder="e.g. 240" value="${esc(invoice)}"></label>
      </div>
      <div class="bks-count" data-state="none" role="status"><b><i></i></b><span></span></div>
      <div class="bks-rows"></div>`;
    el.querySelector("[data-bks-invoice]").addEventListener("input", (e) => { invoice = e.target.value; paintCount(); });
    const rows = el.querySelector(".bks-rows");
    list.forEach((c, i) => {
      const s = of(c);
      const next = list[i + 1];
      const row = document.createElement("div");
      row.className = "bks-row";
      row.dataset.bksColour = c.id;
      row.innerHTML = `
        <div class="bks-name"><span class="pb-colour-dot" style="background:${esc(c.hex)}"></span><strong>${esc(c.name || "Unnamed colour")}</strong></div>
        <div class="bks-series" role="group" aria-label="One box of ${esc(c.name || "this colour")}">${c.sizes.map((z) => `
          <label><span>${esc(z)}</span><input class="input" data-size="${esc(z)}" inputmode="numeric" autocomplete="off" placeholder="0" value="${esc(s.ratio[z] ?? "")}"></label>`).join("")}</div>
        <div class="bks-mult"><span>×</span><input class="input" data-boxes inputmode="numeric" autocomplete="off" placeholder="0" value="${esc(s.boxes)}" aria-label="Boxes of ${esc(c.name || "this colour")}"><span>boxes</span>
          <b data-bks-total="${esc(c.id)}">= ${piecesOf(c)}</b></div>
        ${list.length > 1 ? `<div class="bks-copy">${next ? `<button type="button" class="btn btn-secondary btn-sm" data-copy="next">Copy to ${esc(next.name || "the next colour")} ↓</button>` : ""}
          ${i === 0 && list.length > 2 ? `<button type="button" class="btn btn-ghost btn-sm" data-copy="all">Copy to all</button>` : ""}</div>` : ""}`;
      row.querySelectorAll("[data-size]").forEach((inp) => inp.addEventListener("input", () => {
        s.ratio[inp.dataset.size] = inp.value.replace(/[^0-9]/g, ""); fill(c); onFill(); paintCount(); }));
      row.querySelector("[data-boxes]").addEventListener("input", (e) => { s.boxes = e.target.value.replace(/[^0-9]/g, ""); fill(c); onFill(); paintCount(); });
      row.querySelector('[data-copy="next"]')?.addEventListener("click", () => copy(c, [next]));
      row.querySelector('[data-copy="all"]')?.addEventListener("click", () => copy(c, list.filter((x) => x !== c)));
      rows.appendChild(row);
    });
    paintCount();
  }

  /** The pieces went into stock: the boxes start empty again, so a second save cannot add them twice (Desk #942). */
  function reset() { series.clear(); invoice = ""; }

  return { el, paint, reset, paintCount, entered, check: () => invoiceState(entered(), invoice), invoice: () => whole(invoice), hasFocus: () => el.contains(document.activeElement) };
}
