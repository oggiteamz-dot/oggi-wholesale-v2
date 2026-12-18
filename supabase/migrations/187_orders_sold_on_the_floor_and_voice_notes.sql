-- 187 — ORDERS SOLD ON THE SHOP FLOOR, AND VOICE NOTES   (Desk #963, 18 Dec 2026)
-- A salesperson sets price, discount, quantity and what is in a pack ON THIS ORDER; the owner can place an order for a
-- customer too; a buyer or salesperson can speak a note on an item or on the whole order; one function gives the whole
-- order sheet (screen and PDF) to everybody who may see it.

alter table wholesale_v2.v2_orders add column if not exists notes_voice text;
alter table wholesale_v2.v2_orders add column if not exists discount_pct numeric not null default 0;
alter table wholesale_v2.v2_order_items add column if not exists buyer_voice text;
alter table wholesale_v2.v2_order_items add column if not exists list_price numeric;
comment on column wholesale_v2.v2_order_items.list_price is '187: what the shop would have paid, when a salesperson or the owner changed the price on this order. NULL = not changed.';
comment on column wholesale_v2.v2_orders.discount_pct is '187: the discount given on this order. Already inside every unit_price; kept so the sheet can say it.';

-- Hadi, 18 Dec: the salesperson adjusts price and discount "as they want". The owner can still limit each one on Team.
alter table wholesale_v2.v2_portal_accounts alter column allow_price_changes set default true;
alter table wholesale_v2.v2_portal_accounts alter column max_discount_pct set default 100;
update wholesale_v2.v2_portal_accounts set allow_price_changes = true, max_discount_pct = 100 where role = 'sales' and not allow_price_changes and max_discount_pct = 0;

-- ------------------------------------------------------------------------ voice notes
create table if not exists wholesale_v2.v2_voice_notes (
  path text primary key, wid text not null references wholesale_v2.v2_wholesalers(wid) on delete cascade, created_at timestamptz not null default now());
alter table wholesale_v2.v2_voice_notes enable row level security;
revoke all on wholesale_v2.v2_voice_notes from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('v2-order-voice', 'v2-order-voice', true, 6291456, array['audio/webm','audio/mp4','audio/ogg','audio/mpeg','audio/aac','audio/wav','audio/x-m4a'])
on conflict (id) do nothing;

-- A place to put ONE recording. The name cannot be guessed, says nothing about who spoke, and is open for 20 minutes.
create or replace function wholesale_v2.v2_voice_ticket(p_account_id uuid default null, p_ext text default 'webm')
returns text language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
declare v_wid text; v_path text; v_ext text := case when p_ext in ('webm','mp4','ogg','m4a','aac','wav','mp3') then p_ext else 'webm' end;
begin
  if p_account_id is not null then
    select a.wid into v_wid from v2_portal_accounts a where a.id = p_account_id and v2_account_can_act(a.id);
  else v_wid := v2_my_wid(); end if;
  if v_wid is null then return null; end if;
  if not v2_rate_limit_check('voice|' || coalesce(p_account_id::text, v_wid), 120, 3600) then return null; end if;
  v_path := v_wid || '/' || encode(gen_random_bytes(16), 'hex') || '.' || v_ext;
  insert into v2_voice_notes (path, wid) values (v_path, v_wid);
  return v_path;
end $function$;

create or replace function wholesale_v2.v2_voice_open(p_path text) returns boolean
language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp'
as $function$ select exists (select 1 from wholesale_v2.v2_voice_notes v where v.path = p_path and v.created_at > now() - interval '20 minutes') $function$;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and policyname = 'v2_order_voice_insert') then
    create policy v2_order_voice_insert on storage.objects for insert to anon, authenticated
      with check (bucket_id = 'v2-order-voice' and wholesale_v2.v2_voice_open(name));
  end if;
end $$;

-- ------------------------------------------------------------------ the order path, patched
create function pg_temp.swap(s text, a text, b text) returns text language plpgsql as $f$
begin if position(a in s) = 0 then raise exception 'not found: %', left(a, 90); end if;
  return overlay(s placing b from position(a in s) for length(a)); end $f$;
do $do$
declare s text;
begin
  -- The voice notes ride inside p_lines, like the written ones do since 086, so the signature stays as it is.
  s := pg_get_functiondef('wholesale_v2.v2_submit_order'::regproc);
  s := pg_temp.swap(s, E'    nullif(btrim(l->>''note''), '''') as buyer_note,\n', E'    nullif(btrim(l->>''note''), '''') as buyer_note,\n    (select vn.path from v2_voice_notes vn where vn.path = l->>''voice'' and vn.wid = p_wid) as buyer_voice,      -- 187\n');
  s := pg_temp.swap(s, 'insert into v2_orders (wid, buyer_label, client_id, location_id, status, subtotal, catalog_id, notes)', 'insert into v2_orders (wid, buyer_label, client_id, location_id, status, subtotal, catalog_id, notes, notes_voice)');
  s := pg_temp.swap(s, 'p_catalog_id, nullif(btrim(p_notes), ''''))', E'p_catalog_id, nullif(btrim(p_notes), ''''),\n          (select vn.path from jsonb_array_elements(p_lines) l join v2_voice_notes vn on vn.path = l->>''order_voice'' and vn.wid = p_wid limit 1))      -- 187');
  s := pg_temp.swap(s, 'pack_id, pack_line_id, pack_qty, buyer_note)', 'pack_id, pack_line_id, pack_qty, buyer_note, buyer_voice)');
  s := pg_temp.swap(s, 'v_line.pack_qty, v_line.buyer_note);', 'v_line.pack_qty, v_line.buyer_note, v_line.buyer_voice);');
  execute s;

  -- A salesperson or the owner may open a pack and sell part of it. Only _submit_for_client sets this, for its own call.
  s := pg_get_functiondef('wholesale_v2.v2_enforce_selling_model'::regproc);
  s := pg_temp.swap(s, E'begin\n', E'begin\n  if current_setting(''wholesale.floor_sale'', true) = ''on'' then return; end if;      -- 187\n');
  execute s;

  -- What the buyer sees of their own order
  s := pg_get_functiondef('wholesale_v2.v2_get_buyer_orders'::regproc);
  s := pg_temp.swap(s, 'o.id, o.status, o.subtotal, o.notes, o.created_at, o.location_id,', 'o.id, o.status, o.subtotal, o.notes, o.notes_voice, o.discount_pct, o.placed_by_label, o.created_at, o.location_id,');
  s := pg_temp.swap(s, E'''buyerNote'', oi.buyer_note,\n', E'''buyerNote'', oi.buyer_note,\n          ''buyerVoice'', oi.buyer_voice,\n          ''listPrice'', oi.list_price,\n');
  execute s;
end $do$;

-- --------------------------------------------- one order for a customer, placed by somebody at the store
-- Per line:  sale_price  the price per piece agreed on the floor.   On any line:  order_discount  the % off everything.
create or replace function wholesale_v2._submit_for_client(p_wid text, p_client_id uuid, p_location_id uuid, p_lines jsonb, p_catalog_id uuid, p_notes text,
  p_by text, p_by_account uuid, p_may_price boolean, p_max_pct numeric)
returns wholesale_v2.v2_orders language plpgsql security definer set search_path to 'wholesale_v2', 'extensions'
as $function$
declare v_c record; v_acc uuid; v_order wholesale_v2.v2_orders; v_disc numeric; r record; v_new numeric; v_floor numeric; v_changed boolean := false;
begin
  select * into v_c from v2_clients c where c.id = p_client_id and c.wid = p_wid;
  if v_c.id is null then raise exception 'that shop is not on your list'; end if;
  if v_c.status::text <> 'active' then raise exception 'this shop is not active (%)', v_c.status; end if;
  v_acc := v2_client_buyer_account(p_client_id);
  if v_acc is null then raise exception 'this shop has no ordering account'; end if;

  select coalesce(max(nullif(l->>'order_discount', '')::numeric), 0) into v_disc from jsonb_array_elements(p_lines) l;
  if v_disc < 0 or v_disc > 100 then raise exception 'a discount is between 0 and 100%%'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where nullif(l->>'sale_price', '')::numeric < 0) then raise exception 'a price cannot be below zero'; end if;

  perform set_config('wholesale.floor_sale', 'on', true);
  v_order := v2_submit_order(null, null, p_location_id, p_lines, null, v_acc, p_catalog_id, p_notes);
  perform set_config('wholesale.floor_sale', '', true);

  for r in
    select oi.id, oi.qty, oi.unit_price, pv.price as base, pr.name,
           (select nullif(l->>'sale_price', '')::numeric from jsonb_array_elements(p_lines) l
             where (l->>'variant_id')::uuid = oi.variant_id and (l->>'pack_line_id')::uuid is not distinct from oi.pack_line_id
               and nullif(l->>'sale_price', '') is not null limit 1) as sale
      from v2_order_items oi join v2_product_variants pv on pv.id = oi.variant_id join v2_products pr on pr.id = pv.product_id
     where oi.order_id = v_order.id
  loop
    v_new := round(coalesce(r.sale, r.unit_price) * (1 - v_disc / 100.0), 2);
    if v_new is distinct from round(r.unit_price, 2) then
      if not p_may_price then raise exception 'Your store owner has not allowed you to change prices.'; end if;
      v_floor := round(coalesce(r.base, 0) * (1 - coalesce(p_max_pct, 0) / 100.0), 2);
      if v_new < least(v_floor, round(r.unit_price, 2)) then
        raise exception 'The lowest price you can give on "%" is % (% %% off).', r.name, to_char(v_floor, 'FM999999990.00'), trim(to_char(p_max_pct, 'FM990.##'));
      end if;
      update v2_order_items set list_price = r.unit_price, unit_price = v_new, line_total = round(v_new * r.qty, 2) where id = r.id;
      v_changed := true;
    end if;
  end loop;

  update v2_orders o set placed_by_account_id = p_by_account, placed_by_label = p_by, discount_pct = v_disc, updated_at = now(),
         subtotal = (select coalesce(sum(oi.line_total), 0) from v2_order_items oi where oi.order_id = o.id)
   where o.id = v_order.id returning * into v_order;
  insert into v2_audit_log (actor_label, action, target_type, target_id, details)
  values (coalesce(p_by, 'store'), 'order_placed_by_sales', 'order', v_order.id::text,
          jsonb_build_object('client_id', p_client_id, 'sales_account', p_by_account, 'subtotal', v_order.subtotal, 'discount_pct', v_disc, 'prices_changed', v_changed));
  return v_order;
end $function$;
revoke all on function wholesale_v2._submit_for_client(text,uuid,uuid,jsonb,uuid,text,text,uuid,boolean,numeric) from public, anon, authenticated;

create or replace function wholesale_v2.v2_sales_submit_order(p_account_id uuid, p_client_id uuid, p_location_id uuid, p_lines jsonb, p_catalog_id uuid default null, p_notes text default null)
returns wholesale_v2.v2_orders language plpgsql security definer set search_path to 'wholesale_v2', 'extensions'
as $function$
declare v_rights record;
begin
  select * into v_rights from v2_sales_rights(p_account_id);
  if v_rights.wid is null then raise exception 'your salesperson login is no longer active -- please sign in again'; end if;
  return _submit_for_client(v_rights.wid, p_client_id, p_location_id, p_lines, p_catalog_id, p_notes, v_rights.actor_label, p_account_id,
    v_rights.allow_price_changes, v_rights.max_discount_pct);
end $function$;

create or replace function wholesale_v2.v2_owner_submit_order(p_client_id uuid, p_location_id uuid, p_lines jsonb, p_catalog_id uuid default null, p_notes text default null)
returns wholesale_v2.v2_orders language plpgsql security definer set search_path to 'wholesale_v2', 'extensions'
as $function$
declare v_wid text := v2_my_wid(); v_by text;
begin
  if auth.uid() is null or v_wid is null then raise exception 'please sign in again'; end if;
  select p.actor_label into v_by from v2_user_profiles p where p.id = auth.uid();
  return _submit_for_client(v_wid, p_client_id, p_location_id, p_lines, p_catalog_id, p_notes, v_by, null, true, 100);
end $function$;
revoke all on function wholesale_v2.v2_owner_submit_order(uuid,uuid,jsonb,uuid,text) from public, anon;
grant execute on function wholesale_v2.v2_owner_submit_order(uuid,uuid,jsonb,uuid,text) to authenticated;

-- ------------------------------------------------------------------ the whole order, on one sheet
create or replace function wholesale_v2.v2_order_sheet(p_order_id uuid default null, p_account_id uuid default null, p_staff_id uuid default null, p_token text default null)
returns jsonb language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp'
as $function$
declare o wholesale_v2.v2_orders%rowtype; a wholesale_v2.v2_portal_accounts%rowtype; v_ok boolean := false; v_money boolean := true; w record; c wholesale_v2.v2_clients%rowtype; v_items jsonb;
begin
  if p_token is not null then select * into o from v2_orders x where x.order_token = p_token; v_ok := o.id is not null;
  else select * into o from v2_orders x where x.id = p_order_id; end if;
  if o.id is null then return null; end if;
  if not v_ok then v_ok := coalesce(v2_is_owner(), false) or coalesce(v2_my_wid() = o.wid, false); end if;
  if not v_ok and p_account_id is not null then
    select * into a from v2_portal_accounts x where x.id = p_account_id and x.active and x.wid = o.wid;
    v_ok := a.id is not null and (a.role = 'sales' or (a.client_id is not null and a.client_id = o.client_id)
      or (a.client_id is null and a.username <> '__store_preview' and o.client_id is null and o.buyer_label = a.actor_label));
  end if;
  if not v_ok and p_staff_id is not null then
    if v2_staff_wid(p_staff_id, 'finance') = o.wid then v_ok := true;
    elsif v2_staff_wid(p_staff_id, 'warehouse') = o.wid then v_ok := true; v_money := false; end if;
  end if;
  if not coalesce(v_ok, false) then return null; end if;

  select x.name, coalesce(x.currency, '$') as currency, x.contact_phone into w from v2_wholesalers x where x.wid = o.wid;
  select * into c from v2_clients x where x.id = o.client_id;
  select coalesce(jsonb_agg(jsonb_build_object('id', oi.id, 'variantId', oi.variant_id, 'productId', pv.product_id, 'productName', coalesce(p.name, 'Product'), 'sku', pv.sku,
      'color', pv.extra_attrs->>'color', 'colorHex', pv.extra_attrs->>'colorHex', 'size', pv.extra_attrs->>'size', 'imageUrl', coalesce(pv.image_url, pv.images->>0),
      'qty', oi.qty, 'packId', oi.pack_id, 'packLineId', oi.pack_line_id, 'packQty', oi.pack_qty, 'packName', pd.name, 'buyerNote', oi.buyer_note, 'buyerVoice', oi.buyer_voice)
      || case when v_money then jsonb_build_object('unitPrice', oi.unit_price, 'lineTotal', oi.line_total, 'listPrice', oi.list_price) else '{}'::jsonb end order by oi.id), '[]'::jsonb)
    into v_items
    from v2_order_items oi join v2_product_variants pv on pv.id = oi.variant_id left join v2_products p on p.id = pv.product_id left join v2_pack_definitions pd on pd.id = oi.pack_id
   where oi.order_id = o.id;
  return jsonb_build_object('id', o.id, 'status', o.status, 'createdAt', o.created_at, 'notes', o.notes, 'notesVoice', o.notes_voice, 'placedBy', o.placed_by_label,
      'store', w.name, 'currency', w.currency, 'shop', coalesce(c.shop_name, o.buyer_label), 'items', v_items)
    || case when v_money then jsonb_build_object('subtotal', o.subtotal, 'discountPct', o.discount_pct) else '{}'::jsonb end
    || case when p_token is null and v_money then jsonb_build_object('token', o.order_token, 'shopPhone', c.phone, 'shopOwner', c.owner_name, 'storePhone', w.contact_phone) else '{}'::jsonb end;
end $function$;

do $$
declare f text;
begin
  foreach f in array array['v2_voice_ticket(uuid,text)','v2_voice_open(text)','v2_order_sheet(uuid,uuid,uuid,text)','v2_sales_submit_order(uuid,uuid,uuid,jsonb,uuid,text)'] loop
    execute format('revoke all on function wholesale_v2.%s from public', f);
    execute format('grant execute on function wholesale_v2.%s to anon, authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
