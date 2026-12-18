// =============================================================================
// check_plans_client.mjs — Chat 10 (Desk #778), 12 Dec 2026
// =============================================================================
// THE QUESTIONS (brief section I, the screen side — the database side is
// checks/check_plans.sql):
//   1. The price shown BEFORE sending is the price the database records: the
//      browser's quoteFor() uses the same tiers as v2_generation_quote.
//   2. A store whose plan lacks a module is TOLD so — an upgrade card at the
//      top of the screen, naming the plan that adds it and one tap to ask
//      OGGI — and a store that has it sees no card.
//   3. My plan: the three plans side by side, the store's own marked, a
//      negotiated price shown as theirs, and this month's items.
//   4. Plans & prices (owner): every plan editable, the per-item tiers drawn
//      from the row, every store with a plan picker; a save sends exactly the
//      plan's code, names, price and what it unlocks.
//   5. Wiring: each of the five screens that show this calls it (single
//      inserted lines), and the photo request maps plan_no_desk to words.
//   6. Arabic: every string these screens draw has an Arabic line, and the
//      screen is drawn right-to-left in Arabic.
//   7. The sweep: every OLDER signed-in screen is translated after it draws,
//      right-to-left in Arabic, menus too; the owner console stays English.
//
// Usage:  node checks/check_plans_client.mjs     (needs checks/node_modules: jsdom)
// The Supabase client is replaced by a recorder; no network is touched.
// =============================================================================
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const dom = new JSDOM("<!doctype html><html><head></head><body></body></html>", { url: "https://example.invalid/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.FormData = dom.window.FormData;
globalThis.MutationObserver = dom.window.MutationObserver;   // a browser global; jsdom keeps it on window
Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m); } };
const tick = () => new Promise((r) => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };

// ------------------------------------------------------------ the fake server
const PLANS = [
  { code: "desk_only", name_en: "Desk only", name_ar: "المكتب فقط", blurb_en: "d", blurb_ar: "د", monthly_price: 20, currency: "$", unlocks: ["desk"], sort_order: 1, active: true },
  { code: "website_only", name_en: "Website only", name_ar: "الموقع فقط", blurb_en: "w", blurb_ar: "م", monthly_price: 50, currency: "$", unlocks: ["website"], sort_order: 2, active: true },
  { code: "desk_website", name_en: "Desk + website", name_ar: "المكتب + الموقع", blurb_en: "e", blurb_ar: "ك", monthly_price: 100, currency: "$", unlocks: ["desk", "website"], sort_order: 3, active: true },
];
const PRICING = [{ small_max_images: 6, small_price: "4.00", large_max_images: 10, large_price: "6.00", extra_per_image: "1.00", currency: "$" }];
let MY = null;
const calls = [];
const answers = {
  v2_plans_list: () => PLANS,
  v2_generation_pricing_get: () => PRICING,
  v2_my_plan: () => MY,
  v2_my_generation_charges: () => [{ created_at: "2026-12-12T10:00:00Z", code: "SQ-101", images: 3, price: "4.00", currency: "$", desk_job: 1 }],
  v2_owner_plans_overview: () => [
    { wid: "square", brand: "Square", plan_code: "desk_website", month_items: 12, month_quoted: "48", all_items: 12, all_quoted: "48" },
    { wid: "turbo", brand: "Turbo", plan_code: "website_only", month_items: 0, month_quoted: "0", all_items: 0, all_quoted: "0" },
  ],
  v2_save_plan: () => [{ ok: true, error: "" }],
  v2_save_generation_pricing: () => [{ ok: true, error: "" }],
  v2_set_wholesaler_plan: () => [{ ok: true, error: "" }],
};
window.supabase = { createClient: () => ({
  rpc: (name, args) => { calls.push({ name, args }); return Promise.resolve({ data: answers[name] ? answers[name](args) : null, error: null }); },
  from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: () => Promise.resolve({ data: null, error: null }) }),
  auth: { getSession: () => Promise.resolve({ data: { session: null } }) },
  storage: { from: () => ({}) },
}) };

const i18n = await import("../js/lib/i18n.js");
const data = await import("../js/data/plans.js");
const views = await import("../js/views/plans.js");
const routes = {};
views.registerPlanRoutes({ register: (path, fn) => { routes[path] = fn; } });

// ---------------------------------------------------------------- 1
console.log("1. the price before sending = the price recorded");
const pr = await data.getGenerationPricing({ fresh: true });
const q = (n) => data.quoteFor(n, pr);
ok(q(1) === 4 && q(6) === 4 && q(7) === 6 && q(10) === 6 && q(11) === 7 && q(12) === 8 && q(0) === 4,
   "⭐ 1–6 images $4, 7–10 $6, +$1 per image above 10 — the same table as check_plans.sql case 3");
const qi = data.quoteItems([3, 1], pr);
ok(qi.total === 8 && qi.per.join(",") === "4,4", "a request of two items (3 + 1 images) is $8");
ok(data.price(4) === "$4" && data.price(3.5) === "$3.50", "whole prices without decimals, others with two");

// ---------------------------------------------------------------- 2
console.log("2. a plan without a module says so");
i18n.setLang("en");
ok(data.planHas(null, "desk") === true, "a plan that could not be read never hides a screen (the server is the lock)");
ok(data.planHas({ unlocks: ["desk"] }, "website") === false && data.planHas({ unlocks: ["desk"] }, "desk") === true, "Desk only has the Desk and not the website");

MY = { plan: "desk_only", name_en: "Desk only", name_ar: "المكتب فقط", unlocks: ["desk"], list_price: 20, my_price: 20, negotiated: false, currency: "$", month_items: 2, month_quoted: 8, is_paid_up: true, paid_until: "2027-01-12" };
const page = document.createElement("div");
page.innerHTML = `<div class="page-header"><h1>Storefronts</h1></div><div class="rest">list</div>`;
document.body.appendChild(page);
const shown = await views.planGate(page, "website");
await settle();
const card = page.querySelector('[data-testid="upgrade-website"]');
ok(shown === true && !!card, "⭐ a Desk-only store opening Storefronts gets an upgrade card");
ok(card && card.previousElementSibling?.classList.contains("page-header"), "…right under the page title, above the screen it explains");
ok(card && /Desk \+ website/.test(card.textContent) && /\$100/.test(card.textContent),
   "…naming the plan that keeps the Desk AND adds the website (Desk + website, $100), not Website only");
const wa = card?.querySelector('a[href^="https://wa.me/"]');
ok(wa && decodeURIComponent(wa.href).includes('"Desk + website" plan'), "…and one tap opens WhatsApp with the upgrade request written");
ok(page.querySelector(".rest"), "the screen itself is still drawn (nothing hidden; the database is the lock)");

data.forgetMyPlan();
MY = { ...MY, plan: "desk_website", name_en: "Desk + website", unlocks: ["desk", "website"] };
const page2 = document.createElement("div");
page2.innerHTML = `<div class="page-header"></div>`;
const shown2 = await views.planGate(page2, "website");
ok(shown2 === false && !page2.querySelector(".pl-upgrade"), "a store that has the website sees no card");

// ---------------------------------------------------------------- 3
console.log("3. My plan");
data.forgetMyPlan();
MY = { plan: "desk_website", name_en: "Desk + website", name_ar: "المكتب + الموقع", unlocks: ["desk", "website"], list_price: 100, my_price: 75, negotiated: true, currency: "$", month_items: 2, month_quoted: 8, is_paid_up: true, paid_until: "2027-01-12" };
const out = document.createElement("div");
document.body.appendChild(out);
await routes["/wholesaler/plan"](out);
await settle();
const cards = out.querySelectorAll(".pl-grid .pl-card");
ok(cards.length === 3, "the three plans, side by side");
ok(out.querySelector('.pl-card.is-mine[data-plan="desk_website"]') && out.querySelectorAll(".pl-card.is-mine").length === 1, "…the store's own plan marked, and only that one");
ok(cards[0].querySelector('a[href^="https://wa.me/"]') && !out.querySelector('.pl-card.is-mine a[href^="https://wa.me/"]'), "…an 'ask OGGI' button on the others, none on their own");
const nowTxt = out.querySelector('[data-testid="my-plan-now"]')?.textContent || "";
ok(/\$75/.test(nowTxt) && /\$100/.test(nowTxt), "⭐ a negotiated price is shown as theirs ($75), with the list price beside it ($100)");
ok(/2/.test(nowTxt) && /\$8/.test(nowTxt), "this month: 2 items, $8");
ok(out.querySelector(".pl-items .pl-item")?.textContent.includes("SQ-101"), "the recent items, by product code");
ok(out.querySelectorAll(".pl-tier").length === 3, "the per-item tiers, drawn from the row");

// ---------------------------------------------------------------- 4
console.log("4. Plans & prices (owner)");
const own = document.createElement("div");
document.body.appendChild(own);
await routes["/owner/plans"](own);
await settle();
const editors = own.querySelectorAll(".pl-grid .pl-card form.pl-edit");
ok(editors.length === 3, "every plan has its own editor");
ok(/\$4/.test(own.querySelector('[data-testid="pricing-editor"]')?.textContent || "") && /\+\$1/.test(own.querySelector('[data-testid="pricing-editor"]')?.textContent || ""), "the per-item price editor shows $4 / $6 / +$1");
ok(own.querySelectorAll(".pl-stores .pl-store select").length === 2, "every store, each with its plan picker");
const f = editors[0];
f.querySelector('[name="monthly_price"]').value = "25";
f.querySelector('[name="m_website"]').checked = true;
calls.length = 0;
f.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
await settle();
const save = calls.find((c) => c.name === "v2_save_plan");
ok(save && save.args.p.code === "desk_only" && save.args.p.monthly_price === 25 && save.args.p.unlocks.join(",") === "desk,website",
   "⭐ a save sends the plan's code, the new price and exactly what it unlocks");
const pf = own.querySelector('[data-testid="pricing-editor"] form');
pf.querySelector('[name="large_max_images"]').value = "4";
calls.length = 0;
pf.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
await settle();
ok(!calls.some((c) => c.name === "v2_save_generation_pricing"), "an impossible tier is stopped on the phone, before the server");

// ---------------------------------------------------------------- 5
console.log("5. wiring");
const read = (p) => readFileSync(join(ROOT, p), "utf8");
ok(/planPicker\(w\.wid/.test(read("js/views/owner.js")) && /ownerPlansLink\(\)/.test(read("js/views/owner.js")), "owner Wholesalers: a plan on every card, and the way into Plans & prices");
ok(/dashboardTools\(\{ wid \}\)/.test(read("js/views/wholesaler.js")) && /myPlanLine\(\)/.test(read("js/components/dashboard-tools.js")) && /"#\/wholesaler\/plan"/.test(read("js/components/dashboard-tools.js")), "wholesaler Dashboard: the way into My plan");   // Desk #944: a tile now
const prq = read("js/views/photo-requests.js");
ok(/planGate\(outlet, "desk"\)/.test(prq) && /quoteLine\(state\.items\)/.test(prq), "Product photos: the Desk upgrade card and the price before sending");
ok(/plan_no_desk/.test(prq), "Product photos: the server's plan_no_desk is put into words");
ok(/planGate\(outlet, "website"\)/.test(read("js/views/storefronts.js")), "Storefronts: the website upgrade card");
ok(/registerPlanRoutes\(router\)/.test(read("js/app.js")), "app.js registers #/owner/plans and #/wholesaler/plan");
const line = views.quoteLine([{ styles: ["hero", "closeup", "colours"] }, { styles: ["hero"] }]);
await settle();
ok(/\$8/.test(line.textContent) && /2 products × \$4/.test(line.textContent), "the photo request shows 'Price: $8 · 2 products × $4'");

// ---------------------------------------------------------------- 6
console.log("6. Arabic");
const src = read("js/views/plans.js");
const keys = new Set([...src.matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]));
for (const m of src.matchAll(/(?:name|what): "([^"]+)"/g)) keys.add(m[1]);
const missing = [...keys].filter((k) => !Object.prototype.hasOwnProperty.call(i18n.AR, k));
ok(missing.length === 0, `every string the plan screens draw has an Arabic line${missing.length ? " — missing: " + missing.join(" | ") : ""}`);
const serverWords = ["No such plan.", "Stores are on this plan. Move them to another plan first.", "Check the price and that the plan unlocks at least one thing."];
ok(serverWords.every((k) => i18n.AR[k]), "the server's refusals have Arabic lines too");
ok(i18n.AR["AI product photos are not in your plan. Open My plan to ask OGGI to upgrade."], "the photo request's plan_no_desk sentence has an Arabic line");
i18n.setLang("ar");
data.forgetMyPlan();
const arOut = document.createElement("div");
await routes["/wholesaler/plan"](arOut);
await settle();
ok(arOut.querySelector(".pl-wrap")?.getAttribute("dir") === "rtl" && /باقتك/.test(arOut.textContent) && /المكتب \+ الموقع/.test(arOut.textContent),
   "in Arabic, My plan is drawn right-to-left with the plans' Arabic names");
i18n.setLang("en");

// ---------------------------------------------------------------- 7
console.log("7. the older screens in Arabic (js/lib/shell-i18n.js)");
const shell = await import("../js/lib/shell-i18n.js");
document.body.innerHTML = `<header id="topbar"></header><nav id="sidenav"><a>Inventory</a></nav>
  <main id="view-outlet"><div class="page-header"><h1>Clients</h1><div class="page-actions"></div></div>
  <p>Your cart is empty</p><p>Maison Rita</p></main><nav id="bottomnav"><a>Orders</a></nav>`;
window.requestAnimationFrame = (f) => setTimeout(f, 0);
i18n.setLang("ar");
window.location.hash = "#/wholesaler/clients";
shell.bilingualShell(document);
await settle();
const vo = document.getElementById("view-outlet");
ok(vo.getAttribute("dir") === "rtl" && vo.getAttribute("lang") === "ar", "⭐ in Arabic the screen area of an older screen is drawn right-to-left");
ok(vo.querySelector("h1").textContent === "الزبائن" && vo.textContent.includes("سلتك فارغة"), "…and its English words become Arabic without the screen being edited");
ok(vo.textContent.includes("Maison Rita"), "…a shop's own name is never touched");
ok(document.getElementById("sidenav").textContent === "المخزون" && document.getElementById("bottomnav").textContent === "الطلبات", "the menus get Arabic words");
ok(vo.querySelector(".page-header [data-lang-toggle]"), "every page title gets the العربية / English button");
const late = document.createElement("p");
late.textContent = "Receive stock";
vo.appendChild(late);
await settle();
ok(late.textContent === "استلم مخزوناً", "text a screen draws later (after loading) is translated too");
window.location.hash = "#/owner/wholesalers";
vo.innerHTML = `<div class="page-header"><h1>Clients</h1><div class="page-actions"></div></div>`;
await settle();
ok(vo.getAttribute("dir") === "ltr" && vo.querySelector("h1").textContent === "Clients", "the OGGI owner's console stays in English");
ok(/bilingualShell\(document\)/.test(read("js/app.js")), "app.js switches it on for every signed-in screen");
const pairs = Object.entries(i18n.AR);
ok(pairs.length >= 1300 && pairs.filter(([en, ar]) => en !== "English" && !/[\u0600-\u06FF]/.test(ar) && /[a-z]{4}/.test(en) && !/^[A-Z0-9 /+&*.-]+$/.test(en) && !/(Estalon|OGGI|CSV|Excel|Zapier|PDF|Enter|Ctrl)/.test(ar)).length === 0,
   "the Arabic table has 1,300+ lines and none of them is English pretending to be Arabic");
i18n.setLang("en");

console.log("----------------------------------------------------------------");
if (fail) { console.log(` ✗ FAIL — ${fail} of ${pass + fail} assertions failed.`); process.exit(1); }
console.log(` ✓ PASS — all ${pass} assertions held.`);
