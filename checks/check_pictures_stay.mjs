// =============================================================================
// CHECK: pictures belong to the product, and stock never throws you out     (17 Dec 2026, Desk #937, migration 173)
// =============================================================================
// Hadi: "The second you de-link a picture from a colour, it's removed from the product. That's a bad thing." and
// Recording 168: "every time I put in a size it throws me out of the product and brings me back at the top."
// This drives the REAL product editor in Chromium at phone width against a small in-memory stand-in for the database
// (no network, no live data) and looks at what is WRITTEN.
//
//   node checks/check_pictures_stay.mjs
// =============================================================================
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, extname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHOTS = process.env.SHOTS || "";
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml" };
const srv = createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]); if (p === "/") p = "/index.html";
  const f = join(ROOT, p);
  if (!existsSync(f) || f.endsWith("/")) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": MIME[extname(f)] || "text/plain" }); res.end(readFileSync(f));
});
await new Promise((r) => srv.listen(0, r));
const BASE = `http://localhost:${srv.address().port}/`;
let passed = 0, failed = 0;
const ok = (c, m) => { c ? passed++ : failed++; console.log(`  ${c ? "✓" : "✗"} ${m}`); };

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const USER = { id: id(999), aud: "authenticated", role: "authenticated", email: "check@example.invalid" };
const img = (n) => `https://img.test/runs/${n}.webp`;
const BLACK = img("colour-1"), NAVY = img("colour-2"), CLOSE = img("closeup-3"), WORN = img("worn-4"), LATE = img("worn-9");
const PID = id(1);
const v = (n, color, size, pic) => ({ id: id(n), product_id: PID, sku: `260-${color.slice(0, 3).toUpperCase()}-${size}`, price: 33, cost: null, retail_price: null, moq_qty: null, barcode: null,
  extra_attrs: { color, size, colorHex: color === "Black" ? "#111111" : "#1f2a44", colorRank: color === "Black" ? 1 : 2 }, image_url: pic, images: [pic], archived: false });
function freshDb() {
  const filler = Array.from({ length: 24 }, (_, i) => ({ id: id(100 + i), wid: "w1", name: `Filler ${i}`, category: "Shoes", selling_model: "open", base_unit: 1, archived: false, gallery: [], gallery_removed: [], hide_closeups: false, catalog_only: true, created_at: "2026-01-01" }));
  return {
    v2_wholesalers: [{ wid: "w1", name: "Test store", brand: "Test store", active: true, currency: "$", settings: {} }],
    v2_products: [...filler, { id: PID, wid: "w1", name: "Mary Jane", source_ref: "2609305", category: "Shoes", selling_model: "open", base_unit: 1, moq_qty: null, barcode: null, supplier_id: null, archived: false, created_at: "2025-01-01",
      gallery: [{ url: BLACK, kind: "colour" }, { url: NAVY, kind: "colour" }, { url: CLOSE, kind: "closeup" }, { url: WORN, kind: "worn" }], gallery_removed: [], hide_closeups: false, catalog_only: true }],
    v2_product_variants: [v(11, "Black", "36", BLACK), v(12, "Black", "37", BLACK), v(13, "Navy", "36", NAVY), v(14, "Navy", "37", NAVY)],
    v2_locations: [{ id: id(50), wid: "w1", name: "Main warehouse", is_default: true, active: true, archived: false, type: "warehouse" }],
    v2_inventory_balances_live: [], v2_pack_definitions: [{ id: id(70), product_id: PID, color: "Navy", archived: false, contents: {} }],
    v2_catalogs: [{ id: id(60), wid: "w1", name: "All products", is_default: true, active: true }], v2_catalog_products: [],
  };
}
let db, rpcs;
function rows(table, url) {
  let out = [...(db[table] || [])];
  for (const [k, val] of url.searchParams) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
    const m = /^(not\.)?(eq|in|is|neq)\.(.*)$/.exec(val); if (!m) continue;
    const list = m[2] === "in" ? m[3].replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")) : [m[3]];
    out = out.filter((r) => { const hit = list.includes(String(r[k] ?? null)); return (m[1] || m[2] === "neq") ? !hit : hit; });
  }
  return out;
}
async function wire(page) {
  await page.route("https://img.test/**", (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="80"><rect width="60" height="80" fill="#9ab"/></svg>` }));
  await page.route(/supabase\.co\//, async (route) => {
    const req = route.request(), url = new URL(req.url()), one = /pgrst\.object/.test(req.headers().accept || "");
    const send = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "content-range": "0-0/*" }, body: JSON.stringify(body) });
    if (url.pathname.startsWith("/auth/v1/user")) return send(USER);
    const t = url.pathname.split("/").pop();
    if (url.pathname.includes("/rpc/")) {
      const a = req.postDataJSON() || {}; rpcs.push({ name: t, args: a });
      if (/receive/.test(t)) {
        const lines = a.p_lines || [{ variant_id: a.p_variant_id, qty: a.p_qty }];
        lines.forEach((l) => { let b = db.v2_inventory_balances_live.find((x) => x.variant_id === l.variant_id); if (!b) db.v2_inventory_balances_live.push(b = { variant_id: l.variant_id, location_id: id(50), qty_on_hand: 0, qty_reserved: 0, qty_available: 0, v2_locations: { name: "Main warehouse" } }); b.qty_on_hand += l.qty; b.qty_available += l.qty; });
        db.v2_products.find((p) => p.id === PID).catalog_only = false;
        return send({ ok: true });
      }
      return send([]);
    }
    if (t === "v2_user_profiles") { const b = { role: "wholesaler", wid: "w1", wholesaler_name: "Test store", actor_label: "Test store" }; return send(one ? b : [b]); }
    if (!url.pathname.startsWith("/rest/v1/")) return send({});
    const m = req.method();
    let out;
    if (m === "PATCH") { out = rows(t, url); out.forEach((r) => Object.assign(r, req.postDataJSON())); }
    else if (m === "POST") { out = [].concat(req.postDataJSON()).map((r, i) => ({ id: id(500 + Math.floor(Math.random() * 9e6) + i), archived: false, ...r })); (db[t] ||= []).push(...out); }
    else if (m === "DELETE") { out = rows(t, url); db[t] = (db[t] || []).filter((r) => !out.includes(r)); }
    else out = rows(t, url);
    if (one) return out[0] ? send(out[0]) : send({ code: "PGRST116", message: "0 rows" }, 406);
    return send(out);
  });
  await page.addInitScript((user) => { localStorage.setItem("oggi.lang", "en");
    localStorage.setItem("oggi-v2-auth", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 36000, user })); }, USER);
}
const browser = await chromium.launch();
async function open() {
  db = freshDb(); rpcs = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(9000);
  page.errs = []; page.on("pageerror", (e) => page.errs.push(e.message));
  await wire(page);
  await page.goto(`${BASE}#/wholesaler/inventory/products`, { waitUntil: "load" });
  const tile = page.locator(`[data-product-id="${PID}"]`);
  await tile.waitFor(); await tile.scrollIntoViewIfNeeded();
  page.startY = await page.evaluate(() => window.scrollY);
  await page.evaluate(([pid]) => { const c = document.querySelector(`[data-product-id="${pid}"]`); [...c.querySelectorAll("button,a")].find((b) => /^\s*(✏️|✎)?\s*edit/i.test(b.textContent))?.click(); }, [PID]);
  await page.locator("#pb-photos .pb-photo, .pb-photos .pb-photo, .pb-photo").first().waitFor();
  return { ctx, page };
}
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${n}.png`) }); };
const product = () => db.v2_products.find((p) => p.id === PID);
const variants = (c) => db.v2_product_variants.filter((x) => x.product_id === PID && !x.archived && x.extra_attrs.color === c);

try {
  console.log("\n1. unlinking a picture from a colour");
  let { ctx, page } = await open();
  ok(await page.locator(".pb-photo:not(.pb-photo-add)").count() === 4, "the editor shows all four pictures of the item, close-up and worn shot included");
  ok(!await page.locator(".pb-product-barcode").isVisible(), "no 'barcode for the whole product' any more");
  await shot(page, "1-editor");
  const tags = page.locator(".pb-colour-photos-strip").first().locator(".pb-photo-tag");
  await tags.first().click();
  ok(await page.locator(".pb-photo:not(.pb-photo-add)").count() === 4, "after taking it off Black it is still on the item");
  console.log("\n2. stock goes in while that is still unsaved");
  const plus = page.locator('.pb-cell-add input');
  // Desk #942, 18 Dec 2026: stock is locked until "Set quantity" is tapped — he kept changing it by scrolling past.
  ok(!await page.locator(".bks-row").first().isVisible(), "stock is locked until 'Set quantity'");
  await page.locator("[data-set-qty]").first().click();
  ok(await plus.count() === 4, "every colour and size has a '+ add' box");
  await page.locator('.bks-row').first().locator("[data-size]").nth(0).fill("1");
  await page.locator('.bks-row').first().locator("[data-size]").nth(1).fill("2");
  await page.locator('.bks-row').first().locator("[data-boxes]").fill("10");
  ok(await plus.nth(0).inputValue() === "10" && await plus.nth(1).inputValue() === "20", "series 1-2 × 10 boxes fills 10 and 20");
  await page.locator('.bks-row').first().locator('[data-copy="next"]').click();
  ok(await plus.nth(2).inputValue() === "10" && await plus.nth(3).inputValue() === "20", "one tap copies it to the next colour");
  await page.locator("[data-bks-invoice]").fill("70");
  ok(/60 of 70/.test(await page.locator(".bks-count").innerText()), "the counter says 60 of 70");
  await shot(page, "2-stock");
  // a picture Estalon delivers while the form is open
  product().gallery.push({ url: LATE, kind: "worn" });
  console.log("\n3. save");
  await page.locator("#pb-save").click();
  await page.getByRole("button", { name: "Continue anyway" }).waitFor();
  ok(product().gallery.length === 5 && variants("Black")[0].image_url === BLACK, "10 pieces short of the invoice: it warns first and saves nothing");
  await shot(page, "3-warning");
  await page.getByRole("button", { name: "Continue anyway" }).click();
  await page.locator(".pb-photo").first().waitFor({ state: "detached" });
  const g = product().gallery.map((x) => x.url);
  ok([BLACK, NAVY, CLOSE, WORN].every((u) => g.includes(u)), "all four pictures are still on the item");
  ok(g.includes(LATE) && !product().gallery_removed.includes(LATE), "a picture that arrived while the form was open is kept");
  ok(variants("Black").every((x) => !(x.images || []).length && !x.image_url), "Black no longer carries the picture that was taken off");
  ok(variants("Navy").every((x) => x.image_url === NAVY && x.images.length === 1), "Navy keeps only its own — nothing was linked to every colour");
  const rec = rpcs.filter((r) => r.name === "v2_receive_product");
  ok(rec.length === 1 && rec[0].args.p_lines.reduce((n, l) => n + l.qty, 0) === 60, "the 60 pieces went in once, as one delivery");
  await page.waitForTimeout(1200);
  const y = await page.evaluate(() => window.scrollY);
  ok(page.startY > 300 && Math.abs(y - page.startY) < 120, `saving goes back to the same place in the list (was ${page.startY}, is ${y})`);
  ok(!page.errs.length, `no errors on the page ${page.errs.slice(0, 2).join(" | ")}`);
  await ctx.close();

  console.log("\n4. × removes for good; a renamed colour is the same goods");
  ({ ctx, page } = await open());
  await page.locator(".pb-photo").nth(2).locator(".pb-photo-del").click();
  const name = page.locator(".pb-colours input.input, #pb-colours input.input").nth(1);
  await page.evaluate(() => { const i = [...document.querySelectorAll("input")].find((x) => x.value === "Navy"); i.value = "Dark navy"; i.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.locator("#pb-save").click();
  await page.locator(".pb-photo").first().waitFor({ state: "detached" });
  ok(!product().gallery.some((x) => x.url === CLOSE) && product().gallery_removed.includes(CLOSE), "× took the close-up off and remembers it");
  ok(variants("Dark navy").map((x) => x.id).sort().join() === [id(13), id(14)].join() && !variants("Navy").length, "renaming Navy kept the same two items (stock and orders stay with them)");
  ok(db.v2_pack_definitions[0].color === "Dark navy", "its boxes follow the new name");
  ok(variants("Dark navy").every((x) => x.image_url === NAVY), "and its picture stays on it");
  await ctx.close();

  console.log("\n5. receiving stock with the form open");
  ({ ctx, page } = await open());
  await page.locator(".pb-colour-photos-strip").first().locator(".pb-photo-tag").first().click();
  await page.locator("[data-set-qty]").click();
  await page.locator("[data-onhand-for]").first().click();
  await page.waitForTimeout(500); await shot(page, "5-receive");
  await page.locator("#rcv-qty").fill("7");
  await page.evaluate(() => { const b = [...document.querySelectorAll("button")].reverse().find((x) => /receive/i.test(x.textContent) && x.offsetParent); b?.click(); });
  await page.waitForTimeout(1200);
  ok(/7 on hand/.test(await page.locator("[data-onhand-for]").first().innerText().catch(() => "")), "the number changes to 7 and the editor is still open");
  ok(await page.locator(".pb-colour-photos-strip").first().locator(".pb-photo-tag.is-on").count() === 0, "and the unsaved change is still there");
  await page.locator("#pb-make-codes").click();
  await page.waitForTimeout(400);
  ok(rpcs.some((r) => r.name === "v2_assign_internal_barcodes" && r.args.p_product_id === PID) && !page.errs.length, "'Make barcodes' asks for this product only");
  await ctx.close();

  console.log("\n6. the boxes window scrolls");
  for (const [w, hgt] of [[390, 844], [1280, 700]]) {
    const c2 = await browser.newContext({ viewport: { width: w, height: hgt } });
    const p2 = await c2.newPage(); p2.setDefaultTimeout(9000);
    db = freshDb(); rpcs = [];
    await wire(p2);
    await p2.goto(`${BASE}#/wholesaler/inventory/products`, { waitUntil: "load" });
    await p2.locator(`[data-product-id="${PID}"]`).waitFor();
    await p2.evaluate(([pid]) => [...document.querySelector(`[data-product-id="${pid}"]`).querySelectorAll("button")].find((b) => /^\s*packs/i.test(b.textContent))?.click(), [PID]);
    await p2.locator(".pdrawer-body").waitFor(); await p2.waitForTimeout(700);
    const r = await p2.evaluate(() => {
      const card = document.querySelector(".pdrawer"), body = document.querySelector(".pdrawer-body"), filler = document.createElement("div");
      filler.style.height = "1500px"; body.appendChild(filler);           // a product with many boxes
      body.scrollTop = 99999;
      const b = card.getBoundingClientRect();
      return { bottom: Math.round(b.bottom), right: Math.round(b.right), h: innerHeight, w: innerWidth, top: body.scrollTop, end: Math.round(filler.getBoundingClientRect().bottom) };
    });
    if (SHOTS) await p2.screenshot({ path: join(SHOTS, `6-boxes-${w}.png`) });
    ok(r.bottom <= r.h && r.right === r.w && r.top > 400 && r.end <= r.h, `at ${w} px it stays on the screen and reaches its last line (${JSON.stringify(r)})`);
    await c2.close();
  }
} catch (e) { failed++; console.log("  ✗ stopped: " + e.message.split("\n").slice(0, 4).join(" ")); }
await browser.close(); srv.close();
console.log(`\n${failed ? "✗ FAIL" : "✓ PASS"} — ${passed + failed} assertions, ${failed} failed.`);
process.exit(failed ? 1 : 0);
