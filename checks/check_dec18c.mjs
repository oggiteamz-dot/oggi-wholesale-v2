// The meeting of 18 Dec 2026 (Desk #963), on a folding phone closed and open:
//   1 one sign-in, nobody picks a role   2 a link says what account it makes   3 sign-in details can be sent again
//   4 the cart's total is the order's, even when the app is opened on the cart   5 a link to an item opens that item
//   6 a salesperson's price, discount and voice notes travel with the order   7 the order as a PDF
// The database is a stand-in (_lab.mjs). What the real functions do is in migrations 186, 187, 189 and 190.
import { serve, launch, newPage, freshDb, FOLDED, UNFOLDED, id } from "./_lab.mjs";
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log("  ✗", what); } else console.log("  ✓", what); };
const { srv, base } = await serve();
const browser = await launch();
const ACC = { status: "ok", role: "buyer", wid: "w1", wholesaler_name: "Test store", account_id: id(90), actor_label: "Rita", client_id: id(91), shop_name: "Maison Rita", discount_pct: 0 };
const REP = { ...ACC, role: "sales", account_id: id(92), actor_label: "Sami", client_id: null, shop_name: null };
const P = { id: id(1), name: "Mary Jane", sizes: ["36", "37"] };
const rows = P.sizes.map((z, k) => ({ product_id: P.id, product_name: P.name, description: "", category: "Shoes", created_at: "2026-12-01", selling_model: "open", base_unit: 1, catalog_only: false, sort_order: 0,
  variant_id: id(200 + k), sku: `S${k}`, price: 10, extra_attrs: { color: "Black", size: z, colorHex: "#111111", colorRank: 0 }, image_url: "https://img.test/runs/black-1.webp", images: ["https://img.test/runs/black-1.webp"], total_on_hand: 90, total_reserved: 0, total_available: 90 }));
const world = () => ({ db: freshDb(), rpcs: [], on: {
  v2_sign_in: (a) => (a.p_password !== "right-one" ? [{ status: "no" }] : a.p_id === "03999000" ? [ACC, { ...ACC, account_id: id(93), shop_name: "Second shop" }] : a.p_id === "sami" ? [REP] : [ACC]),
  v2_access_link_facts: (a) => (a.p_token === "dead" ? { ok: false, error: "dead" } : { ok: true, role: "sales", kind: "role", store: "Test store", wholesaler_name: "Test store" }),
  v2_access_link_join: () => ({ ok: true, role: "sales", username: "sami", wid: "w1" }),
  v2_role_links: () => ({ ok: true, links: { owner: { token: "own" }, sales: { token: "sal" }, buyer: { token: "buy" } }, owner: "own", sales: "sal", buyer: "buy" }),
  v2_buyer_account: () => [{ must_change_password: false }], v2_public_wholesaler: () => [{ wid: "w1", name: "Test store", currency: "$" }],
  v2_storefront_facts: () => [{ id: id(70), wid: "w1", slug: "w1", name: "Test store", active: true, is_main: true, wholesaler_name: "Test store", currency: "$", sibling_count: 0 }],
  v2_home_storefront: () => "w1", v2_storefront_layout: () => ({ v: 1, slides: [], cats: [], sections: {} }), v2_storefront_product_ids: () => [{ product_id: P.id }],
  v2_buyer_catalogs: () => [{ id: id(60), name: "All", is_default: true, access_tier: 1 }], v2_public_default_location: () => [{ id: id(50), wid: "w1", name: "Main warehouse" }],
  v2_buyer_store_read: () => rows, v2_buyer_list_prices: () => rows.map((r) => ({ variant_id: r.variant_id, price: 10 })),
  v2_buyer_catalog_tiers: () => [{ product_id: P.id, min_qty: 20, unit_price: 8 }], v2_reserve_stock: () => [{ id: id(800) }],
} });
const role = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("oggi-v2-dev-session") || "null")?.role);
const signIn = async (p, who, pw) => { await p.fill('[name="id"]', who); await p.fill('[name="password"]', pw); await p.click('[data-testid="sign-in"] button[type=submit]'); };

for (const [vpName, vp] of [["folded", FOLDED], ["unfolded", UNFOLDED]]) {
  console.log(`\n${vpName}`);
  const w = world(); let p = await newPage(browser, vp, w, { signedIn: false });
  await p.goto(base + "#/login"); await p.waitForSelector('[data-testid="sign-in"]');
  ok(await p.locator('[name="id"], [name="password"]').count() === 2 && !/Buyer|Sales team|Owner \/ Wholesaler/.test(await p.locator("body").innerText()), "1 one box, no role to pick");
  await signIn(p, "maisonrita", "wrong"); await p.waitForFunction(() => /do not match/.test(document.body.innerText)); ok(true, "1 a wrong password says so");
  await signIn(p, "03999000", "right-one"); await p.waitForSelector('[data-testid="pick-account"]');
  ok(/Maison Rita[\s\S]*Second shop/.test(await p.locator('[data-testid="pick-account"]').innerText()), "1 one phone with two shops: they are asked which");
  await p.locator('[data-testid="pick-account"] button').first().click(); await p.waitForFunction(() => /buyer/.test(location.hash)); await p.waitForTimeout(700);
  ok(await role(p) === "buyer", "1 and are in as that shop");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "1 nothing hangs off the side");

  // 5 + 4, still signed in
  await p.goto(base + "health.txt").catch(() => {}); await p.goto(base + `#/buyer/s/w1/p/${P.id}`); await p.waitForSelector('[data-testid="store-app"]'); await p.waitForTimeout(900);
  ok(await p.evaluate(() => history.state?.view) === "pdp", "5 a link to one item opens that item");
  await p.evaluate(async ([v, pid, loc]) => { const { cart } = await import("/js/data/cart.js"); await cart.setLineQty("w1", { variantId: v, productId: pid, locationId: loc, productName: "Mary Jane", color: "Black", colorHex: "#111111", size: "36", price: 10, listPrice: 10 }, 20); }, [id(200), P.id, id(50)]);
  await p.goto(base + "health.txt").catch(() => {}); await p.goto(base + "#/buyer/cart"); await p.waitForSelector(".cart-summary"); await p.waitForTimeout(500);
  ok(/\$160\.00/.test(await p.locator(".cart-summary").innerText()), "4 opened straight on the cart: 20 pieces at the 20-piece price, $160");
  ok(await p.locator('.cart-note .vn-mic').count() === 1 && await p.locator('[data-testid="floor-price"]').count() === 0, "6 a customer can speak a note, and sees no price box");
  ok(!p.errs.length, `no errors ${p.errs.slice(0, 2).join(" | ")}`); await p.context().close();

  // 2 the link decides
  p = await newPage(browser, vp, w, { signedIn: false });
  await p.goto(base + "#/up/sal"); await p.waitForSelector('[name="username"]');
  const t = await p.locator("body").innerText();
  ok(/salesperson/i.test(t) && await p.locator('select, input[type="radio"]').count() === 0, "2 the salesperson link says what it makes and offers no other role");
  await p.fill('[name="name"]', "Sami"); await p.fill('[name="username"]', "sami"); await p.fill('[name="password"]', "right-one"); await p.click("button[type=submit]");
  await p.waitForFunction(() => /sales/.test(location.hash)); await p.waitForTimeout(500); ok(await role(p) === "sales", "2 and he is in as a salesperson");
  ok(w.rpcs.some((r) => r.name === "v2_access_link_join" && !("p_role" in r.args)), "2 the browser never tells the server which role to make");
  await p.context().close();

  // 7 the PDF, from a sheet with both languages, a changed price and a discount
  p = await newPage(browser, vp, w, { signedIn: false }); await p.goto(base + "#/login"); await p.waitForSelector('[data-testid="sign-in"]');
  const pdf = await p.evaluate(async () => {
    const { orderPdf, sheetRows, pieceCount } = await import("/js/lib/order-pdf.js");
    const item = (i) => ({ id: i, productName: i % 2 ? "Mary Jane" : "جاكيت", color: `C${i}`, size: i % 3 ? "M" : "S", qty: 2, unitPrice: 9, listPrice: 10, lineTotal: 18 });
    const s = { id: "14d894ee-0000-4000-8000-000000000000", createdAt: new Date().toISOString(), store: "Test store", shopName: "Maison Rita", currency: "$", subtotal: 720, discountPct: 5, notes: "قبل الخميس", items: Array.from({ length: 40 }, (_, i) => item(i)) };
    const f = await orderPdf(s), b = f instanceof Blob ? f : f.blob || f.file || f, txt = new TextDecoder("latin1").decode(await b.arrayBuffer());
    return { head: txt.slice(0, 5), tail: /%%EOF\s*$/.test(txt), pages: (txt.match(/\/Type\s*\/Page\b/g) || []).length, rows: sheetRows(s).length, pieces: pieceCount(s), type: b.type };
  });
  ok(pdf.head === "%PDF-" && pdf.tail && pdf.type === "application/pdf", "7 a real PDF file");
  ok(pdf.pages >= 2 && pdf.pieces === 80, `7 a long order runs onto more pages (${pdf.pages}), nothing dropped`);
  ok(!p.errs.length, `no errors ${p.errs.slice(0, 2).join(" | ")}`); await p.context().close();
}

// 6, 3: plain arithmetic and the message, no screen needed
const p = await newPage(browser, FOLDED, world(), { signedIn: false }); await p.goto(base + "#/login"); await p.waitForSelector('[data-testid="sign-in"]');
const calc = await p.evaluate(async () => { const { withFloorSale } = await import("/js/data/line-pricing.js");
  const line = (unit, qty, sale) => ({ line: { salePrice: sale }, units: qty, unitPrice: unit, lineTotal: unit * qty, perPiece: [{ qty, unit }] });
  const r = withFloorSale({ subtotal: 300, lines: [line(10, 10, 8.5), line(20, 10, null)] }, 10); return [r.lines.map((l) => l.lineTotal), r.subtotal, r.before]; });
ok(JSON.stringify(calc) === JSON.stringify([[76.5, 180], 256.5, 300]), `6 $8.50 on one line and 10% off everything: ${JSON.stringify(calc)}`);
const msg = await p.evaluate(async () => { const m = await import("/js/data/access-links.js"); return m.detailsMessage({ name: "Zahed", shop: "Zahed 2", username: "zahed2", role: "buyer", store: "Test store", wholesaler_name: "Test store", token: "tok9" }, "abc12345"); });
ok(/zahed2/.test(msg) && /abc12345/.test(msg) && /#\/in\/tok9/.test(msg), "3 the message has the username, the password and their own link");
await browser.close(); srv.close();
console.log(`\n${bad ? "✗ FAIL" : "✓ PASS"} — ${n - bad} of ${n}`); process.exit(bad ? 1 : 0);
