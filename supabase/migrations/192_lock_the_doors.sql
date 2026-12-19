-- 192 — LOCK THE DOORS   (Wholesale V3 · C0, Desk #997, 19 Dec 2026)
--
-- In August every function of this schema was callable by anybody by default. 177 of 371 could be run by a signed-out visitor,
-- and eleven of those checked nothing. From here on nothing is open unless it is on one of the two lists at the end of this file.
--
--   1  who is asking: one small answer used by the functions that had no check
--   2  stock holds: only a person of that store (or its shop) holds stock, and only the cart that made a hold lets it go
--   3  an order: never from a stranger, never with another store's goods, never with a hold that is not for that line
--   4  picking, integration secrets and integration events: the store's own people only
--   5  the server's own calls to integration-dispatch carry a key
--   6  tables: stock, price breaks, boxes and kits of other stores are not readable; password hashes are not readable
--   7  voice notes: who may hear one (the folder itself goes private in 193, after the app that asks)
--   8  upload folders left over from V1 get a size and a type
--   9  the lists, and nothing new opens by itself
--
-- Undo: checks/undo/192_undo.sql puts back every function and grant as they were at 19 Dec 2026 15:40 Beirut.

-- ------------------------------------------------------------------------------------------------ 1
-- true for: our own server code, the service key, the OGGI owner, and the wholesaler signed in to this store
create or replace function wholesale_v2._store_ok(p_wid text) returns boolean
 language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  select coalesce(auth.role() is null or auth.role() = 'service_role'
                  or v2_is_owner() or (p_wid is not null and v2_my_wid() = p_wid), false)
$f$;

-- ------------------------------------------------------------------------------------------------ 2
-- p_buyer_id has been in the arguments since batch 2 and was never sent. It is the shop (or salesperson) account now.
create or replace function wholesale_v2.v2_reserve_stock(p_variant_id uuid, p_location_id uuid, p_qty integer, p_cart_id uuid, p_buyer_id uuid default null::uuid, p_ttl_minutes integer default 15)
 returns wholesale_v2.v2_stock_reservations
 language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp'
as $function$
declare v_bal v2_inventory_balances; v_res v2_stock_reservations; v_wid text; v_untracked boolean;
        v_ttl integer := least(greatest(coalesce(p_ttl_minutes, 15), 1), 60);
begin
  if p_qty is null or p_qty <= 0 then raise exception 'qty must be positive'; end if;
  if p_cart_id is null then raise exception 'no cart'; end if;

  select p.wid, coalesce(p.catalog_only, false) into v_wid, v_untracked
    from v2_product_variants v join v2_products p on p.id = v.product_id where v.id = p_variant_id;
  if v_wid is null then raise exception 'unknown item'; end if;
  if not _store_ok(v_wid) and not exists (
       select 1 from v2_portal_accounts a where a.id = p_buyer_id and a.wid = v_wid and v2_account_can_act(a.id)) then
    raise exception 'please sign in to this store again';
  end if;
  if not exists (select 1 from v2_locations l where l.id = p_location_id and l.wid = v_wid) then
    raise exception 'that stock place is not in this store';
  end if;

  if v_untracked then      -- 173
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
  if v_bal is null then return null; end if;      -- genuinely not enough available stock

  insert into v2_stock_reservations (variant_id, location_id, qty, cart_id, buyer_id, expires_at)
    values (p_variant_id, p_location_id, p_qty, p_cart_id, p_buyer_id, now() + make_interval(mins => v_ttl))
    returning * into v_res;
  insert into v2_inventory_movements (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id)
    values (p_variant_id, p_location_id, 'reserve', 0, 'cart', p_cart_id);
  return v_res;
end; $function$;

-- what v2_release_reservation did, for the server's own use
do $mig$
declare d text := pg_get_functiondef('wholesale_v2.v2_release_reservation(bigint)'::regprocedure); n text; s text;
begin
  execute replace(d, 'wholesale_v2.v2_release_reservation(', 'wholesale_v2._release_hold(');
  foreach n in array array['v2_release_expired_reservations()', 'v2_release_expired_holds_for(uuid,uuid)'] loop
    s := pg_get_functiondef(('wholesale_v2.' || n)::regprocedure);
    if position('v2_release_reservation(' in s) = 0 then raise exception '192: % is not as expected', n; end if;
    execute replace(s, 'v2_release_reservation(', '_release_hold(');
  end loop;
end $mig$;
drop function wholesale_v2.v2_release_reservation(bigint);
-- the cart's own number is only on the phone that made the hold. A wrong or missing one does nothing: the hold ends by itself.
create function wholesale_v2.v2_release_reservation(p_reservation_id bigint, p_cart_id uuid default null::uuid)
 returns void language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp'
as $function$
declare v_cart uuid; v_wid text;
begin
  select r.cart_id, p.wid into v_cart, v_wid
    from v2_stock_reservations r join v2_product_variants v on v.id = r.variant_id join v2_products p on p.id = v.product_id
   where r.id = p_reservation_id and r.status = 'active';
  if not found or not ((p_cart_id is not null and v_cart = p_cart_id) or _store_ok(v_wid)) then return; end if;
  perform _release_hold(p_reservation_id);
end; $function$;

-- ------------------------------------------------------------------------------------------------ 3
do $mig$
declare d text := pg_get_functiondef('wholesale_v2.v2_submit_order(text,text,uuid,jsonb,uuid,uuid,uuid,text)'::regprocedure);
  a text := $a$             or coalesce(wholesale_v2.v2_my_wid() = p_wid, false)) then
    p_client_id := null;$a$;
  b text := $b$  select jsonb_array_length(p_lines) into v_line_count;$b$;
begin
  if position('-- 192' in d) > 0 then return; end if;
  if position(a in d) = 0 or position(b in d) = 0 then raise exception '192: v2_submit_order is not as expected'; end if;
  d := replace(d, a, $x$             or coalesce(wholesale_v2.v2_my_wid() = p_wid, false)) then
    if auth.role() is not null and auth.role() <> 'service_role' then      -- 192
      raise exception 'Please sign in to send this order.';
    end if;
    p_client_id := null;$x$);
  d := replace(d, b, $x$  -- 192: every line is this store's own, from this store's own place, with the hold that was made for it
  if exists (select 1 from tmp_order_lines t join v2_products p on p.id = t.product_id where p.wid is distinct from p_wid)
     or not exists (select 1 from v2_locations l where l.id = p_location_id and l.wid = p_wid) then
    raise exception 'one or more items do not belong to this store';
  end if;
  if exists (select 1 from tmp_order_lines t left join v2_stock_reservations r on r.id = t.reservation_id
              where r.id is null or r.variant_id <> t.variant_id or r.qty <> t.qty or r.location_id <> p_location_id) then
    raise exception 'a held item changed. Check the quantities, then send the order again.';
  end if;

$x$ || b);
  execute d;
end $mig$;

-- ------------------------------------------------------------------------------------------------ 4
do $mig$
declare f text; d text; w text; lk text;
begin
  -- picking: the order must be this store's, and a barcode is looked up among THIS store's goods only
  foreach f in array array['v2_start_order_pick(uuid)', 'v2_scan_pick_item(uuid,text)', 'v2_undo_pick_item(uuid,text)'] loop
    d := pg_get_functiondef(('wholesale_v2.' || f)::regprocedure);
    if position('_store_ok' in d) > 0 then continue; end if;
    if position(E'\nbegin\n' in d) = 0 then raise exception '192: % is not as expected', f; end if;
    w := overlay(d placing $x$
begin
  if not _store_ok((select o.wid from v2_orders o where o.id = p_order_id)) then raise exception 'this order is not in your store'; end if;      -- 192
$x$ from position(E'\nbegin\n' in d) for 7);
    if f not like 'v2_start%' then
      foreach lk in array array['barcode', 'sku'] loop
        if position('select id into v_variant_id from v2_product_variants where ' || lk || ' = p_code limit 1;' in w) = 0 then raise exception '192: % lookup', f; end if;
        w := replace(w, 'select id into v_variant_id from v2_product_variants where ' || lk || ' = p_code limit 1;',
          'select v.id into v_variant_id from v2_product_variants v join v2_products p on p.id = v.product_id join v2_orders o on o.wid = p.wid where o.id = p_order_id and v.' || lk || ' = p_code limit 1;');
      end loop;
    end if;
    execute w;
  end loop;

  d := pg_get_functiondef('wholesale_v2.v2_set_integration_secret(text,text,text,text)'::regprocedure);
  if position('_store_ok' in d) = 0 then
    if position(E'\nbegin\n' in d) = 0 then raise exception '192: v2_set_integration_secret'; end if;
    execute overlay(d placing $x$
begin
  if not _store_ok(p_wid) then raise exception 'this is not your store'; end if;      -- 192
$x$ from position(E'\nbegin\n' in d) for 7);
  end if;
end $mig$;

create or replace function wholesale_v2.v2_has_integration_secret(p_wid text, p_integration_type text, p_secret_name text)
 returns boolean language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  select _store_ok(p_wid) and coalesce((select config->'secret_refs' ? p_secret_name
    from v2_integration_settings where wid = p_wid and integration_type = p_integration_type), false);
$f$;

-- ------------------------------------------------------------------------------------------------ 5
-- The triggers on orders and stock run inside a shop's session, so they use their own copy; the button in Connections is checked.
do $do$
begin
  if not exists (select 1 from vault.secrets where name = 'wholesale_dispatch_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'wholesale_dispatch_key', 'wholesale_v2 database -> integration-dispatch');
  end if;
end $do$;
do $mig$
declare d text := pg_get_functiondef('wholesale_v2.v2_dispatch_integration_event(text,text,text,jsonb)'::regprocedure); s text; n text;
  h text := $h$functions/v1/integration-dispatch',$h$;
  a text := $a$headers := jsonb_build_object('Content-Type', 'application/json')$a$;
begin
  if position('x-dispatch-key' in d) = 0 then
    if position(h in d) = 0 or position(a in d) = 0 then raise exception '192: v2_dispatch_integration_event'; end if;
    s := substr(d, position(h in d));
    s := overlay(s placing $x$headers := jsonb_build_object('Content-Type', 'application/json', 'x-dispatch-key', (select decrypted_secret from vault.decrypted_secrets where name = 'wholesale_dispatch_key'))$x$
                 from position(a in s) for length(a));
    d := left(d, position(h in d) - 1) || s;
    execute replace(d, 'wholesale_v2.v2_dispatch_integration_event(', 'wholesale_v2._dispatch_integration_event(');
  end if;
  foreach n in array array['v2_inventory_integration_trigger()', 'v2_orders_buyer_whatsapp()', 'v2_orders_integration_trigger()'] loop
    s := pg_get_functiondef(('wholesale_v2.' || n)::regprocedure);
    if position('_dispatch_integration_event(' in replace(s, 'v2_dispatch_integration_event(', '')) > 0 then continue; end if;
    if position('v2_dispatch_integration_event(' in s) = 0 then raise exception '192: % is not as expected', n; end if;
    execute replace(s, 'v2_dispatch_integration_event(', '_dispatch_integration_event(');
  end loop;
end $mig$;
create or replace function wholesale_v2.v2_dispatch_integration_event(p_wid text, p_integration_type text, p_event_type text, p_payload jsonb)
 returns bigint language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
begin
  if not _store_ok(p_wid) then raise exception 'this is not your store'; end if;
  return _dispatch_integration_event(p_wid, p_integration_type, p_event_type, p_payload);
end $f$;
create or replace function wholesale_v2._dispatch_key_ok(p_key text) returns boolean
 language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  select length(coalesce(p_key, '')) = 64 and exists (select 1 from vault.decrypted_secrets where name = 'wholesale_dispatch_key' and decrypted_secret = p_key)
$f$;

-- ------------------------------------------------------------------------------------------------ 6
alter view wholesale_v2.v2_live_holds set (security_invoker = true);
alter policy v2_inventory_balances_read on wholesale_v2.v2_inventory_balances using (
  (select wholesale_v2.v2_is_owner()) or exists (select 1 from wholesale_v2.v2_locations l where l.id = v2_inventory_balances.location_id and l.wid = (select wholesale_v2.v2_my_wid())));
alter policy v2_pricing_tiers_read on wholesale_v2.v2_pricing_tiers using (
  (select wholesale_v2.v2_is_owner()) or exists (select 1 from wholesale_v2.v2_products p where p.id = v2_pricing_tiers.product_id and p.wid = (select wholesale_v2.v2_my_wid())));
alter policy v2_pack_components_read on wholesale_v2.v2_pack_components using (
  (select wholesale_v2.v2_is_owner()) or exists (select 1 from wholesale_v2.v2_pack_definitions d where d.id = v2_pack_components.pack_id and d.wid = (select wholesale_v2.v2_my_wid())));
alter policy v2_kit_components_read on wholesale_v2.v2_kit_components using (
  (select wholesale_v2.v2_is_owner()) or exists (select 1 from wholesale_v2.v2_kit_definitions k where k.id = v2_kit_components.kit_id and k.wid = (select wholesale_v2.v2_my_wid())));
revoke select on wholesale_v2.v2_staff_accounts, wholesale_v2.v2_portal_accounts from authenticated;
grant select (id, wid, desk, username, actor_label, active, created_at, created_by, updated_at) on wholesale_v2.v2_staff_accounts to authenticated;
grant select (id, wid, role, username, client_id, actor_label, active, created_at, updated_at, must_change_password, person_id, allow_price_changes, max_discount_pct)
  on wholesale_v2.v2_portal_accounts to authenticated;

-- ------------------------------------------------------------------------------------------------ 7
-- The store, its warehouse and money desks, its salespeople; the shop that spoke it; and whoever holds the order's own link.
create or replace function wholesale_v2.v2_voice_allowed(p_path text, p_account_id uuid default null::uuid, p_staff_id uuid default null::uuid, p_token text default null::text)
 returns boolean language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
declare v_wid text; a v2_portal_accounts%rowtype;
begin
  select n.wid into v_wid from v2_voice_notes n where n.path = p_path;
  if v_wid is null then return false; end if;
  if _store_ok(v_wid) then return true; end if;
  if p_staff_id is not null and (v2_staff_wid(p_staff_id, 'warehouse') = v_wid or v2_staff_wid(p_staff_id, 'finance') = v_wid) then return true; end if;
  if length(coalesce(p_token, '')) >= 8 and exists (
       select 1 from v2_orders o where o.order_token = p_token
          and (o.notes_voice = p_path or exists (select 1 from v2_order_items i where i.order_id = o.id and i.buyer_voice = p_path))) then return true; end if;
  if p_account_id is null then return false; end if;
  select * into a from v2_portal_accounts x where x.id = p_account_id and x.wid = v_wid;
  if a.id is null or not v2_account_can_act(a.id) then return false; end if;
  if a.role = 'sales' then return true; end if;
  return not exists (select 1 from v2_orders o
                      where o.wid = v_wid and (o.notes_voice = p_path or exists (select 1 from v2_order_items i where i.order_id = o.id and i.buyer_voice = p_path))
                        and o.client_id is distinct from a.client_id);
end $f$;

-- ------------------------------------------------------------------------------------------------ 8
update storage.buckets set file_size_limit = 6291456, allowed_mime_types = array['audio/webm','audio/mp4','audio/ogg','audio/mpeg','audio/aac','audio/wav','audio/x-m4a']
 where id in ('order-voice', 'module-audio') and file_size_limit is null;
update storage.buckets set file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp','image/avif']
 where id = 'product-img' and file_size_limit is null;
update storage.buckets set file_size_limit = 26214400 where id = 'public-docs' and file_size_limit is null;      -- nobody can upload here; a ceiling all the same

-- ------------------------------------------------------------------------------------------------ 9
do $mig$
declare f record; n text;
  signed_out text[] := array[
    'v2_access_link_facts', 'v2_access_link_join', 'v2_access_link_password', 'v2_best_seller_ids', 'v2_buy_it_again',
    'v2_buyer_account', 'v2_buyer_account_update', 'v2_buyer_catalog_packs', 'v2_buyer_catalog_products',
    'v2_buyer_catalog_read', 'v2_buyer_catalog_tiers', 'v2_buyer_catalogs', 'v2_buyer_discount_pct', 'v2_buyer_list_prices',
    'v2_buyer_login', 'v2_buyer_pack', 'v2_buyer_price_overrides', 'v2_buyer_product_fabrics', 'v2_buyer_product_media',
    'v2_buyer_reopen_order', 'v2_buyer_store_read', 'v2_catalog_by_token', 'v2_catalog_packs', 'v2_catalog_products_by_token',
    'v2_catalog_read', 'v2_catalog_tiers', 'v2_client_overrides_list', 'v2_demo_buyer_session', 'v2_desk_accept',
    'v2_desk_complete', 'v2_desk_note', 'v2_desk_pick', 'v2_desk_return', 'v2_directory_list', 'v2_directory_request_access',
    'v2_finance_aging', 'v2_finance_order', 'v2_finance_order_head', 'v2_finance_queue', 'v2_first_party_wid',
    'v2_get_buyer_orders', 'v2_home_storefront', 'v2_invite_by_token', 'v2_marketplace_feed', 'v2_marketplace_login',
    'v2_marketplace_search', 'v2_money_received_for_order', 'v2_my_access_requests', 'v2_offers_for', 'v2_order_by_token',
    'v2_order_sheet', 'v2_popular_now', 'v2_public_default_location', 'v2_public_wholesaler',
    'v2_ranking_parameters_published', 'v2_record_money_received', 'v2_redeem_buyer_invite', 'v2_redeem_share_link',
    'v2_release_reservation', 'v2_remove_client_override', 'v2_reserve_stock', 'v2_sales_act_as', 'v2_sales_clients',
    'v2_sales_create_client', 'v2_sales_log_visit', 'v2_sales_login', 'v2_sales_orders', 'v2_sales_price_list',
    'v2_sales_rights', 'v2_sales_set_client_discount', 'v2_sales_submit_order', 'v2_sales_visits', 'v2_search_products',
    'v2_session_account', 'v2_session_logout', 'v2_session_stores', 'v2_session_waiting', 'v2_set_client_override',
    'v2_set_marketplace_password', 'v2_share_link_peek', 'v2_sign_in', 'v2_similar_products', 'v2_staff_login',
    'v2_staff_session', 'v2_store_closed', 'v2_store_link_facts', 'v2_store_link_join', 'v2_store_link_peek',
    'v2_store_preview', 'v2_store_signup_link', 'v2_storefront_by_host', 'v2_storefront_facts', 'v2_storefront_for_signup',
    'v2_storefront_for_token', 'v2_storefront_goods', 'v2_storefront_layout', 'v2_storefront_preview',
    'v2_storefront_product_ids', 'v2_storefront_siblings', 'v2_submit_order', 'v2_submit_signup_request',
    'v2_token_discount_pct', 'v2_voice_ticket', 'v2_warehouse_order', 'v2_warehouse_order_head', 'v2_warehouse_queue',
    'v2_voice_open', 'v2_voice_allowed'];
  signed_in text[] := signed_out || array[      -- the list above, and these
    'v2_apply_ratio', 'v2_approve_signup_request', 'v2_archive_location', 'v2_assemble_kit', 'v2_assign_internal_barcodes',
    'v2_ban_client', 'v2_bulk_price_preview', 'v2_bulk_update_prices', 'v2_cancel_subscription', 'v2_catalog_stock_state',
    'v2_create_client', 'v2_create_invite', 'v2_create_location', 'v2_create_portal_account', 'v2_create_share_link',
    'v2_create_staff_account', 'v2_create_wholesaler', 'v2_decline_signup_request', 'v2_decrement_stock', 'v2_desk_send',
    'v2_dispatch_integration_event', 'v2_estalon_add_item', 'v2_estalon_ask_change', 'v2_estalon_batches',
    'v2_estalon_cat_add', 'v2_estalon_cat_remove', 'v2_estalon_cat_rename', 'v2_estalon_cats', 'v2_estalon_change',
    'v2_estalon_close', 'v2_estalon_colours', 'v2_estalon_delete', 'v2_estalon_deliver', 'v2_estalon_dest_info',
    'v2_estalon_request_colours', 'v2_estalon_restore', 'v2_estalon_review', 'v2_estalon_set_colour', 'v2_estalon_shop',
    'v2_estalon_voice_start', 'v2_extend_subscription', 'v2_generation_pricing_get', 'v2_group_price_apply',
    'v2_group_price_preview', 'v2_has_integration_secret', 'v2_inventory_signals', 'v2_inventory_valuation', 'v2_is_owner',
    'v2_issue_buyer_invite', 'v2_issue_buyer_invites_bulk', 'v2_login_details', 'v2_movement_ledger', 'v2_my_best_seller_ids',
    'v2_my_client_tiers', 'v2_my_desk_link', 'v2_my_generation_charges', 'v2_my_photo_requests', 'v2_my_plan', 'v2_my_role',
    'v2_my_share_links', 'v2_my_storefronts', 'v2_my_tiers', 'v2_my_wid', 'v2_normalise_channel', 'v2_open_my_desk',
    'v2_overdue_access_requests', 'v2_owner_billing_list', 'v2_owner_client_list', 'v2_owner_plans_overview',
    'v2_owner_product_series', 'v2_owner_sales_series', 'v2_owner_submit_order', 'v2_owner_top_clients',
    'v2_owner_top_products', 'v2_owner_wholesaler_summary', 'v2_pending_access_requests', 'v2_photo_decide', 'v2_photo_note',
    'v2_photo_request', 'v2_photo_thread', 'v2_photo_voice', 'v2_plans_list', 'v2_product_storefronts',
    'v2_ranking_config_as_of', 'v2_ranking_config_list', 'v2_ranking_config_set', 'v2_ranking_history_list',
    'v2_ranking_history_verify', 'v2_ratio_usage', 'v2_receive_product', 'v2_receive_stock', 'v2_recent_price_batches',
    'v2_redeem_invite', 'v2_rename_location', 'v2_reset_client_password', 'v2_resolve_barcode', 'v2_revert_price_batch',
    'v2_revoke_buyer_invite', 'v2_revoke_share_link', 'v2_role_links', 'v2_rotate_order_token', 'v2_save_generation_pricing',
    'v2_save_plan', 'v2_save_storefront', 'v2_save_tier', 'v2_scan_pick_item', 'v2_search_visibility_mirror',
    'v2_search_visibility_queries', 'v2_seats', 'v2_set_best_seller', 'v2_set_client_buyer_kind', 'v2_set_client_tier',
    'v2_set_default_location', 'v2_set_desk_routing', 'v2_set_fulfil_note', 'v2_set_integration_secret', 'v2_set_login',
    'v2_set_main_storefront', 'v2_set_product_storefronts', 'v2_set_sales_rights', 'v2_set_seats', 'v2_set_staff_active',
    'v2_set_store_access', 'v2_set_storefront_active', 'v2_set_storefront_button', 'v2_set_storefront_hero',
    'v2_set_storefront_layout', 'v2_set_storefront_products', 'v2_set_wholesaler_brands', 'v2_set_wholesaler_plan',
    'v2_set_wholesaler_price', 'v2_shop_key', 'v2_start_order_pick', 'v2_store_access', 'v2_store_link_cancel',
    'v2_store_link_make', 'v2_store_links_list', 'v2_store_owners', 'v2_store_preview_session', 'v2_store_readiness',
    'v2_storefront_picks', 'v2_team_sales_rights', 'v2_transfer_stock', 'v2_unban_client', 'v2_undo_pick_item',
    'v2_wa_audience', 'v2_wa_log_share', 'v2_wa_my_settings', 'v2_wa_preset_delete', 'v2_wa_preset_save', 'v2_wa_presets_list',
    'v2_wa_save_settings'];
begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'wholesale_v2'::regnamespace and p.prokind in ('f', 'p') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
  foreach n in array signed_out loop
    if not exists (select 1 from pg_proc p where p.pronamespace = 'wholesale_v2'::regnamespace and p.proname = n) then raise exception '192: no function %', n; end if;
  end loop;
  for f in select p.oid::regprocedure as sig, p.proname = any (signed_out) as o, p.proname = any (signed_in) as i
             from pg_proc p where p.pronamespace = 'wholesale_v2'::regnamespace and (p.proname = any (signed_out) or p.proname = any (signed_in)) loop
    if f.o then execute format('grant execute on function %s to anon', f.sig); end if;
    if f.i then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $mig$;

-- A new function opens to nobody: whoever writes it says who may call it.
alter default privileges for role postgres in schema wholesale_v2 revoke execute on functions from authenticated;
alter default privileges for role postgres in schema wholesale_v2 grant execute on functions to service_role;
create or replace function wholesale_v2._close_new_functions() returns event_trigger
 language plpgsql set search_path to 'pg_catalog', 'pg_temp' as $f$
declare c record;
begin
  for c in select objid from pg_event_trigger_ddl_commands() where schema_name = 'wholesale_v2' and object_type in ('function', 'procedure') loop
    execute format('revoke execute on function %s from public', c.objid::regprocedure);      -- explicit grants stay
  end loop;
end $f$;
revoke execute on function wholesale_v2._close_new_functions() from public;
drop event trigger if exists wholesale_close_new_functions;
create event trigger wholesale_close_new_functions on ddl_command_end when tag in ('CREATE FUNCTION', 'CREATE PROCEDURE')
  execute function wholesale_v2._close_new_functions();
