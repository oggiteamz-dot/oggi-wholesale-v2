// OGGI Wholesale v2 — a see-through cut-out of a product photo, made in the browser.     13 Dec 2026, Desk #778
//
// Hadi wants each colour shown as the item itself on a see-through background, not a colour dot (his video of the
// MyStories/Moow app). Wholesale photos are very often taken on a plain background — a white sheet, a grey wall,
// a studio sweep — and for those the background can be taken away right here, with no server and no AI:
//
//   1. the photo is drawn small (max 640px),
//   2. its border is read: if most of it is ONE plain colour, that colour is the background; if not (a street, a
//      garden, a model in a room) we stop and say so — a bad automatic cut-out is worse than the photo,
//   3. every pixel close to that colour AND joined to the border is cleared (a flood fill, so a white shirt on a
//      white sheet keeps its inside),
//   4. the edge is softened by one pixel, the result is cropped to the item and saved as WebP (PNG where the browser
//      cannot write WebP) with its transparency.
//
// Photos on busy backgrounds get their cut-out from tools/make_cutouts.py (garment-only AI cut-outs, run for a whole
// store) or the wholesaler adds his own. The pure parts are exported for checks/check_cutouts.mjs.

export const MAX_SIDE = 640;
export const PLAIN_SHARE = 0.82;      // this share of the border must be the background colour …
export const TOLERANCE = 34;          // … within this colour distance

/** Colour distance (simple RGB, weighted toward green as the eye is). */
export function dist(r1, g1, b1, r2, g2, b2) {
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt(0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db) * 1.4;
}

/** The background colour from the border pixels, and whether the border is plain enough to trust. */
export function readBorder(data, w, h) {
  const px = [];
  const take = (x, y) => { const i = (y * w + x) * 4; px.push([data[i], data[i + 1], data[i + 2]]); };
  for (let x = 0; x < w; x++) { take(x, 0); take(x, h - 1); }
  for (let y = 1; y < h - 1; y++) { take(0, y); take(w - 1, y); }
  const med = [0, 1, 2].map((k) => { const v = px.map((p) => p[k]).sort((a, b) => a - b); return v[v.length >> 1]; });
  const close = px.filter((p) => dist(p[0], p[1], p[2], med[0], med[1], med[2]) < TOLERANCE).length;
  return { bg: med, share: close / px.length, plain: close / px.length >= PLAIN_SHARE };
}

/**
 * The alpha mask: 0 for background joined to the border, 255 for the item, a soft step at the edge.
 * Pure (arrays in, array out) so it is tested without a browser.
 */
export function maskFrom(data, w, h, bg, tol = TOLERANCE) {
  const n = w * h;
  const isBg = new Uint8Array(n);
  const near = (i) => dist(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], bg[0], bg[1], bg[2]) < tol;
  const stack = [];
  const seed = (i) => { if (!isBg[i] && near(i)) { isBg[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w, y = (i / w) | 0;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (y > 0) seed(i - w);
    if (y < h - 1) seed(i + w);
  }
  const alpha = new Uint8Array(n);
  for (let i = 0; i < n; i++) alpha[i] = isBg[i] ? 0 : 255;
  // one-pixel soft edge: an item pixel next to background takes a middle value
  const soft = alpha.slice();
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    if (!alpha[i]) continue;
    if (!alpha[i - 1] || !alpha[i + 1] || !alpha[i - w] || !alpha[i + w]) soft[i] = 170;
  }
  return soft;
}

/** One item is one piece. Keeps the biggest piece (drops stray specks) and says what share of the item it held: a
 *  collage leaves many big pieces once its frame is gone, a garment leaves one. */
export const ONE_PIECE = 0.85;
export function mainPiece(alpha, w, h) {
  const n = w * h;
  const lab = new Int32Array(n);
  let next = 0, best = 0, bestSize = 0, total = 0;
  const stack = [];
  for (let i = 0; i < n; i++) {
    if (!alpha[i] || lab[i]) continue;
    next++; let size = 0; lab[i] = next; stack.push(i);
    while (stack.length) {
      const j = stack.pop(); size++;
      const x = j % w, y = (j / w) | 0;
      if (x > 0 && alpha[j - 1] && !lab[j - 1]) { lab[j - 1] = next; stack.push(j - 1); }
      if (x < w - 1 && alpha[j + 1] && !lab[j + 1]) { lab[j + 1] = next; stack.push(j + 1); }
      if (y > 0 && alpha[j - w] && !lab[j - w]) { lab[j - w] = next; stack.push(j - w); }
      if (y < h - 1 && alpha[j + w] && !lab[j + w]) { lab[j + w] = next; stack.push(j + w); }
    }
    total += size;
    if (size > bestSize) { bestSize = size; best = next; }
  }
  const out = alpha.slice();
  for (let i = 0; i < n; i++) if (lab[i] !== best) out[i] = 0;
  return { alpha: out, share: total ? bestSize / total : 0 };
}

/** The box around the item, or null when there is no item. */
export function boxOf(alpha, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1, count = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (alpha[y * w + x] > 40) { count++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return count ? { x0, y0, x1, y1, share: count / (w * h), fill: count / ((x1 - x0 + 1) * (y1 - y0 + 1)) } : null;
}

/** Is the result worth showing? Too little item = the fill ate it; nearly all item = nothing was removed; an item
 *  that fills its own box like a rectangle is a PHOTO (a collage on a plain frame), not a garment. */
export function usable(box) {
  return !!box && box.share >= 0.03 && box.share <= 0.9 && !(box.fill > 0.93);
}

function canvasType() {
  try {
    const c = document.createElement("canvas"); c.width = c.height = 1;
    if (c.toDataURL("image/webp").startsWith("data:image/webp")) return "image/webp";
  } catch { /* PNG then */ }
  return "image/png";
}

/**
 * Makes the cut-out of one photo.
 * @param {File|Blob} file
 * @returns {Promise<{ok:true, blob:Blob, url:string, type:string} | {ok:false, reason:"busy"|"empty"|"unreadable"}>}
 */
export async function makeCutout(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { return { ok: false, reason: "unreadable" }; }
  const s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * s)), h = Math.max(1, Math.round(bmp.height * s));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const img = g.getImageData(0, 0, w, h);
  const border = readBorder(img.data, w, h);
  if (!border.plain) return { ok: false, reason: "busy" };
  const piece = mainPiece(maskFrom(img.data, w, h, border.bg), w, h);
  if (piece.share < ONE_PIECE) return { ok: false, reason: "empty" };   // several big pieces: a collage, not one item
  const alpha = piece.alpha;
  const box = boxOf(alpha, w, h);
  if (!usable(box)) return { ok: false, reason: "empty" };
  for (let i = 0; i < w * h; i++) img.data[i * 4 + 3] = alpha[i];
  g.putImageData(img, 0, 0);
  const pad = Math.round(Math.max(box.x1 - box.x0, box.y1 - box.y0) * 0.04);
  const cx0 = Math.max(0, box.x0 - pad), cy0 = Math.max(0, box.y0 - pad);
  const cw = Math.min(w, box.x1 + pad + 1) - cx0, ch = Math.min(h, box.y1 + pad + 1) - cy0;
  const out = document.createElement("canvas"); out.width = cw; out.height = ch;
  out.getContext("2d").drawImage(c, cx0, cy0, cw, ch, 0, 0, cw, ch);
  const type = canvasType();
  const blob = await new Promise((r) => out.toBlob(r, type, 0.9));
  if (!blob) return { ok: false, reason: "unreadable" };
  return { ok: true, blob, url: URL.createObjectURL(blob), type };
}
