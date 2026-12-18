// =============================================================================
// check_storefronts_client.mjs — Chat 6 (Desk #778), 12 Dec 2026
// =============================================================================
// THE QUESTIONS (brief section B, the screen side — the database side is
// checks/check_storefronts.sql):
//   1. Shop by category: does categoriesOf() count the wholesaler's OWN words,
//      biggest first, and skip blanks? Does a tap narrow to exactly that one?
//      Is the row absent when there is only one category (a control that does
//      nothing is not shown)?
//   2. The hero: is a video silent, inline and looping (the only way a phone
//      autoplays it), and does it fall back to a still for reduced motion?
//   3. Can a hero video actually load? media-src must allow the project's own
//      storage in ALL THREE places the policy lives — worker.js, _headers and
//      index.html — or the strictest copy silently wins (see worker.js).
//   4. Arabic: every string the storefront screens draw has an Arabic line.
//   5. The wholesaler navigation is still at Hadi's nine-entry cap, with
//      Storefronts in the place Catalogs had (18 Dec 2026, Desk #937).
//
// Usage:  node checks/check_storefronts_client.mjs     (needs checks/node_modules: jsdom)
//
// RED PROOF (12 Dec 2026): media-src removed from _headers only -> case 3
// fails naming _headers; categoriesOf made case-sensitive -> 1b fails;
// v.muted dropped from the hero -> 2 fails.
// =============================================================================
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://example.invalid/" });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.CustomEvent = dom.window.CustomEvent;
Object.defineProperty(globalThis, "localStorage", { value: dom.window.localStorage, configurable: true });
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("  ✓ " + m); } else { fail++; console.log("  ✗ " + m); } };

const i18n = await import("../js/lib/i18n.js");
await import("../js/lib/store-visitor-ar.js");   // Desk #942
const hero = await import("../js/components/storefront-hero.js");

// categoriesOf / inCategory live in js/data/storefronts.js, which imports the
// Supabase client. Read the two pure functions straight out of the file so
// this check needs no network and no SDK.
const dataSrc = readFileSync(join(ROOT, "js/data/storefronts.js"), "utf8");
const pick = (name) => dataSrc.slice(dataSrc.indexOf(`export function ${name}`)).split(/\n}\n/)[0] + "\n}";
const { categoriesOf, inCategory } = new Function(
  `${pick("categoriesOf").replace("export ", "")}\n${pick("inCategory").replace("export ", "")}\nreturn { categoriesOf, inCategory };`)();

// ---------------------------------------------------------------- 1
console.log("1. shop by category");
const products = [
  { id: 1, category: "Linen shirts" }, { id: 2, category: "linen shirts " }, { id: 3, category: "Trousers" },
  { id: 4, category: "" }, { id: 5 }, { id: 6, category: "Linen shirts" },
];
const cats = categoriesOf(products);
ok(cats.length === 2, "blank and missing categories are skipped");
ok(cats[0].label === "Linen shirts" && cats[0].count === 3, "⭐ the wholesaler's own words, case and spaces forgiven, counted (1b)");
ok(cats[1].label === "Trousers" && cats[1].count === 1, "biggest first");
ok(inCategory(products, cats[0].key).map((p) => p.id).join(",") === "1,2,6", "a tap narrows to exactly that category");
ok(inCategory(products, null).length === 6, "All shows everything again");

i18n.setLang("en");
ok(hero.renderCategoryChips({ categories: [cats[1]], total: 1, onPick() {} }) === null,
   "one category → no row (a control that does nothing is not shown)");
let picked = "unset";
const nav = hero.renderCategoryChips({ categories: cats, total: 6, onPick: (k) => { picked = k; } });
document.body.appendChild(nav);
const btns = nav.querySelectorAll(".sf-cat");
ok(btns.length === 3 && btns[0].getAttribute("aria-pressed") === "true", "All + one pill per category, All pressed first");
btns[0].scrollIntoView = () => {}; btns[1].scrollIntoView = () => {}; btns[2].scrollIntoView = () => {};
btns[2].click();
ok(picked === cats[1].key && btns[2].getAttribute("aria-pressed") === "true" && btns[0].getAttribute("aria-pressed") === "false",
   "tapping a pill reports it and presses only that pill");
btns[0].click();
ok(picked === null, "tapping All reports null (everything)");

// ---------------------------------------------------------------- 2
console.log("2. the hero");
window.matchMedia = () => ({ matches: false });
const facts = { name: "Square Utility", wholesalerName: "SQUARE Wholesale", heroUrl: "https://x.supabase.co/a.mp4", heroMediaType: "video" };
const h = hero.renderStorefrontHero({ facts, actions: [{ label: "Shop", href: "#/x" }] });
const v = h.querySelector("video");
ok(v && v.muted && v.hasAttribute("muted") && v.hasAttribute("playsinline") && v.loop && v.autoplay,
   "⭐ a hero video is silent, inline and looping — the only way a phone will autoplay it");
ok(h.querySelector("h1").textContent === "Square Utility" && h.querySelector(".sf-kicker").textContent === "SQUARE Wholesale",
   "the storefront's name, with the store above it");
window.matchMedia = () => ({ matches: true });
const still = hero.renderStorefrontHero({ facts }).querySelector("video");
ok(!still.autoplay && still.controls, "reduced motion: no autoplay, a play button instead");
ok(hero.renderStorefrontHero({ facts }).querySelector(".sf-ctas") === null, "no buttons asked for → no empty button row");
const img = hero.renderStorefrontHero({ facts: { ...facts, heroMediaType: "image", heroUrl: "https://x/a.jpg" } });
ok(img.querySelector("img")?.getAttribute("src") === "https://x/a.jpg" && !img.querySelector("video"), "a picture hero is a picture");
ok(hero.renderStorefrontHero({ facts: { ...facts, heroUrl: "" } }).classList.contains("is-plain"), "no hero yet → a plain, readable header");

// ---------------------------------------------------------------- 3
console.log("3. a hero video can load (media-src, in all three copies of the policy)");
const host = "https://olaipgdckbgjediddloj.supabase.co";
for (const f of ["worker.js", "_headers", "index.html"]) {
  const src = readFileSync(join(ROOT, f), "utf8");
  // The directive itself, not a comment that mentions it.
  const hit = [...src.matchAll(/media-src [^;"\n]*/g)].map((m) => m[0]).find((d) => d.includes("'self'"));
  ok(hit && hit.includes(host), `${f}: media-src allows 'self' and the project's own storage`);
}

// ---------------------------------------------------------------- 4
console.log("4. Arabic for every storefront string");
const files = ["js/views/storefronts.js", "js/components/storefront-hero.js", "js/views/offers.js", "js/components/product-picks.js", "js/components/store-offers-part.js", "js/lib/store-visitor.js"];
const missing = [];
for (const f of files) {
  const src = readFileSync(join(ROOT, f), "utf8");
  for (const m of src.matchAll(/\bt\("((?:[^"\\]|\\.)+)"/g)) {
    const key = JSON.parse(`"${m[1]}"`);
    if (!Object.prototype.hasOwnProperty.call(i18n.AR, key)) missing.push(`${f}: ${key}`);
  }
}
ok(missing.length === 0, missing.length ? `every string has Arabic — missing: ${missing.join(" | ")}` : "every string the storefront screens draw has an Arabic line");
i18n.setLang("ar");
ok(i18n.t("Shop by category") === "تسوّق حسب الفئة", "and Arabic shows in Arabic");
i18n.setLang("en");

// ---------------------------------------------------------------- 5
console.log("5. the wholesaler navigation cap");
const { NAV_BY_ROLE } = await import("../js/lib/nav-config.js");
const wNav = NAV_BY_ROLE.wholesaler.filter((x) => x && x.path);
ok(wNav.length === 9, `the wholesaler navigation is still nine entries (found ${wNav.length})`);
ok(wNav.some((x) => x.path === "/wholesaler/storefronts") && !NAV_BY_ROLE.wholesaler.some((x) => /atalog/.test(x.path + x.label)), "Storefronts is in the menu and no catalogue is (Desk #937)");
const wsrc = readFileSync(join(ROOT, "js/views/wholesaler.js"), "utf8");
ok(wsrc.includes("storefrontsDashboardCard()") && wsrc.includes("openWebsiteLink()"),
   "and from the Dashboard card and the Products screen, straight to the real website");

console.log("----------------------------------------------------------------");
if (fail) { console.log(` ✗ FAIL — ${fail} of ${pass + fail} assertions failed.`); process.exit(1); }
console.log(` ✓ PASS — ${pass} assertions.`);
