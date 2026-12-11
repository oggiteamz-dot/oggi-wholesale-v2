// =============================================================================
// OGGI Wholesale v2 — READ A CSV OR EXCEL FILE IN THE BROWSER     Chat 2, 12 Dec 2026
// =============================================================================
// For "invite up to 1,000 shops at once" (brief A7): a wholesaler's customer
// list lives in a spreadsheet. readSheetFile(file) → rows of cell strings.
//
//   .csv / .txt / .tsv   split by line, then by comma / semicolon / tab,
//                        honouring "quoted, cells".
//   .xlsx                an Excel file is a ZIP of XML. Read with the
//                        browser's own DecompressionStream — no library, no
//                        third-party script (the CSP allows none), first sheet only.
// =============================================================================

export async function readSheetFile(file) {
  const name = String(file?.name || "").toLowerCase();
  if (name.endsWith(".xlsx")) return readXlsx(await file.arrayBuffer());
  if (name.endsWith(".xls")) throw new Error("That is an old Excel file (.xls). Save it as .xlsx or CSV and try again.");
  return parseDelimited(await file.text());
}

/** CSV / TSV / semicolon text → rows. */
export function parseDelimited(text) {
  const src = String(text || "").replace(/^﻿/, "");
  const first = src.split(/\r?\n/, 1)[0] || "";
  const sep = first.includes("\t") ? "\t" : (first.split(";").length > first.split(",").length ? ";" : ",");
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}

// ---------------------------------------------------------------- xlsx
async function inflateRaw(bytes) {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot open Excel files. Save it as CSV and try again.");
  }
  const ds = new DecompressionStream("deflate-raw");
  const out = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** The files inside a ZIP, read from its central directory (sizes are always
 *  right there, even when the local headers use data descriptors). */
async function unzip(buf, wanted) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i -= 1) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("That file is not a real Excel file. Save it as CSV and try again.");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  const dec = new TextDecoder();
  for (let k = 0; k < count; k += 1) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!wanted(name)) continue;
    const lnlen = dv.getUint16(local + 26, true);
    const lxlen = dv.getUint16(local + 28, true);
    const start = local + 30 + lnlen + lxlen;
    const data = u8.subarray(start, start + csize);
    files[name] = dec.decode(method === 0 ? data : await inflateRaw(data));
  }
  return files;
}

function colIndex(ref) {
  const letters = String(ref || "").replace(/[0-9]/g, "");
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, n - 1);
}

export async function readXlsx(buf) {
  const files = await unzip(buf, (n) => n === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const sheetName = Object.keys(files).filter((n) => n.startsWith("xl/worksheets/")).sort()[0];
  if (!sheetName) throw new Error("That Excel file has no sheet. Save it as CSV and try again.");
  const parser = new DOMParser();
  const shared = [];
  if (files["xl/sharedStrings.xml"]) {
    const sdoc = parser.parseFromString(files["xl/sharedStrings.xml"], "application/xml");
    for (const si of sdoc.getElementsByTagName("si")) {
      shared.push([...si.getElementsByTagName("t")].map((x) => x.textContent).join(""));
    }
  }
  const doc = parser.parseFromString(files[sheetName], "application/xml");
  const rows = [];
  for (const r of doc.getElementsByTagName("row")) {
    const row = [];
    for (const c of r.getElementsByTagName("c")) {
      const type = c.getAttribute("t");
      const v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      let val;
      if (type === "s") val = shared[Number(v)] ?? "";
      else if (type === "inlineStr") val = [...c.getElementsByTagName("t")].map((x) => x.textContent).join("");
      else val = v;
      row[colIndex(c.getAttribute("r"))] = val;
    }
    rows.push(Array.from(row, (x) => (x == null ? "" : x)));
  }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ""));
}
