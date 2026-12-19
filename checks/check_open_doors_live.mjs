#!/usr/bin/env node
// Knock on the live doors as a stranger (Wholesale V3 · C0, Desk #997, 19 Dec 2026). It only tries what must be refused, so it changes nothing.
// With OGGI_DEMO_PASSWORD set it also signs in as the demo shop and hears one of its own voice notes.
// Without a connection it checks the files only, and says so.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const URL_ = "https://olaipgdckbgjediddloj.supabase.co", KEY = "sb_publishable_GnN_sh_xneseBc9dya4Vpg_eziJoPI5";
let bad = 0, n = 0;
const ok = (yes, what) => { n += 1; if (!yes) bad += 1; console.log(`  ${yes ? "✓" : "✗"} ${what}`); };

// 1 the files
const files = [];
const walk = (d) => readdirSync(d).forEach((f) => { if ([".git", "node_modules"].includes(f)) return; const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(m?js|ts|sh|sql|md|html|json|toml)$/.test(f)) files.push(p); });
walk(ROOT);
const old = ["Oggi", "Demo-", "2026"].join("");
ok(!files.some((f) => readFileSync(f, "utf8").includes(old)), "the old demo password is in no file");
ok(!/PW\s*=\s*"[^"]{4,}"/.test(files.filter((f) => /checks.tools/.test(f)).map((f) => readFileSync(f, "utf8")).join("\n")), "the test tools hold no password");
ok(!/getPublicUrl/.test(readFileSync(join(ROOT, "js/components/voice-note.js"), "utf8")), "the app never builds a public address for a voice note");
ok(!/p_buyer_id: null/.test(readFileSync(join(ROOT, "js/data/cart.js"), "utf8")), "every hold says which shop it is for");

// 2 the live doors
const rpc = async (fn, args = {}) => { const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json", "Content-Profile": "wholesale_v2" }, body: JSON.stringify(args) }); return { status: r.status, body: await r.json().catch(() => null) }; };
const none = "00000000-0000-0000-0000-000000000000";
let online = true;
try { await rpc("v2_public_wholesaler", { p_wid: "demo-square" }); } catch { online = false; }
if (!online) console.log("  – no connection: the live doors were not tried");
else {
  for (const [fn, args] of [
    ["v2_set_integration_secret", { p_wid: "x", p_integration_type: "x", p_secret_name: "x", p_secret_value: "x" }], ["v2_has_integration_secret", { p_wid: "x", p_integration_type: "x", p_secret_name: "x" }],
    ["v2_dispatch_integration_event", { p_wid: "x", p_integration_type: "x", p_event_type: "x", p_payload: {} }], ["v2_confirm_reservation", { p_reservation_id: 0 }],
    ["v2_start_order_pick", { p_order_id: none }], ["v2_scan_pick_item", { p_order_id: none, p_code: "x" }], ["v2_undo_pick_item", { p_order_id: none, p_code: "x" }],
    ["v2_release_expired_reservations", {}], ["v2_rate_limit_check", { p_key: "x", p_max: 1, p_window_seconds: 1 }], ["v2_is_owner", {}], ["_store_ok", { p_wid: "x" }], ["_release_hold", { p_reservation_id: 0 }]]) {
    const r = await rpc(fn, args); ok([401, 403, 404].includes(r.status), `a stranger cannot run ${fn} (${r.status})`);
  }
  const held = await rpc("v2_reserve_stock", { p_variant_id: none, p_location_id: none, p_qty: 1, p_cart_id: none }); ok(held.status >= 400, `a stranger cannot hold stock (${held.status})`);
  const t = await fetch(`${URL_}/rest/v1/v2_orders?select=id&limit=1`, { headers: { apikey: KEY, "Accept-Profile": "wholesale_v2" } }); ok(t.status === 401 || t.status === 403, `a stranger cannot read the orders table (${t.status})`);
  for (const [fn, h] of [["shopify-order-webhook", "x-shopify-hmac-sha256"], ["woocommerce-order-webhook", "x-wc-webhook-signature"]]) {
    for (const [what, head] of [["unsigned", {}], ["wrongly signed", { [h]: "AAAA" }]]) {
      const r = await fetch(`${URL_}/functions/v1/${fn}?wid=demo-meridian`, { method: "POST", headers: { "Content-Type": "application/json", ...head }, body: JSON.stringify({ id: 1, line_items: [] }) });
      ok(r.status === 401, `${fn}: a message that is ${what} is refused (${r.status})`);
    }
  }
  const wa = await fetch(`${URL_}/functions/v1/whatsapp-webhook`, { method: "POST", body: "{}" }); ok(wa.status === 410 || wa.status === 401, `whatsapp-webhook reads nothing (${wa.status})`);
  const di = await fetch(`${URL_}/functions/v1/integration-dispatch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event_id: 1, wid: "demo-meridian", integration_type: "whatsapp", event_type: "x", payload: {} }) }); ok(di.status === 403, `integration-dispatch answers only the database (${di.status})`);
  const oc = await (await fetch(`${URL_}/functions/v1/oauth-connect?provider=xero&action=callback&code=x&state=demo-meridian`)).json().catch(() => ({})); ok(oc.ok === false, `oauth-connect takes no made-up answer (${oc.reason})`);
  const vn = await fetch(`${URL_}/functions/v1/voice-note`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ path: `demo-meridian/${"0".repeat(32)}.mp4` }) }); ok(vn.status === 403, `voice-note tells a stranger nothing (${vn.status})`);
  if (process.env.VOICE_PATH) {      // a real note, given by whoever runs this
    const p = process.env.VOICE_PATH, pub = await fetch(`${URL_}/storage/v1/object/public/v2-order-voice/${p}`); ok(pub.status >= 400, `the old public address of a real note is closed (${pub.status})`);
    const s = await fetch(`${URL_}/functions/v1/voice-note`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ path: p }) }); ok(s.status === 403, `a stranger cannot hear a real note (${s.status})`);
    if (process.env.OGGI_DEMO_PASSWORD) {
      const who = (await rpc("v2_sign_in", { p_id: "rep-meridian", p_password: process.env.OGGI_DEMO_PASSWORD })).body?.[0];
      const r = await fetch(`${URL_}/functions/v1/voice-note`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ path: p, account_id: who?.account_id }) }), b = await r.json();
      const a = b.url ? await fetch(b.url) : { status: 0 }; ok(r.status === 200 && a.status === 200, `the store's salesperson hears it (${r.status}, ${a.status})`);
    }
  }
}
console.log("----------------------------------------------------------------");
console.log(bad ? ` ✗ FAIL — ${bad} of ${n} assertions failed.` : ` ✓ PASS — all ${n} assertions held.`);
process.exit(bad ? 1 : 0);
