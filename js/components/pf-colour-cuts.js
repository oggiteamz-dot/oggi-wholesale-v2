// OGGI Wholesale v2 — colour order and see-through pictures inside the full product editor.   13 Dec 2026, Desk #823
//
// Hadi (13 Dec, 00:21 and 14:54): each colour shows as its own see-through picture, in the wholesaler's order, and
// "make sure the views are able to build this". Quick add already made cut-outs on a NEW product; the full editor —
// where every existing product is changed — could neither reorder its colours nor give them a cut-out. Worse, it
// rebuilt the colours in database order, so saving any product rewrote its colour order at random (fixed in
// product-form.js by sorting the variants on colorRank before the colours are rebuilt).
//
// Per colour row this adds:   ↑ ↓   (the order buyers see — saved with the product)
//                             a see-through tile + "Make see-through" / "Upload my own" / "Remove"
// On a product that already exists a cut-out is saved at once. On a new product it waits, and is saved right after
// the product is created (applyPendingCuts, called from the form's save).
import { pic } from "../lib/pics.js";   // Desk #944: the right size of a picture for its place
import { esc } from "../lib/utils.js";
import { t } from "../lib/i18n.js";
import { toast } from "./toast.js";
import { makeCutout } from "../lib/auto-cutout.js";
// The data module is loaded only when a cut-out is saved: product-form.js stays free of the network on import
// (checks/check_edit_saves_what_it_shows.mjs renders the form with no database at all).
const data = () => import("../data/cutouts.js");
const saveColourCutout = async (...a) => (await data()).saveColourCutout(...a);
const setColourCutoutUrl = async (...a) => (await data()).setColourCutoutUrl(...a);
const widOfProduct = async (...a) => (await data()).widOfProduct(...a);
import "../lib/store-builder-ar.js";

const key = (s) => String(s ?? "").trim().toLowerCase();

function ensureStyles() {
  if (document.getElementById("store-builder-css")) return;
  const l = document.createElement("link");
  l.id = "store-builder-css";
  l.rel = "stylesheet";
  l.href = "css/store-builder.css";
  document.head.appendChild(l);
}

/** Variants in the wholesaler's colour order (colorRank), the rest after in the order they came. Stable. */
export function sortByColourRank(variants) {
  const list = Array.isArray(variants) ? variants : [];
  const rankOf = new Map();
  list.forEach((v) => {
    const r = Number(v?.colorRank);
    if (v?.colorRank == null || v.colorRank === "" || !Number.isFinite(r)) return;
    const k = key(v.color);
    rankOf.set(k, Math.min(rankOf.has(k) ? rankOf.get(k) : Infinity, r));
  });
  if (!rankOf.size) return list;
  return list.map((v, i) => ({ v, i, r: rankOf.has(key(v?.color)) ? rankOf.get(key(v.color)) : Infinity }))
    .sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.v);
}

/** Moves item i of a list by d (−1 up, +1 down) in place. Returns true if it moved. */
export function moveItem(list, i, d) {
  const j = i + d;
  if (!Array.isArray(list) || i < 0 || i >= list.length || j < 0 || j >= list.length) return false;
  list.splice(j, 0, list.splice(i, 1)[0]);
  return true;
}

/** The cut-out state of the form: colour id → { status: "saved"|"pending"|"working"|"busy"|"empty", url, blob } */
export function createCutState() { return new Map(); }

/** Edit mode: the cut-outs the product already has, matched to the rebuilt colours by name. */
export function seedCuts(state, colours, variants) {
  for (const c of colours || []) {
    const v = (variants || []).find((x) => key(x.color) === key(c.name) && x.cutoutUrl);
    if (v) state.set(c.id, { status: "saved", url: v.cutoutUrl, savedAs: key(c.name) });
  }
}

/**
 * Edit mode: each colour opens with ITS photos ticked (the photos its variants carry, in their order). The editor used
 * to open every colour with none, and Save wrote "none" back — an edit emptied every colour's pictures. A colour whose
 * variants carry no photo stays empty; photos are matched by address, so nothing is guessed.
 */
export function seedColourPhotos(colours, photos, variants) {
  if (!Array.isArray(variants) || !variants.length) return;
  for (const c of colours || []) {
    if (Array.isArray(c.photoIds) && c.photoIds.length) continue;
    const urls = [];
    for (const v of variants) {
      if (key(v.color) !== key(c.name)) continue;
      for (const u of [v.imageUrl, ...(Array.isArray(v.images) ? v.images : [])]) {
        const s = String(u || "").trim();
        if (s && !urls.includes(s)) urls.push(s);
      }
    }
    const ids = urls.map((u) => (photos || []).find((p) => p.url === u)?.id).filter(Boolean);
    if (ids.length) { c.photoIds = ids; c.photoId = ids[0]; }
  }
}

async function photoBlob(ph) {
  if (!ph) return null;
  if (ph.file) return ph.file;
  if (!ph.url) return null;
  try { const r = await fetch(ph.url, { mode: "cors" }); return r.ok ? await r.blob() : null; } catch { return null; }
}

/**
 * Adds the order arrows and the see-through block to one colour row.
 * ctx: { colours, photos, state, productId: () => id|null, repaint: () => void }
 */
export function decorateColourRow(row, c, idx, ctx) {
  ensureStyles();
  const { colours, state } = ctx;
  const tools = row.querySelector(".pb-colour-tools");
  if (tools && colours.length > 1) {
    const mv = document.createElement("span");
    mv.className = "pf-move";
    mv.innerHTML = `<button type="button" class="btn btn-secondary btn-sm" data-mv="-1" aria-label="${esc(t("Move this colour up"))}" title="${esc(t("Move this colour up"))}" ${idx === 0 ? "disabled" : ""}>↑</button>
      <button type="button" class="btn btn-secondary btn-sm" data-mv="1" aria-label="${esc(t("Move this colour down"))}" title="${esc(t("Move this colour down"))}" ${idx === colours.length - 1 ? "disabled" : ""}>↓</button>`;
    mv.querySelectorAll("[data-mv]").forEach((b) => b.addEventListener("click", () => {
      if (moveItem(colours, idx, Number(b.dataset.mv))) ctx.repaint();
    }));
    tools.prepend(mv);
  }

  const e = state.get(c.id);
  const box = document.createElement("div");
  box.className = "pf-cut";
  box.setAttribute("data-testid", "pf-cut");
  const has = e && (e.status === "saved" || e.status === "pending");
  const pid = ctx.productId();
  box.innerHTML = `<span class="pf-cut-tile">${has ? `<img src="${esc(pic(e.url, "thumb"))}" alt="">` : e?.status === "working" ? `<span>${esc(t("Working…"))}</span>` : `<span>${esc(t("No see-through picture"))}</span>`}</span>
    <button type="button" class="btn btn-secondary btn-sm" data-cut="auto">${esc(has ? t("Make it again") : t("Make see-through"))}</button>
    <label class="btn btn-secondary btn-sm"><input type="file" accept="image/png,image/webp" hidden data-cut="own"><span>${esc(t("Upload my own"))}</span></label>
    ${has ? `<button type="button" class="btn btn-danger-quiet btn-sm" data-cut="x">${esc(t("Remove"))}</button>` : ""}
    <span class="pf-cut-note${e?.status === "busy" || e?.status === "empty" ? " is-bad" : ""}">${esc(
      e?.status === "pending" ? t("Saved with the product when you press Create.")
      : e?.status === "saved" ? (pid ? t("Buyers see this instead of a colour dot.") : "")
      : e?.status === "busy" ? t("The photo's background is busy. Use a photo on a plain background, or upload your own see-through picture.")
      : e?.status === "empty" ? t("The item could not be told apart from its background. Upload your own see-through picture.")
      : t("A see-through picture of this colour — buyers see it instead of a dot."))}</span>`;
  row.appendChild(box);

  const keep = async (blob) => {
    const id = ctx.productId();
    if (!id) { state.set(c.id, { status: "pending", blob, url: URL.createObjectURL(blob) }); ctx.repaint(); return; }
    const wid = await widOfProduct(id);
    const r = await saveColourCutout(wid, id, c.name, blob);
    if (!r.ok) { toast(t("The see-through picture could not be saved."), { type: "error" }); state.delete(c.id); ctx.repaint(); return; }
    state.set(c.id, { status: "saved", url: r.url, savedAs: key(c.name) });
    toast(t("See-through picture saved."), { type: "success" });
    ctx.repaint();
  };

  box.querySelector('[data-cut="auto"]').addEventListener("click", () => makeFor(c, ctx, keep));
  box.querySelector('[data-cut="own"]').addEventListener("change", (ev) => {
    const f = ev.target.files?.[0];
    if (f) keep(f);
  });
  box.querySelector('[data-cut="x"]')?.addEventListener("click", async () => {
    const id = ctx.productId();
    if (id && e?.status === "saved") {
      const r = await setColourCutoutUrl(id, c.name, null);
      if (!r.ok) { toast(t("Could not remove it. Try again."), { type: "error" }); return; }
    }
    state.delete(c.id);
    ctx.repaint();
  });
}

async function makeFor(c, ctx, keep) {
  const ph = (c.photoIds || []).map((id) => ctx.photos.find((p) => p.id === id)).find(Boolean)
    || (c.photoId ? ctx.photos.find((p) => p.id === c.photoId) : null);
  if (!ph) { toast(t("Give this colour a photo first."), { type: "warning" }); return false; }
  ctx.state.set(c.id, { status: "working" });
  ctx.repaint();
  const blob = await photoBlob(ph);
  const r = blob ? await makeCutout(blob) : { ok: false, reason: "unreadable" };
  if (!r.ok) { ctx.state.set(c.id, { status: r.reason === "busy" ? "busy" : "empty" }); ctx.repaint(); return false; }
  await keep(r.blob);
  return true;
}

/** "Make see-through pictures for every colour" — skips colours that already have one or have no photo. */
export function allCutsButton(ctx) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn btn-secondary btn-sm pf-allcuts";
  b.setAttribute("data-testid", "pf-allcuts");
  b.textContent = t("Make see-through pictures for every colour");
  b.addEventListener("click", async () => {
    b.disabled = true;
    let made = 0, missed = 0;
    for (const c of [...ctx.colours]) {
      const e = ctx.state.get(c.id);
      if (e && (e.status === "saved" || e.status === "pending")) continue;
      const ok = await makeFor(c, ctx, async (blob) => {
        const id = ctx.productId();
        if (!id) { ctx.state.set(c.id, { status: "pending", blob, url: URL.createObjectURL(blob) }); return; }
        const r = await saveColourCutout(await widOfProduct(id), id, c.name, blob);
        if (r.ok) ctx.state.set(c.id, { status: "saved", url: r.url, savedAs: key(c.name) });
        else ctx.state.delete(c.id);
      });
      if (ok) made++; else missed++;
    }
    b.disabled = false;
    ctx.repaint();
    toast(missed ? t("{made} made, {missed} need your own picture.", { made, missed }) : t("{made} made.", { made }), { type: missed ? "warning" : "success" });
  });
  return b;
}

/**
 * After the product is saved: new cut-outs are uploaded, and a colour that was renamed keeps the cut-out it had
 * (its variants are new rows, so the address is written onto them). Returns how many colours were written.
 */
export async function applyPendingCuts(state, colours, productId) {
  if (!productId || !state?.size) return 0;
  let wid = null, n = 0;
  for (const c of colours || []) {
    const e = state.get(c.id);
    if (!e) continue;
    if (e.status === "pending" && e.blob) {
      wid = wid || await widOfProduct(productId);
      const r = await saveColourCutout(wid, productId, c.name, e.blob);
      if (r.ok) { state.set(c.id, { status: "saved", url: r.url, savedAs: key(c.name) }); n++; }
    } else if (e.status === "saved" && e.url && e.savedAs !== key(c.name)) {
      const r = await setColourCutoutUrl(productId, c.name, e.url);
      if (r.ok) { e.savedAs = key(c.name); n++; }
    }
  }
  return n;
}
