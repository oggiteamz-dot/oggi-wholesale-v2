-- UNDO of 192 (and 193): every changed function and every right back to how they were live on 19 Dec 2026, 15:40 Beirut.
-- This OPENS the doors again. Only for an emergency, and only the part that is needed.
drop event trigger if exists wholesale_close_new_functions;
drop function if exists wholesale_v2.v2_release_reservation(bigint, uuid);
CREATE OR REPLACE FUNCTION wholesale_v2.v2_reserve_stock(p_variant_id uuid, p_location_id uuid, p_qty integer, p_cart_id uuid, p_buyer_id uuid DEFAULT NULL::uuid, p_ttl_minutes integer DEFAULT 15)
 RETURNS wholesale_v2.v2_stock_reservations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_bal v2_inventory_balances; v_res v2_stock_reservations;
begin
  if p_qty <= 0 then raise exception 'qty must be positive'; end if;

  if exists (select 1 from v2_product_variants v join v2_products p on p.id = v.product_id where v.id = p_variant_id and p.catalog_only) then      -- 173
    insert into v2_stock_reservations (variant_id, location_id, qty, cart_id, buyer_id, expires_at, untracked)
    values (p_variant_id, p_location_id, p_qty, p_cart_id, p_buyer_id, now() + interval '7 days', true) returning * into v_res;
    return v_res;
  end if;
  -- Dead carts do not get a vote on what is sellable. (064)
  perform v2_release_expired_holds_for(p_variant_id, p_location_id);

  update v2_inventory_balances
    set qty_reserved = qty_reserved + p_qty, updated_at = now()
    where variant_id = p_variant_id and location_id = p_location_id
      and qty_on_hand - qty_reserved >= p_qty
    returning * into v_bal;

  if v_bal is null then
    return null;  -- genuinely not enough available stock
  end if;

  insert into v2_stock_reservations
    (variant_id, location_id, qty, cart_id, buyer_id, expires_at)
    values (p_variant_id, p_location_id, p_qty, p_cart_id, p_buyer_id,
            now() + (p_ttl_minutes || ' minutes')::interval)
    returning * into v_res;

  insert into v2_inventory_movements
    (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id)
    values (p_variant_id, p_location_id, 'reserve', 0, 'cart', p_cart_id);

  return v_res;
end; $function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_submit_order(p_wid text, p_buyer_label text, p_location_id uuid, p_lines jsonb, p_client_id uuid DEFAULT NULL::uuid, p_account_id uuid DEFAULT NULL::uuid, p_catalog_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text)
 RETURNS wholesale_v2.v2_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_order wholesale_v2.v2_orders;
  v_line record;
  v_product record;
  v_wholesaler record;
  v_subtotal numeric(12,2) := 0;
  v_line_total numeric(12,2);
  v_unit_price numeric(12,2);
  v_is_reorder boolean;
  v_effective_moq int;
  v_total_qty int := 0;
  v_line_count int;
  v_account wholesale_v2.v2_portal_accounts%rowtype;
  v_pack_line record;
  v_pack wholesale_v2.v2_pack_definitions%rowtype;
  v_mismatch int;
begin
  if p_account_id is not null then
    select * into v_account from v2_portal_accounts
    where id = p_account_id and role = 'buyer' and active = true;
    if v_account.id is null then
      raise exception 'invalid or inactive buyer session -- please log in again';
    end if;
    p_wid := v_account.wid;
    p_client_id := v_account.client_id;
    p_buyer_label := v_account.actor_label;
    if v_account.username = '__store_preview' then      -- 176: View as buyer
      raise exception 'This is your own preview of the store, so the order was not sent.';
    end if;
  -- 143 (S1): no account and no store session = no client. A signed-out
  -- caller naming a client uuid would otherwise be priced as, and file the
  -- order under, a client that is not them.
  elsif not (coalesce(wholesale_v2.v2_is_owner(), false)
             or coalesce(wholesale_v2.v2_my_wid() = p_wid, false)) then
    p_client_id := null;
  end if;

  -- MIGRATION 055. The catalog decides the discount, so a buyer who could name
  -- any catalog id could name the one with the deepest discount and pay it.
  -- The claim is checked against what this account is actually allowed to see,
  -- by the same function that decides what it is shown.
  if p_catalog_id is not null and p_account_id is not null then
    if not exists (
      select 1 from v2_buyer_catalogs(p_account_id) bc where bc.id = p_catalog_id
    ) then
      raise exception 'that catalog is not available to your account';
    end if;
  end if;

  if jsonb_array_length(p_lines) = 0 then
    raise exception 'cannot submit an empty order';
  end if;

  -- Migration 077: this table is "on commit drop", so a second call inside
  -- one transaction would find it still standing. Clearing it first is what
  -- makes the order path callable twice -- and therefore testable at all.
  drop table if exists pg_temp.tmp_order_lines;
  create temporary table tmp_order_lines on commit drop as
  select
    (l->>'variant_id')::uuid as variant_id,
    (l->>'qty')::integer as qty,
    (l->>'reservation_id')::bigint as reservation_id,
    (l->>'pack_id')::uuid as pack_id,
    (l->>'pack_line_id')::uuid as pack_line_id,
    nullif(l->>'pack_qty', '')::integer as pack_qty,
    -- Migration 086: the buyer's per-line note. Rides inside p_lines so
    -- the signature does not change for it. btrim+nullif so that a line
    -- carrying "" or "   " stores NULL rather than a note that renders as
    -- an empty box on the warehouse sheet.
    nullif(btrim(l->>'note'), '') as buyer_note,
    (select vn.path from v2_voice_notes vn where vn.path = l->>'voice' and vn.wid = p_wid) as buyer_voice,      -- 187
    pv.product_id as product_id,
    pv.moq_qty as variant_moq_qty,
    pv.sku as sku
  from jsonb_array_elements(p_lines) l
  join v2_product_variants pv on pv.id = (l->>'variant_id')::uuid;

  select jsonb_array_length(p_lines) into v_line_count;
  if (select count(*) from tmp_order_lines) <> v_line_count then
    raise exception 'one or more order lines reference an unknown product variant';
  end if;

  if exists (
    select 1 from tmp_order_lines
    where (pack_id is null) <> (pack_line_id is null)
  ) then
    raise exception 'malformed pack line: pack_id and pack_line_id must both be supplied';
  end if;

  for v_pack_line in
    select
      pack_line_id,
      (array_agg(pack_id))[1]    as pack_id,
      count(distinct pack_id)    as distinct_pack_ids,
      min(pack_qty)              as pack_qty,
      count(distinct pack_qty)   as distinct_pack_qtys,
      count(*)                   as line_count,
      count(distinct variant_id) as distinct_variants
    from tmp_order_lines
    where pack_line_id is not null
    group by pack_line_id
  loop
    if v_pack_line.distinct_pack_ids <> 1 or v_pack_line.distinct_pack_qtys <> 1 then
      raise exception 'invalid pack line: all lines in one pack must share the same pack and pack quantity';
    end if;

    if v_pack_line.pack_qty is null or v_pack_line.pack_qty < 1 then
      raise exception 'invalid pack line: pack quantity must be 1 or more';
    end if;

    if v_pack_line.line_count <> v_pack_line.distinct_variants then
      raise exception 'invalid pack line: a variant may appear only once per pack line';
    end if;

    select * into v_pack
    from v2_pack_definitions
    where id = v_pack_line.pack_id and wid = p_wid and not archived;

    if not found then
      raise exception 'invalid pack line: pack % does not exist for this wholesaler (or is archived)', v_pack_line.pack_id;
    end if;

    select count(*) into v_mismatch from (
      (
        select variant_id, qty
          from tmp_order_lines
         where pack_line_id = v_pack_line.pack_line_id
        except
        select pc.variant_id, (pc.qty_per_pack * v_pack_line.pack_qty)::int
          from v2_pack_components pc
         where pc.pack_id = v_pack_line.pack_id
      )
      union all
      (
        select pc.variant_id, (pc.qty_per_pack * v_pack_line.pack_qty)::int
          from v2_pack_components pc
         where pc.pack_id = v_pack_line.pack_id
        except
        select variant_id, qty
          from tmp_order_lines
         where pack_line_id = v_pack_line.pack_line_id
      )
    ) diff;

    if v_mismatch > 0 then
      raise exception 'invalid pack line: submitted quantities do not match the composition of pack "%"', v_pack.name;
    end if;
  end loop;

  for v_product in
    select tol.product_id,
           bool_and(tol.pack_line_id is not null) as all_lines_are_pack_lines
      from tmp_order_lines tol
     group by tol.product_id
  loop
    perform v2_enforce_selling_model(
      v_product.product_id,
      v_product.all_lines_are_pack_lines,
      (select name from v2_products where id = v_product.product_id));
  end loop;

  -- Migration 086: notes = the BUYER's order-level note (see the column comment).
  insert into v2_orders (wid, buyer_label, client_id, location_id, status, subtotal, catalog_id, notes, notes_voice)
  values (p_wid, p_buyer_label, p_client_id, p_location_id, 'new', 0, p_catalog_id, nullif(btrim(p_notes), ''),
          (select vn.path from jsonb_array_elements(p_lines) l join v2_voice_notes vn on vn.path = l->>'order_voice' and vn.wid = p_wid limit 1))      -- 187
  returning * into v_order;

  for v_line in
    select tol.*, agg.agg_qty
    from tmp_order_lines tol
    join (select product_id, sum(qty) as agg_qty from tmp_order_lines group by product_id) agg
      on agg.product_id = tol.product_id
  loop
    perform v2_confirm_reservation(v_line.reservation_id, v_order.id, null);

    v_unit_price := v2_effective_unit_price(v_line.product_id, v_line.variant_id, p_client_id, v_line.agg_qty, p_catalog_id);
    if v_unit_price is null then      -- 188
      if current_setting('wholesale.floor_sale', true) = 'on' and exists (select 1 from jsonb_array_elements(p_lines) l where (l->>'variant_id')::uuid = v_line.variant_id and nullif(l->>'sale_price', '') is not null) then
        v_unit_price := 0;      -- the price agreed on the floor is written by _submit_for_client
      else
        raise exception '"%" has no price yet. %', (select name from v2_products where id = v_line.product_id),
          case when current_setting('wholesale.floor_sale', true) = 'on' then 'Put a price on it, or remove it, then send the order again.' else 'Remove it from the cart, or ask the store for its price.' end;
      end if;
    end if;
    v_line_total := v_line.qty * v_unit_price;
    v_subtotal := v_subtotal + v_line_total;

    insert into v2_order_items (order_id, variant_id, qty, unit_price, line_total, pack_id, pack_line_id, pack_qty, buyer_note, buyer_voice)
    values (v_order.id, v_line.variant_id, v_line.qty, v_unit_price, v_line_total, v_line.pack_id, v_line.pack_line_id, v_line.pack_qty, v_line.buyer_note, v_line.buyer_voice);
  end loop;

  update v2_orders set subtotal = v_subtotal, updated_at = now()
  where id = v_order.id
  returning * into v_order;

  return v_order;
end;
$function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_start_order_pick(p_order_id uuid)
 RETURNS SETOF wholesale_v2.v2_order_pick_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
begin
  insert into v2_order_pick_items (order_id, order_item_id, variant_id, expected_qty)
  select oi.order_id, oi.id, oi.variant_id, oi.qty
  from v2_order_items oi
  where oi.order_id = p_order_id
  on conflict (order_item_id) do nothing;

  return query select * from v2_order_pick_items where order_id = p_order_id order by updated_at;
end;
$function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_scan_pick_item(p_order_id uuid, p_code text)
 RETURNS wholesale_v2.v2_order_pick_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_variant_id uuid;
  v_pick v2_order_pick_items;
begin
  select id into v_variant_id from v2_product_variants where barcode = p_code limit 1;
  if v_variant_id is null then
    select id into v_variant_id from v2_product_variants where sku = p_code limit 1;
  end if;

  if v_variant_id is null then
    raise exception 'No SKU or barcode matches "%"', p_code;
  end if;

  select * into v_pick from v2_order_pick_items
    where order_id = p_order_id and variant_id = v_variant_id and picked_qty < expected_qty
    order by updated_at
    limit 1
    for update;

  if v_pick is null then
    if exists (select 1 from v2_order_pick_items where order_id = p_order_id and variant_id = v_variant_id) then
      raise exception 'Already fully picked for this SKU on this order';
    end if;
    raise exception 'This SKU is not part of this order';
  end if;

  update v2_order_pick_items
    set picked_qty = picked_qty + 1, picked_at = now(), updated_at = now()
    where id = v_pick.id
    returning * into v_pick;

  return v_pick;
end;
$function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_undo_pick_item(p_order_id uuid, p_code text)
 RETURNS wholesale_v2.v2_order_pick_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_variant_id uuid;
  v_pick v2_order_pick_items;
begin
  select id into v_variant_id from v2_product_variants where barcode = p_code limit 1;
  if v_variant_id is null then
    select id into v_variant_id from v2_product_variants where sku = p_code limit 1;
  end if;

  if v_variant_id is null then
    raise exception 'No SKU or barcode matches "%"', p_code;
  end if;

  select * into v_pick from v2_order_pick_items
    where order_id = p_order_id and variant_id = v_variant_id and picked_qty > 0
    order by updated_at desc
    limit 1
    for update;

  if v_pick is null then
    raise exception 'Nothing picked yet for this SKU on this order';
  end if;

  update v2_order_pick_items
    set picked_qty = picked_qty - 1, updated_at = now()
    where id = v_pick.id
    returning * into v_pick;

  return v_pick;
end;
$function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_integration_secret(p_wid text, p_integration_type text, p_secret_name text, p_secret_value text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'vault'
AS $function$
declare
  v_existing_id uuid;
  v_vault_name text := 'v2_integration/' || p_wid || '/' || p_integration_type || '/' || p_secret_name || '/' || gen_random_uuid()::text;
begin
  insert into v2_integration_settings (wid, integration_type)
    values (p_wid, p_integration_type)
    on conflict (wid, integration_type) do nothing;

  update v2_integration_settings
    set config = config || '{"secret_refs":{}}'::jsonb
    where wid = p_wid and integration_type = p_integration_type and not (config ? 'secret_refs');

  select (config->'secret_refs'->>p_secret_name)::uuid into v_existing_id
    from v2_integration_settings where wid = p_wid and integration_type = p_integration_type;

  if v_existing_id is not null then
    perform vault.update_secret(v_existing_id, p_secret_value);
  else
    v_existing_id := vault.create_secret(p_secret_value, v_vault_name, 'OGGI v2 integration secret');
    update v2_integration_settings
      set config = jsonb_set(config, array['secret_refs', p_secret_name], to_jsonb(v_existing_id::text), true),
          updated_at = now()
      where wid = p_wid and integration_type = p_integration_type;
  end if;
end;
$function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_has_integration_secret(p_wid text, p_integration_type text, p_secret_name text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
  select (config->'secret_refs' ? p_secret_name)
  from v2_integration_settings
  where wid = p_wid and integration_type = p_integration_type;
$function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_dispatch_integration_event(p_wid text, p_integration_type text, p_event_type text, p_payload jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'net'
AS $function$
declare
  v_settings record;
  v_event_id bigint;
  v_request_id bigint;
  v_webhook_url text;
begin
  select * into v_settings from v2_integration_settings
    where wid = p_wid and integration_type = p_integration_type and enabled = true;

  if not found then
    insert into v2_integration_events (wid, integration_type, event_type, direction, status, detail)
      values (p_wid, p_integration_type, p_event_type, 'outbound', 'skipped', 'integration not enabled')
      returning id into v_event_id;
    return v_event_id;
  end if;

  insert into v2_integration_events (wid, integration_type, event_type, direction, status)
    values (p_wid, p_integration_type, p_event_type, 'outbound', 'pending')
    returning id into v_event_id;

  if p_integration_type = 'zapier' then
    v_webhook_url := v_settings.config->>'webhook_url';
    if v_webhook_url is null or v_webhook_url = '' then
      update v2_integration_events set status = 'failed', detail = 'no webhook_url configured', updated_at = now() where id = v_event_id;
      return v_event_id;
    end if;
    select net.http_post(
      url := v_webhook_url,
      body := jsonb_build_object('event_type', p_event_type, 'wid', p_wid, 'data', p_payload, 'event_id', v_event_id),
      headers := jsonb_build_object('Content-Type', 'application/json')
    ) into v_request_id;
    update v2_integration_events set status = 'dispatched', detail = 'pg_net request id ' || v_request_id, updated_at = now() where id = v_event_id;
  else
    select net.http_post(
      url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/integration-dispatch',
      body := jsonb_build_object('event_id', v_event_id, 'wid', p_wid, 'integration_type', p_integration_type, 'event_type', p_event_type, 'payload', p_payload),
      headers := jsonb_build_object('Content-Type', 'application/json')
    ) into v_request_id;
    update v2_integration_events set status = 'dispatched', detail = 'pg_net request id ' || v_request_id, updated_at = now() where id = v_event_id;
  end if;

  update v2_integration_settings set last_sync_at = now(), updated_at = now() where wid = p_wid and integration_type = p_integration_type;

  return v_event_id;
exception when others then
  update v2_integration_events set status = 'failed', detail = sqlerrm, updated_at = now() where id = v_event_id;
  return v_event_id;
end;
$function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_inventory_integration_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_wid text;
  v_payload jsonb;
begin
  if new.qty_on_hand is not distinct from old.qty_on_hand then
    return new;
  end if;

  select p.wid into v_wid
    from v2_product_variants v join v2_products p on p.id = v.product_id
    where v.id = new.variant_id;

  if v_wid is null then
    return new;
  end if;

  v_payload := jsonb_build_object(
    'variant_id', new.variant_id, 'location_id', new.location_id,
    'qty_on_hand', new.qty_on_hand, 'qty_reserved', new.qty_reserved
  );
  perform v2_dispatch_integration_event(v_wid, 'shopify', 'stock_updated', v_payload);
  perform v2_dispatch_integration_event(v_wid, 'woocommerce', 'stock_updated', v_payload);

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_orders_buyer_whatsapp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  s     v2_wa_settings;
  c     v2_clients;
  store text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  select * into s from v2_wa_settings where wid = new.wid;
  if not found or not s.buyer_messages then return new; end if;
  if not exists (select 1 from v2_integration_settings
                  where wid = new.wid and integration_type = 'whatsapp' and enabled) then
    return new;
  end if;
  if new.client_id is null then return new; end if;
  select * into c from v2_clients where id = new.client_id;
  if not found or length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) < 7 then
    insert into v2_integration_events (wid, integration_type, event_type, direction, status, detail)
      values (new.wid, 'whatsapp', 'buyer_order_status', 'outbound', 'skipped', 'this customer has no phone number saved');
    return new;
  end if;
  select name into store from v2_wholesalers where wid = new.wid;
  perform v2_dispatch_integration_event(new.wid, 'whatsapp', 'buyer_order_status', jsonb_build_object(
    'order_id',      new.id,
    'ref',           upper(left(new.id::text, 8)),
    -- Chat 7's "Change this order" cancels the old order with this note: the buyer
    -- changed it themselves, so they are told "changed", never "cancelled".
    'status',        case when new.status = 'cancelled'
                           and coalesce(new.fulfil_note, '') like '%Changed by the buyer on%'
                           and coalesce(old.fulfil_note, '') not like '%Changed by the buyer on%'
                          then 'changed' else new.status end,
    'to',            c.phone,
    'lang',          case when lower(coalesce(c.language, '')) = 'en' then 'en' else 'ar' end,
    'store',         coalesce(store, ''),
    'token',         new.order_token,
    'template',      coalesce(s.order_template, ''),
    'template_lang', coalesce(s.order_template_lang, 'ar')
  ));
  return new;
exception when others then
  -- An order is never refused because a WhatsApp message could not be queued.
  return new;
end $function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_orders_integration_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_payload jsonb;
begin
  v_payload := jsonb_build_object(
    'order_id', new.id, 'status', new.status, 'buyer_label', new.buyer_label,
    'subtotal', new.subtotal, 'created_at', new.created_at
  );

  if tg_op = 'INSERT' then
    perform v2_dispatch_integration_event(new.wid, 'zapier', 'order_created', v_payload);
    perform v2_dispatch_integration_event(new.wid, 'whatsapp', 'order_created', v_payload);
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'confirmed' then
      perform v2_dispatch_integration_event(new.wid, 'quickbooks', 'invoice_sync', v_payload);
      perform v2_dispatch_integration_event(new.wid, 'xero', 'invoice_sync', v_payload);
    elsif new.status = 'shipped' then
      perform v2_dispatch_integration_event(new.wid, 'zapier', 'order_shipped', v_payload);
      perform v2_dispatch_integration_event(new.wid, 'whatsapp', 'order_shipped', v_payload);
    end if;
  end if;

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_release_expired_reservations()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_count integer := 0; v_r record;
begin
  for v_r in select id from v2_stock_reservations where status = 'active' and expires_at < now() loop
    perform v2_release_reservation(v_r.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end; $function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_release_expired_holds_for(p_variant_id uuid, p_location_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_count integer := 0; v_r record;
begin
  for v_r in
    select id from v2_stock_reservations
     where status = 'active'
       and expires_at < now()
       and variant_id = p_variant_id
       and location_id = p_location_id
     for update skip locked
  loop
    perform v2_release_reservation(v_r.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end; $function$;
CREATE OR REPLACE FUNCTION wholesale_v2.v2_release_reservation(p_reservation_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_res v2_stock_reservations;
begin
  select * into v_res from v2_stock_reservations where id = p_reservation_id and status = 'active';
  if v_res is null then return; end if;
  if v_res.untracked then update v2_stock_reservations set status = 'released' where id = p_reservation_id; return; end if;      -- 173

  update v2_inventory_balances
    set qty_reserved = qty_reserved - v_res.qty, updated_at = now()
    where variant_id = v_res.variant_id and location_id = v_res.location_id;

  update v2_stock_reservations set status = 'released' where id = p_reservation_id;

  insert into v2_inventory_movements
    (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id)
    values (v_res.variant_id, v_res.location_id, 'release', v_res.qty, 'cart', v_res.cart_id);
end; $function$;
alter view wholesale_v2.v2_live_holds set (security_invoker = false);
alter policy v2_inventory_balances_read on wholesale_v2.v2_inventory_balances using (true);
alter policy v2_pricing_tiers_read on wholesale_v2.v2_pricing_tiers using (true);
alter policy v2_pack_components_read on wholesale_v2.v2_pack_components using (true);
alter policy v2_kit_components_read on wholesale_v2.v2_kit_components using (true);
grant select on wholesale_v2.v2_staff_accounts, wholesale_v2.v2_portal_accounts to authenticated;
update storage.buckets set public = true where id = 'v2-order-voice';
alter default privileges for role postgres in schema wholesale_v2 grant execute on functions to authenticated;
grant execute on function wholesale_v2._t_product_in_store() to anon, authenticated;
grant execute on function wholesale_v2.v2__image_kind(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_access_actor() to anon, authenticated;
grant execute on function wholesale_v2.v2_access_link_facts(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_access_link_join(text,text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_access_link_password(text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_account_can_act(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_apply_offer_pct(numeric,numeric,boolean) to anon, authenticated;
grant execute on function wholesale_v2.v2_apply_ratio(uuid,uuid,text[],integer,text) to authenticated;
grant execute on function wholesale_v2.v2_approve_signup_request(uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_archive_location(uuid) to authenticated;
grant execute on function wholesale_v2.v2_assemble_kit(uuid,uuid,integer,uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_assign_internal_barcodes(uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_audit_access_request() to anon, authenticated;
grant execute on function wholesale_v2.v2_audit_buyer_invite() to anon, authenticated;
grant execute on function wholesale_v2.v2_backfill_person_identity() to authenticated;
grant execute on function wholesale_v2.v2_ban_client(uuid,text,text) to authenticated;
grant execute on function wholesale_v2.v2_best_seller_ids(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_bulk_price_preview(text,numeric,boolean) to authenticated;
grant execute on function wholesale_v2.v2_bulk_update_prices(text,numeric,boolean,text) to authenticated;
grant execute on function wholesale_v2.v2_buy_it_again(uuid,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_account(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_account_update(uuid,text,text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_catalog_packs(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_catalog_products(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_catalog_read(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_catalog_tiers(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_catalogs(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_discount_pct(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_list_prices(uuid,uuid[]) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_login(text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_pack(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_price_overrides(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_product_fabrics(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_product_media(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_reopen_order(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_buyer_store_read(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_can_manage_prices(text) to authenticated;
grant execute on function wholesale_v2.v2_cancel_subscription(text,text,boolean) to authenticated;
grant execute on function wholesale_v2.v2_catalog_by_token(text,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_catalog_discount_pct(uuid,uuid) to authenticated;
grant execute on function wholesale_v2.v2_catalog_packs(text,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_catalog_products_by_token(text,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_catalog_products_same_tenant() to anon, authenticated;
grant execute on function wholesale_v2.v2_catalog_read(text,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_catalog_stock_state(text) to authenticated;
grant execute on function wholesale_v2.v2_catalog_tiers(text,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_catalogs_touch() to anon, authenticated;
grant execute on function wholesale_v2.v2_client_overrides_list(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_confirm_reservation(bigint,uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_create_client(text,text,text,text[],text,text,numeric,smallint,jsonb) to authenticated;
grant execute on function wholesale_v2.v2_create_invite(text,text,text,integer) to authenticated;
grant execute on function wholesale_v2.v2_create_location(text,text) to authenticated;
grant execute on function wholesale_v2.v2_create_portal_account(text,text,text,text,uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_create_share_link(text,text,text,numeric,integer,uuid,integer,text) to authenticated;
grant execute on function wholesale_v2.v2_create_staff_account(text,text,text,text,text) to authenticated;
grant execute on function wholesale_v2.v2_create_wholesaler(text,text,text,text,text,text,text,text,text,text[],text) to authenticated;
grant execute on function wholesale_v2.v2_decline_signup_request(uuid,text,text) to authenticated;
grant execute on function wholesale_v2.v2_decrement_stock(uuid,uuid,integer,text,text,uuid,uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_demo_buyer_session(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_desk_accept(uuid,uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_desk_complete(uuid,uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_desk_note(uuid,uuid,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_desk_pick(uuid,uuid,bigint,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_desk_return(uuid,uuid,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_desk_send(uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_directory_list(uuid,text,integer,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_directory_request_access(text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_dispatch_integration_event(text,text,text,jsonb) to anon, authenticated;
grant execute on function wholesale_v2.v2_ean13_check_digit(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_effective_unit_price(uuid,uuid,uuid,bigint,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_enforce_selling_model(uuid,boolean,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_ensure_movement_partitions(integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_estalon_add_item(text,jsonb,text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_approve(bigint[]) to authenticated;
grant execute on function wholesale_v2.v2_estalon_ask_change(bigint,text,text,text,text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_batches(integer) to authenticated;
grant execute on function wholesale_v2.v2_estalon_cat_add(uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_cat_remove(uuid) to authenticated;
grant execute on function wholesale_v2.v2_estalon_cat_rename(uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_cats() to authenticated;
grant execute on function wholesale_v2.v2_estalon_change(bigint,text,text,text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_close(text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_colours(text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_delete(bigint[]) to authenticated;
grant execute on function wholesale_v2.v2_estalon_deliver(bigint,bigint[]) to authenticated;
grant execute on function wholesale_v2.v2_estalon_dest_info() to authenticated;
grant execute on function wholesale_v2.v2_estalon_request_colours(text,jsonb,text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_restore(bigint[]) to authenticated;
grant execute on function wholesale_v2.v2_estalon_review(bigint[]) to authenticated;
grant execute on function wholesale_v2.v2_estalon_set_colour(bigint,text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_shop() to authenticated;
grant execute on function wholesale_v2.v2_estalon_voice_start() to authenticated;
grant execute on function wholesale_v2.v2_extend_subscription(text,integer,numeric,text) to authenticated;
grant execute on function wholesale_v2.v2_finance_aging(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_finance_order(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_finance_order_head(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_finance_queue(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_first_party_wid() to anon, authenticated;
grant execute on function wholesale_v2.v2_generation_pricing_get() to anon, authenticated;
grant execute on function wholesale_v2.v2_generation_quote(integer) to authenticated;
grant execute on function wholesale_v2.v2_get_buyer_orders(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_group_price_apply(text,numeric,text,uuid,boolean) to authenticated;
grant execute on function wholesale_v2.v2_group_price_preview(text,numeric,text,uuid,boolean) to authenticated;
grant execute on function wholesale_v2.v2_has_integration_secret(text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_home_storefront(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_inventory_integration_trigger() to anon, authenticated;
grant execute on function wholesale_v2.v2_inventory_signals(text) to authenticated;
grant execute on function wholesale_v2.v2_inventory_valuation(text) to authenticated;
grant execute on function wholesale_v2.v2_invite_by_token(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_is_client_banned(text,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_is_owner() to anon, authenticated;
grant execute on function wholesale_v2.v2_issue_buyer_invite(text,text,text,integer) to authenticated;
grant execute on function wholesale_v2.v2_issue_buyer_invites_bulk(jsonb,integer) to authenticated;
grant execute on function wholesale_v2.v2_login_details(uuid,uuid,boolean) to authenticated;
grant execute on function wholesale_v2.v2_main_storefront_follows_store() to anon, authenticated;
grant execute on function wholesale_v2.v2_marketplace_feed(uuid,integer,integer,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_marketplace_login(text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_marketplace_search(uuid,text,integer,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_money_received_for_order(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_movement_ledger(uuid,uuid,uuid,text[],timestamp with time zone,integer,integer,text) to authenticated;
grant execute on function wholesale_v2.v2_my_access_requests(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_my_best_seller_ids() to authenticated;
grant execute on function wholesale_v2.v2_my_client_tiers() to authenticated;
grant execute on function wholesale_v2.v2_my_desk_link() to anon, authenticated;
grant execute on function wholesale_v2.v2_my_generation_charges(integer) to authenticated;
grant execute on function wholesale_v2.v2_my_photo_requests() to authenticated;
grant execute on function wholesale_v2.v2_my_plan() to authenticated;
grant execute on function wholesale_v2.v2_my_role() to anon, authenticated;
grant execute on function wholesale_v2.v2_my_share_links() to authenticated;
grant execute on function wholesale_v2.v2_my_storefronts() to authenticated;
grant execute on function wholesale_v2.v2_my_tiers() to authenticated;
grant execute on function wholesale_v2.v2_my_variant_costs() to anon, authenticated;
grant execute on function wholesale_v2.v2_my_wid() to anon, authenticated;
grant execute on function wholesale_v2.v2_name_words(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_normalise_attribute(text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_normalise_channel(text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_offers_for(uuid[],uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_open_my_desk() to anon, authenticated;
grant execute on function wholesale_v2.v2_order_by_token(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_order_sheet(uuid,uuid,uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_orders_buyer_whatsapp() to authenticated;
grant execute on function wholesale_v2.v2_orders_integration_trigger() to anon, authenticated;
grant execute on function wholesale_v2.v2_overdue_access_requests() to authenticated;
grant execute on function wholesale_v2.v2_override_actor_can_act(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_owner_billing_list() to authenticated;
grant execute on function wholesale_v2.v2_owner_client_list(text,timestamp with time zone,timestamp with time zone) to authenticated;
grant execute on function wholesale_v2.v2_owner_plans_overview() to authenticated;
grant execute on function wholesale_v2.v2_owner_product_series(text,uuid[],timestamp with time zone,timestamp with time zone,text) to authenticated;
grant execute on function wholesale_v2.v2_owner_sales_series(text,timestamp with time zone,timestamp with time zone,text) to authenticated;
grant execute on function wholesale_v2.v2_owner_submit_order(uuid,uuid,jsonb,uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_owner_top_clients(text,timestamp with time zone,timestamp with time zone,integer) to authenticated;
grant execute on function wholesale_v2.v2_owner_top_products(text,timestamp with time zone,timestamp with time zone,integer) to authenticated;
grant execute on function wholesale_v2.v2_owner_wholesaler_summary(text,timestamp with time zone,timestamp with time zone) to authenticated;
grant execute on function wholesale_v2.v2_pending_access_requests() to authenticated;
grant execute on function wholesale_v2.v2_photo_decide(bigint,text,text) to authenticated;
grant execute on function wholesale_v2.v2_photo_note(bigint,text,text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_photo_request(jsonb,text) to authenticated;
grant execute on function wholesale_v2.v2_photo_thread(bigint) to anon, authenticated;
grant execute on function wholesale_v2.v2_photo_voice(bigint,bigint) to anon, authenticated;
grant execute on function wholesale_v2.v2_plans_list() to anon, authenticated;
grant execute on function wholesale_v2.v2_popular_now(uuid,text,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_product_normalise_tg() to anon, authenticated;
grant execute on function wholesale_v2.v2_product_storefronts(uuid) to authenticated;
grant execute on function wholesale_v2.v2_products_needing_setup(text) to authenticated;
grant execute on function wholesale_v2.v2_public_default_location(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_public_wholesaler(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_ranking_config_as_of(timestamp with time zone) to authenticated;
grant execute on function wholesale_v2.v2_ranking_config_list() to authenticated;
grant execute on function wholesale_v2.v2_ranking_config_record() to anon, authenticated;
grant execute on function wholesale_v2.v2_ranking_config_set(text,integer,text,text) to authenticated;
grant execute on function wholesale_v2.v2_ranking_history_list(text,integer) to authenticated;
grant execute on function wholesale_v2.v2_ranking_history_verify() to authenticated;
grant execute on function wholesale_v2.v2_ranking_model_hash(text) to authenticated;
grant execute on function wholesale_v2.v2_ranking_model_record(text) to authenticated;
grant execute on function wholesale_v2.v2_ranking_parameters_published() to anon, authenticated;
grant execute on function wholesale_v2.v2_rate_limit_check(text,integer,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_ratio_usage(uuid) to authenticated;
grant execute on function wholesale_v2.v2_rch_actor_uid() to anon, authenticated;
grant execute on function wholesale_v2.v2_rch_canonical(bigint,text,text,integer,integer,text,text,text,text,text,uuid,text,text,timestamp with time zone,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_rch_chain() to anon, authenticated;
grant execute on function wholesale_v2.v2_rch_genesis() to anon, authenticated;
grant execute on function wholesale_v2.v2_rch_no_rewrite() to anon, authenticated;
grant execute on function wholesale_v2.v2_rch_reason() to anon, authenticated;
grant execute on function wholesale_v2.v2_receive_product(uuid,jsonb,integer,text) to authenticated;
grant execute on function wholesale_v2.v2_receive_stock(uuid,uuid,integer,text,uuid,uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_recent_price_batches(text,integer) to authenticated;
grant execute on function wholesale_v2.v2_record_money_received(uuid,uuid,numeric,text,date,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_redeem_buyer_invite(text,text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_redeem_invite(text,text) to authenticated;
grant execute on function wholesale_v2.v2_redeem_share_link(text,text,text,text,text,text,jsonb) to anon, authenticated;
grant execute on function wholesale_v2.v2_release_expired_holds_for(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_release_expired_reservations() to anon, authenticated;
grant execute on function wholesale_v2.v2_release_reservation(bigint) to anon, authenticated;
grant execute on function wholesale_v2.v2_remove_client_override(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_rename_location(uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_require_owner() to authenticated;
grant execute on function wholesale_v2.v2_require_owner_or_own(text) to authenticated;
grant execute on function wholesale_v2.v2_reserve_stock(uuid,uuid,integer,uuid,uuid,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_reset_client_password(uuid) to authenticated;
grant execute on function wholesale_v2.v2_resolve_barcode(text,text) to authenticated;
grant execute on function wholesale_v2.v2_revert_price_batch(uuid) to authenticated;
grant execute on function wholesale_v2.v2_revoke_buyer_invite(uuid) to authenticated;
grant execute on function wholesale_v2.v2_revoke_share_link(uuid) to authenticated;
grant execute on function wholesale_v2.v2_rms_no_rewrite() to anon, authenticated;
grant execute on function wholesale_v2.v2_role_links(text) to authenticated;
grant execute on function wholesale_v2.v2_rotate_order_token(uuid) to authenticated;
grant execute on function wholesale_v2.v2_route_order_to_desks() to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_act_as(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_clients(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_create_client(uuid,text,text,text,text[],numeric,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_log_visit(uuid,uuid,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_login(text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_orders(uuid,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_price_list(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_rights(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_set_client_discount(uuid,uuid,numeric) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_submit_order(uuid,uuid,uuid,jsonb,uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_visits(uuid,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_wid(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_save_generation_pricing(jsonb) to authenticated;
grant execute on function wholesale_v2.v2_save_plan(jsonb) to authenticated;
grant execute on function wholesale_v2.v2_save_seat_price(text,numeric) to authenticated;
grant execute on function wholesale_v2.v2_save_storefront(uuid,text,text,text,uuid,uuid[],boolean,text,boolean) to authenticated;
grant execute on function wholesale_v2.v2_save_tier(smallint,numeric) to authenticated;
grant execute on function wholesale_v2.v2_scan_pick_item(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_search_normalise(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_search_products(uuid,text,integer,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_search_visibility_mirror(integer) to authenticated;
grant execute on function wholesale_v2.v2_search_visibility_queries(integer,integer) to authenticated;
grant execute on function wholesale_v2.v2_seats(text) to authenticated;
grant execute on function wholesale_v2.v2_series_pack_trg() to anon, authenticated;
grant execute on function wholesale_v2.v2_session_account(uuid,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_session_logout(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_session_person(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_session_stores(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_session_waiting(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_set_best_seller(uuid,boolean) to authenticated;
grant execute on function wholesale_v2.v2_set_client_buyer_kind(uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_set_client_override(uuid,uuid,uuid,numeric,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_set_client_tier(uuid,smallint) to authenticated;
grant execute on function wholesale_v2.v2_set_default_location(uuid) to authenticated;
grant execute on function wholesale_v2.v2_set_desk_routing(text,text,text) to authenticated;
grant execute on function wholesale_v2.v2_set_fulfil_note(uuid,text,bigint) to authenticated;
grant execute on function wholesale_v2.v2_set_integration_secret(text,text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_set_login(uuid,text,text,boolean) to authenticated;
grant execute on function wholesale_v2.v2_set_main_storefront(uuid) to authenticated;
grant execute on function wholesale_v2.v2_set_marketplace_password(text,text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_set_product_storefronts(uuid,uuid[]) to authenticated;
grant execute on function wholesale_v2.v2_set_sales_rights(uuid,boolean,numeric) to authenticated;
grant execute on function wholesale_v2.v2_set_seats(text,text,integer) to authenticated;
grant execute on function wholesale_v2.v2_set_staff_active(uuid,boolean) to authenticated;
grant execute on function wholesale_v2.v2_set_store_access(text,boolean) to authenticated;
grant execute on function wholesale_v2.v2_set_storefront_active(uuid,boolean) to authenticated;
grant execute on function wholesale_v2.v2_set_storefront_button(uuid,text,text,text) to authenticated;
grant execute on function wholesale_v2.v2_set_storefront_hero(uuid,text,text,text,uuid) to authenticated;
grant execute on function wholesale_v2.v2_set_storefront_layout(uuid,jsonb) to authenticated;
grant execute on function wholesale_v2.v2_set_storefront_products(uuid,boolean,uuid[],uuid[]) to authenticated;
grant execute on function wholesale_v2.v2_set_wholesaler_brands(text,text[]) to authenticated;
grant execute on function wholesale_v2.v2_set_wholesaler_plan(text,text) to authenticated;
grant execute on function wholesale_v2.v2_set_wholesaler_price(text,numeric,text,text) to authenticated;
grant execute on function wholesale_v2.v2_share_link_peek(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_share_links_touch() to anon, authenticated;
grant execute on function wholesale_v2.v2_shop_key(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_sign_in(text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_similar_products(uuid,uuid,integer) to anon, authenticated;
grant execute on function wholesale_v2.v2_size_ratio_guard() to anon, authenticated;
grant execute on function wholesale_v2.v2_size_shape(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_staff_login(text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_staff_session(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_staff_wid(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_start_order_pick(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_store_access() to authenticated;
grant execute on function wholesale_v2.v2_store_closed(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_store_discount_pct(text,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_store_link_cancel(uuid) to authenticated;
grant execute on function wholesale_v2.v2_store_link_facts(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_store_link_join(text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_store_link_make(text,integer) to authenticated;
grant execute on function wholesale_v2.v2_store_link_peek(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_store_links_list() to authenticated;
grant execute on function wholesale_v2.v2_store_owners() to authenticated;
grant execute on function wholesale_v2.v2_store_preview(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_store_preview_session() to authenticated;
grant execute on function wholesale_v2.v2_store_readiness(text) to authenticated;
grant execute on function wholesale_v2.v2_store_signup_link(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_by_host(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_catalog_same_store() to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_facts(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_for_signup(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_for_token(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_goods(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_layout(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_picks(uuid) to authenticated;
grant execute on function wholesale_v2.v2_storefront_preview(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_product_ids(text,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_siblings(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_storefront_slugify(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_submit_order(text,text,uuid,jsonb,uuid,uuid,uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_submit_signup_request(text,text,text,text,text,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_sync_client_active() to anon, authenticated;
grant execute on function wholesale_v2.v2_sync_series_pack(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_team_sales_rights() to authenticated;
grant execute on function wholesale_v2.v2_tier_default_name(smallint,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_token_discount_pct(text,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_transfer_stock(uuid,uuid,uuid,integer,text) to authenticated;
grant execute on function wholesale_v2.v2_unban_client(uuid,text) to authenticated;
grant execute on function wholesale_v2.v2_undo_pick_item(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_variant_normalise_tg() to anon, authenticated;
grant execute on function wholesale_v2.v2_voice_open(text) to anon, authenticated;
grant execute on function wholesale_v2.v2_voice_ticket(uuid,text) to anon, authenticated;
grant execute on function wholesale_v2.v2_wa_audience(text) to authenticated;
grant execute on function wholesale_v2.v2_wa_log_share(integer,integer,text) to authenticated;
grant execute on function wholesale_v2.v2_wa_my_settings() to authenticated;
grant execute on function wholesale_v2.v2_wa_owner_wid() to authenticated;
grant execute on function wholesale_v2.v2_wa_preset_delete(uuid) to authenticated;
grant execute on function wholesale_v2.v2_wa_preset_save(uuid,text,text) to authenticated;
grant execute on function wholesale_v2.v2_wa_presets_list() to authenticated;
grant execute on function wholesale_v2.v2_wa_save_settings(jsonb) to authenticated;
grant execute on function wholesale_v2.v2_warehouse_order(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_warehouse_order_head(uuid,uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_warehouse_queue(uuid) to anon, authenticated;
grant execute on function wholesale_v2.v2_wholesaler_default_catalog() to anon, authenticated;
grant execute on function wholesale_v2.v2_wholesaler_gets_main_storefront() to anon, authenticated;
