// OGGI Wholesale v2 — the wholesaler's "Best seller" tick (migration 154)                 Desk #829, 13 Dec 2026
//
// Hadi, Recording 164 (03:34, 12:44): the home page opens with Best sellers. A store with few orders has no history
// to rank, so the shelf showed nothing on the demo store. The wholesaler now ticks his best sellers himself (product
// editor, store builder); the store app's shelf uses real order history first and these ticks to fill it.
// Never throws: a shelf that fails is a shelf that is absent.
import { supabase, sbCall } from "../lib/supabase-client.js";
import { devAuth } from "../lib/dev-auth.js";

/** The ticked products of the store the signed-in buyer belongs to (ids). [] without a session or on error. */
export async function listBestSellerTicks() {
  const accountId = devAuth.getSession?.()?.accountId;
  if (!accountId) return [];
  try {
    const { data, error } = await sbCall(supabase.rpc("v2_best_seller_ids", { p_account_id: String(accountId) }));
    if (error) return [];
    return (data || []).map((r) => String(typeof r === "object" && r ? Object.values(r)[0] : r)).filter(Boolean);
  } catch { return []; }
}

/** The signed-in wholesaler's own ticked products (ids). */
export async function myBestSellerIds() {
  try {
    const { data, error } = await sbCall(supabase.rpc("v2_my_best_seller_ids"));
    if (error) return [];
    return (data || []).map((r) => String(typeof r === "object" && r ? Object.values(r)[0] : r)).filter(Boolean);
  } catch { return []; }
}

/** Tick / untick one product. → { ok, msg } */
export async function setBestSeller(productId, on) {
  try {
    const { data, error } = await sbCall(supabase.rpc("v2_set_best_seller", { p_product_id: productId, p_on: !!on }));
    if (error) return { ok: false, msg: "Could not save that just now" };
    const r = Array.isArray(data) ? data[0] : data;
    return { ok: !!r?.ok, msg: r?.msg || "" };
  } catch { return { ok: false, msg: "Could not save that just now" }; }
}

/** The storefront's layout as saved (not normalised), for the switches normaliseLayout does not know (offer_banner). */
export async function rawStorefrontLayout(slug) {
  if (!slug) return {};
  try {
    const { data, error } = await sbCall(supabase.rpc("v2_storefront_layout", { p_slug: slug }));
    return !error && data && typeof data === "object" ? data : {};
  } catch { return {}; }
}
