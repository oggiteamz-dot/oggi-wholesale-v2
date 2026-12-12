// OGGI Wholesale v2 — colours in the wholesaler's order, and each colour as its own picture.
//
// 13 Dec 2026, Desk #778 follow-up. Hadi, on a series item: "The colours are written again, they're not shown. I want
// each colour to be programmed as its own image, and the wholesaler ... to say: this is the first colour, this is the
// second colour, this is the third."
//
// Two facts the app did not have:
//   1. An ORDER. The buyer read sorts variants by id, which is random, so colours (and the packs built on them) came
//      out in any order. The order now lives on each variant as extra_attrs.colorRank (0 = the first colour), written
//      when the product is created (products-admin.js) and settable later.
//   2. A PICTURE per pack. A pack of one colour shows that colour's photo; a pack holding several colours (one size in
//      every colour, the full series, a mixed carton) shows a small mosaic of its colours' photos.
//
// Pure: no DOM, no network (its Arabic lines are added from colour-order-ar.js). checks/check_colour_order.mjs runs it.
import "./colour-order-ar.js";

const key = (c) => String(c ?? "").trim().toLowerCase();

/** colour (lower-case) → its rank. Ranked colours by their rank; unranked ones after them, in the order first seen. */
export function colourRanks(product) {
  const ranked = new Map();
  const seen = [];
  for (const v of product?.variants || []) {
    const k = key(v.color);
    if (!k) continue;
    if (!seen.includes(k)) seen.push(k);
    const r = Number(v.colorRank);
    if (v.colorRank != null && v.colorRank !== "" && Number.isFinite(r)) {
      ranked.set(k, Math.min(ranked.has(k) ? ranked.get(k) : Infinity, r));
    }
  }
  const out = new Map();
  const byRank = [...ranked.entries()].sort((a, b) => a[1] - b[1]).map(([k]) => k);
  byRank.forEach((k, i) => out.set(k, i));
  seen.filter((k) => !ranked.has(k)).forEach((k, i) => out.set(k, byRank.length + i));
  return out;
}

/** The product with its colours in the wholesaler's order (a copy; the original is not touched). */
export function orderColours(product) {
  if (!product || !Array.isArray(product.colors) || product.colors.length < 2) return product;
  const ranks = colourRanks(product);
  const pos = (c) => (ranks.has(key(c?.name)) ? ranks.get(key(c?.name)) : 1e6);
  const colors = product.colors.map((c, i) => ({ c, i })).sort((a, b) => pos(a.c) - pos(b.c) || a.i - b.i).map((x) => x.c);
  return { ...product, colors };
}

const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "XXXL", "4XL", "5XL"];
const sizePos = (s) => {
  const i = SIZE_ORDER.indexOf(String(s || "").trim().toUpperCase());
  if (i >= 0) return i;
  const n = parseFloat(s);
  return Number.isFinite(n) ? 100 + n : 1000;
};

/** Packs in a sensible order: one-colour packs by the colour order; one-size packs by size (S → XXL); the rest after. */
export function orderPacks(product, packs) {
  const list = Array.isArray(packs) ? packs.slice() : [];
  if (list.length < 2) return list;
  const ranks = colourRanks(product);
  const colourOf = (p) => {
    if (p.color) return key(p.color);
    const cs = [...new Set((p.components || []).map((c) => key(c.color)).filter(Boolean))];
    return cs.length === 1 ? cs[0] : null;
  };
  const sizeOf = (p) => {
    const ss = [...new Set((p.components || []).map((c) => String(c.size || "").trim()).filter(Boolean))];
    return ss.length === 1 ? ss[0] : null;
  };
  const score = (p) => {
    const c = colourOf(p);
    if (c != null && ranks.has(c)) return [0, ranks.get(c)];
    const s = sizeOf(p);
    if (s != null) return [1, sizePos(s)];
    return [2, 0];
  };
  return list.map((p, i) => ({ p, i, s: score(p) }))
    .sort((a, b) => a.s[0] - b.s[0] || a.s[1] - b.s[1] || a.i - b.i)
    .map((x) => x.p);
}

/** The first photo of one colour, or null. */
export function photoOfColour(product, colour) {
  const map = product?.imagesByColor;
  if (map && typeof map.get === "function") {
    for (const [c, urls] of map) if (key(c) === key(colour) && urls && urls[0]) return urls[0];
  }
  const v = (product?.variants || []).find((x) => key(x.color) === key(colour) && (x.imageUrl || (x.images || [])[0]));
  return v ? (v.imageUrl || v.images[0]) : null;
}

/** The pictures for one pack: its colour's photo, or up to four of its colours' photos, in the colour order. */
export function packPhotos(product, pack, max = 4) {
  if (!pack) return [];
  if (pack.color) {
    const u = photoOfColour(product, pack.color);
    return u ? [u] : [];
  }
  const ranks = colourRanks(product);
  const colours = [...new Set((pack.components || []).map((c) => key(c.color)).filter(Boolean))]
    .sort((a, b) => (ranks.get(a) ?? 1e6) - (ranks.get(b) ?? 1e6));
  const out = [];
  for (const c of colours) {
    const u = photoOfColour(product, c);
    if (u && !out.includes(u)) out.push(u);
    if (out.length >= max) break;
  }
  return out;
}

/** colour → rank for a product being created: the order its colours first appear in the draft (0, 1, 2 …). */
export function rankFor(variants, colour) {
  const order = [];
  for (const v of variants || []) {
    const k = key(v?.color);
    if (k && !order.includes(k)) order.push(k);
  }
  const i = order.indexOf(key(colour));
  return i >= 0 ? i : null;
}

/** The packs a quick-add "way of selling" makes, as { name, color, cells:[{colour,size,qty}] } — pure, so it is tested.
 *  mode: "open" | "ratio" (curve per size, one pack per colour) | "by-colour" | "by-size" | "series". */
export function packsForSelling(mode, colours, sizes, curve = {}) {
  const cs = (colours || []).filter(Boolean);
  const ss = (sizes || []).filter(Boolean);
  if (mode === "ratio") {
    const w = ss.map((s) => Math.max(0, Math.floor(Number(curve[s] ?? 1)) || 0));
    if (!w.some((n) => n > 0)) return [];
    const label = w.join("-");
    return cs.map((c) => ({ name: `Series ${label}`, color: c, cells: ss.map((s, i) => ({ colour: c, size: s, qty: w[i] })).filter((x) => x.qty > 0) }));
  }
  if (mode === "by-colour") return cs.map((c) => ({ name: "Colour pack", color: c, cells: ss.map((s) => ({ colour: c, size: s, qty: 1 })) }));
  if (mode === "by-size") return ss.map((s) => ({ name: `Size ${s} — every colour`, color: null, cells: cs.map((c) => ({ colour: c, size: s, qty: 1 })) }));
  return [];   // open: no packs; series: the app's own trigger makes the one full-series pack
}

// ------------------------------------------------- 13 Dec 2026, 00:40, Desk #778 --
// Hadi, on a video of the MyStories/Moow wholesale app: "the colours aren't really colour blotches — they are
// transparent images of the actual colours." Each colour can carry a CUT-OUT: the garment alone on a see-through
// background (extra_attrs.cutoutUrl on its variants). Where a colour has one, the app shows it instead of a dot.

/** The cut-out of one colour, or null. */
export function cutoutOf(product, colour) {
  const v = (product?.variants || []).find((x) => key(x.color) === key(colour) && x.cutoutUrl);
  return v ? v.cutoutUrl : null;
}

/** What to show for a colour, best first: its cut-out, else its photo, else nothing (the caller draws the dot). */
export function colourPicture(product, colour) {
  const cut = cutoutOf(product, colour);
  if (cut) return { url: cut, kind: "cut" };
  const ph = photoOfColour(product, colour);
  if (ph) return { url: ph, kind: "photo" };
  return { url: null, kind: "dot" };
}

/** The cut-outs of a pack's colours, in the colour order (one for a one-colour pack). */
export function packCutouts(product, pack, max = 4) {
  if (!pack) return [];
  const colours = pack.color
    ? [key(pack.color)]
    : [...new Set((pack.components || []).map((c) => key(c.color)).filter(Boolean))];
  const ranks = colourRanks(product);
  colours.sort((a, b) => (ranks.get(a) ?? 1e6) - (ranks.get(b) ?? 1e6));
  const out = [];
  for (const c of colours) {
    const u = cutoutOf(product, c);
    if (u && !out.includes(u)) out.push(u);
    if (out.length >= max) break;
  }
  return out;
}

/** Does this product have a cut-out for at least one colour? */
export function hasCutouts(product) {
  return (product?.variants || []).some((v) => v.cutoutUrl);
}
