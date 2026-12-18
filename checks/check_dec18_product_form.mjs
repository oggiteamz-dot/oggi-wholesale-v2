// =============================================================================
// CHECK: the product form after the 18 Dec 2026 walkthrough                                              (Desk #942)
// =============================================================================
// Drives the REAL form in Chromium, folded and unfolded, against a small in-memory stand-in for the database, and looks
// at what is written. Hadi: "once Set pack is pressed the product is already live … pressing save again must only update
// that same product" · quantity "must NOT be always editable" · a wrong total warns, with "Continue anyway" · pictures
// "start uploading automatically in the background" · category and supplier are lists with "create new" at the bottom.
//
//   node checks/check_dec18_product_form.mjs           SHOTS=/some/dir to keep pictures of every step
// =============================================================================
import { mkdirSync } from "node:fs";
import * as L from "./_lab.mjs";
const SHOTS = process.env.SHOTS || ""; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let passed = 0, failed = 0;
const ok = (c, m) => { c ? passed++ : failed++; console.log(`  ${c ? "✓" : "✗"} ${m}`); };
const { srv, base } = await L.serve(); const browser = await L.launch();
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAADwAAABQCAIAAADKqIEEAAAAYklEQVR4nO3OAQkAIBAAMbMbxyTGMob3MFiArXv2OOv7QDpMWlo6QFpaOkBaWjpAWlo6QFpaOkBaWjpAWlo6QFpaOkBaWjpAWlo6QFpaOkBaWjpAWlo6QFpaOkBaWjpgZPoBxD6hHd6iVVcAAAAASUVORK5CYII=", "base64");
const pic = (n) => ({ name: n, mimeType: "image/png", buffer: png });

for (const [name, vp] of [["folded", L.FOLDED], ["unfolded", L.UNFOLDED]]) {
  console.log(`\n=== ${name} (${vp.width} px)`);
  const world = { db: L.freshDb(), rpcs: [], uploadDelay: 250 };
  const page = await L.newPage(browser, vp, world);
  const shot = async (n, sel) => { if (SHOTS) { if (sel) await page.locator(sel).first().scrollIntoViewIfNeeded().catch(() => {}); await page.waitForTimeout(250); await page.screenshot({ path: `${SHOTS}/${name}-${n}.png` }); } };
  const products = () => world.db.v2_products.filter((p) => p.wid === "w1");
  try {
    await page.goto(`${base}#/wholesaler/inventory/products`, { waitUntil: "load" });
    await page.getByRole("button", { name: "+ New product" }).click();
    const form = page.locator(".product-builder");
    await form.waitFor();
    const before = products().length;

    // ---- no minimum
    ok(!/minimum order|MOQ/i.test(await form.innerText()), "no minimum order on the form");

    // ---- category
    await form.locator("label", { hasText: "Product code" }).waitFor();
    await form.locator('input[placeholder="e.g. SG3286B"]').fill("NEW-1");
    await form.locator('input[placeholder="e.g. Merino Crew Knit"]').fill("Wool coat");
    const cat = form.locator('.pf-field:has(label:text-is("Category")) input');
    await cat.click();
    const catRows = async () => (await form.locator('.pf-field:has(label:text-is("Category")) .sp-row').allInnerTexts()).map((x) => x.trim());
    await page.waitForTimeout(300);
    let r = await catRows();
    ok(r.includes("Shoes") && r.includes("Linen shirts") && /Create new category/.test(r.at(-1)), `the list is this store's own, "Create new category" last (${r.join(" | ")})`);
    await shot("1-category", ".sp-list");
    await cat.pressSequentially("li");
    r = await catRows();
    ok(r.length === 2 && r[0] === "Linen shirts" && /Create new category[^]*li/.test(r[1]), `typing "li" leaves Linen shirts, then create (${r.join(" | ")})`);
    await cat.fill("Coats");
    await form.locator("[data-testid=sp-create]").first().click();
    ok(await cat.inputValue() === "Coats" && /New category “Coats”/.test(await form.locator("[data-cat-hint]").innerText()), "a new category is taken, and it says it will appear on the website");

    // ---- pictures go up by themselves
    await form.locator('.pb-photo-add input[type="file"]').setInputFiles([pic("a.png"), pic("b.png"), pic("c.png")]);
    await page.waitForTimeout(60);
    ok(/Uploading/.test(await form.locator("[data-up-line]").innerText()), "pictures start going up at once, nothing to press");
    await form.locator(".pf-swatch[title='Add Beige']").click();
    await form.locator(".pf-swatch[title='Add Navy']").click();
    ok(await form.locator(".pb-colour").count() === 2, "colours can be added while they upload");
    await page.waitForFunction(() => /All 3 pictures are uploaded/.test(document.querySelector("[data-up-line]")?.textContent || ""));
    ok(world.uploads.length === 3 && products().length === before, "all three are up before the product is even created");
    await shot("2-photos", ".pb-photos");

    // ---- the name of a picked colour is fixed on the spot
    await form.getByRole("button", { name: "Pick colours from photo" }).click();
    await page.locator(".pb-picker canvas").waitFor(); await page.waitForTimeout(300);
    await page.locator(".pb-picker canvas").click({ position: { x: 20, y: 20 } });
    const nm = page.locator(".pb-picker-name").last();
    await nm.fill("Sand");
    await shot("3-picker");
    await page.locator(".pb-picker [data-done]").click();
    ok(await form.locator(".pb-colour-name").nth(2).inputValue() === "Sand", "a wrong colour name is corrected inside the photo picker and kept");
    await form.locator(".pb-colour-name").nth(2).fill("Off white");
    ok(/Off white/.test(await form.locator(".pb-grid").innerText()), "and it can be changed again in the list");

    // ---- sizes
    await form.locator(".pb-size-presets button", { hasText: "S–XL" }).click();
    const sizes = form.locator('.pf-field:has(label:text-is("Sizes, comma separated")) input');
    await sizes.fill("S, M, 4Y"); await sizes.blur();
    ok(/4Y/.test(await form.locator(".pb-grid").innerText()), "a preset or his own sizes");

    // ---- stock locked
    ok(await form.locator("[data-cell-qty]").count() === 0 && await form.locator("[data-locked-qty]").count() === 9 && !await form.locator(".bks").isVisible(), "quantities are read-only until Set quantity is pressed");
    await shot("4-locked", ".qty-lock");
    await form.locator("[data-set-qty]").click();
    const row = form.locator(".bks-row").first();
    for (const [i, n] of [["0", "1"], ["1", "2"], ["2", "1"]]) await row.locator("[data-size]").nth(Number(i)).fill(n);
    await row.locator("[data-boxes]").fill("10");
    await row.locator('[data-copy="all"]').click();
    await form.locator("[data-bks-invoice]").fill("240");
    ok(/120 of 240/.test(await form.locator(".bks-count").innerText()), "1-2-1 × 10 boxes copied to every colour: 120 of 240");
    await shot("5-open", ".bks");
    await form.locator("[data-set-qty]").click();
    ok(await form.locator("[data-cell-qty]").count() === 0 && /120/.test(await form.locator("[data-qty-total]").innerText()), "Done locks it again and shows 120 pieces");

    // ---- supplier
    await form.locator(".pb-supplier input").first().click();
    const sup = (await form.locator(".pb-supplier .sp-row").allInnerTexts()).map((x) => x.trim());
    ok(sup.includes("Zhejiang Textiles") && /New supplier/.test(sup.at(-1)), `supplier list with "New supplier" last (${sup.join(" | ")})`);
    await form.locator(".pb-supplier input").first().pressSequentially("Izmir Yarn");
    await shot("6-supplier", ".pb-supplier");
    await form.locator(".pb-supplier [data-testid=sp-create]").click();
    ok(!/required/.test((await form.locator(".pb-supplier-new").innerText()).replace(/Supplier name\s+required/i, "")), "only the supplier's name is required");
    await shot("7-new-supplier", ".pb-supplier-new");
    await form.getByRole("button", { name: "Save supplier" }).click();
    await page.waitForFunction(() => document.querySelector(".pb-supplier input")?.value === "Izmir Yarn");
    ok(world.db.v2_suppliers.some((s) => s.name === "Izmir Yarn"), "a supplier with just a name is saved and chosen");

    // ---- wrong total, then Set ratios saves
    await form.locator("select", { has: page.locator('option[value="ratio"]') }).selectOption("ratio");
    await form.locator("#pb-open-selling-setup").click();
    const dlg = page.locator(".modal-backdrop .modal-box").last();
    await dlg.waitFor();
    ok(/120 of 240/.test(await dlg.innerText()) && await dlg.getByRole("button", { name: "Continue anyway" }).isVisible() && products().length === before, "a wrong total asks first, with Continue anyway, and nothing is saved yet");
    await shot("8-warning");
    await dlg.getByRole("button", { name: "Fix the quantities" }).click();
    await page.waitForTimeout(300);
    ok(products().length === before && await form.locator(".bks").isVisible(), "Fix the quantities opens them again, still nothing saved");
    await form.locator("#pb-open-selling-setup").click();
    await page.locator(".modal-box").last().getByRole("button", { name: "Continue anyway" }).click();
    await page.locator(".pdrawer").waitFor();
    const made = products().find((p) => p.source_ref === "NEW-1");
    ok(products().length === before + 1 && made, "Set ratios saved the product and opened the boxes");
    ok(made.category === "Coats" && made.gallery?.length === 3 && world.uploads.length === 3, "with its category and its three pictures, none sent twice");
    ok(world.uploads.every((u) => u.includes(made.id)), "the pictures are in the product's own folder");
    const received = () => world.rpcs.filter((x) => /receive/.test(x.name)).reduce((n, x) => n + (x.args.p_qty || (x.args.p_lines || []).reduce((a, l) => a + l.qty, 0)), 0);
    ok(received() === 120, `its 120 pieces went in (${received()})`);
    await shot("9-boxes");
    await page.locator(".pdrawer button", { hasText: "Close" }).click();

    // ---- THE BUG: save again
    ok(await form.locator("#pb-save").innerText() === "Save changes", "the button now says Save changes");
    await form.locator('input[placeholder="e.g. Merino Crew Knit"]').fill("Wool coat long");
    await form.locator("#pb-save").click();
    await form.waitFor({ state: "detached" });
    ok(products().length === before + 1 && products().find((p) => p.id === made.id).name === "Wool coat long", "saving after Set ratios UPDATES the same product: no second one, no duplicate-code error");
    ok(received() === 120 && world.uploads.length === 3, "no stock and no picture went in twice");
    ok(world.db.v2_product_variants.filter((v) => v.product_id === made.id).length === 9, "and its nine items are still nine");
    ok(!page.errs.length, `no errors on the page ${page.errs.slice(0, 2).join(" | ")}`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    ok(wide <= 0, `nothing wider than the screen (${wide})`);
  } catch (e) { failed++; console.log("  ✗ stopped: " + e.message.split("\n").slice(0, 5).join(" ")); if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-STOPPED.png` }); console.log(page.errs); }
  await page.context().close();
}
await browser.close(); srv.close();
console.log(`\n${failed ? "✗ FAIL" : "✓ PASS"} — ${passed + failed} assertions, ${failed} failed.`);
process.exit(failed ? 1 : 0);
