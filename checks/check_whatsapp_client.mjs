// =============================================================================
// check_whatsapp_client.mjs — Chat 9 (Desk #778), 12 Dec 2026
// =============================================================================
// THE QUESTIONS (brief section H, the screen side — the database side is
// checks/check_whatsapp.sql):
//   1. The zip the app builds is a real zip: every photo comes back out byte for
//      byte, with its CRC, its UTF-8 (Arabic) name, and no two names colliding.
//   2. A phone number is read ONE way everywhere: the screen and both edge
//      functions turn "70 123 456" / "03 123456" / "+961 …" / "00961 …" into the
//      same digits.
//   3. The message fills {store} {items} {link}; a saved message is stored as a
//      template (its products and link put back as {items}/{link}).
//   4. The words a buyer gets by hand ("Tell the buyer") are the words the
//      automatic message sends (edge function integration-dispatch) — AR and EN.
//   5. Phase 1 never bulk-sends from a personal number: the sheet hands FILES to
//      the phone's share sheet (or downloads + ONE wa.me), never a loop of links.
//   6. A broadcast needs two taps, and the price is shown before the second.
//   7. The send sheet is a dialog through the modal stack (closes on navigation).
//   8. Wiring: routes registered; Dashboard card, Products link, order card,
//      Product photos button and Integrations link are inserted lines.
//   9. Arabic: every string the Chat 9 screens draw through t() has an Arabic line.
//
// Usage:  node checks/check_whatsapp_client.mjs
// RED PROOF (12 Dec 2026): CRC off by one in zip-store.js -> 1 fails; the 961
// rule removed from js/data/whatsapp.js -> 2 fails; "في الطريق إليك" changed in
// the edge function only -> 4 fails; the return after the first tap removed -> 6 fails;
// one Arabic line deleted -> 9 fails naming it.
// =============================================================================
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
let fails = 0;
const ok = (cond, label) => { console.log(`${cond ? " ok  " : " FAIL"} ${label}`); if (!cond) fails += 1; };

// a DOM, so the data module can be imported (it reaches for window.supabase on load)
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://check.local/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.localStorage = dom.window.localStorage;
dom.window.supabase = { createClient: () => ({ from: () => ({}), rpc: () => ({}), functions: {} }) };

const zipSrc = read("js/lib/zip-store.js");
const dataSrc = read("js/data/whatsapp.js");
const sheetSrc = read("js/components/wa-send-sheet.js");
const viewSrc = read("js/views/whatsapp.js");
const dispatchSrc = read("supabase/functions/integration-dispatch/index.ts");
const bcastSrc = read("supabase/functions/wa-broadcast/index.ts");

// 1 ---------------------------------------------------------------- the zip
const { makeZip, crc32 } = await import(join(ROOT, "js/lib/zip-store.js"));
const enc = new TextEncoder();
const files = [
  { name: "A12 - قميص كتان.jpg", data: enc.encode("photo one ÿ bytes") },
  { name: "A12 - قميص كتان.jpg", data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) },
  { name: "B7/black.jpg", data: new Uint8Array(70000).map((_, i) => i % 251) },
];
const zip = new Uint8Array(await makeZip(files).arrayBuffer());
const dv = new DataView(zip.buffer);
const eocd = zip.length - 22;
ok(dv.getUint32(eocd, true) === 0x06054b50 && dv.getUint16(eocd + 10, true) === 3, "1a the zip ends with a directory of 3 files");
let p = dv.getUint32(eocd + 16, true);
const back = [];
for (let i = 0; i < 3; i++) {
  if (dv.getUint32(p, true) !== 0x02014b50) break;
  const crc = dv.getUint32(p + 16, true), size = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true);
  const flags = dv.getUint16(p + 8, true), off = dv.getUint32(p + 42, true);
  const name = new TextDecoder().decode(zip.slice(p + 46, p + 46 + nlen));
  const lnlen = dv.getUint16(off + 26, true);
  const data = zip.slice(off + 30 + lnlen, off + 30 + lnlen + size);
  back.push({ name, data, crc, flags });
  p += 46 + nlen;
}
ok(back.length === 3 && back.every((b, i) => b.data.length === files[i].data.length && b.data.every((x, k) => x === files[i].data[k])),
  "1b every photo comes back out byte for byte");
ok(back.every((b, i) => b.crc === crc32(files[i].data)) && crc32(enc.encode("123456789")) === 0xcbf43926,
  "1c each file carries the right CRC-32 (and the CRC matches the standard check value)");
ok(back[0].name === "A12 - قميص كتان.jpg" && (back[0].flags & 0x0800), "1d an Arabic name survives (UTF-8 flag set)");
ok(back[1].name !== back[0].name && back[1].name.endsWith(".jpg"), `1e two photos with the same name do not overwrite each other (${back[1].name})`);
ok(!back[2].name.includes("/"), "1f a slash in a product code cannot make a folder");

// 2 ---------------------------------------------------------------- one phone rule
const wa = await import(join(ROOT, "js/data/whatsapp.js"));
const cases = [["70 123 456", "96170123456"], ["03 123456", "9613123456"], ["+961 3 222 333", "9613222333"],
  ["00961 71 000 111", "96171000111"], ["+33 6 12 34 56 78", "33612345678"]];
ok(cases.every(([a, b]) => wa.waDigits(a) === b), "2a local Lebanese numbers get 961; international ones are left alone");
const rule = /if \(d\.length >= 7 && d\.length <= 8\) d = "961" \+ d\.replace\(\/\^0\/, ""\);/;
ok(rule.test(dataSrc) && rule.test(dispatchSrc) && rule.test(bcastSrc), "2b the screen and both edge functions use the same rule");
ok(wa.waLink("70123456", "hi").startsWith("https://wa.me/96170123456?text=hi") && wa.waLink("", "x").startsWith("https://wa.me/?text="),
  "2c a wa.me link opens the right chat, or lets WhatsApp ask who");

// 3 ---------------------------------------------------------------- the message
const items = [{ code: "A12", name: "Linen shirt", price: 7.5 }, { code: "B7", name: "Cargo", price: 12 }];
const filled = wa.fillMessage(wa.DEFAULT_MESSAGE_EN, { store: "SQUARE", items, link: "https://x/#/shop/sq" });
ok(filled.includes("SQUARE") && filled.includes("• A12 — Linen shirt — $7.50") && filled.includes("• B7 — Cargo — $12") && filled.includes("https://x/#/shop/sq"),
  "3a {store} {items} {link} are filled in");
ok(/tpl = tpl\.replace\(lines, "\{items\}"\)/.test(sheetSrc) && /tpl = tpl\.replace\(link, "\{link\}"\)/.test(sheetSrc),
  "3b a saved message keeps {items} and {link}, so next time it fills in the new products");

// 4 ---------------------------------------------------------------- same words by hand and automatic
const sentences = ["وصل طلبك رقم", "تم تأكيد طلبك رقم", "في الطريق إليك", "تم تسليم طلبك رقم", "تم إلغاء طلبك رقم",
  "reached", "is confirmed and being prepared", "is on its way", "was delivered", "was cancelled"];
ok(sentences.every((x) => dataSrc.includes(x) && dispatchSrc.includes(x)), "4a the buyer reads the same sentences by hand and automatically (AR + EN)");
const sh = wa.orderStatusText("shipped", "ar", { ref: "A1B2", store: "SQ", link: "L" });
ok(sh.startsWith("🚚 طلبك رقم A1B2 من SQ في الطريق إليك.") && sh.endsWith("تابع طلبك: L"), "4b the Arabic shipped message reads right");
ok(wa.orderStatusText("delivered", "en", { ref: "X", store: "S" }) === "📦 Your order X was delivered. Thank you for ordering from S!", "4c the English one too");
// 149b: Chat 7's "Change this order" cancels the old order — the buyer is told it was CHANGED
ok(wa.buyerChangedOrder("cancelled", "Changed by the buyer on 12 Dec 14:00 -- their new order replaces this one.")
   && !wa.buyerChangedOrder("cancelled", "out of stock") && !wa.buyerChangedOrder("new", "Changed by the buyer on 1 Dec"),
   "4d a buyer's own change is told apart from a real cancel");
ok(wa.orderStatusText("changed", "en", { ref: "X", store: "S" }).startsWith("✏️ You changed your order X from S.")
   && ["عدّلت طلبك رقم", "Your new order replaces it"].every((x) => dataSrc.includes(x) && dispatchSrc.includes(x))
   && /changed:\s+\{ ar: "تم تعديله"/.test(dispatchSrc),
   "4e ...and both the automatic message and the one-tap card say \"changed\" (AR + EN, template word too)");
ok(/if \(buyerChangedOrder\(order\.status, order\.fulfilNote\)\) order = \{ \.\.\.order, status: "changed" \};/.test(viewSrc),
   "4f the order card uses it before writing the message");

// 5 ---------------------------------------------------------------- no bulk from a personal number
ok(/navigator\.share\(\{ files,/.test(sheetSrc) && /canShareFiles\(files\)/.test(sheetSrc), "5a on a phone the PHOTOS are handed to WhatsApp through the share sheet");
ok((sheetSrc.match(/window\.open\(/g) || []).length === 1 && !/for \([^)]*\)\s*window\.open/.test(sheetSrc), "5b a laptop opens WhatsApp once — never a loop of chats");
ok(/const PER_SEND = 30;/.test(sheetSrc), "5c more than 30 photos are split into WhatsApp-sized sends, one tap each");

// 6 ---------------------------------------------------------------- broadcast: price, then two taps
ok(/let armed = false;/.test(viewSrc) && /if \(!armed\) \{[^\n]*\n\s*armed = true;\n[^\n]*broadcastCost\(chosen\.size, s\.cost_marketing\)[^\n]*\n\s*return;\n\s*\}/.test(viewSrc)
   && /function refresh\(\) \{[\s\S]{0,400}armed = false;/.test(viewSrc),
  "6a a broadcast shows its price and needs a second tap");
ok(wa.broadcastCost(300, 0.0392) === 11.76, "6b 300 customers at Meta's $0.0392 = $11.76");

// 7 ---------------------------------------------------------------- dialogs
ok(/openModal\(back,/.test(sheetSrc) && !/document\.body\.appendChild/.test(sheetSrc + viewSrc + dataSrc), "7  the send sheet goes through the modal stack");

// 8 ---------------------------------------------------------------- wiring
const app = read("js/app.js"), whole = read("js/views/wholesaler.js"), pr = read("js/views/photo-requests.js"), integ = read("js/views/integrations.js");
ok(/registerWhatsappRoutes\(router\);/.test(app) && /"\/wholesaler\/whatsapp\/business"/.test(viewSrc), "8a the three WhatsApp routes are registered");
ok(/dashboardTools\(/.test(whole) && /"#\/wholesaler\/whatsapp\/broadcast"/.test(readFileSync(new URL("../js/components/dashboard-tools.js", import.meta.url), "utf8")) && /outlet\.appendChild\(waProductsLink\(\)\);/.test(whole) && /orderWhatsappCard\(order\)\.then/.test(whole),
  "8b Dashboard card, Products link and the order card are in the console");
ok(/sec\.appendChild\(waButtonForImages\(/.test(pr) && /im\.published \|\| im\.file_status === "approved"/.test(pr), "8c approved AI images get Send on WhatsApp");
ok(/grid\.appendChild\(waIntegrationsLink\(\)\);/.test(integ) && /grid\.appendChild\(await renderWhatsappCard\(wid, settingsByType\.whatsapp\)\);/.test(integ),
  "8d the old WhatsApp card stays and links to the new setup");

// 9 ---------------------------------------------------------------- Arabic
const { AR } = await import(join(ROOT, "js/lib/i18n.js"));
const strings = new Set();
for (const src of [viewSrc, sheetSrc]) for (const m of src.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) strings.add(JSON.parse(`"${m[1]}"`));
// the tab labels go through t(x.label), so the literal t("…") scan above cannot see them
for (const m of viewSrc.matchAll(/label: "([^"]+)",\s+path: "\/wholesaler\/whatsapp/g)) strings.add(m[1]);
const missing = [...strings].filter((k) => !Object.prototype.hasOwnProperty.call(AR, k));
ok(strings.size > 100 && missing.length === 0, `9  every Chat 9 string has an Arabic line (${strings.size} strings${missing.length ? `; missing: ${missing.slice(0, 3).join(" | ")}` : ""})`);

console.log(fails ? `\n ✗ FAIL — ${fails} assertion(s) failed.` : "\n ✓ PASS — check_whatsapp_client: all assertions held.");
process.exit(fails ? 1 : 0);
