-- =============================================================================
-- 147 — A BUYER CAN CHANGE AN ORDER NOBODY HAS TOUCHED YET, AND SEES THE FABRIC
--                                              Chat 7 of 10, Desk #778, 12 Dec 2026
-- =============================================================================
-- Hadi, voice note 163 (Dec 10 2026), on the buyer side:
--   07:10  "On the cart I see ALL my orders and I can edit them right here."
--   00:50  "...what the fabric is made of."
--
-- 1. v2_buyer_reopen_order(account, order)
--
--    Until today a placed order could not be changed by the buyer at all.
--    This lets them change one while it is still 'new' -- the wholesaler has
--    not confirmed it, so nobody is picking it -- by putting it BACK INTO THE
--    CART. The cart then re-holds every line and the buyer sends it again
--    through v2_submit_order.
--
--    WHY BACK THROUGH THE CART, and not an "amend in place" function:
--    v2_submit_order is the one place that decides price (v2_effective_unit_
--    price), the selling model, pack composition, per-SKU and per-product
--    minimums and the wholesaler's order minimums. An amend-in-place function
--    would need a second copy of every one of those rules, and two copies of a
--    pricing rule is how this project has charged buyers a number the screen
--    never showed them (check_line_pricing.sql exists because of it). Going
--    back through the cart means the changed order is checked by exactly the
--    same code as the first one, with nothing re-derived.
--
--    What it does, in one transaction:
--      - checks the account is an active buyer and the order is theirs, using
--        the same ownership rule as v2_get_buyer_orders (client, else label);
--      - refuses unless status = 'new' (locked FOR UPDATE, so a wholesaler
--        confirming at the same moment wins or loses cleanly, never half);
--      - puts the order's stock back on the shelf: v2_submit_order took it off
--        (v2_confirm_reservation: on_hand -= qty, movement 'sale'), so this
--        adds it back with a 'sale_reversal' movement against the same order;
--      - marks the order 'cancelled' and writes on the wholesaler's warehouse
--        note that the buyer changed it and a new order replaces it;
--      - writes an audit-log row;
--      - returns the order's lines (same keys as v2_get_buyer_orders) so the
--        app can put them back in the cart.
--
--    Nothing else changes: no trigger fires on a status change to
--    'cancelled' (v2_orders_integration_trigger only acts on confirmed and
--    shipped; the desk routing triggers only on new and confirmed).
--
-- 2. v2_buyer_product_fabrics(account, token)
--
--    Chat 4 (migration 144) added v2_products.material. The three buyer reads
--    (v2_buyer_store_read, v2_buyer_catalog_read, v2_catalog_read) return a
--    fixed column list without it, and changing their RETURNS TABLE would mean
--    dropping and recreating every one of them. So the fabric comes from one
--    small extra read with THE SAME GATE: only products in a catalogue this
--    account may see (v2_buyer_catalogs) or the catalogue this link opens
--    (v2_catalog_by_token). Product ids are never taken from the caller.
-- =============================================================================

create or replace function wholesale_v2.v2_buyer_reopen_order(p_account_id uuid, p_order_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'wholesale_v2'
as $fn$
declare
  v_account wholesale_v2.v2_portal_accounts%rowtype;
  v_order   wholesale_v2.v2_orders%rowtype;
  v_items   jsonb;
  r         record;
begin
  select * into v_account from wholesale_v2.v2_portal_accounts
   where id = p_account_id and role = 'buyer' and active = true;
  if v_account.id is null then
    raise exception 'invalid or inactive buyer session -- please log in again';
  end if;

  select * into v_order from wholesale_v2.v2_orders where id = p_order_id for update;

  -- One message for "no such order" and "not your order", so this cannot be
  -- used to find out which order ids exist.
  if v_order.id is null
     or v_order.wid <> v_account.wid
     or not (
          (v_account.client_id is not null and v_order.client_id = v_account.client_id)
       or (v_account.client_id is null and v_order.buyer_label = v_account.actor_label)
     ) then
    raise exception 'that order is not in your account';
  end if;

  if v_order.status <> 'new' then
    raise exception 'the wholesaler has already started on this order -- ask them to change it';
  end if;

  if v_order.location_id is null then
    raise exception 'this order has no stock location, so it cannot be changed here -- ask the wholesaler';
  end if;

  -- The lines, in the shape the app already reads from v2_get_buyer_orders.
  select coalesce(jsonb_agg(jsonb_build_object(
           'variantId',   oi.variant_id,
           'productId',   pv.product_id,
           'qty',         oi.qty,
           'unitPrice',   oi.unit_price,
           'lineTotal',   oi.line_total,
           'sku',         pv.sku,
           'productName', p.name,
           'color',       pv.extra_attrs->>'color',
           'size',        pv.extra_attrs->>'size',
           'packId',      oi.pack_id,
           'packLineId',  oi.pack_line_id,
           'packQty',     oi.pack_qty,
           'buyerNote',   oi.buyer_note,
           'imageUrl',    coalesce(pv.image_url, pv.images->>0)
         ) order by oi.id), '[]'::jsonb)
    into v_items
    from wholesale_v2.v2_order_items oi
    join wholesale_v2.v2_product_variants pv on pv.id = oi.variant_id
    join wholesale_v2.v2_products p on p.id = pv.product_id
   where oi.order_id = p_order_id;

  -- Stock back on the shelf, per variant, at the order's location.
  for r in
    select oi.variant_id, sum(oi.qty)::int as qty
      from wholesale_v2.v2_order_items oi
     where oi.order_id = p_order_id
     group by oi.variant_id
  loop
    update wholesale_v2.v2_inventory_balances
       set qty_on_hand = qty_on_hand + r.qty, updated_at = now()
     where variant_id = r.variant_id and location_id = v_order.location_id;

    insert into wholesale_v2.v2_inventory_movements
      (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id)
    values (r.variant_id, v_order.location_id, 'sale_reversal', r.qty, 'order', p_order_id);
  end loop;

  update wholesale_v2.v2_orders
     set status = 'cancelled',
         fulfil_note = concat_ws(E'\n', nullif(btrim(fulfil_note), ''),
           'Changed by the buyer on ' || to_char(now() at time zone 'Asia/Beirut', 'DD Mon HH24:MI')
           || ' -- their new order replaces this one.'),
         updated_at = now()
   where id = p_order_id;

  insert into wholesale_v2.v2_audit_log (actor_label, action, target_type, target_id, details)
  values (v_account.actor_label, 'buyer_reopened_order', 'order', p_order_id::text,
          jsonb_build_object('wid', v_order.wid, 'subtotal', v_order.subtotal,
                             'lines', jsonb_array_length(v_items)));

  return jsonb_build_object(
    'orderId',    p_order_id,
    'locationId', v_order.location_id,
    'catalogId',  v_order.catalog_id,
    'notes',      v_order.notes,
    'createdAt',  v_order.created_at,
    'subtotal',   v_order.subtotal,
    'items',      v_items
  );
end;
$fn$;

revoke all on function wholesale_v2.v2_buyer_reopen_order(uuid, uuid) from public;
grant execute on function wholesale_v2.v2_buyer_reopen_order(uuid, uuid) to anon, authenticated;

comment on function wholesale_v2.v2_buyer_reopen_order(uuid, uuid) is
  'Chat 7 (147): a buyer puts an order that is still new back into their cart to change it. Stock goes back on the shelf (sale_reversal), the order becomes cancelled with a note for the wholesaler, the lines come back for the cart. Re-sent through v2_submit_order, so every price and minimum rule is the same code.';


create or replace function wholesale_v2.v2_buyer_product_fabrics(p_account_id uuid, p_token text default null)
returns table (product_id uuid, material text)
language sql
stable
security definer
set search_path to 'wholesale_v2'
as $fn$
  with cats as (
    select bc.id
      from wholesale_v2.v2_buyer_catalogs(p_account_id) bc
     where p_account_id is not null
    union
    select t.id
      from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) t
     where p_token is not null and t.status = 'ok'
  ),
  prods as (
    select distinct r.product_id
      from cats c
      cross join lateral wholesale_v2.v2__catalog_rows(c.id) r
  )
  select p.id, btrim(p.material)
    from wholesale_v2.v2_products p
    join prods on prods.product_id = p.id
   where p.material is not null and btrim(p.material) <> '';
$fn$;

revoke all on function wholesale_v2.v2_buyer_product_fabrics(uuid, text) from public;
grant execute on function wholesale_v2.v2_buyer_product_fabrics(uuid, text) to anon, authenticated;

comment on function wholesale_v2.v2_buyer_product_fabrics(uuid, text) is
  'Chat 7 (147): the fabric (v2_products.material, 144) of every product this buyer may see -- same gate as the catalogue reads (v2_buyer_catalogs / v2_catalog_by_token). Product ids never come from the caller.';
