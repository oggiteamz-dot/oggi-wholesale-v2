// The second round of 18 Dec 2026 fixes (Desk #944), on a folding phone closed and open:
//   1 View as buyer never closes by itself   2 pictures come in the right size   3 the Dashboard   4 swiping in rows
//   5 Stock shows every product   6 one ratio for every pack   7 a dropped read is not "no products"   8 cart pictures
import { serve, launch, wire, newPage, freshDb, FOLDED, UNFOLDED, id, img, USER, PID } from "./_lab.mjs";
import { mkdirSync } from "node:fs";
const SHOTS = process.env.SHOTS || ""; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log("  ✗", what); } else console.log("  ✓", what); };
const { srv, base } = await serve();
const browser = await launch();
const shot = (p, name) => (SHOTS ? p.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
const OURS = "https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/v2-product-img/";
const colour = (name, hex, file) => ({ name, hex, images: [file] });
const G = [
  { id: id(1), name: "Mary Jane", cat: "Shoes", sizes: ["36", "37"], cs: [colour("Black", "#111111", `${OURS}_auto/black-1.jpg`), colour("Navy", "#1f2a44", `${OURS}_auto/navy-2.jpg`), colour("Beige", "#d6c3a5", `${OURS}_auto/beige-3.jpg`)] },
  ...[2, 3, 4, 5, 6].map((k) => ({ id: id(k), name: `Shirt ${k}`, cat: "Shirts", sizes: ["M"], cs: k === 2 ? [colour("White", "#ffffff", `${OURS}_auto/shirt-2.jpg`)] : [colour("Sky", "#77aaaa", `${OURS}_auto/shirt-${k}.jpg`), colour("Red", "#b91c1c", `${OURS}_auto/red-${k}.jpg`)] })),
];
const world = () => {
  const w = { db: freshDb(), rpcs: [], imgs: [], small: true, dead: new Set() };
  w.on = {
    v2_storefront_facts: () => [{ id: id(70), wid: "w1", slug: "w1", name: "Test store", active: true, is_main: true, wholesaler_name: "Test store", show_before_approval: false, access_mode: "approval", hero_cta: "", hero_url: "", store_token: "tok", currency: "$", sibling_count: 0 }],
    v2_home_storefront: () => "w1", v2_best_seller_ids: () => [], v2_storefront_layout: () => ({ v: 1, slides: [], cats: [], sections: {} }),
    v2_my_storefronts: () => [{ id: id(70), slug: "w1", name: "Test store", active: true, is_main: true }],
    v2_store_preview_session: () => [{ ok: true, account_id: id(90), client_id: null, wid: "w1", wholesaler_name: "Test store", shop_name: null, discount_pct: 0, actor_label: "Store preview", main_slug: "w1" }],
    v2_buyer_account: () => [{ must_change_password: false }], v2_public_wholesaler: () => [{ wid: "w1", name: "Test store", currency: "$" }],
    v2_buyer_catalogs: () => [{ id: id(60), name: "All", is_default: true, access_tier: 1 }], v2_public_default_location: () => [{ id: id(50), wid: "w1", name: "Main warehouse" }],
    v2_storefront_product_ids: () => G.map((g) => ({ product_id: g.id })),
    v2_buyer_list_prices: () => [], v2_owner_wholesaler_summary: (a) => [{ orders_count: a.p_from ? 14 : 99, revenue: 1200, avg_order_value: 80, units_sold: 300, clients_total: 7, cancelled_count: 1 }],
    v2_store_readiness: () => [{ products: 4 }], v2_reserve_stock: () => [{ id: id(800) }],
    v2_buyer_store_read: (a) => (a.p_account_id !== id(90) ? [] : G.flatMap((g, gi) => g.cs.flatMap((c, i) => g.sizes.map((z, k) => ({ product_id: g.id, product_name: g.name, description: "", category: g.cat, created_at: new Date(Date.now() - (gi + 1) * 3600000).toISOString(), selling_model: "open", base_unit: 1, catalog_only: false, sort_order: gi,
      variant_id: id(200 + gi * 50 + i * 10 + k), sku: `S${gi}${i}${k}`, price: 33, extra_attrs: { color: c.name, size: z, colorHex: c.hex, colorRank: i }, image_url: c.images[0], images: c.images, total_on_hand: 10, total_reserved: 0, total_available: 10 }))))),
  };
  return w;
};
/** our own picture store (small copies included), and reads that can be made to die */
async function extras(ctxOrPage, w) {
  await ctxOrPage.route(/\/storage\/v1\/object\/public\//, (r) => {
    const u = r.request().url(); w.imgs.push(u);
    if (/\/_s\//.test(u) && !w.small) return r.fulfill({ status: 400, contentType: "application/json", body: "{}" });
    return r.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="${/black/.test(u) ? "#222" : /navy/.test(u) ? "#1f2a44" : /beige/.test(u) ? "#d6c3a5" : /red/.test(u) ? "#b91c1c" : "#7aa"}"/></svg>` });
  });
  await ctxOrPage.route(/\/rest\/v1\/rpc\//, (r) => { const name = new URL(r.request().url()).pathname.split("/").pop(); return w.dead.has(name) ? r.abort("connectionreset") : r.fallback(); });
}
const open = async (vp, w, opts) => { const p = await newPage(browser, vp, w, opts); await extras(p, w); return p; };
const finger = async (p, box, fx = 0.85, tx = 0.15) => {
  const cdp = await p.context().newCDPSession(p), y = box.y + box.height / 2, t = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x == null ? [] : [{ x, y }] });
  await t("touchStart", box.x + box.width * fx);
  for (let k = fx; k > tx; k -= 0.06) { await t("touchMove", box.x + box.width * k); await p.waitForTimeout(12); }
  await t("touchEnd"); await p.waitForTimeout(800);
};
const unlocked = (p) => p.evaluate(() => /\$\s?33/.test(document.body.innerText) && !/Sign up to see the goods|Sign up for prices/.test(document.body.innerText));
const shop = (p) => p.waitForSelector('[data-anchor="collection"] .sa-tile');

for (const [vpName, vp] of [["folded", FOLDED], ["unfolded", UNFOLDED]]) {
  console.log(`\n${vpName}`);
  // ------------------------------------------------------------------------------------------------ 3. the Dashboard
  const w = world(); let p = await open(vp, w);
  await p.goto(base + "#/wholesaler"); await p.waitForSelector('[data-testid="open-website"]'); await p.waitForFunction(() => /14/.test(document.querySelector('[data-testid="dash-numbers"]')?.innerText || ""));
  const order = await p.evaluate(() => { const y = (s) => document.querySelector(s)?.getBoundingClientRect().top ?? -1; return [y(".dash-range"), y('[data-testid="dash-numbers"]'), y('[data-testid="dashboard-tools"]')]; });
  ok(order[0] > 0 && order[0] < order[1] && order[1] < order[2], `3 the time frame, then the numbers, then the rest (${order.map(Math.round)})`);
  ok(order[1] < vp.height * 0.4, "3 the numbers are on the first screen, at the top");
  ok((await p.locator(".dash-range button").allInnerTexts()).slice(0, 3).join() === "Today,This week,This month", "3 Today / This week / This month are the first three");
  ok(await p.locator('[data-testid="dash-numbers"] .stat-card').count() === 6, "3 six squares");
  for (const h of ["photos", "photos/mine", "storefronts", "whatsapp", "whatsapp/broadcast", "plan", "visibility", "ranking-policy"]) ok(await p.locator(`[data-testid="dashboard-tools"] a.dt-tile[href="#/wholesaler/${h}"]`).isVisible(), `3 a way to /${h}`);
  ok(await p.locator('[data-testid="open-website"]').getAttribute("href") === "#/shop/w1" && await p.locator('[data-testid="dashboard-tools"] [data-testid="view-as-buyer"]').isVisible() && await p.locator('[data-testid="store-checklist"]').isVisible(), "3 the website, View as buyer and the checklist");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "3 nothing hangs off the side");
  await shot(p, `dashboard_${vpName}`);

  // ------------------------------------------------------------------------------------------ 1. the shop stays open
  await p.locator('[data-testid="view-as-buyer"]').first().click(); await shop(p); await p.waitForTimeout(400);
  ok(await unlocked(p), "1 View as buyer opens the shop with prices");
  await p.reload(); await shop(p); ok(await unlocked(p), "1 still open after a reload");
  await p.evaluate(() => sessionStorage.clear()); await p.reload(); await shop(p); ok(await unlocked(p), "1 still open when the phone threw the tab away");
  // leaving the app and coming back: the sign-in library says SIGNED_IN again, then he goes to another screen
  await p.evaluate(() => { let v = "hidden"; Object.defineProperty(document, "visibilityState", { configurable: true, get: () => v }); document.dispatchEvent(new Event("visibilitychange")); v = "visible"; document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("visibilitychange")); });
  await p.waitForTimeout(700); await p.evaluate(() => { location.hash = "#/buyer/cart"; }); await p.waitForTimeout(700); await p.evaluate(() => { location.hash = "#/shop/w1"; }); await shop(p);
  ok(await unlocked(p), "1 still open after leaving the app and coming back");
  const two = await p.context().newPage(); two.setDefaultTimeout(9000); await wire(two, w); await extras(two, w);
  await two.goto(base + "#/shop/w1"); await shop(two); ok(await unlocked(two), "1 open in a second tab too");
  await two.goto("about:blank"); await two.goto(base); await shop(two); ok(await unlocked(two), "1 and when the app is opened again from its icon");
  await two.goto("about:blank"); await two.goto(base + "#/wholesaler"); await two.waitForSelector('[data-testid="dashboard-tools"]'); ok(true, "1 his back end still opens in its own tab"); await two.close();
  // a weak connection: his own sign-in ran out and cannot be refreshed
  await p.route(/\/auth\/v1\/token/, (r) => r.abort("connectionreset"));
  await p.addInitScript((user) => localStorage.setItem("oggi-v2-auth", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) - 50, user })), USER);
  await p.reload(); await p.waitForSelector('[data-anchor="collection"] .sa-tile', { timeout: 45000 }); ok(await unlocked(p), "1 still open when his own sign-in cannot be refreshed");
  ok(p.errs.length === 0, "1 no errors: " + p.errs.join("; ")); await p.context().close();

  { // the way back, and signing out
    const w1 = world(), q = await open(vp, w1);
    await q.goto(base + "#/wholesaler"); await q.locator('[data-testid="view-as-buyer"]').first().click(); await shop(q);
    await q.locator('[data-testid="r164-back"]').click(); await q.waitForSelector('[data-testid="dashboard-tools"]');
    ok(!(await q.evaluate(() => localStorage.getItem("oggi-v2-dev-session"))), "1 Back to my back end ends it");
    await q.locator('[data-testid="view-as-buyer"]').first().click(); await shop(q);
    await q.evaluate(async () => { const { devAuth } = await import("/js/lib/dev-auth.js"); await devAuth.logout(); });
    ok(await q.evaluate(() => !/"preview":true/.test(localStorage.getItem("oggi-v2-dev-session") || "")), "1 signing out ends it");
    await q.evaluate(() => { localStorage.setItem("oggi-v2-dev-session", JSON.stringify({ role: "buyer", wid: "w1", accountId: "x", preview: true })); localStorage.removeItem("oggi-v2-auth"); });
    const keys = await q.evaluate(() => Object.keys(localStorage)); ok(!keys.includes("oggi-v2-auth"), "1 (signed out)");
    await q.context().close();
    const r = await open(vp, w1, { signedIn: false }); await r.addInitScript(() => localStorage.setItem("oggi-v2-dev-session", JSON.stringify({ role: "buyer", wid: "w1", accountId: "x", preview: true })));
    let asks = 0; r.on("request", (q) => { if (q.method() === "POST" && /rpc\/v2_storefront_layout/.test(q.url())) asks++; });
    await r.goto(base + "#/shop/w1"); await r.waitForSelector('[data-testid="sa-locked"]'); ok(asks === 1, `2 the shop asks for its layout once (${asks})`); ok(!(await unlocked(r)), "1 without his sign-in a left-over preview opens nothing"); await r.context().close();
  }

  // ------------------------------------------------------------------------------- 2 + 4. pictures, and swiping in rows
  const w2 = world(); p = await open(vp, w2);
  await p.goto(base + "#/wholesaler"); await p.locator('[data-testid="view-as-buyer"]').first().click(); w2.imgs.length = 0; await shop(p); await p.waitForTimeout(1200);
  ok(w2.imgs.length > 0 && w2.imgs.every((u) => /\/_s\/\d+\//.test(u)), `2 not one full-size file on the first page (${w2.imgs.filter((u) => !/\/_s\//.test(u)).length} of ${w2.imgs.length})`);
  const rail = p.locator(".sa-rail").first(); await rail.evaluate((r) => r.scrollIntoView({ block: "center" })); await p.waitForTimeout(600);
  const tile = rail.locator(".sa-tile", { hasText: "Mary Jane" });
  ok(/\/_s\/800\//.test(await tile.locator(".sv-track img").first().getAttribute("src")), "2 a tile asks for the 800 px copy");
  ok(!!(await tile.locator(".sv-track img").nth(2).getAttribute("data-src")), "2 the third picture waits until somebody swipes");
  const at = () => tile.locator(".sv-track").evaluate((t) => Math.round(t.scrollLeft / t.clientWidth)), railX = () => rail.evaluate((r) => Math.round(r.scrollLeft));
  await finger(p, await tile.locator(".sv-track").boundingBox());
  ok(await at() === 1 && await railX() === 0, `4 a swipe on the picture moves its own pictures only (picture ${await at()}, row ${await railX()})`);
  ok(/\/_s\/800\//.test(await tile.locator(".sv-track img").nth(2).getAttribute("src") || ""), "2 and now the next one is fetched");
  await finger(p, await tile.locator(".sv-track").boundingBox()); await finger(p, await tile.locator(".sv-track").boundingBox());
  ok(await at() === 2 && await railX() === 0, "4 at the last picture the row still does not move");
  await finger(p, await tile.locator(".sa-tmeta").boundingBox(), 0.95, 0.05);
  ok(await railX() > 40 && await at() === 2, `4 a swipe on the name moves the row (${await railX()})`);
  await rail.evaluate((r) => { r.style.scrollSnapType = "none"; r.scrollLeft = r.querySelectorAll(".sa-tile")[1].offsetLeft - 20; r.style.scrollSnapType = ""; }); await p.waitForTimeout(500);
  const before = await railX(), one = rail.locator(".sa-tile", { hasText: "Shirt 2" });
  await finger(p, await one.locator(".sa-ph").boundingBox(), 0.9, -0.5);
  ok(await one.locator(".sv-track").count() === 0 && await railX() > before + 30, `4 an item with one picture: the picture moves the row (${before} → ${await railX()})`);
  await shot(p, `row_${vpName}`);
  // a copy that is not made yet
  { const w3 = world(); w3.small = false; const q = await open(vp, w3); await q.goto(base + "#/wholesaler"); await q.locator('[data-testid="view-as-buyer"]').first().click(); await shop(q); await q.locator('[data-anchor="collection"]').scrollIntoViewIfNeeded(); await q.waitForTimeout(1200);
    const src = await q.locator('[data-anchor="collection"] .sa-tile img').first().evaluate((i) => [i.src, i.naturalWidth]); ok(/_auto\/black-1\.jpg$/.test(src[0]) && src[1] > 0, "2 a copy that is not there yet shows the original instead"); await q.context().close(); }

  // ------------------------------------------------------------------------------------------------ 8. the cart's pictures
  await p.locator(".sa-tile", { hasText: "Mary Jane" }).last().locator(".sa-nm").click(); await p.waitForSelector('[data-testid="sa-pdp"]');
  ok((await p.locator(".pc-photo img").first().getAttribute("src")).includes("/_s/1400/"), "2 the item page asks for the 1400 px copy");
  await p.evaluate(([pid, v1, v2]) => { const line = (v, size) => ({ variantId: v, productId: pid, productName: "Mary Jane", color: "Navy", size, qty: 2, price: 33, listPrice: 33, colorHex: "#1f2a44" });
    localStorage.setItem("oggi-v2-cart-w1", JSON.stringify([line(v1, "36"), line(v2, "37")])); }, [id(1), id(210), id(211)]);
  await p.goto(base + "?again=1#/buyer/cart"); await p.waitForTimeout(2500);
  const head = p.locator(".r829-ph, .cart-thumb").first(); await head.waitFor();
  w2.imgs.length = 0; await head.click(); await p.waitForSelector(".pv-backdrop");
  ok(/navy-2/.test(await p.locator(".pv-slide img").first().getAttribute("src")) && await p.locator(".pv-slide").count() === 3, "8 a tap on a cart picture opens it big, the colour ordered first");
  await p.waitForTimeout(500); ok(!w2.imgs.some((u) => !/\/_s\//.test(u)), "2 opening it big does not fetch the original");
  const im = await p.locator(".pv-slide img").first().boundingBox(), mx = im.x + im.width / 2, my = im.y + im.height / 2;
  await p.touchscreen.tap(mx, my); await p.waitForTimeout(90); await p.touchscreen.tap(mx, my); await p.waitForTimeout(700);
  ok(w2.imgs.some((u) => /_auto\/navy-2\.jpg$/.test(u) && !/\/_s\//.test(u)) && await p.locator(".pv-slide.is-zoomed").count() === 1, "2 zooming in fetches the original, and zooms");
  await shot(p, `cart_zoom_${vpName}`);
  await p.touchscreen.tap(mx, my); await p.waitForTimeout(90); await p.touchscreen.tap(mx, my); await p.waitForTimeout(400);
  await shot(p, `cart_photo_${vpName}`);
  await p.locator(".pv-action").click(); await p.waitForSelector('[data-testid="sa-pdp"]'); ok(/Mary Jane/.test(await p.locator('[data-testid="sa-pdp"]').innerText()), "8 and its button opens the item");
  ok(p.errs.length === 0, "no errors: " + p.errs.join("; ")); await p.context().close();

  // ------------------------------------------------------------------------------------------------------ 7. a dropped read
  for (const dead of ["v2_buyer_store_read", "v2_storefront_product_ids"]) {
    const w4 = world(), q = await open(vp, w4); await q.goto(base + "#/wholesaler"); await q.locator('[data-testid="view-as-buyer"]').first().click(); await shop(q);
    w4.dead.add(dead); await q.reload(); await q.waitForSelector('[data-testid="did-not-load"]', { timeout: 15000 });
    ok(!/No products/i.test(await q.locator("body").innerText()) && await q.locator('[data-testid="conn-bar"]').count() === 1, `7 ${dead} dropped: it says it did not load, never "no products"`);
    if (dead === "v2_buyer_store_read") await shot(q, `dropped_${vpName}`);
    w4.dead.clear(); await shop(q); ok(await unlocked(q), "7 and the shop comes back by itself"); await q.context().close();
  }

  // --------------------------------------------------------------------------------------------------------- 5. Stock
  const w5 = world(); const P = w5.db.v2_products; P[1].catalog_only = false; w5.db.v2_inventory_balances_live.push({ variant_id: id(20), location_id: id(50), qty_on_hand: 5, qty_reserved: 0, qty_available: 5, v2_locations: { name: "Main warehouse" } });
  P.push({ id: id(130), wid: "w1", name: "No sizes yet", category: "Tees", selling_model: "open", archived: false, gallery: [], gallery_removed: [], catalog_only: true, created_at: "2026-01-01" }, { id: id(131), wid: "w1", name: "Old hidden thing", archived: true, gallery: [], gallery_removed: [], catalog_only: true, created_at: "2026-01-01" });
  p = await open(vp, w5); await p.goto(base + "#/wholesaler/inventory"); await p.waitForSelector('[data-testid="needs-setup"]');
  const names = await p.locator(".pcard-name").allInnerTexts();
  ok(names.length === 5 && !names.includes("Old hidden thing") && names.includes("No sizes yet"), `5 Stock shows every product (${names.join(", ")})`);
  const ns = p.locator('[data-testid="needs-setup"]'); ok(await ns.count() === 4 && (await ns.allInnerTexts()).every((t) => /Needs setup/i.test(t)), "5 the four without quantities say Needs setup");
  ok(await ns.first().evaluate((e) => getComputedStyle(e).borderTopColor) === "rgb(220, 38, 38)", "5 with a red border");
  ok(await p.locator(".pcard:not(.needs-setup)").count() === 1 && !/Needs setup/i.test(await p.locator(".pcard:not(.needs-setup)").innerText()), "5 the counted one does not");
  await ns.first().scrollIntoViewIfNeeded(); await shot(p, `stock_${vpName}`);
  await p.locator('[data-testid="needs-setup"]', { hasText: "Mary Jane" }).locator(".pcard-media").click(); await p.waitForSelector('[data-testid="qty-lock"].is-open'); await p.waitForTimeout(500);
  const ly = await p.locator('[data-testid="qty-lock"]').boundingBox(); ok(ly.y > 0 && ly.y < vp.height * 0.6, `5 a tap opens its quantities, unlocked and on screen (${Math.round(ly.y)})`);
  await shot(p, `stock_quantities_${vpName}`);
  ok(p.errs.length === 0, "no errors: " + p.errs.join("; ")); await p.context().close();

  // --------------------------------------------------------------------------------------------------------- 6. packs
  p = await open(vp, world()); await p.goto(base + "#/wholesaler"); await p.waitForSelector('[data-testid="dashboard-tools"]');
  await p.evaluate(async () => {
    const { renderOrderSetup } = await import("/js/components/order-setup.js"); const S = ["S", "M", "L", "XL"], C = ["Black", "Navy", "Red"]; let k = 0;
    const variants = C.flatMap((c) => S.filter((s) => !(c === "Red" && s === "XL")).map((s) => ({ id: `v${k++}`, color: c, size: s, colorHex: "#222", image_url: null })));
    const o = document.getElementById("view-outlet"); o.innerHTML = ""; o.appendChild(renderOrderSetup({ product: { id: "p1", name: "Coat", selling_model: "prepack", variants }, wid: "w1" }));
  });
  const nums = (i) => p.locator(".os-box").nth(i).locator(".os-stepn").allInnerTexts().then((a) => a.join("-"));
  await p.waitForTimeout(500); await p.locator("#os-add-colour").click();
  ok(await p.locator('[data-testid="copy-ratio"]').isDisabled(), "6 nothing to copy while the pack is empty");
  const plus = async (box, i, times) => { for (let t = 0; t < times; t++) await p.locator(".os-box").nth(box).locator('.os-step button[data-d="1"]').nth(i).click(); };
  await plus(0, 0, 1); await plus(0, 1, 3); await plus(0, 2, 2); await plus(0, 3, 1);
  ok(/1-3-2-1 for all colours/.test(await p.locator('[data-testid="copy-ratio"]').first().innerText()), "6 the button says the ratio it will copy");
  await p.locator('[data-testid="copy-ratio"]').first().click(); await p.waitForTimeout(400);
  ok(await p.locator(".os-box").count() === 3 && await nums(0) === "1-3-2-1" && await nums(1) === "1-3-2-1" && await nums(2) === "1-3-2", `6 one tap makes the missing packs with the same ratio (${await nums(1)}, ${await nums(2)}: Red has no XL)`);
  await plus(0, 0, 1); await p.locator('[data-testid="copy-ratio"]').first().click(); await p.waitForTimeout(300);
  ok(await p.locator(".os-box").count() === 3 && await nums(1) === "2-3-2-1", "6 again: it fills the packs already there, no doubles");
  await plus(1, 1, 1); ok(await nums(1) === "2-4-2-1" && await nums(0) === "2-3-2-1", "6 each one can still be changed on its own");
  await p.locator(".os-box").first().scrollIntoViewIfNeeded(); await shot(p, `packs_${vpName}`);
  await p.locator("#os-add-size").click(); const last = await p.locator(".os-box").count() - 1; await plus(last, 0, 2); await plus(last, 1, 1);
  await p.locator(".os-box").nth(last).locator('[data-testid="copy-ratio"]').click(); await p.waitForTimeout(300);
  ok(await p.locator(".os-box").count() === 7 && await nums(last + 1) === "2-1-0", "6 selling by size works the same way");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "6 nothing hangs off the side");
  ok(p.errs.length === 0, "no errors: " + p.errs.join("; ")); await p.context().close();
}
await browser.close(); srv.close();
console.log(bad ? `\n✗ ${bad} of ${n} failed` : `\n✓ all ${n} passed`); process.exit(bad ? 1 : 0);
