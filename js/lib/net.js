// OGGI Wholesale v2 — a dropped read is not an empty shop.                              18 Dec 2026, Desk #944
//
// Hadi: "Some of the pages sometimes appear broken … it's showing no products for some reason." The server had refused
// nothing: the phone's connection had dropped the question, and every screen read "no answer" as "no products".
//
// So every READ is asked again, up to three times, and if it still fails the app says so and offers "Try again".
// Anything that changes something (an order, stock, a price) is never sent twice: only GETs, and the database's own
// read-only functions listed below, are repeated.

const READ_RPC = new Set(("best_seller_ids,bulk_price_preview,buy_it_again,buyer_account,buyer_catalog_packs,buyer_catalog_products,buyer_catalog_read," +
  "buyer_catalog_tiers,buyer_catalogs,buyer_discount_pct,buyer_list_prices,buyer_pack,buyer_price_overrides,buyer_product_fabrics,buyer_product_media," +
  "buyer_store_read,catalog_by_token,catalog_packs,catalog_products_by_token,catalog_read,catalog_stock_state,catalog_tiers,client_overrides_list," +
  "demo_buyer_session,directory_list,estalon_colours,finance_aging,finance_order,finance_order_head,finance_queue,first_party_wid,generation_pricing_get," +
  "get_buyer_orders,group_price_preview,home_storefront,inventory_signals,inventory_valuation,invite_by_token,money_received_for_order,movement_ledger," +
  "my_access_requests,my_best_seller_ids,my_client_tiers,my_desk_link,my_generation_charges,my_photo_requests,my_plan,my_share_links,my_storefronts,my_tiers," +
  "offers_for,order_by_token,overdue_access_requests,owner_billing_list,owner_client_list,owner_plans_overview,owner_product_series,owner_sales_series," +
  "owner_top_clients,owner_top_products,owner_wholesaler_summary,pending_access_requests,photo_thread,photo_voice,plans_list,popular_now," +
  "product_storefronts,public_default_location,public_wholesaler,ranking_config_list,ranking_history_list,ranking_parameters_published,ratio_usage," +
  "recent_price_batches,resolve_barcode,sales_clients,sales_orders,sales_price_list,sales_rights,sales_visits,seats,share_link_peek,similar_products," +
  "staff_session,store_access,store_closed,store_link_facts,store_links_list,store_preview,store_preview_session,store_readiness,storefront_by_host," +
  "storefront_facts,storefront_for_signup,storefront_for_token,storefront_goods,storefront_layout,storefront_picks,storefront_preview," +
  "storefront_product_ids,storefront_siblings,team_sales_rights,token_discount_pct,wa_audience,wa_my_settings,wa_presets_list,warehouse_order," +
  "warehouse_order_head,warehouse_queue").split(",").map((n) => `v2_${n}`));

const WAITS = [400, 1200];            // between the three tries
const PATIENCE = [12000, 15000, 20000];   // how long each try may take
const AGAIN = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

let failedAt = 0;
/** Did a read fail for good since this moment (ms)? Screens ask before they say "nothing here". */
export const readFailedSince = (ms) => failedAt >= ms;
let screenAt = Date.now();
/** Did a read fail for good since this screen was opened? */
export const readFailedHere = () => failedAt >= screenAt;
export const newScreen = () => { screenAt = Date.now(); };

export function isRead(url, method = "GET") {
  const m = String(method || "GET").toUpperCase(), u = String(url || "");
  if (!/\/rest\/v1\//.test(u)) return false;
  if (m === "GET" || m === "HEAD") return true;
  const r = /\/rest\/v1\/rpc\/([a-z0-9_]+)/.exec(u);
  return m === "POST" && !!r && READ_RPC.has(r[1]);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The fetch the database client uses. */
export async function steadyFetch(input, init = {}) {
  const url = typeof input === "string" ? input : input?.url;
  const read = isRead(url, init.method || input?.method);
  if (!read) return fetch(input, init);
  let last = null, response = null;
  for (let i = 0; i <= WAITS.length; i++) {
    if (i) await wait(WAITS[i - 1]);
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), PATIENCE[i]);
    const outer = init.signal, pass = () => stop.abort();
    if (outer) { if (outer.aborted) { clearTimeout(timer); return fetch(input, init); } outer.addEventListener("abort", pass, { once: true }); }
    try {
      response = await fetch(input, { ...init, signal: stop.signal });
      // the whole answer has to arrive, not only its first line: on a weak connection it stops half way
      const body = response.status === 204 || response.status === 304 ? null : await response.arrayBuffer();
      if (!AGAIN.has(response.status) || i === WAITS.length) {
        if (AGAIN.has(response.status)) say();
        return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
      }
    } catch (e) {
      last = e;
      if (outer?.aborted) throw e;
    } finally { clearTimeout(timer); outer?.removeEventListener?.("abort", pass); }
  }
  say();
  throw last || new TypeError("Failed to fetch");
}

function say() {
  failedAt = Date.now();
  try { document.dispatchEvent(new CustomEvent("v2:read-failed")); } catch { /* no page */ }
}
