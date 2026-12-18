// OGGI Wholesale v2 — wholesaler-side order management (Batch 3)
import { supabase, sbCall } from "../lib/supabase-client.js";
import { salesOrders } from "./sales-reads.js";
import { groupPackLines } from "./prepacks.js";

const STATUS_FLOW = ["new", "confirmed", "shipped", "delivered"];

export function nextStatus(current) {
  const idx = STATUS_FLOW.indexOf(current);
  if (idx === -1 || idx === STATUS_FLOW.length - 1) return null;
  return STATUS_FLOW[idx + 1];
}

export async function getWholesalerOrders(wid) {
  // A SALESPERSON reads the order HEADS through migration 140. The line items
  // below stay on the direct read: v2_order_items is not granted to `anon`
  // either, so a rep gets heads with no lines rather than an error -- which is
  // what /sales/orders shows anyway (reference, shop, status, total). Giving a
  // rep every line of every order is a separate decision and not one to take
  // silently inside a bug fix.
  const repHeads = await salesOrders();
  if (repHeads) {
    // MAPPED INTO THE SAME SHAPE the wholesaler path returns, key for key.
    // Spreading the raw row instead (`...o`) left the view reading `createdAt`
    // off a row that only had `created_at`, and it rendered "Invalid Date" on
    // every line -- a snake_case/camelCase mismatch that no gate can see and
    // that looks like a data problem rather than a mapping one.
    return repHeads.map((o) => ({
      id: o.id,
      buyerLabel: o.buyer_label,
      status: o.status,
      subtotal: Number(o.subtotal),
      notes: o.notes,
      createdAt: o.created_at,
      clientId: o.client_id || null,
      placedByLabel: o.placed_by_label || null,   // 143: a salesperson placed it for this shop
      locationId: null,
      catalogId: o.catalog_id || null,
      updatedAt: null,
      // A rep sees order HEADS, not every line of every order. v2_order_items
      // is not granted to `anon` either, and widening a rep's view to the whole
      // line detail of every order in the store is a product decision, not
      // something to slip in inside a permissions fix. The screen shows shop,
      // status, total and date, which is what a rep works from.
      items: [],
      itemsWithheld: true,
    }));
  }
  const { data: orders } = await sbCall(
    supabase.from("v2_orders").select("*").eq("wid", wid).order("created_at", { ascending: false })
  );
  if (!orders || !orders.length) return [];

  const orderIds = orders.map((o) => o.id);
  const { data: items } = await sbCall(
    // Batch N step 2: image_url and images come along so the detail screen can
    // show the PHOTO of what was ordered. They were already reachable and
    // simply never asked for -- the same shape as the Batch-19 bug where the
    // buyer's card fetched photography on every request and discarded it.
    supabase.from("v2_order_items").select("*, v2_product_variants(sku, extra_attrs, image_url, images, v2_products(name))").in("order_id", orderIds)
  );
  const itemsByOrder = new Map();
  (items || []).forEach((it) => {
    const list = itemsByOrder.get(it.order_id) || [];
    list.push({
      variantId: it.variant_id,
      qty: it.qty,
      unitPrice: Number(it.unit_price),
      lineTotal: Number(it.line_total ?? it.qty * it.unit_price),
      sku: it.v2_product_variants?.sku,
      productName: it.v2_product_variants?.v2_products?.name || "Product",
      color: it.v2_product_variants?.extra_attrs?.color,
      size: it.v2_product_variants?.extra_attrs?.size,
      packId: it.pack_id, packLineId: it.pack_line_id, packQty: it.pack_qty,
      // Migration 086 -- the buyer's own words about this line.
      buyerNote: it.buyer_note || null, buyerVoice: it.buyer_voice || null,
      colorHex: it.v2_product_variants?.extra_attrs?.colorHex || null,
      imageUrl: it.v2_product_variants?.image_url
        || (Array.isArray(it.v2_product_variants?.images) ? it.v2_product_variants.images[0] : null)
        || null,
    });
    itemsByOrder.set(it.order_id, list);
  });

  return orders.map((o) => ({
    id: o.id, buyerLabel: o.buyer_label, status: o.status,
    subtotal: Number(o.subtotal), notes: o.notes, notesVoice: o.notes_voice || null, createdAt: o.created_at,
    // Batch N step 2. `notes` is the BUYER's note on the order as a whole
    // (migration 086 -- it had been null on every order ever placed until
    // then). These three were already on the row and never mapped.
    clientId: o.client_id || null,
    placedByLabel: o.placed_by_label || null,   // 143: a salesperson placed it for this shop
    locationId: o.location_id || null,
    catalogId: o.catalog_id || null,
    updatedAt: o.updated_at || null,
    // Batch 7: pack-purchased lines re-collapse to one display entry per
    // pack ("2x Boutique Pack") -- see groupPackLines.
    items: groupPackLines(itemsByOrder.get(o.id) || []),
  }));
}

/** Advances an order's status. This updates the v2_orders.status column
 * directly (not through an RPC) -- status is a business-workflow field, not
 * a stock-affecting write, so it doesn't need the atomic-RPC-only
 * discipline that inventory balances do. Still routed through one function
 * so the "wholesaler can only move their own orders forward" rule (once
 * real auth lands in Batch 14) has exactly one call site to gate. */
/** Batch N step 2 -- one order, for the detail screen.
 *
 * Scoped by wid AND id, not id alone. An order id is a uuid and therefore
 * hard to guess, but "hard to guess" is not an access rule: this repo has
 * already shipped one defect (S10, and the discount defect S4 fixed before it)
 * whose whole shape was a caller-supplied id that nothing scoped to a tenant.
 * The extra `.eq("wid", wid)` costs nothing and means a wholesaler cannot open
 * another wholesaler's order by pasting its id into the address bar.
 *
 * Deliberately NOT built on top of getWholesalerOrders(wid).find(...): that
 * would fetch every order this wholesaler has ever taken in order to render
 * one, which is fine at twenty orders and not at twenty thousand.
 */
export async function getWholesalerOrder(wid, orderId) {
  const { data: rows } = await sbCall(
    supabase.from("v2_orders").select("*").eq("wid", wid).eq("id", orderId).limit(1)
  );
  const o = rows && rows[0];
  if (!o) return null;

  const { data: items } = await sbCall(
    supabase.from("v2_order_items")
      .select("*, v2_product_variants(sku, extra_attrs, image_url, images, v2_products(name))")
      .eq("order_id", o.id)
  );

  const lines = (items || []).map((it) => ({
    variantId: it.variant_id,
    qty: it.qty,
    unitPrice: Number(it.unit_price),
    lineTotal: Number(it.line_total ?? it.qty * it.unit_price),
    sku: it.v2_product_variants?.sku,
    productName: it.v2_product_variants?.v2_products?.name || "Product",
    color: it.v2_product_variants?.extra_attrs?.color,
    size: it.v2_product_variants?.extra_attrs?.size,
    colorHex: it.v2_product_variants?.extra_attrs?.colorHex || null,
    imageUrl: it.v2_product_variants?.image_url
      || (Array.isArray(it.v2_product_variants?.images) ? it.v2_product_variants.images[0] : null)
      || null,
    packId: it.pack_id, packLineId: it.pack_line_id, packQty: it.pack_qty,
    buyerNote: it.buyer_note || null, buyerVoice: it.buyer_voice || null,
    // Migration 087 -- the wholesaler's own instruction to their warehouse.
    // A DIFFERENT field from buyerNote, deliberately, all the way up.
    fulfilNote: it.fulfil_note || null,
    // The row id, so a fulfilment note can be written against one line.
    itemId: it.id,
  }));

  return {
    id: o.id, buyerLabel: o.buyer_label, status: o.status,
    subtotal: Number(o.subtotal), notes: o.notes, notesVoice: o.notes_voice || null,
    createdAt: o.created_at, updatedAt: o.updated_at || null,
    clientId: o.client_id || null, locationId: o.location_id || null,
    placedByLabel: o.placed_by_label || null,   // 143
    catalogId: o.catalog_id || null,
    fulfilNote: o.fulfil_note || null,
    // Migration 088 -- the shareable half of /o/<token>.
    //
    // The select above is `*`, so this column was ALREADY arriving on every
    // one of these requests and being dropped one line later by this mapper.
    // That is the exact shape of the Batch-19 defect where the buyer's card
    // fetched photography on every request and discarded it, and of CR-0008
    // where the cart fetched a pack and dropped its price. Fetched-and-
    // discarded is this codebase's most repeated bug; naming it here so the
    // next person adding a column to v2_orders remembers to come down here.
    orderToken: o.order_token || null,
    // Both shapes, deliberately. `items` is the collapsed view a human reads
    // ("2 x Boutique Pack"); `rawLines` is every real row, which is what a
    // warehouse actually picks. A pack shown only as a pack tells the person
    // pulling stock nothing about how many pieces to count.
    items: groupPackLines(lines),
    rawLines: lines,
  };
}

/** Migration 087 -- write the wholesaler's instruction to their warehouse.
 *
 * Always through the RPC, never a direct table write. The RPC re-checks that
 * this caller owns the order INSIDE itself, which is the only thing standing
 * between a caller and another wholesaler's order: it is SECURITY DEFINER, so
 * it runs as its owner and neither a grant nor RLS on the table underneath is
 * consulted.
 *
 * Pass itemId to write against one line; omit it for the order as a whole.
 */
export async function setFulfilNote(orderId, note, itemId) {
  const { error } = await sbCall(
    supabase.rpc("v2_set_fulfil_note", {
      p_order_id: orderId,
      p_note: note && note.trim() ? note.trim() : null,
      p_item_id: itemId ?? null,
    })
  );
  if (error) return { ok: false, error };
  return { ok: true };
}

export async function advanceOrderStatus(orderId, toStatus) {
  return sbCall(supabase.from("v2_orders").update({ status: toStatus, updated_at: new Date().toISOString() }).eq("id", orderId));
}
