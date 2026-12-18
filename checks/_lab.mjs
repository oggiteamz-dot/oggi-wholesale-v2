// shared bits for the Dec 18 gate and for looking at screens by eye
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, extname } from "node:path";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".woff2": "font/woff2", ".png": "image/png", ".svg": "image/svg+xml" };
export async function serve() {
  const srv = createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]); if (p === "/") p = "/index.html";
    const f = join(ROOT, p);
    if (!existsSync(f) || f.endsWith("/")) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": MIME[extname(f)] || "text/plain" }); res.end(readFileSync(f));
  });
  await new Promise((r) => srv.listen(0, r));
  return { srv, base: `http://localhost:${srv.address().port}/` };
}
export const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const USER = { id: id(999), aud: "authenticated", role: "authenticated", email: "check@example.invalid" };
const COL = { black: "#222", navy: "#1f2a44", beige: "#d6c3a5", worn: "#9ab", red: "#b91c1c", shirt: "#7aa" };
export const img = (n) => `https://img.test/runs/${n}.webp`;
/** A tiny in-memory stand-in for the database. world = { db, rpcs, on: {rpcName: (args)=>body}, uploads: [], uploadDelay } */
export async function wire(page, world, { signedIn = true } = {}) {
  const { db } = world;
  const rows = (table, url) => {
    let out = [...(db[table] || [])];
    for (const [k, val] of url.searchParams) {
      if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
      const m = /^(not\.)?(eq|in|is|neq)\.(.*)$/.exec(val); if (!m) continue;
      const list = m[2] === "in" ? m[3].replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")) : [m[3]];
      out = out.filter((r) => { const hit = list.includes(String(r[k] ?? null)); return (m[1] || m[2] === "neq") ? !hit : hit; });
    }
    return out;
  };
  await page.route("https://img.test/**", (r) => { const n = r.request().url().split("/").pop(); const c = COL[Object.keys(COL).find((k) => n.includes(k))] || "#9ab";
    return r.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#eef1f4"/><path d="M180 170l60-40q60 50 120 0l60 40 70 120-70 40v330H180V330l-70-40z" fill="${c}"/><text x="20" y="780" font-size="28" fill="#555">${n}</text></svg>` }); });
  await page.route(/supabase\.co\//, async (route) => {
    const req = route.request(), url = new URL(req.url()), one = /pgrst\.object/.test(req.headers().accept || "");
    const send = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "content-range": "0-0/*", "access-control-allow-origin": "*" }, body: JSON.stringify(body) });
    if (url.pathname.startsWith("/auth/v1/user")) return send(USER);
    if (url.pathname.startsWith("/storage/v1/object/public/")) return route.fulfill({ status: 200, contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="80"><rect width="60" height="80" fill="#8bc"/></svg>` });
    if (url.pathname.startsWith("/storage/v1/object/")) {
      if (req.method() === "DELETE") { world.removed = (world.removed || 0) + 1; return send([]); }
      (world.uploads ||= []).push(url.pathname); if (world.uploadDelay) await new Promise((r) => setTimeout(r, world.uploadDelay));
      return send(world.uploadFails?.() ? { message: "network" } : { Key: url.pathname, path: url.pathname.split("/v2-product-img/")[1] }, 200);
    }
    const t = url.pathname.split("/").pop();
    if (url.pathname.includes("/rpc/")) {
      const a = req.postDataJSON() || {}; world.rpcs.push({ name: t, args: a });
      const h = world.on?.[t]; return send(h ? await h(a) : []);
    }
    if (t === "v2_user_profiles") { const b = { role: "wholesaler", wid: "w1", wholesaler_name: "Test store", actor_label: "Test store" }; return send(one ? b : [b]); }
    if (!url.pathname.startsWith("/rest/v1/")) return send({});
    const m = req.method(); let out;
    (world.writes ||= []); if (m !== "GET" && m !== "HEAD") world.writes.push({ m, t, body: req.postDataJSON?.() ?? null });
    if (m === "PATCH") { out = rows(t, url); out.forEach((r) => Object.assign(r, req.postDataJSON())); }
    else if (m === "POST") {
      const add = [].concat(req.postDataJSON()).map((r, i) => ({ id: id(500 + Math.floor(Math.random() * 9e6) + i), archived: false, ...r }));
      if (t === "v2_products" && add.some((r) => r.source_ref && (db.v2_products || []).some((p) => p.source_ref === r.source_ref))) return send({ code: "23505", message: 'duplicate key value violates unique constraint "v2_products_code_per_store_uq"' }, 409);
      (db[t] ||= []).push(...add); out = add;
    }
    else if (m === "DELETE") { out = rows(t, url); db[t] = (db[t] || []).filter((r) => !out.includes(r)); }
    else out = rows(t, url);
    if (one) return out[0] ? send(out[0]) : send({ code: "PGRST116", message: "0 rows" }, 406);
    return send(out);
  });
  await page.addInitScript(([user, on]) => { localStorage.setItem("oggi.lang", "en");
    if (on) localStorage.setItem("oggi-v2-auth", JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 36000, user })); }, [USER, signedIn]);
}
export const PID = id(1);
const v = (n, pid, color, size, pic, extra = {}) => ({ id: id(n), product_id: pid, sku: `260-${color.slice(0, 3).toUpperCase()}-${size}`, price: 33, cost: null, retail_price: 59, moq_qty: 1, barcode: null,
  extra_attrs: { color, size, colorHex: color === "Black" ? "#111111" : "#1f2a44", colorRank: color === "Black" ? 0 : 1 }, image_url: pic, images: [pic], archived: false, ...extra });
export function freshDb() {
  return {
    v2_wholesalers: [{ wid: "w1", name: "Test store", brand: "Test store", active: true, currency: "$", settings: {} }],
    v2_products: [
      { id: PID, wid: "w1", name: "Mary Jane", source_ref: "2609305", category: "Shoes", material: "100% leather", selling_model: "open", base_unit: 1, moq_qty: 1, barcode: null, supplier_id: null, archived: false, created_at: "2025-01-01",
        gallery: [{ url: img("black-1"), kind: "colour" }, { url: img("navy-2"), kind: "colour" }, { url: img("worn-4"), kind: "worn" }], gallery_removed: [], hide_closeups: false, catalog_only: true },
      ...["Linen shirts", "Tees", "Jackets"].map((c, i) => ({ id: id(100 + i), wid: "w1", name: `${c} one`, source_ref: `F${i}`, category: c, selling_model: "open", base_unit: 1, archived: false, gallery: [{ url: img(`shirt-${i}`), kind: "photo" }], gallery_removed: [], hide_closeups: false, catalog_only: true, created_at: "2026-01-01" })),
    ],
    v2_product_variants: [v(11, PID, "Black", "36", img("black-1")), v(12, PID, "Black", "37", img("black-1")), v(13, PID, "Navy", "36", img("navy-2")), v(14, PID, "Navy", "37", img("navy-2")),
      ...[0, 1, 2].map((i) => v(20 + i, id(100 + i), "Black", "M", img(`shirt-${i}`)))],
    v2_locations: [{ id: id(50), wid: "w1", name: "Main warehouse", is_default: true, active: true, archived: false, type: "warehouse" }],
    v2_suppliers: [{ id: id(80), wid: "w1", name: "Zhejiang Textiles", contact_name: "Mr Li", phone: "+86 1", archived: false, sells: [], brands: [] }, { id: id(81), wid: "w1", name: "Beirut Knit", archived: false, sells: [], brands: [] }],
    v2_inventory_balances_live: [{ variant_id: id(11), location_id: id(50), qty_on_hand: 12, qty_reserved: 0, qty_available: 12, v2_locations: { name: "Main warehouse" } }], v2_pack_definitions: [],
    v2_catalogs: [{ id: id(60), wid: "w1", name: "All products", is_default: true, active: true, kind: "catalog" }], v2_catalog_products: [],
  };
}
export const FOLDED = { width: 384, height: 860 }, UNFOLDED = { width: 748, height: 830 };
export async function launch() { return chromium.launch(); }
export async function newPage(browser, vp, world, opts) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, deviceScaleFactor: 1.5 });
  const page = await ctx.newPage(); page.setDefaultTimeout(9000); page.errs = [];
  page.on("pageerror", (e) => page.errs.push(e.message));
  await wire(page, world, opts); return page;
}
