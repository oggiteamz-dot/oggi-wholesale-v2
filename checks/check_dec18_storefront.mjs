// The shop side of the 18 Dec 2026 fixes (Desk #942), on a folding phone closed and open: a shop without prices still
// swipes through every colour; its item page makes sense signed out; the sign-up button arrives; the banner button does
// what was chosen; banner products show all their pictures; an offer can be made from the builder; "View as buyer".
import { serve, launch, newPage, freshDb, FOLDED, UNFOLDED, id, img } from "./_lab.mjs";
let bad = 0, n = 0;
const ok = (c, what) => { n++; if (!c) { bad++; console.log("  ✗", what); } else console.log("  ✓", what); };
const { srv, base } = await serve();
const browser = await launch();
const goods = () => [
  { id: id(1), name: "Mary Jane", category: "Shoes", description: "Soft flat shoe", material: "100% leather", created_at: new Date().toISOString(), selling_model: "open", hide_closeups: false, hero: img("black-1"), image: img("black-1"), sizes: ["37", "36"],
    gallery: [{ url: img("black-1"), kind: "colour" }, { url: img("navy-2"), kind: "colour" }, { url: img("worn-4"), kind: "worn" }],
    colours: [{ name: "Black", hex: "#111111", images: [img("black-1")] }, { name: "Navy", hex: "#1f2a44", images: [img("navy-2")] }, { name: "Beige", hex: "#d6c3a5", images: [img("beige-3")] }] },
  { id: id(2), name: "Linen shirt", category: "Shirts", description: "", material: "", created_at: "2025-01-01", selling_model: "open", hero: img("shirt-1"), image: img("shirt-1"), sizes: ["M"], gallery: [], colours: [{ name: "Sky", hex: "#7aa", images: [img("shirt-1")] }, { name: "Red", hex: "#b91c1c", images: [img("red-1")] }] },
  { id: id(3), name: "Plain tee", category: "Shirts", description: "", material: "", created_at: "2025-01-01", selling_model: "open", hero: img("shirt-9"), image: img("shirt-9"), sizes: ["M"], gallery: [], colours: [{ name: "White", hex: "#fff", images: [img("shirt-9")] }] },
];
const world = (over = {}) => {
  const w = { db: freshDb(), rpcs: [], layout: { v: 1, slides: [{ p: id(1) }], cats: [], sections: {} }, facts: { access_mode: "open", show_before_approval: true, hero_cta: "", hero_url: "" }, ...over };
  w.front = { id: id(70), wid: "w1", slug: "w1", name: "Test store", tagline: "", active: true, is_main: true, catalog_ids: [], ...w.facts };
  w.on = {
    v2_storefront_facts: () => [{ ...w.front, ...w.facts, wholesaler_name: "Test store", store_token: "tok123", currency: "$", sibling_count: 0 }],
    v2_storefront_goods: () => goods(), v2_storefront_layout: () => w.layout, v2_best_seller_ids: () => [], v2_storefront_for_signup: () => "w1",
    v2_my_storefronts: () => [{ ...w.front, ...w.facts }],
    v2_store_link_facts: () => [{ is_store_link: true, ok: true, wid: "w1", wholesaler_name: "Test store", store_name: "Test store", access_mode: "open", show_before_approval: true, token: "tok123" }],
    v2_set_storefront_button: (a) => { w.saved = a; w.layout = { ...w.layout, cta: { to: a.p_to, key: a.p_key } }; w.facts.hero_cta = a.p_text || ""; return [{ ok: true, msg: "Saved." }]; },
    v2_set_storefront_layout: (a) => { w.layoutSaved = a.p_layout; return [{ ok: true, msg: "Saved." }]; },
    v2_store_preview_session: () => [{ ok: true, account_id: id(90), client_id: null, wid: "w1", wholesaler_name: "Test store", shop_name: null, discount_pct: 0, actor_label: "Store preview", main_slug: "w1" }],
    v2_buyer_account: () => [{ must_change_password: false }],
    v2_public_wholesaler: () => [{ wid: "w1", name: "Test store", brand: "Test store", currency: "$" }],
    v2_buyer_catalogs: () => [{ id: id(60), name: "All products", is_default: true, access_tier: 1 }],
    v2_public_default_location: () => [{ id: id(50), wid: "w1", name: "Main warehouse" }],
    v2_storefront_product_ids: () => [{ product_id: id(1) }, { product_id: id(2) }],
    v2_buyer_store_read: (a) => a.p_account_id !== id(90) ? [] : goods().slice(0, 2).flatMap((g, gi) => g.colours.flatMap((c, i) => g.sizes.map((z, k) => ({ product_id: g.id, product_name: g.name, description: g.description, category: g.category, created_at: g.created_at, selling_model: "open", base_unit: 1, moq_qty: 1, catalog_only: false, sort_order: gi,
      variant_id: id(200 + gi * 50 + i * 10 + k), sku: `S${gi}${i}${k}`, price: 33, retail_price: 59, extra_attrs: { color: c.name, size: z, colorHex: c.hex, colorRank: i }, image_url: c.images[0], images: c.images, total_on_hand: 10, total_reserved: 0, total_available: 10 })))),
    ...(w.more || {}),
  };
  return w;
};
for (const [vpName, vp] of [["folded", FOLDED], ["unfolded", UNFOLDED]]) {
  console.log(vpName);
  { // ---------------------------------------------------------------- the shop, signed out
    const w = world(); const p = await newPage(browser, vp, w, { signedIn: false });
    await p.goto(base + "#/shop/w1"); await p.waitForSelector('[data-anchor="collection"] .sa-tile');
    const tile = p.locator('[data-anchor="collection"] .sa-tile', { hasText: "Mary Jane" }).first();
    await tile.scrollIntoViewIfNeeded();
    const pics = await tile.locator(".sv-track img").evaluateAll((l) => l.map((i) => (i.dataset.src || i.src).split("/").pop()));   // Desk #944: the ones nobody swiped to yet wait in data-src
    ok(["black-1.webp", "navy-2.webp", "beige-3.webp"].every((x) => pics.includes(x)), `the tile carries a picture of every colour (${pics.join(", ")})`);
    const at = () => tile.locator(".sv-track").evaluate((t) => Math.round(t.scrollLeft / t.clientWidth));
    ok(await at() === 0, "it starts on the main picture");
    const box = await tile.locator(".sv-track").boundingBox();
    const cdp = await p.context().newCDPSession(p);
    const y = box.y + box.height / 2, touch = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x == null ? [] : [{ x, y }] });
    await touch("touchStart", box.x + box.width * .85);
    for (let k = .8; k > .15; k -= .06) { await touch("touchMove", box.x + box.width * k); await p.waitForTimeout(12); }
    await touch("touchEnd");
    await p.waitForTimeout(700);
    ok(await at() === 1, "a finger swipe shows the next colour");
    ok(!(await p.evaluate(() => /#\/shop\/w1\/|p=/.test(location.hash))) && await p.locator(".sv-page").count() === 0, "swiping does not open the item");
    await tile.locator('[data-colour="Beige"]').click(); await p.waitForTimeout(700);
    ok(await at() === 2, "tapping the beige mark shows beige");
    ok(!/\$\s?\d/.test(await p.locator(".sa").innerText()), "no price anywhere");
    ok(await p.locator('[data-testid="sa-join"]').isVisible(), "the way to sign up is on the page");
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "nothing hangs off the side");
    // ---- banner pictures rotate
    await p.evaluate(() => scrollTo(0, 0)); const seen = new Set();
    for (let i = 0; i < 24 && seen.size < 3; i++) { seen.add(await p.locator(".sa-slide").first().evaluate((s) => s.querySelector(".sv-rot.on")?.src.split("/").pop())); await p.waitForTimeout(400); }
    ok(seen.size >= 3, `the banner shows the product's pictures one after another (${[...seen].join(", ")})`);
    // ---- the item page
    await tile.locator(".sa-nm").first().click(); await p.waitForSelector(".sv-page");
    const txt = await p.locator(".sv-page").innerText();
    ok(/100% leather/.test(txt) && /Soft flat shoe/.test(txt), "the item page says what it is made of");
    ok(/36[\s\S]*37/.test(txt), "and its sizes, in order");
    ok(await p.locator(".sv-gallery img").count() === 4, "every picture is there to swipe");
    await p.locator('.sv-colour[data-c="Navy"]').click(); await p.waitForTimeout(700);
    ok((await p.locator("[data-colour-now]").innerText()) === "Navy" && /^2 \/ 4/.test(await p.locator(".sv-count").innerText()), "tapping Navy shows Navy");
    ok(await p.locator('[data-testid="sv-join"] a').getAttribute("href") === "#/s/tok123", "its button goes to sign-up");
    ok(!/\$\s?\d|add to|in stock/i.test(txt), "no price, no stock, no cart on it");
    // ---- the sign-up link really opens
    await p.locator('[data-testid="sv-join"] a').click(); await p.waitForTimeout(2500);
    const s = await p.locator("body").innerText();
    ok(!/page not found/i.test(s) && /sign up|create|whatsapp|shop name/i.test(s), "Sign up opens the sign-up page, not \"Page not found\"");
    await p.goBack(); await p.waitForTimeout(800); await p.waitForSelector(".sv-page"); ok(true, "and Back returns to the item");
    await p.locator("[data-testid=sa-back]").first().click(); await p.waitForSelector('[data-anchor="collection"] .sa-tile');
    // ---- a visitor's filter has nothing about prices or stock
    await p.locator('[data-anchor="collection"]').getByText(/Filter/).first().click(); await p.waitForTimeout(500);
    const f = await p.locator(".sa-sheet").innerText(); ok(!/price|in stock/i.test(f), "the filter does not offer prices or stock");
    await p.goto(base + "#/s/tok123/products"); await p.waitForTimeout(3500);
    ok(/#\/shop\/w1/.test(await p.evaluate(() => location.hash)) && await p.locator(".sv-track").count() > 0, "\"See their products first\" opens the shop, colours and all");
    ok(p.errs.length === 0, "no errors: " + p.errs.join("; ")); await p.context().close();
  }
  // ------------------------------------------------------------------ the banner's button
  for (const [cta, expect] of [[{ to: "category", key: "shirts" }, "cat"], [{ to: "product", key: id(2) }, "pdp"], [{ to: "collection" }, "all"], [{ to: "offer" }, "all"], [{ to: "signup" }, "sign"]]) {
    for (const media of [true, false]) {
      const w = world({ layout: { v: 1, slides: [{ p: id(1) }], cats: [], sections: {}, cta }, facts: { access_mode: "open", show_before_approval: true, hero_cta: "Tap me", hero_url: media ? img("red-h") : "" } });
      const p = await newPage(browser, vp, w, { signedIn: false });
      await p.goto(base + "#/shop/w1"); await p.waitForSelector(".sa-slide");
      const b = p.locator('.sa-slide [data-go="button"]').first(); await b.waitFor(); const label = await b.innerText();
      await b.click(); await p.waitForTimeout(1300);
      const got = await p.evaluate(() => ({ h: location.hash, y: scrollY, t: document.querySelector(".sa-main, .sa")?.innerText || document.body.innerText, pdp: !!document.querySelector(".sv-page") }));
      const hit = expect === "cat" ? /Shirts/.test(got.t) && !/Mary Jane/.test(got.t) : expect === "pdp" ? got.pdp && /Linen shirt/.test(got.t) : expect === "sign" ? /#\/s\/tok123/.test(got.h) : got.y > 150;
      ok(label === "Tap me" && hit, `the button (${cta.to}, ${media ? "own picture" : "products only"}) does what was chosen`);
      await p.context().close();
    }
  }
  { // ---------------------------------------------------------------- the wholesaler's side
    const w = world(); const p = await newPage(browser, vp, w);
    await p.goto(base + `#/wholesaler/storefronts/${id(70)}`); await p.waitForSelector('[data-testid="hero-button-edit"]');
    const ed = p.locator('[data-testid="hero-button-edit"]');
    await ed.locator('[name="cta"]').fill("See shoes"); await ed.locator('[name="ctaTo"]').selectOption("category");
    ok(await ed.locator("[data-for-cat]").isVisible() && !(await ed.locator("[data-for-product]").isVisible()), "choosing a category asks which one");
    await ed.locator('[name="ctaCat"]').selectOption("shoes"); await ed.locator('[data-a="cta"]').click(); await p.waitForTimeout(500);
    ok(w.saved?.p_to === "category" && w.saved?.p_key === "shoes" && w.saved?.p_text === "See shoes", "and it is saved");
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "nothing hangs off the side");
    // ---- offer from the builder
    const part = p.locator('[data-testid="sb-offers"]'); await part.locator("[data-new]").waitFor();
    await p.locator("label", { hasText: "The offer banner" }).first().locator("span").first().click();
    await p.waitForSelector(".ofr-sheet input"); ok(true, "tapping \"The offer banner\" opens the place to make an offer");
    await p.screenshot({ path: `${process.env.SHOTS || "/tmp"}/offer_${vpName}.png` }).catch(() => {});
    ok(/shop|storefronts/.test(await p.evaluate(() => location.hash)), "without leaving the builder");
    await p.locator(".ofr-sheet-x").click(); await p.waitForTimeout(300);
    ok(await p.locator(".ofr-sheet").count() === 0, "and it closes again");
    await part.locator("[data-new]").click(); await p.waitForSelector('.ofr-sheet [name="name"]');
    await p.locator('.ofr-sheet [name="name"]').fill("Eid offer"); await p.locator(".ofr-sheet #offer-pct").fill("10");
    await p.locator(".ofr-sheet .ofr-picks button, .ofr-sheet .ofr-picks [role=button], .ofr-sheet .ofr-picks input[type=checkbox]").first().click();
    await p.locator('.ofr-sheet [data-testid="offer-save"]').click(); await p.waitForTimeout(1500);
    ok(await p.locator(".ofr-sheet").count() === 0 && /Eid offer[\s\S]*Live now/.test(await part.innerText()), "an offer made there is live and listed in the builder");
    ok(w.layoutSaved?.sections?.offer_banner !== false && w.layoutSaved?.sections?.offer !== false && !!w.layoutSaved, "and its banner is switched on and saved");
    await p.locator('[data-testid="sb-offers"]').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${process.env.SHOTS || "/tmp"}/builder_${vpName}.png` }).catch(() => {});
    // ---- view as buyer
    await p.locator('[data-testid="view-as-buyer"]').first().click(); await p.waitForTimeout(3500);
    const st = await p.evaluate(() => ({ h: location.hash, t: document.body.innerText, s: JSON.stringify(Object.entries(sessionStorage)) + JSON.stringify(Object.keys(localStorage)) }));
    ok(/#\/(shop\/w1|buyer)/.test(st.h) && /\$\s?33/.test(st.t) && /Mary Jane/.test(st.t) && !/Sign up for prices|Sign up to order/.test(st.t), "View as buyer opens the shop unlocked, with prices");
    ok(await p.locator('[data-anchor="collection"] .sa-tile .sv-track').count() > 0, "and the buyer's shop swipes through colours too");
    await p.screenshot({ path: `${process.env.SHOTS || "/tmp"}/asbuyer_${vpName}.png` }).catch(() => {});
    ok(p.errs.length === 0, "no errors: " + p.errs.join("; ")); await p.context().close();
  }
}
await browser.close(); srv.close();
console.log(bad ? `✗ ${bad} of ${n} failed` : `✓ all ${n} passed`); process.exit(bad ? 1 : 0);
