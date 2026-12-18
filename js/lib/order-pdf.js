// OGGI Wholesale v2 — an order as a PDF file (Desk #963, 18 Dec 2026)
//
// Hadi: the salesperson downloads the order and sends it on WhatsApp, no printer. "Print > Save as PDF" is a hunt on a
// phone, so the file is made here: each page is drawn on a canvas (the phone's own text engine, so Arabic joins and reads
// right) and the pages are wrapped in a PDF by hand. No library, nothing to download, works offline once open.
import { pic } from "./pics.js";
import { compareSizes } from "./size-order.js";

const W = 1240, H = 1754, S = 1.5, M = 72;            // A4 at 150 dpi, drawn at 1.5x so it stays sharp when zoomed
const INK = "#14211c", SOFT = "#5d6b65", LINE = "#e2e8e5", GREEN = "#00795a", WASH = "#f3f7f5";
const FONT = 'Inter, "Segoe UI", Roboto, "Noto Naskh Arabic", "Geeza Pro", Tahoma, Arial, sans-serif';

export const orderRef = (s) => String(s?.id || "").slice(0, 8).toUpperCase();
export const pieceCount = (s) => (s?.items || []).reduce((n, i) => n + Number(i.qty || 0), 0);

/** One row per product + colour (or per pack), with its sizes: how an order is read on paper. */
export function sheetRows(s) {
  const rows = new Map();
  (s?.items || []).forEach((i) => {
    const key = i.packLineId ? `p|${i.packLineId}` : `l|${i.productId}|${i.color || ""}|${i.unitPrice}|${i.buyerNote || ""}|${i.buyerVoice || ""}`;
    const r = rows.get(key) || { name: i.productName, sku: i.sku, imageUrl: i.imageUrl, pack: i.packLineId ? { name: i.packName, qty: i.packQty } : null, colours: new Map(), qty: 0, total: 0, units: new Set(), was: new Set(), note: "", voice: "" };
    if (!r.colours.has(i.color || "")) r.colours.set(i.color || "", []);
    r.colours.get(i.color || "").push({ size: i.size || "", qty: Number(i.qty) });
    r.qty += Number(i.qty); r.total = Math.round((r.total + Number(i.lineTotal || 0)) * 100) / 100;
    if (i.unitPrice != null) r.units.add(Number(i.unitPrice));
    if (i.listPrice != null) r.was.add(Number(i.listPrice));
    r.imageUrl = r.imageUrl || i.imageUrl; r.note = r.note || i.buyerNote || ""; r.voice = r.voice || i.buyerVoice || "";
    rows.set(key, r);
  });
  return [...rows.values()].map((r) => ({
    ...r, what: [...r.colours].map(([c, z]) => `${c ? `${c}  ` : ""}${z.sort((a, b) => compareSizes(a.size, b.size)).map((x) => `${x.size || "—"} × ${x.qty}`).join("  ·  ")}`),
    unit: r.units.size === 1 ? [...r.units][0] : r.qty ? Math.round((r.total / r.qty) * 100) / 100 : 0, mixed: r.units.size > 1, wasUnit: r.was.size === 1 ? [...r.was][0] : null,
  }));
}
/** What it would have come to without the changes made on the floor. */
export const beforeTotal = (s) => Math.round((s?.items || []).reduce((n, i) => n + Number(i.qty) * Number(i.listPrice ?? i.unitPrice ?? 0), 0) * 100) / 100;

function loadImage(urls) {
  return new Promise((done) => {
    const list = [...urls].filter(Boolean);
    const next = () => {
      const u = list.shift();
      if (!u) { done(null); return; }
      const im = new Image();
      im.crossOrigin = "anonymous";
      const stop = setTimeout(() => { im.src = ""; next(); }, 8000);
      im.onload = () => { clearTimeout(stop); done(im); };
      im.onerror = () => { clearTimeout(stop); next(); };
      im.src = u;
    };
    next();
  });
}

function wrap(ctx, text, width) {
  const out = [];
  String(text || "").split(/\n/).forEach((para) => {
    let line = "";
    para.split(/ /).forEach((w) => {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width <= width || !line) line = test; else { out.push(line); line = w; }
    });
    out.push(line);
  });
  return out.filter((l, i) => l || i);
}

/** @returns {Promise<File>} */
export async function orderPdf(sheet) {
  try { await document.fonts?.ready; } catch { /* the phone's own font */ }
  const money = (n) => `${sheet.currency || "$"}${Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const rows = sheetRows(sheet);
  const photos = await Promise.all(rows.map((r) => (r.imageUrl ? loadImage([pic(r.imageUrl, "tile"), r.imageUrl]) : null)));
  const pages = [];
  let ctx, y;
  const font = (size, weight = 400) => { ctx.font = `${weight} ${size}px ${FONT}`; };
  const text = (s, x, yy, { size = 24, weight = 400, color = INK, align = "left", max } = {}) => { font(size, weight); ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(String(s), x, yy, max); };
  const page = () => {
    const c = document.createElement("canvas");
    c.width = W * S; c.height = H * S;
    ctx = c.getContext("2d"); ctx.scale(S, S); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H); ctx.textBaseline = "alphabetic";
    pages.push(c); y = M;
  };
  const rounded = (x, yy, w, h, r) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, yy, w, h, r) : ctx.rect(x, yy, w, h); };
  const need = (h) => { if (y + h > H - 90) { page(); text(`${sheet.store} · Order ${orderRef(sheet)} (continued)`, M, y + 12, { size: 20, color: SOFT }); y += 44; } };

  page();
  ctx.fillStyle = GREEN; ctx.fillRect(0, 0, W, 14);
  text(sheet.store || "", M, y + 44, { size: 44, weight: 800, max: 720 });
  text(`Order ${orderRef(sheet)}`, W - M, y + 34, { size: 28, weight: 700, align: "right" });
  text(new Date(sheet.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }), W - M, y + 70, { size: 22, color: SOFT, align: "right" });
  if (sheet.storePhone) text(sheet.storePhone, M, y + 82, { size: 22, color: SOFT });
  y += 124;
  ctx.fillStyle = WASH; rounded(M, y, W - 2 * M, 118, 18); ctx.fill();
  text("For", M + 28, y + 40, { size: 20, color: SOFT });
  text(sheet.shop || "", M + 28, y + 80, { size: 32, weight: 700, max: 560 });
  text([sheet.shopOwner !== sheet.shop ? sheet.shopOwner : "", sheet.shopPhone].filter(Boolean).join("  ·  "), M + 28, y + 106, { size: 20, color: SOFT, max: 560 });
  if (sheet.placedBy) { text("Taken by", W - M - 28, y + 40, { size: 20, color: SOFT, align: "right" }); text(sheet.placedBy, W - M - 28, y + 80, { size: 26, weight: 600, align: "right", max: 380 }); }
  y += 150;

  const X = { photo: M, info: M + 152, qty: 830, unit: 990, total: W - M };
  const heads = () => { [["Pieces", X.qty], ["Price", X.unit], ["Total", X.total]].forEach(([t, x]) => text(t, x, y, { size: 20, color: SOFT, align: "right" })); text("Item", X.info, y, { size: 20, color: SOFT }); y += 18; };
  heads();
  rows.forEach((r, i) => {
    const infoW = 560 - 152 + 100;
    font(22); const what = r.what.flatMap((w) => wrap(ctx, w, infoW));
    font(20); const note = r.note ? wrap(ctx, `Note: ${r.note}`, infoW) : [];
    const h = Math.max(152, 58 + (r.pack ? 28 : 0) + what.length * 30 + note.length * 27 + (r.voice ? 27 : 0) + 22);
    const before = pages.length; need(h + 10); if (pages.length > before) heads();
    ctx.strokeStyle = LINE; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke();
    const p = photos[i], px = X.photo, py = y + 14, pw = 124, ph = 124;
    ctx.save(); rounded(px, py, pw, ph, 14); ctx.clip(); ctx.fillStyle = WASH; ctx.fillRect(px, py, pw, ph);
    if (p) { const k = Math.max(pw / p.width, ph / p.height); ctx.drawImage(p, px + (pw - p.width * k) / 2, py + (ph - p.height * k) / 2, p.width * k, p.height * k); }
    else { text(String(r.name || "?").trim().charAt(0).toUpperCase(), px + pw / 2, py + ph / 2 + 16, { size: 46, weight: 700, color: "#b9c6c0", align: "center" }); }
    ctx.restore();
    let yy = y + 42;
    text(r.name || "Product", X.info, yy, { size: 25, weight: 700, max: infoW });
    if (r.pack) { yy += 28; text(`${r.pack.qty} × ${r.pack.name || "pack"}`, X.info, yy, { size: 20, weight: 600, color: GREEN, max: infoW }); }
    what.forEach((w) => { yy += 30; text(w, X.info, yy, { size: 22, color: SOFT }); });
    note.forEach((n) => { yy += 27; text(n, X.info, yy, { size: 20, color: INK }); });
    if (r.voice) { yy += 27; text("Voice note: in the order on the app", X.info, yy, { size: 20, color: GREEN }); }
    text(r.qty, X.qty, y + 42, { size: 25, weight: 700, align: "right" });
    text(`${money(r.unit)}${r.mixed ? "*" : ""}`, X.unit, y + 42, { size: 23, align: "right" });
    if (r.wasUnit != null && r.wasUnit > r.unit) {
      const s = money(r.wasUnit); text(s, X.unit, y + 70, { size: 19, color: SOFT, align: "right" });
      const w = ctx.measureText(s).width; ctx.fillStyle = SOFT; ctx.fillRect(X.unit - w, y + 63, w, 1.5);
    }
    text(money(r.total), X.total, y + 42, { size: 25, weight: 700, align: "right" });
    y += h;
  });
  ctx.strokeStyle = LINE; ctx.beginPath(); ctx.moveTo(M, y); ctx.lineTo(W - M, y); ctx.stroke();

  if (sheet.notes || sheet.notesVoice) {
    font(22); const n = sheet.notes ? wrap(ctx, sheet.notes, W - 2 * M - 56) : [];
    const h = 56 + n.length * 30 + (sheet.notesVoice ? 30 : 0) + 14;
    need(h + 26); y += 22; ctx.fillStyle = WASH; rounded(M, y, W - 2 * M, h, 16); ctx.fill();
    text("Note on the order", M + 28, y + 36, { size: 20, color: SOFT }); let yy = y + 40;
    n.forEach((l) => { yy += 30; text(l, M + 28, yy, { size: 22 }); });
    if (sheet.notesVoice) { yy += 30; text("Voice note: in the order on the app", M + 28, yy, { size: 20, color: GREEN }); }
    y += h;
  }
  const full = beforeTotal(sheet), off = Math.round((full - Number(sheet.subtotal || 0)) * 100) / 100;
  need(off > 0 ? 200 : 110); y += 56;
  text(`${pieceCount(sheet)} pieces`, M, y + 10, { size: 24, color: SOFT });
  if (off > 0) {
    text("Before discount", X.unit, y, { size: 23, color: SOFT, align: "right" }); text(money(full), X.total, y, { size: 23, color: SOFT, align: "right" }); y += 38;
    text(Number(sheet.discountPct) > 0 ? `Discount, with ${Number(sheet.discountPct)}% off the order` : "Discount", X.unit, y, { size: 23, color: GREEN, align: "right" }); text(`−${money(off)}`, X.total, y, { size: 23, color: GREEN, align: "right" }); y += 52;
  }
  text("Total", X.unit, y + 8, { size: 30, weight: 700, align: "right" }); text(money(sheet.subtotal), X.total, y + 8, { size: 38, weight: 800, align: "right" });
  pages.forEach((c, i) => { ctx = c.getContext("2d"); text(`${i + 1} / ${pages.length}`, W - M, H - 40, { size: 18, color: SOFT, align: "right" }); text(`${sheet.store} · Order ${orderRef(sheet)}`, M, H - 40, { size: 18, color: SOFT }); });

  const name = `Order ${orderRef(sheet)} - ${String(sheet.shop || "").replace(/[\\/:*?"<>|#&']+/g, " ").trim() || "customer"}.pdf`;
  return new File([await wrapPdf(pages)], name, { type: "application/pdf" });
}

async function wrapPdf(pages) {
  const enc = new TextEncoder(), parts = [], at = []; let len = 0;
  const put = (d) => { const b = typeof d === "string" ? enc.encode(d) : d; parts.push(b); len += b.length; };
  const obj = (n, f) => { at[n] = len; put(`${n} 0 obj\n`); f(); put("\nendobj\n"); };
  const jpgs = await Promise.all(pages.map((c) => new Promise((ok, no) => c.toBlob((b) => (b ? b.arrayBuffer().then((a) => ok(new Uint8Array(a))) : no(new Error("page"))), "image/jpeg", 0.86))));
  put("%PDF-1.4\n"); put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  obj(1, () => put("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => put(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`));
  pages.forEach((c, i) => {
    const n = 3 + i * 3, draw = "q 595.28 0 0 841.89 0 0 cm /I Do Q";
    obj(n, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /I ${n + 1} 0 R >> >> /Contents ${n + 2} 0 R >>`));
    obj(n + 1, () => { put(`<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpgs[i].length} >>\nstream\n`); put(jpgs[i]); put("\nendstream"); });
    obj(n + 2, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  });
  const start = len, total = 3 + pages.length * 3;
  put(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) put(`${String(at[n]).padStart(10, "0")} 00000 n \n`);
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}
