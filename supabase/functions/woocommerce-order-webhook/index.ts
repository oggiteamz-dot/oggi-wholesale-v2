// OGGI Wholesale v2 — inbound WooCommerce order webhook (Batch 12)
//
// Same shape and same honesty posture as shopify-order-webhook (see that
// file's header comment for the full rationale) -- WooCommerce's
// "Order created" webhook topic is pointed at this URL with ?wid=<wid>,
// each line item's SKU is matched to that wholesaler's own catalog, and
// real stock is decremented via the same v2_decrement_stock ledger RPC
// (movement_type='sale', reference_type='woocommerce_order').
//
// WooCommerce signs webhooks the same way Shopify does: base64(HMAC-SHA256
// of the raw body, using the webhook's secret) in the
// X-WC-Webhook-Signature header. Same optional-but-enforced-when-present
// verification posture as the Shopify function.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "https://olaipgdckbgjediddloj.supabase.co";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

async function rest(path: string, init: RequestInit = {}) {
  return fetch(`${SUPABASE_URL}${path}`, {
    ...init,
    // Every table and function this reads lives in wholesale_v2. Without these two headers it looked in `public` and found nothing.
    headers: { "Content-Type": "application/json", apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Accept-Profile": "wholesale_v2", "Content-Profile": "wholesale_v2", ...(init.headers || {}) },
  });
}

async function hmacVerify(secret: string, rawBody: string, signatureB64: string) {
  let given: Uint8Array;
  try { given = Uint8Array.from(atob(signatureB64), (c) => c.charCodeAt(0)); } catch { return false; }
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, given, new TextEncoder().encode(rawBody));      // compares in constant time
}

async function logEvent(wid: string, eventType: string, status: string, detail: string) {
  await rest("/rest/v1/v2_integration_events", {
    method: "POST",
    body: JSON.stringify({ wid, integration_type: "woocommerce", event_type: eventType, direction: "inbound", status, detail: detail.slice(0, 1000) }),
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*" } });

  const url = new URL(req.url);
  const wid = url.searchParams.get("wid");
  const rawBody = await req.text();
  if (!wid) {
    return new Response(JSON.stringify({ ok: false, reason: "missing_wid" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  // Only a message signed with the secret this store saved is read. No secret saved yet = nothing is accepted (C0, Desk #997).
  const refuse = (reason: string) => new Response(JSON.stringify({ ok: false, reason }), { status: 401, headers: { "Content-Type": "application/json" } });
  const secretRes = await rest("/rest/v1/rpc/v2_get_integration_secret", {
    method: "POST",
    body: JSON.stringify({ p_wid: wid, p_integration_type: "woocommerce", p_secret_name: "webhook_secret" }),
  });
  const secret = secretRes.ok ? await secretRes.json() : null;
  if (typeof secret !== "string" || !secret) return refuse("no_secret_saved");
  if (!(await hmacVerify(secret, rawBody, req.headers.get("x-wc-webhook-signature") || ""))) {
    // the store sees it in its activity list, at most 20 lines an hour
    const room = await rest("/rest/v1/rpc/v2_rate_limit_check", { method: "POST", body: JSON.stringify({ p_key: `webhook|${wid}`, p_max: 20, p_window_seconds: 3600 }) });
    if (room.ok && (await room.json()) === true) await logEvent(wid, "order_webhook", "failed", "signature verification failed — request rejected");
    return refuse("invalid_signature");
  }

  let order: any;
  try {
    order = JSON.parse(rawBody);
  } catch {
    await logEvent(wid, "order_webhook", "failed", "invalid JSON body");
    return new Response(JSON.stringify({ ok: false, reason: "bad_json" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  const lineItems = order.line_items || [];
  const locRes = await rest(`/rest/v1/v2_locations?wid=eq.${encodeURIComponent(wid)}&is_default=eq.true&select=id&limit=1`);
  const locations = await locRes.json();
  const locationId = locations?.[0]?.id;
  if (!locationId) {
    await logEvent(wid, "order_webhook", "failed", "no default location found for wholesaler");
    return new Response(JSON.stringify({ ok: false, reason: "no_default_location" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  const results: any[] = [];
  for (const item of lineItems) {
    const sku = item.sku;
    if (!sku) { results.push({ sku: null, ok: false, error: "line item has no SKU" }); continue; }
    const variantRes = await rest(`/rest/v1/v2_product_variants?sku=eq.${encodeURIComponent(sku)}&select=id,product_id,v2_products!inner(wid)&v2_products.wid=eq.${encodeURIComponent(wid)}`);
    const variants = await variantRes.json();
    const variant = variants?.[0];
    if (!variant) { results.push({ sku, ok: false, error: "no matching SKU in this wholesaler's catalog" }); continue; }
    const decRes = await rest("/rest/v1/rpc/v2_decrement_stock", {
      method: "POST",
      body: JSON.stringify({
        p_variant_id: variant.id, p_location_id: locationId, p_qty: item.quantity || 1,
        p_movement_type: "sale", p_reference_type: "woocommerce_order", p_reference_id: null,
        p_note: `WooCommerce order #${order.id ?? "unknown"}`,
      }),
    });
    results.push({ sku, ok: decRes.ok, error: decRes.ok ? null : (await decRes.text()).slice(0, 200) });
  }

  const okCount = results.filter((r) => r.ok).length;
  await logEvent(wid, "order_webhook", okCount === results.length ? "success" : "failed", JSON.stringify(results).slice(0, 900));
  return new Response(JSON.stringify({ ok: true, results }), { status: 200, headers: { "Content-Type": "application/json" } });
});
