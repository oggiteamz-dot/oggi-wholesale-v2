// =============================================================================
// phone_walk_chat10.mjs — Chat 10 (Desk #778), 12 Dec 2026
// =============================================================================
// The real app, served from this folder, opened in Chromium at 360 × 780 with
// a phone user agent, signed in as the owner, a wholesaler, a salesperson and
// a buyer, in English and in Arabic. Supabase is answered from small fixtures
// (no network, no live data touched). For every screen it records:
//   * page errors and console errors,
//   * sideways scroll (scrollWidth > clientWidth),
//   * in Arabic: the screen area's direction, and the English words still on
//     screen (what the sweep has not reached yet),
// and saves a screenshot to /tmp/walk10/. Not a gate (it prints a report and
// never fails a build); the gates are check_plans.sql and check_plans_client.mjs.
//
// RUN:  node checks/phone_walk_chat10.mjs [--only=wholesaler]
// =============================================================================
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, extname } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = "/tmp/walk10";
mkdirSync(OUT, { recursive: true });
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7);
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json", ".mp4": "video/mp4" };
const srv = createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/index.html";
  const f = join(ROOT, p);
  if (!existsSync(f) || f.endsWith("/")) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "Content-Type": MIME[extname(f)] || "text/plain" });
  res.end(readFileSync(f));
});
await new Promise((r) => srv.listen(0, r));
const BASE = `http://localhost:${srv.address().port}/`;

// ------------------------------------------------------------------ fixtures
const PLANS = [
  { code: "desk_only", name_en: "Desk only", name_ar: "المكتب فقط", blurb_en: "AI product photos made on the Desk, approved by you, sent on WhatsApp. Paid per item.", blurb_ar: "صور منتجات بالذكاء الاصطناعي على المكتب، توافق عليها، وترسلها على واتساب. الدفع عن كل منتج.", monthly_price: 20, currency: "$", unlocks: ["desk"], sort_order: 1, active: true },
  { code: "website_only", name_en: "Website only", name_ar: "الموقع فقط", blurb_en: "Your own store website: catalogues, storefronts, buyers order from their phone.", blurb_ar: "موقع متجرك الخاص: الكتالوجات وواجهات المتجر، والزبائن يطلبون من هاتفهم.", monthly_price: 50, currency: "$", unlocks: ["website"], sort_order: 2, active: true },
  { code: "desk_website", name_en: "Desk + website", name_ar: "المكتب + الموقع", blurb_en: "Everything: AI photos go straight onto your own store website once you approve them.", blurb_ar: "كل شيء: صور الذكاء الاصطناعي تذهب مباشرة إلى موقع متجرك بعد موافقتك.", monthly_price: 100, currency: "$", unlocks: ["desk", "website"], sort_order: 3, active: true },
];
let MYPLAN = "desk_only";
const RPC = {
  v2_plans_list: () => PLANS,
  v2_generation_pricing_get: () => [{ small_max_images: 6, small_price: 4, large_max_images: 10, large_price: 6, extra_per_image: 1, currency: "$" }],
  v2_my_plan: () => {
    const p = PLANS.find((x) => x.code === MYPLAN);
    return { plan: p.code, name_en: p.name_en, name_ar: p.name_ar, unlocks: p.unlocks, list_price: p.monthly_price, my_price: p.monthly_price,
             negotiated: false, currency: "$", period: "monthly", paid_until: "2027-01-12", is_paid_up: true, days_remaining: 31, month_items: 7, month_quoted: 28 };
  },
  v2_my_generation_charges: () => [1, 2, 3].map((i) => ({ created_at: "2026-12-12T09:00:00Z", code: `AR-10${i}`, images: 3, price: 4, currency: "$", desk_job: i })),
  v2_owner_plans_overview: () => [
    { wid: "atelier", brand: "Atelier Ronde", plan_code: "desk_only", month_items: 7, month_quoted: 28, all_items: 7, all_quoted: 28 },
    { wid: "square", brand: "Square", plan_code: "desk_website", month_items: 40, month_quoted: 160, all_items: 40, all_quoted: 160 },
  ],
  v2_owner_billing_list: () => [{ wid: "atelier", brand: "Atelier Ronde", paid_until: "2027-01-12", subscription_status: "active", price_amount: 20, price_currency: "$", billing_period: "monthly", is_paid_up: true, days_remaining: 31, status_label: "Paid up · 31 days left" }],
  v2_my_storefronts: () => [{ id: "s1", wid: "atelier", slug: "atelier", name: "Atelier Ronde", is_main: true, active: true, catalog_ids: [], hero_url: null }],
};
const TABLE = {
  v2_wholesalers: [{ wid: "atelier", name: "Atelier Ronde", brand: "Atelier Ronde", active: true, currency: "$" }, { wid: "square", name: "Square", brand: "Square", active: true, currency: "$" }],
};
const USER = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "walk@example.invalid" };

async function wire(page, role) {
  await page.route(/supabase\.co\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const one = /pgrst\.object/.test(req.headers()["accept"] || "");
    let body = [];
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const name = url.pathname.split("/").pop();
      body = RPC[name] ? RPC[name]() : [];
    } else if (url.pathname.startsWith("/rest/v1/")) {
      const t = url.pathname.split("/").pop();
      if (t === "v2_user_profiles") body = role === "owner"
        ? { role: "owner", wid: null, wholesaler_name: null, actor_label: "Hadi" }
        : { role: "wholesaler", wid: "atelier", wholesaler_name: "Atelier Ronde", actor_label: "Atelier Ronde" };
      else body = TABLE[t] || [];
    } else if (url.pathname.startsWith("/auth/v1/user")) body = USER;
    else if (url.pathname.startsWith("/storage/")) return route.fulfill({ status: 404, body: "{}" });
    else if (url.pathname.startsWith("/functions/")) body = { ok: false };
    if (one && Array.isArray(body)) body = body[0] ?? null;
    if (one && body === null) return route.fulfill({ status: 406, contentType: "application/json", body: JSON.stringify({ code: "PGRST116", message: "0 rows" }) });
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "content-range": "0-0/*" }, body: JSON.stringify(body) });
  });
  await page.addInitScript(([role, lang, user]) => {
    localStorage.setItem("oggi.lang", lang);
    if (role === "owner" || role === "wholesaler") {
      localStorage.setItem("oggi-v2-auth", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer",
        expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 36000, user }));
    } else {
      localStorage.setItem("oggi-v2-dev-session", JSON.stringify({ role, wid: "atelier", wholesalerName: "Atelier Ronde",
        actorId: "a1", actorLabel: role === "sales" ? "Rami (sales)" : "Maison Rita", accountId: "a1", clientId: "c1", shopName: "Maison Rita", discountPct: 0 }));
    }
  }, [role, "en", USER]);
}

const WALK = {
  owner: ["/owner/wholesalers", "/owner/plans"],
  wholesaler: ["/wholesaler", "/wholesaler/plan", "/wholesaler/photos", "/wholesaler/storefronts", "/wholesaler/orders",
               "/wholesaler/clients", "/wholesaler/storefronts", "/wholesaler/inventory", "/wholesaler/team", "/wholesaler/settings"],
  sales: ["/sales", "/sales/clients", "/sales/orders"],
  buyer: ["/buyer", "/buyer/cart", "/buyer/orders", "/buyer/favourites"],
};

const browser = await chromium.launch();
const report = [];
for (const [role, paths] of Object.entries(WALK)) {
  if (ONLY && ONLY !== role) continue;
  for (const lang of ["en", "ar"]) {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
      userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36" });
    const page = await ctx.newPage();
    const errs = [];
    page.on("pageerror", (e) => errs.push("pageerror: " + e.message));
    page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|\[supabase\]/.test(m.text())) errs.push("console: " + m.text().slice(0, 160)); });
    await wire(page, role);
    await page.addInitScript((l) => localStorage.setItem("oggi.lang", l), lang);
    for (const p of paths) {
      errs.length = 0;
      await page.goto(BASE + "#" + p, { waitUntil: "load" });
      await page.waitForTimeout(1400);
      const m = await page.evaluate(() => {
        const out = document.getElementById("view-outlet") || document.body;
        const words = [];
        const w = document.createTreeWalker(out, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          const s = (n.nodeValue || "").trim();
          const el = n.parentElement;
          if (!s || !el || el.closest("script,style,[data-lang-toggle],input,textarea,select")) continue;
          if (/[A-Za-z]{3,}/.test(s) && !/[؀-ۿ]/.test(s)) words.push(s.slice(0, 70));
        }
        return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth,
                 dir: out.getAttribute("dir"), english: words, h1: (out.querySelector("h1")?.textContent || "").trim() };
      });
      const file = `${OUT}/${role}-${lang}${p.replace(/\//g, "_")}.png`;
      await page.screenshot({ path: file, fullPage: false });
      report.push({ role, lang, path: p, overflow: m.sw - m.cw, dir: m.dir, h1: m.h1, english: m.english, errors: [...errs], file });
    }
    await ctx.close();
  }
}
await browser.close();
srv.close();

let bad = 0;
for (const r of report) {
  const issues = [];
  if (r.overflow > 0) issues.push(`scrolls sideways by ${r.overflow}px`);
  if (r.errors.length) issues.push(`${r.errors.length} error(s): ${r.errors.slice(0, 2).join(" | ")}`);
  if (r.lang === "ar" && r.role !== "owner" && r.dir !== "rtl") issues.push(`screen not right-to-left (dir=${r.dir})`);
  if (issues.length) bad++;
  const eng = r.lang === "ar" && r.role !== "owner" ? ` · English left: ${r.english.length}` : "";
  console.log(`${issues.length ? "✗" : "✓"} ${r.role.padEnd(10)} ${r.lang} ${r.path.padEnd(26)} "${r.h1}"${eng}${issues.length ? " — " + issues.join("; ") : ""}`);
}
const left = report.filter((r) => r.lang === "ar" && r.role !== "owner").flatMap((r) => r.english);
const freq = {};
left.forEach((w) => { freq[w] = (freq[w] || 0) + 1; });
console.log("\nEnglish still showing in Arabic (top 60):");
Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 60).forEach(([w, n]) => console.log(`  ${n}× ${w}`));
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
console.log(`\n${report.length} screens walked, ${bad} with issues. Screenshots in ${OUT}/`);
