// OGGI Wholesale v2 — client-side pricing/MOQ engine (Batch 6)
//
// This is a DISPLAY/UX mirror of the server-authoritative logic in
// migrations/010_v2_pricing_moq_enforcement.sql (v2_effective_unit_price +
// the MOQ checks inside v2_submit_order). It exists so the cart can show
// instant "add 2 more to unlock $15/unit" feedback without a network
// round-trip per keystroke -- but it is NEVER the source of truth. The
// submit RPC recomputes everything itself from the same tables and ignores
// whatever price this module displayed, exactly like inventory reservations
// are a UX convenience while the RPCs are the real stock ledger.

import { supabase, sbCall } from "../lib/supabase-client.js";

/** Batch-fetches everything needed to price and MOQ-check a whole catalog
 * view in one round trip: tiers for every given product, MOQ/retail fields
 * already come back on the product/variant rows themselves from
 * catalog.js, so this only needs to add tiers + (if a client is known)
 * that buyer's own overrides (keyed off their portal account, not off a
 * client id the caller chooses -- see below). */
export async function getPricingContext(productIds, accountId, { clientId = null, catalogId = null, token = null } = {}) {
  // Batch S / S4. Everything here now comes through a gated function.
  //
  // WHAT WAS WRONG, and it was two separate things:
  //
  // (a) tiers were read straight off v2_pricing_tiers, which anon holds SELECT
  //     on, cross-tenant. There are zero tier rows on production today, so
  //     nothing leaked yet -- but at launch twenty wholesalers in one trade
  //     fill that table with their quantity breaks.
  //
  // (b) ⛔ the discount came from v2_catalog_discount_pct(catalogId, clientId),
  //     which is SECURITY DEFINER, granted to anon, and takes BOTH IDS FROM
  //     THE CALLER with no check. Proven live from the app's own origin,
  //     signed out, 26 Aug: AMANI Stores 10.00, CEDAR Shops 5.00, Boutique
  //     Farah 10.00, catalog 'test432' -5.00 -- real negotiated terms, and a
  //     price INCREASE this project's notes call "invisible to the buyer by
  //     design". A buyer holds their own client id in their session, so
  //     reading their own markup needed no guessing at all.
  //
  // The replacement takes NO client id. The database reads the client off the
  // validated account row -- the same fix migration 048 already made once, for
  // overrides, and the same rule stated in js/data/catalogs.js: "a parameter
  // you can change is a parameter someone will change."
  //
  // `clientId` is still accepted because order submission needs it downstream,
  // but it no longer influences pricing and is not sent anywhere.
  const tiersByProduct = new Map();
  if (productIds.length) {
    const { data: tiers } = token
      ? await sbCall(supabase.rpc("v2_catalog_tiers", { p_token: token, p_account_id: accountId || null }))
      : (accountId && catalogId)
        ? await sbCall(supabase.rpc("v2_buyer_catalog_tiers", { p_account_id: accountId, p_catalog_id: catalogId }))
        : { data: [] };
    const wanted = new Set(productIds);
    (tiers || []).forEach((t) => {
      // The gate already scopes to one catalogue; this only narrows to the
      // products actually on screen.
      if (!wanted.has(t.product_id)) return;
      const list = tiersByProduct.get(t.product_id) || [];
      list.push({ minQty: t.min_qty, unitPrice: Number(t.unit_price) });
      tiersByProduct.set(t.product_id, list);
    });
  }

  // Batch 16: this used to be a direct select filtered by .eq("client_id", ...),
  // which meant the client id was whatever the CALLER passed -- and the table
  // was readable by anon, so anyone holding the publishable key could point it
  // at any client and read that shop's negotiated prices. It now goes through
  // v2_buyer_price_overrides, which takes NO client id at all: it validates the
  // account and reads the client off that row. The strongest question a buyer
  // can ask is "what do I pay", and there is no longer a parameter through
  // which to ask a different one.
  const overridesByVariant = new Map();
  if (accountId) {
    const { data: overrides } = await sbCall(
      supabase.rpc("v2_buyer_price_overrides", { p_account_id: accountId })
    );
    (overrides || []).forEach((o) => overridesByVariant.set(o.variant_id, Number(o.override_price)));
  }

  // Migration 053, re-gated in 083. The server applies a discount percentage
  // AFTER the override/tier/list decision and v2_submit_order re-prices every
  // line with it, so a screen that does not apply the same percentage shows a
  // cart that disagrees with the invoice. The percentage is ASKED FOR, never
  // worked out here -- the arithmetic stays in one place, and two
  // implementations of one rule is how the cart and the invoice drift apart.
  //
  // ↺ Migration 122 is the proof that this was the right shape. Until 7 Sep
  // 2026 both functions delegated to v2_catalog_discount_pct, so the rate came
  // from whichever SHELF the buyer arrived on and the same person was quoted
  // two prices through two doors (326 pairs on production). 122 pointed them at
  // the STORE dial instead. Not one line of this file changed, and the cart was
  // correct the moment the migration applied -- which would not have been true
  // of a browser that computed the rate itself.
  //
  // p_catalog_id is still sent and is now IGNORED by the server. It is kept
  // because removing an argument changes a signature, and migration 113 is the
  // record of what that costs: a second overload, PGRST203, and a dead
  // marketplace feed until 114 dropped the old one.
  let discountPct = 0;
  if (token) {
    const { data } = await sbCall(
      supabase.rpc("v2_token_discount_pct", { p_token: token, p_account_id: accountId || null })
    );
    discountPct = Number(data) || 0;
  } else if (accountId) {
    const { data } = await sbCall(
      supabase.rpc("v2_buyer_discount_pct", { p_account_id: accountId, p_catalog_id: catalogId || null })
    );
    discountPct = Number(data) || 0;
  }

  // Migration 145 (Chat 5, Desk #778). A live OFFER on a product -- the same
  // for every buyer and every door, so it is asked for per PRODUCT, never per
  // catalog. The server decides which offer is live (dates are Beirut days);
  // this only carries the answer to the card and the cart so they can say
  // "Offer −6% · ends 31 Dec" and price exactly what the invoice will.
  const offersByProduct = new Map();
  if (productIds.length && (accountId || token)) {
    const { data: offers } = await sbCall(
      supabase.rpc("v2_offers_for", {
        p_product_ids: productIds, p_account_id: accountId || null, p_token: token || null,
      })
    );
    (offers || []).forEach((o) => offersByProduct.set(o.product_id, {
      pct: Number(o.pct) || 0, combine: !!o.combine, name: o.catalog_name || "Offer", endsOn: o.ends_on || null,
    }));
  }

  return { tiersByProduct, overridesByVariant, discountPct, offersByProduct };
}

/**
 * Migration 145. The buyer's normal rate meets a live offer -- the ONE
 * stacking rule, mirrored from wholesale_v2.v2_apply_offer_pct:
 *   no offer       -> the normal rate, unchanged
 *   offer combines -> they add up        (Haj Zahed 5% + 6% = 11%)
 *   otherwise      -> the bigger one wins (Haj Zahed 5% vs 6% -> 6%)
 */
export function applyOfferPct(basePct, offerPct, combine) {
  const base = Number(basePct) || 0;
  const offer = Number(offerPct) || 0;
  if (offer <= 0) return base;
  return combine ? base + offer : Math.max(base, offer);
}

/** Which discount the buyer is getting on a line, in words they can read in the
 *  cart. `kind` is one of: "offer", "combined", "customer", or null (nothing
 *  to say). The store dial is silent by design and is never named. */
export function appliedDiscount({ offer = null, basePct = 0, customerPct = 0, source = "base" }) {
  if (source === "override") return { kind: null };
  const cust = Number(customerPct) || 0;
  const o = offer && Number(offer.pct) > 0 ? offer : null;
  if (o && o.combine) return { kind: "combined", customerPct: cust, offerPct: Number(o.pct), offer: o };
  if (o && Number(o.pct) > (Number(basePct) || 0)) return { kind: "offer", offerPct: Number(o.pct), offer: o };
  if (cust > 0) return { kind: "customer", customerPct: cust, beatOffer: o ? Number(o.pct) : null };
  return { kind: null };
}

/** The sentence for appliedDiscount(), shared by the card and the cart so the
 *  two never word the same rule differently. */
export function appliedDiscountText(a, { short = false } = {}) {
  if (!a || !a.kind) return "";
  const ends = a.offer?.endsOn ? ` · ends ${formatOfferDay(a.offer.endsOn)}` : "";
  if (a.kind === "offer") return `Offer −${fmtPct(a.offerPct)}${short ? "" : " applied"}${ends}`;
  if (a.kind === "combined") {
    return a.customerPct > 0
      ? `Your ${fmtPct(a.customerPct)} + offer ${fmtPct(a.offerPct)}${short ? "" : " combined"}${ends}`
      : `Offer −${fmtPct(a.offerPct)}${short ? "" : " applied"}${ends}`;
  }
  if (a.kind === "customer") {
    return `Your ${fmtPct(a.customerPct)} discount${short ? "" : " applied"}${
      a.beatOffer ? ` (better than the ${fmtPct(a.beatOffer)} offer)` : ""}`;
  }
  return "";
}

function fmtPct(n) {
  const v = Number(n) || 0;
  return `${Number.isInteger(v) ? v : v.toFixed(1)}%`;
}

/** "2026-12-31" -> "31 Dec". Read as a calendar day, not an instant, so no
 *  time zone can move it to the 30th. */
export function formatOfferDay(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m) return "";
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${Number(m[3])} ${months[Number(m[2]) - 1]}`;
}

/** Best-effort client_id resolution for a buyer session: matches the
 * dev-session's actorLabel against a real v2_clients.shop_name for this
 * wid, same string-matching precedent already used by salesperson.js's
 * recency sort (Batch 4). Returns null (no override applies -- safe
 * default) if there's no match, e.g. a guest/unlabeled buyer. */
export async function resolveClientId(wid, buyerLabel) {
  if (!buyerLabel) return null;
  const { data } = await sbCall(
    supabase.from("v2_clients").select("id").eq("wid", wid).eq("shop_name", buyerLabel).maybeSingle()
  );
  return data?.id || null;
}

/** The tier that would apply at this aggregate qty (highest min_qty <=
 * qty), or null if the qty doesn't reach any tier yet. */
export function tierForQty(tiers, aggregateQty) {
  const applicable = (tiers || []).filter((t) => t.minQty <= aggregateQty);
  if (!applicable.length) return null;
  return applicable.reduce((best, t) => (t.minQty > best.minQty ? t : best));
}

/** The next tier the buyer hasn't reached yet (lowest min_qty above
 * aggregate qty), for "add N more to unlock $X/unit" messaging. */
export function nextTier(tiers, aggregateQty) {
  const upcoming = (tiers || []).filter((t) => t.minQty > aggregateQty);
  if (!upcoming.length) return null;
  return upcoming.reduce((best, t) => (t.minQty < best.minQty ? t : best));
}

/**
 * Effective unit price for one line. This MIRRORS wholesale_v2.v2_effective_
 * unit_price and must keep mirroring it: v2_submit_order re-prices every line
 * server-side and writes that number to the invoice, so any disagreement here
 * is a cart that lies. checks/check_price_agreement.mjs runs the same worked
 * examples through both and fails if they ever diverge.
 *
 * Precedence, same order as the function:
 *   1. a hand-negotiated price for this customer -- returned untouched, no
 *      discount applies to it, because that number is a promise somebody made;
 *   2. otherwise the best quantity break, else the list price;
 *   3. then the discount percentage (catalog + customer, per the catalog's
 *      mode) on whatever that turned out to be.
 *
 * Returns `listPrice` alongside `price` so the buyer UI can show the strike-
 * through without recomputing anything: `listPrice` is what they would pay
 * with the CUSTOMER's share removed, which is the only "before" number that
 * does not leak the catalog's own discount.
 */
export function effectivePrice({
  basePrice, productId, variantId, aggregateQty,
  tiersByProduct, overridesByVariant,
  discountPct = 0, customerPct = 0,
  // Migration 145: live offers by product id ({ pct, combine, name, endsOn }).
  // Optional -- a screen that does not pass it prices exactly as before.
  offersByProduct = null,
}) {
  const override = overridesByVariant?.get(variantId);
  if (override != null) {
    return { price: override, listPrice: override, source: "override", applied: { kind: null } };
  }

  const tier = tierForQty(tiersByProduct?.get(productId), aggregateQty);
  const before = tier ? tier.unitPrice : basePrice;
  const source = tier ? "tier" : "base";

  const basePct = Number(discountPct) || 0;
  const offer = offersByProduct?.get(productId) || null;
  const pct = offer ? applyOfferPct(basePct, offer.pct, offer.combine) : basePct;
  const applied = appliedDiscount({ offer, basePct, customerPct, source });
  const price = pct === 0 ? round2(before) : round2(Math.max(before * (1 - pct / 100), 0));

  // The catalog's own share is invisible to the buyer, so the struck-through
  // "before" is the price with only the CUSTOMER's share added back. When the
  // customer has no share, before === price and the UI shows no strikethrough
  // at all -- one price, no theatre.
  // 145: measured from the NORMAL rate (basePct), so a live offer -- which the
  // buyer is meant to see -- shows as a cut against the price they would pay
  // without it. With no offer basePct === pct and this is the old line exactly.
  const catalogOnlyPct = basePct - (Number(customerPct) || 0);
  const listPrice = round2(Math.max(before * (1 - catalogOnlyPct / 100), 0));

  // When the OFFER won, the store's silent share no longer applies -- so the
  // honest "was" is the full list price, and "−6%" on the badge is exactly the
  // cut between the two numbers the buyer reads.
  return { price, listPrice: applied.kind === "offer" ? round2(before) : listPrice,
           source, tier: tier || undefined, discountPct: pct, applied };
}

/** Two decimal places, the way Postgres round(numeric, 2) does it. Kept in one
 *  place so the cart, the line total and the check all round identically. */
export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/** MOQ status for a product given its current aggregate cart qty and
 * whether this buyer has ordered it before (reorder). Returns
 * { met, required, short } so the UI can show "add N more to meet the
 * M-unit minimum" inline, matching the server's own first-order vs.
 * reorder distinction. */
export function productMoqStatus(product, aggregateQty, isReorder) {
  const required = isReorder && product.moqReorderQty != null ? product.moqReorderQty : product.moqQty || 1;
  const met = aggregateQty >= required;
  return { met, required, short: met ? 0 : required - aggregateQty };
}

/** SKU-level MOQ status for one line. */
export function variantMoqStatus(variant, qty) {
  const required = variant.moqQty || 1;
  const met = qty >= required;
  return { met, required, short: met ? 0 : required - qty };
}

/** Margin display: wholesale (what the buyer pays) vs. retail (MSRP), as
 * a percentage. Returns null if there's no retail price set -- margin
 * display is opt-in per variant, not fabricated from nothing. */
export function marginPct(wholesalePrice, retailPrice) {
  if (!retailPrice || retailPrice <= 0) return null;
  return Math.round(((retailPrice - wholesalePrice) / retailPrice) * 1000) / 10;
}
