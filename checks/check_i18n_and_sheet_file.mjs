// =============================================================================
// check_i18n_and_sheet_file.mjs — Chat 2 (Desk #778), 12 Dec 2026
// =============================================================================
// THE QUESTIONS:
//   1. js/lib/i18n.js — does Arabic actually flip a screen, and does the
//      after-the-fact translator (translateDom) change ONLY exact English
//      strings it knows — never a shop's name, never something a person typed?
//   2. js/lib/sheet-file.js — does a real CSV and a real .xlsx (built here,
//      byte for byte, the way Excel writes one) come back as the same rows?
//
// Usage:  node checks/check_i18n_and_sheet_file.mjs     (needs checks/node_modules: jsdom)
//
// RED PROOF (12 Dec 2026): translateDom made to match by `includes` instead of
// exact text -> 2 fails ("Sign up" inside "Sign up to Cedar" got translated,
// and the count went to 4); readXlsx made to ignore shared strings -> 2 fails.
// =============================================================================
import { JSDOM } from "jsdom";
import { deflateRawSync } from "node:zlib";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://example.invalid/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.DOMParser = dom.window.DOMParser;
globalThis.CustomEvent = dom.window.CustomEvent;
Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m); } };

const i18n = await import("../js/lib/i18n.js");
const sheet = await import("../js/lib/sheet-file.js");

// ---------------------------------------------------------------- i18n
console.log("i18n");
i18n.setLang("en");
ok(i18n.t("Sign up") === "Sign up", "in English a string is itself");
i18n.setLang("ar");
ok(i18n.t("Sign up") === "تسجيل", "in Arabic a known string is Arabic");
ok(i18n.t("A sentence nobody translated") === "A sentence nobody translated",
   "a string with no Arabic line falls back to English — never blank, never a key name");
ok(i18n.t("Sign up to {store}", { store: "Cedar" }).includes("Cedar"), "placeholders are filled in both languages");

const el = document.createElement("div");
i18n.applyDir(el);
ok(el.getAttribute("dir") === "rtl" && el.getAttribute("lang") === "ar", "Arabic flips the screen right-to-left");
ok(document.documentElement.getAttribute("dir") !== "rtl", "...only the screen, never the whole document (a wholesaler's console stays as it is)");

const page = document.createElement("div");
page.innerHTML = `
  <h1>Sign up</h1>
  <p>Sign up to Cedar Textiles today</p>
  <label><span>Choose a username</span><input placeholder="Choose a username" value="Sign up"></label>
  <strong>Cedar Textiles</strong>`;
const n = i18n.translateDom(page);
ok(page.querySelector("h1").textContent === "تسجيل", "translateDom swaps an exact English string");
ok(page.querySelector("p").textContent.includes("Sign up to Cedar Textiles"),
   "⭐ ...but never half-translates a sentence that only CONTAINS a known string");
ok(page.querySelector("strong").textContent === "Cedar Textiles", "...never touches a shop's name");
ok(page.querySelector("input").value === "Sign up", "⭐ ...never touches what a person typed into a field");
ok(page.querySelector("input").getAttribute("placeholder") === "اختر اسم مستخدم", "...and translates placeholders");
ok(n === 3, `it reports how many it changed (${n})`);
i18n.setLang("en");
const page2 = document.createElement("div");
page2.innerHTML = "<h1>Sign up</h1>";
ok(i18n.translateDom(page2) === 0 && page2.textContent === "Sign up", "in English it changes nothing");

// ------------------------------------------------------------ sheet-file
console.log("sheet-file");
const csv = 'Shop,Phone\n"Maison Rita, Hamra",03 456 789\nNoor Boutique;x,71 333 444\r\nCedar Kids,\n\n';
const rows = sheet.parseDelimited(csv);
ok(rows.length === 4, `CSV: blank lines are dropped (${rows.length} rows)`);
ok(rows[1][0] === "Maison Rita, Hamra" && rows[1][1] === "03 456 789", "CSV: a quoted name with a comma stays one cell");
ok(sheet.parseDelimited("Rita\t03 1\nNoor\t71 2")[1][1] === "71 2", "TSV (pasted from Excel) is read by tabs");

// Build a real .xlsx: a ZIP (deflate) of the two XML parts a sheet needs.
function zip(files) {
  const enc = new TextEncoder();
  const locals = []; const centrals = []; let offset = 0;
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text); const data = deflateRawSync(raw); const nm = enc.encode(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc32(raw), 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, Buffer.from(nm), data); centrals.push(ch, Buffer.from(nm));
    offset += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  const all = Buffer.concat([...locals, cd, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}
const xlsx = zip({
  "xl/sharedStrings.xml": `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Shop</t></si><si><t>Phone</t></si><si><t>Maison Rita</t></si><si><r><t>Noor </t></r><r><t>Boutique</t></r></si></sst>`,
  "xl/worksheets/sheet1.xml": `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
    <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>3456789</v></c></row>
    <row r="3"><c r="A3" t="s"><v>3</v></c><c r="C3" t="inlineStr"><is><t>note</t></is></c></row>
  </sheetData></worksheet>`,
});
const x = await sheet.readXlsx(xlsx);
ok(x.length === 3, `XLSX: every row comes back (${x.length})`);
ok(x[1][0] === "Maison Rita" && x[1][1] === "3456789", "XLSX: shared strings and numbers are read");
ok(x[2][0] === "Noor Boutique", "XLSX: a cell split into rich-text runs is joined");
ok(x[2][2] === "note" && x[2][1] === "", "XLSX: a skipped column stays in its place (no cells shift left)");

let refused = false;
try { await sheet.readSheetFile({ name: "old.xls", arrayBuffer: async () => new ArrayBuffer(0) }); } catch (e) { refused = /\.xlsx or CSV/.test(e.message); }
ok(refused, "an old .xls is refused in words that say what to do");

console.log("----------------------------------------------------------------");
if (fail) { console.log(` ✗ FAIL — ${fail} of ${pass + fail} assertions failed.`); process.exit(1); }
console.log(` ✓ PASS — ${pass} assertions.`);
