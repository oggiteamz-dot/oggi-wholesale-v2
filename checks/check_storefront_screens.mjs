// =============================================================================
// CHECK: storefronts replace catalogues           (18 Dec 2026, Desk #937, migrations 174 + 175)
// =============================================================================
// Hadi: "I want to scrap the option, the concept of a catalog. Completely." "We can have multiple storefronts, each one
// could be active on its own, or we can turn them off whenever we want." This drives the REAL wholesaler screens in
// Chromium at phone width against a small in-memory stand-in for the database, and looks at what is WRITTEN.
//
//   node checks/check_storefront_screens.mjs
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
const products = Array.from({ length: 9 }, (_, i) => ({ id: id(100 + i), wid: "w1", name: i < 3 ? `Linen shirt ${i}` : `Jean ${i}`, source_ref: `C-${100 + i}`, category: "Tops", selling_model: "open", base_unit: 1,
  archived: false, gallery: [{ url: `https://img.test/${i}.webp`, kind: "colour" }], gallery_removed: [], hide_closeups: false, catalog_only: true, created_at: `2026-01-0${i + 1}` }));
const variants = products.map((p, i) => ({ id: id(300 + i), product_id: p.id, sku: `C-${100 + i}-M`, price: 10, cost: null, moq_qty: null, barcode: null, extra_attrs: { color: "Black", size: "M", colorHex: "#111111", colorRank: 1 }, image_url: p.gallery[0].url, images: [p.gallery[0].url], archived: false }));
const MAIN = id(1), WOMEN = id(2), ALL = id(60), WLIST = id(61), OFFER = id(62);
let db, rpcs;
function fresh() {
  rpcs = [];
  const cat = (x) => ({ wid: "w1", description: "", active: true, access_tier: 1, discount_pct: 0, discount_mode: "combine", kind: "normal", offer_pct: 0, starts_on: null, ends_on: null, offer_combine: false, share_token: "tok12345678", is_default: false, ...x });
  db = {
    v2_wholesalers: [{ wid: "w1", name: "Test store", active: true, currency: "$", settings: {} }], v2_products: products.map((p) => ({ ...p })), v2_product_variants: variants.map((v) => ({ ...v })),
    v2_catalogs: [cat({ id: ALL, name: "Main Catalog", is_default: true }), cat({ id: WLIST, name: "Women", storefront_id: WOMEN }), cat({ id: OFFER, name: "Eid offer", kind: "offer", offer_pct: 6 })],
    v2_catalog_products: [...products.map((p) => ({ catalog_id: ALL, product_id: p.id })), { catalog_id: WLIST, product_id: products[0].id }, { catalog_id: OFFER, product_id: products[0].id, offer_pct: null }],
    v2_locations: [{ id: id(50), wid: "w1", name: "Main warehouse", is_default: true, active: true, archived: false }], v2_brands: [],
    sf: [{ id: MAIN, slug: "w1", name: "Test store", is_main: true, active: true, sort_order: 1, catalog_ids: [], product_count: 9, show_before_approval: true },
         { id: WOMEN, slug: "w1-women", name: "Women", is_main: false, active: true, sort_order: 2, catalog_ids: [WLIST], product_count: 1, show_before_approval: true }],
  };
}
const RPC = {
  v2_my_storefronts: () => db.sf,
  v2_storefront_picks: (a) => (a.p_id === WOMEN ? { whole: false, products: [products[0].id], pinned: [] } : { whole: true, products: products.map((p) => p.id), pinned: [] }),
  v2_set_storefront_active: (a) => { db.sf.find((s) => s.id === a.p_id).active = a.p_active; return [{ ok: true, msg: a.p_active ? "On. Its link works now." : "Off. Nobody can open it until you switch it on again." }]; },
  v2_save_storefront: (a) => [{ ok: true, msg: "Saved.", storefront_id: a.p_id || id(3), slug: "x" }],
  v2_set_storefront_products: (a) => [{ ok: true, msg: "Saved.", product_count: a.p_products.length }],
  v2_product_storefronts: () => db.sf.map((s) => ({ id: s.id, name: s.name, slug: s.slug, is_main: s.is_main, active: s.active, whole: !s.catalog_ids.length, shown: true })),
  v2_set_product_storefronts: () => true,
  v2_storefront_for_token: () => "w1", v2_home_storefront: () => "w1",
};
function rows(table, url) {
  let out = [...(db[table] || [])];
  for (const [k, val] of url.searchParams) {
    const m = /^(eq|in)\.(.*)$/.exec(val); if (!m || ["select", "order", "limit"].includes(k)) continue;
    const list = m[1] === "in" ? m[2].replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")) : [m[2]];
    out = out.filter((r) => list.includes(String(r[k] ?? null)));
  }
  return out;
}
async function wire(page, lang = "en") {
  await page.route("https://img.test/**", (r) => r.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="80"><rect width="60" height="80" fill="#9ab"/></svg>` }));
  await page.route(/supabase\.co\//, async (route) => {
    const req = route.request(), url = new URL(req.url()), one = /pgrst\.object/.test(req.headers().accept || "");
    const send = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "content-range": "0-0/*" }, body: JSON.stringify(body) });
    if (url.pathname.startsWith("/auth/v1/user")) return send(USER);
    const t = url.pathname.split("/").pop();
    if (url.pathname.includes("/rpc/")) { const a = req.postDataJSON() || {}; rpcs.push({ name: t, args: a }); return send(RPC[t] ? RPC[t](a) : []); }
    if (t === "v2_user_profiles") { const b = { role: "wholesaler", wid: "w1", wholesaler_name: "Test store", actor_label: "Test store" }; return send(one ? b : [b]); }
    if (!url.pathname.startsWith("/rest/v1/")) return send({});
    const m = req.method(); let out;
    if (m === "PATCH") { out = rows(t, url); out.forEach((r) => Object.assign(r, req.postDataJSON())); }
    else if (m === "POST") { out = [].concat(req.postDataJSON()).map((r, i) => ({ id: id(5000 + (db[t] || []).length + i), ...r })); (db[t] ||= []).push(...out); }
    else if (m === "DELETE") { out = rows(t, url); db[t] = (db[t] || []).filter((r) => !out.includes(r)); }
    else out = rows(t, url);
    if (one) return out[0] ? send(out[0]) : send({ code: "PGRST116", message: "0 rows" }, 406);
    return send(out);
  });
  await page.addInitScript(([user, l]) => { localStorage.setItem("oggi.lang", l);
    localStorage.setItem("oggi-v2-auth", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 36000, user })); }, [USER, lang]);
}
const browser = await chromium.launch();
async function open(path, lang) {
  fresh();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(9000);
  page.errs = []; page.on("pageerror", (e) => page.errs.push(e.message));
  await wire(page, lang);
  await page.goto(`${BASE}#${path}`, { waitUntil: "load" });
  page.shot = async (n) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${n}.png`) }); };
  return page;
}
const last = (name) => rpcs.filter((r) => r.name === name).pop()?.args;
const done = async (page) => { ok(!page.errs.length, `no errors on the page ${page.errs.slice(0, 2).join(" | ")}`); await page.context().close(); };

try {
  console.log("\n1. the list: each one on or off");
  let page = await open("/wholesaler/storefronts");
  await page.locator('[data-testid="storefront-card"]').nth(1).waitFor();
  await page.shot("1-list");
  ok(await page.locator('[data-testid="open-website"]').getAttribute("href") === "#/shop/w1", "'Open my website' opens the main storefront");
  await page.locator(".sf-onoff").nth(0).click();
  await page.waitForTimeout(400);
  ok(last("v2_set_storefront_active")?.p_id === MAIN && last("v2_set_storefront_active")?.p_active === false, "the MAIN storefront can be switched off");
  ok(await page.locator('[data-testid="open-website"]').getAttribute("href") === "#/shop/w1-women", "the website button moves to the next one that is on");
  await page.locator(".sf-onoff").nth(1).click();
  await page.waitForTimeout(400);
  ok(await page.locator(".sf-closed-note").isVisible(), "with every one off it says nobody can open the shop");
  ok(await page.locator('[data-testid="storefront-card"] a[target="_blank"]:visible').count() === 0, "and a storefront that is off has no Open button");
  await page.shot("1-all-off");
  ok(!/atalog/.test(await page.locator("body").innerText()), "the word catalogue is nowhere on the screen");
  await done(page);

  console.log("\n2. what it shows");
  page = await open(`/wholesaler/storefronts/${WOMEN}`);
  await page.locator(".ppk-card").first().waitFor();
  ok(await page.locator(".ppk-card.is-on").count() === 1, "it opens with the products already on it");
  await page.locator(".ppk-search").fill("linen");
  ok(await page.locator(".ppk-card:visible").count() === 3, "searching narrows the pictures");
  await page.locator("[data-all]").click();
  await page.locator(".ppk-search").fill("");
  ok(/3 of 9/.test(await page.locator(".ppk-count").innerText()), "search + Pick all picks those three, and the choice survives the search");
  await page.locator(".ppk-card.is-on .ppk-pin").nth(1).click();
  await page.locator(".ppk-grid").scrollIntoViewIfNeeded(); await page.shot("2-picks");
  await page.locator('[data-testid="storefront-save"]').click();
  await page.waitForTimeout(600);
  let w = last("v2_set_storefront_products");
  ok(w?.p_id === WOMEN && w.p_whole === false && w.p_products.length === 3 && w.p_pinned.length === 1, "saving writes the three products and the one shown first");
  ok(last("v2_save_storefront")?.p_catalog_ids === null, "and leaves the old catalogue choice alone");
  await page.locator('[name="what"][value="all"]').first().check({ force: true });
  await page.locator('[data-testid="storefront-save"]').click();
  await page.waitForTimeout(600);
  ok(last("v2_set_storefront_products")?.p_whole === true, "'Everything in my store' is one tap");
  await done(page);

  console.log("\n3. a new one");
  page = await open("/wholesaler/storefronts/new");
  await page.locator('[name="name"]').fill("Linen only");
  await page.locator('[name="what"][value="some"]').check({ force: true });
  await page.locator(".ppk-card").first().waitFor();
  await page.locator('[data-testid="storefront-save"]').click();
  await page.waitForTimeout(300);
  ok(!last("v2_save_storefront"), "no product picked: it says so and makes nothing");
  await page.locator(".ppk-tap").nth(2).click();
  await page.locator('[data-testid="storefront-save"]').click();
  await page.waitForTimeout(600);
  ok(last("v2_save_storefront")?.p_name === "Linen only" && last("v2_set_storefront_products")?.p_products.length === 1, "one product: the storefront is made with it");
  await done(page);

  console.log("\n4. old addresses");
  for (const [from, to] of [["/wholesaler/catalogs", "#/wholesaler/storefronts"], [`/wholesaler/catalogs/${WLIST}`, `#/wholesaler/storefronts/${WOMEN}`], [`/wholesaler/catalogs/${OFFER}`, `#/wholesaler/offers/${OFFER}`]]) {
    page = await open(from); await page.waitForTimeout(1500);
    const at = await page.evaluate(() => location.hash);
    ok(at === to, `${from.slice(0, 30)}… lands on ${to.slice(0, 26)}… (${at.slice(0, 40)})`);
    await page.context().close();
  }
  page = await open("/c/tok12345678"); await page.waitForTimeout(2000);
  ok(await page.evaluate(() => location.hash) === "#/shop/w1", "a catalogue link already sent to a buyer opens the storefront");
  await page.evaluate(() => { location.hash = "#/wholesaler/offers"; });
  await page.locator('[data-testid="offer-new"]').waitFor({ timeout: 8000 }).catch(() => {});
  ok(await page.locator('[data-testid="offer-new"]').count() === 1, "from a shop back to your own screens in the same tab: the screen, not 'Page not found'");
  ok(/Storefronts|Website/.test(await page.locator('[aria-current="page"]').first().textContent()), "and on Offers the menu lights Storefronts");
  await page.evaluate(() => { location.hash = "#/shop/"; });
  await page.context().close();

  console.log("\n5. offers");
  page = await open("/wholesaler/offers/new");
  await page.locator('[name="name"]').fill("Weekend");
  await page.locator("#offer-pct").fill("10");
  await page.locator('[data-days="3"]').click();
  await page.locator(".ppk-tap").nth(0).click(); await page.locator(".ppk-tap").nth(1).click();
  await page.locator(".ofr-item-pct input:visible").nth(1).fill("20");
  await page.shot("5-offer");
  await page.locator('[data-testid="offer-save"]').click();
  await page.locator('[data-testid="offer-card"]').nth(1).waitFor();
  const made = db.v2_catalogs.find((c) => c.name === "Weekend"), inIt = db.v2_catalog_products.filter((x) => x.catalog_id === made?.id);
  ok(made?.kind === "offer" && made.offer_pct === 10 && !!made.starts_on && !!made.ends_on, "a new offer: 10%, with its days");
  ok(inIt.length === 2 && inIt.some((x) => x.offer_pct === 20), "two items, one with its own 20%");
  await done(page);

  console.log("\n6. Show in, on the product");
  page = await open("/wholesaler/inventory/products");
  await page.locator(`[data-product-id="${products[8].id}"]`).waitFor();
  await page.waitForTimeout(500);
  ok(/Test store/.test(await page.locator(`[data-product-id="${products[8].id}"] .inv-cat-chips`).innerText()) && !/Women/.test(await page.locator(`[data-product-id="${products[8].id}"] .inv-cat-chips`).innerText()), "a product's card names the storefronts it is on, and only those");
  await page.evaluate(([pid]) => [...document.querySelector(`[data-product-id="${pid}"]`).querySelectorAll("button")].find((b) => /^\s*edit/i.test(b.textContent))?.click(), [products[8].id]);
  await page.locator("#pb-showin input").nth(1).waitFor();
  await page.locator("#pb-showin").scrollIntoViewIfNeeded(); await page.shot("6-show-in");
  await page.locator("#pb-showin input").nth(1).uncheck();
  await page.locator("#pb-save").click();
  await page.waitForTimeout(1500);
  ok(JSON.stringify(last("v2_set_product_storefronts")?.p_ids) === JSON.stringify([MAIN]), "unticking one storefront takes the product off that one only");
  await done(page);

  console.log("\n7. Arabic");
  page = await open("/wholesaler/storefronts", "ar");
  await page.locator('[data-testid="storefront-card"]').nth(1).waitFor(); await page.waitForTimeout(500);
  const ar = await page.locator("main, #view-outlet, body").first().innerText();
  ok(/افتح موقعي/.test(ar) && /العروض/.test(ar) && !/كتالوج/.test(ar), "the screen is in Arabic, with no catalogue word");
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "and nothing runs off the side");
  await page.shot("7-arabic");
  await done(page);
} catch (e) { failed++; console.log("  ✗ stopped: " + e.message.split("\n").slice(0, 4).join(" ")); }
await browser.close(); srv.close();
console.log(`\n${failed ? "✗ FAIL" : "✓ PASS"} — ${passed + failed} assertions, ${failed} failed.`);
process.exit(failed ? 1 : 0);
