-- =============================================================================
-- 143 — THE SALESPERSON WORKS INSIDE THE OWNER'S LIMITS
--       Chat 3 of 10 (Desk #778, batch 215), 12 Dec 2026
-- =============================================================================
--
-- HADI, Recording 163 (10:33–11:15), walking through the live apps:
--   "A separate page for the owner, the salesperson and the customer. The
--    customer cannot change prices; the salesperson can change quantities (and
--    price, within what the owner allows); the owner sees everything. The
--    salesperson can place an order for a customer."
--
-- WORDS. In this codebase `owner` is OGGI (the platform). The brief's "owner"
-- is the WHOLESALER — the person who owns the store. This migration never
-- touches OGGI's role; every "owner" below in plain English means the
-- wholesaler, and in SQL it is `v2_my_wid() = <the store>`.
--
-- WHAT WAS WRONG BEFORE THIS (census F3, F4, and one found while preparing)
--
--   F3  v2_set_client_override let ANY active salesperson of a store set ANY
--       price for any of its clients — $0 included — with no switch the owner
--       could turn off and no floor. v2_remove_client_override the same.
--
--   F4  A salesperson could not place an order for a customer at all:
--       v2_submit_order accepts a `buyer` account and nothing else, and the
--       salesperson's screens never called it.
--
--   S1  v2_submit_order, called with NO account id (the signed-out path a
--       public catalogue link uses), believed whatever p_client_id it was
--       handed. The anon key ships in the JavaScript, so any visitor could
--       name a client uuid and (a) be priced at that client's negotiated
--       prices and (b) have the order filed under that client's name. A
--       public-link order has no client — the app only ever sends
--       session.clientId, which exists only alongside an account id — so the
--       fix below changes nothing for any real caller.
--
-- WHAT THIS ADDS
--
--   1. Two columns per SALESPERSON, set by the owner in Team:
--        allow_price_changes  boolean, default FALSE
--        max_discount_pct     0–100,   default 0
--      Per salesperson rather than per store (Chat 1's census F3): a trusted
--      rep can be given room while a new one gets none.
--
--   2. Price writes check them, in the database. A salesperson:
--        * cannot set or remove a negotiated price unless allowed;
--        * cannot go below  list price × (1 − max%).
--      The owner (wholesaler session) and OGGI are unchanged. Prices that
--      already exist are kept: the rule is on the next change, not a sweep.
--
--   3. v2_sales_create_client — the salesperson's "Add a shop", with a login,
--      the discount capped the same way. (Their old button inserted straight
--      into v2_clients, which RLS has refused for anon since 085, so it has
--      never worked for a real salesperson.)
--   4. v2_sales_set_client_discount — change a shop's discount within the cap.
--
--   5. ORDERING FOR A CUSTOMER
--        v2_sales_act_as(rep, client)     → the client's buyer session, so the
--                                           salesperson walks the SAME store,
--                                           at the SAME prices the customer
--                                           would see. A client that never got
--                                           a login gets an ordering account
--                                           made for it (random password,
--                                           nobody knows it; the owner can
--                                           reset it later to hand it over).
--        v2_sales_submit_order(rep, client, …)
--                                         → re-checks the salesperson, then
--                                           runs the ordinary v2_submit_order
--                                           as that client. Quantities are the
--                                           salesperson's; every price is the
--                                           server's. The order remembers who
--                                           placed it (v2_orders.placed_by_*).
--
--   6. S1 closed: with no account and no store session, p_client_id is
--      ignored. Done as a surgical patch of the LIVE function text (read with
--      pg_get_functiondef and checked to contain the anchor exactly once), so
--      this migration cannot quietly roll back anything another migration
--      changed in that 9 KB function.
--
--   7. Owner-side reads/writes for the Team screen: v2_team_sales_rights,
--      v2_set_sales_rights.
--
-- KNOWN LIMIT, written down rather than hidden: while a salesperson is
-- ordering for a client, their browser holds that client's buyer account id,
-- which the buyer-side reads accept as a claim (085's model). A salesperson
-- who copied it could keep reading that client's catalogue after being
-- disabled. Orders do not depend on it alone — v2_sales_submit_order re-checks
-- the salesperson every time — and an owner who disables a rep can reset the
-- client's password, which is the existing remedy for a leaked buyer login.
-- =============================================================================

-- ---------------------------------------------------------------- columns --
alter table wholesale_v2.v2_portal_accounts
  add column if not exists allow_price_changes boolean not null default false,
  add column if not exists max_discount_pct numeric(5,2) not null default 0;

do $$ begin
  alter table wholesale_v2.v2_portal_accounts
    add constraint v2_portal_accounts_max_discount_range
    check (max_discount_pct >= 0 and max_discount_pct <= 100);
exception when duplicate_object then null; end $$;

comment on column wholesale_v2.v2_portal_accounts.allow_price_changes is
  '143. Salesperson only: may this rep set or remove a client''s negotiated price, or give a discount? Set by the store owner in Team. Default false.';
comment on column wholesale_v2.v2_portal_accounts.max_discount_pct is
  '143. Salesperson only: the deepest discount below list price this rep may give, in percent. Enforced by v2_set_client_override, v2_sales_create_client and v2_sales_set_client_discount.';

alter table wholesale_v2.v2_orders
  add column if not exists placed_by_account_id uuid
    references wholesale_v2.v2_portal_accounts(id) on delete set null,
  add column if not exists placed_by_label text;

comment on column wholesale_v2.v2_orders.placed_by_account_id is
  '143. Set when a salesperson placed this order for the client (v2_sales_submit_order). Null = the client ordered themselves.';

-- ------------------------------------------------------- the rep's limits --
-- One place that answers "what may this salesperson do with money". Every
-- function below reads it, so the rule cannot drift between them.
create or replace function wholesale_v2.v2_sales_rights(p_account_id uuid)
returns table (ok boolean, wid text, wholesaler_name text, actor_label text,
               allow_price_changes boolean, max_discount_pct numeric)
language sql
stable
security definer
set search_path to 'wholesale_v2', 'extensions'
as $$
  select true, a.wid, w.name, a.actor_label, a.allow_price_changes, a.max_discount_pct
  from v2_portal_accounts a
  join v2_wholesalers w on w.wid = a.wid
  where a.id = p_account_id
    and a.wid = wholesale_v2.v2_sales_wid(p_account_id);
$$;

-- -------------------------------------------- negotiated prices, gated ----
create or replace function wholesale_v2.v2_set_client_override(
  p_account_id uuid, p_client_id uuid, p_variant_id uuid, p_price numeric, p_note text, p_created_by text)
returns table(ok boolean, error text, id uuid)
language plpgsql
security definer
set search_path to 'wholesale_v2', 'public'
as $function$
declare
  v_client_wid text; v_variant_wid text; v_id uuid; v_base numeric;
  v_staff boolean; v_rep record; v_floor numeric; v_by text := p_created_by;
begin
  select c.wid into v_client_wid from wholesale_v2.v2_clients c where c.id = p_client_id;
  if v_client_wid is null then
    return query select false, 'That client no longer exists.', null::uuid; return;
  end if;

  if wholesale_v2.v2_override_actor_can_act(p_account_id, v_client_wid) is not true then
    return query select false, 'You are not allowed to price for that client.', null::uuid; return;
  end if;

  select p.wid, v.price into v_variant_wid, v_base
  from wholesale_v2.v2_product_variants v join wholesale_v2.v2_products p on p.id = v.product_id
  where v.id = p_variant_id;
  if v_variant_wid is null then
    return query select false, 'That product variant no longer exists.', null::uuid; return;
  end if;

  if v_variant_wid is distinct from v_client_wid then
    return query select false, 'That product and that client belong to different wholesalers.', null::uuid; return;
  end if;

  if p_price is null or p_price < 0 then
    return query select false, 'Enter a price of zero or more.', null::uuid; return;
  end if;

  -- 143: the owner's session and OGGI are not limited. Anyone else got past
  -- v2_override_actor_can_act as a SALESPERSON, and is.
  v_staff := coalesce(wholesale_v2.v2_is_owner(), false)
          or coalesce(wholesale_v2.v2_my_wid() = v_client_wid, false);
  if not v_staff then
    select * into v_rep from wholesale_v2.v2_sales_rights(p_account_id) r where r.wid = v_client_wid;
    if not coalesce(v_rep.allow_price_changes, false) then
      return query select false, 'Your store owner has not allowed you to change prices.', null::uuid; return;
    end if;
    v_floor := round(coalesce(v_base, 0) * (1 - coalesce(v_rep.max_discount_pct, 0) / 100.0), 2);
    if round(p_price, 2) < v_floor then
      return query select false,
        format('The lowest price you can give is $%s (%s%% off $%s).',
               to_char(v_floor, 'FM999999990.00'), trim(to_char(v_rep.max_discount_pct, 'FM990.##')),
               to_char(v_base, 'FM999999990.00')),
        null::uuid;
      return;
    end if;
    -- The label on the price is the server's, not whatever the browser said.
    v_by := v_rep.actor_label;
  end if;

  insert into wholesale_v2.v2_client_price_overrides
    (client_id, variant_id, override_price, note, created_by)
  values (p_client_id, p_variant_id, round(p_price, 2), nullif(trim(coalesce(p_note,'')), ''), v_by)
  on conflict (client_id, variant_id) do update
    set override_price = excluded.override_price,
        note           = excluded.note,
        created_by     = excluded.created_by
  returning wholesale_v2.v2_client_price_overrides.id into v_id;

  return query select true, null::text, v_id;
end;
$function$;

create or replace function wholesale_v2.v2_remove_client_override(p_account_id uuid, p_id uuid)
returns table(ok boolean, error text)
language plpgsql
security definer
set search_path to 'wholesale_v2', 'public'
as $function$
declare v_wid text; v_staff boolean;
begin
  select c.wid into v_wid
  from wholesale_v2.v2_client_price_overrides o
  join wholesale_v2.v2_clients c on c.id = o.client_id
  where o.id = p_id;

  if v_wid is null then
    return query select true, null::text; return;
  end if;

  if wholesale_v2.v2_override_actor_can_act(p_account_id, v_wid) is not true then
    return query select false, 'You are not allowed to change that price.'; return;
  end if;

  -- 143: removing a negotiated price is a price change too.
  v_staff := coalesce(wholesale_v2.v2_is_owner(), false)
          or coalesce(wholesale_v2.v2_my_wid() = v_wid, false);
  if not v_staff and not coalesce((
      select r.allow_price_changes from wholesale_v2.v2_sales_rights(p_account_id) r where r.wid = v_wid), false) then
    return query select false, 'Your store owner has not allowed you to change prices.'; return;
  end if;

  delete from wholesale_v2.v2_client_price_overrides where id = p_id;
  return query select true, null::text;
end;
$function$;

-- ---------------------------------------------- the discount cap, shared --
-- null = allowed. Otherwise the sentence to show.
create or replace function wholesale_v2.v2_sales_discount_refusal(p_account_id uuid, p_pct numeric)
returns text
language plpgsql
stable
security definer
set search_path to 'wholesale_v2', 'extensions'
as $$
declare r record;
begin
  select * into r from wholesale_v2.v2_sales_rights(p_account_id);
  if r.wid is null then return 'This login is no longer active.'; end if;
  if coalesce(p_pct, 0) < 0 or coalesce(p_pct, 0) > 100 then return 'A discount is between 0% and 100%.'; end if;
  if coalesce(p_pct, 0) = 0 then return null; end if;
  if not coalesce(r.allow_price_changes, false) then
    return 'Your store owner has not allowed you to give discounts.';
  end if;
  if p_pct > r.max_discount_pct then
    return format('The most you can give is %s%%.', trim(to_char(r.max_discount_pct, 'FM990.##')));
  end if;
  return null;
end;
$$;

-- --------------------------------------------- the rep adds a shop -------
-- Same checks as v2_create_client (060), same shape of result, but the store
-- is the salesperson's own and the username / password are made for them:
-- a rep standing in a shop types four things, not six.
create or replace function wholesale_v2.v2_sales_create_client(
  p_account_id uuid, p_shop_name text, p_owner_name text, p_phone text,
  p_sells text[], p_discount_pct numeric default 0, p_buyer_kind text default null)
returns table(ok boolean, msg text, client_id uuid, account_id uuid, username text, temp_password text)
language plpgsql
security definer
set search_path to 'wholesale_v2', 'public', 'extensions'
as $function$
declare
  v_rights record; v_refusal text; v_client_id uuid; v_account_id uuid;
  v_user text; v_base text; v_pass text; v_n int := 1; v_kind text;
begin
  select * into v_rights from wholesale_v2.v2_sales_rights(p_account_id);
  if v_rights.wid is null then
    return query select false, 'This login is no longer active.', null::uuid, null::uuid, null::text, null::text; return;
  end if;
  if coalesce(btrim(p_shop_name), '') = '' then
    return query select false, 'Shop name is required.', null::uuid, null::uuid, null::text, null::text; return; end if;
  if coalesce(btrim(p_owner_name), '') = '' then
    return query select false, 'Owner name is required.', null::uuid, null::uuid, null::text, null::text; return; end if;
  if length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 6 then
    return query select false, 'A phone number is required.', null::uuid, null::uuid, null::text, null::text; return; end if;
  if p_sells is null or array_length(p_sells, 1) is null then
    return query select false, 'Say what they sell.', null::uuid, null::uuid, null::text, null::text; return; end if;

  v_refusal := wholesale_v2.v2_sales_discount_refusal(p_account_id, p_discount_pct);
  if v_refusal is not null then
    return query select false, v_refusal, null::uuid, null::uuid, null::text, null::text; return;
  end if;

  v_kind := nullif(lower(btrim(coalesce(p_buyer_kind, ''))), '');
  if v_kind is not null and v_kind not in ('trader', 'customer') then v_kind := null; end if;

  if exists (select 1 from v2_clients c
              where c.wid = v_rights.wid and c.phone is not null
                and regexp_replace(c.phone, '\D', '', 'g') = regexp_replace(p_phone, '\D', '', 'g')
                and c.status <> 'archived') then
    return query select false, 'This store already has a shop with that phone number.', null::uuid, null::uuid, null::text, null::text; return; end if;
  if exists (select 1 from v2_clients c2 where c2.wid = v_rights.wid and c2.shop_name = btrim(p_shop_name)) then
    return query select false, 'This store already has a shop with that name.', null::uuid, null::uuid, null::text, null::text; return; end if;

  -- Username = the phone's digits; a suffix only if that is somehow taken.
  v_base := regexp_replace(p_phone, '\D', '', 'g');
  v_user := v_base;
  while exists (select 1 from v2_portal_accounts a
                 where a.wid = v_rights.wid and lower(a.username) = v_user and a.role = 'buyer') loop
    v_n := v_n + 1; v_user := v_base || '-' || v_n;
  end loop;
  v_pass := replace(replace(replace(encode(extensions.gen_random_bytes(9), 'base64'), '/', '2'), '+', '9'), '=', '');

  insert into v2_clients (wid, shop_name, owner_name, phone, sells, discount_pct, access_tier, status, buyer_kind, note)
  values (v_rights.wid, btrim(p_shop_name), btrim(p_owner_name), btrim(p_phone), p_sells,
          coalesce(p_discount_pct, 0), 1, 'active', v_kind,
          'Added by ' || coalesce(v_rights.actor_label, 'a salesperson'))
  returning id into v_client_id;

  insert into v2_portal_accounts (wid, role, username, password_hash, client_id, actor_label, must_change_password)
  values (v_rights.wid, 'buyer', v_user, extensions.crypt(v_pass, extensions.gen_salt('bf')), v_client_id, btrim(p_owner_name), true)
  returning id into v_account_id;

  insert into v2_audit_log (actor_label, action, target_type, target_id, details)
  values (coalesce(v_rights.actor_label, 'salesperson'), 'client_created_by_sales', 'client', v_client_id::text,
          jsonb_build_object('shop_name', btrim(p_shop_name), 'username', v_user,
                             'sales_account', p_account_id, 'discount_pct', coalesce(p_discount_pct, 0)));

  return query select true, 'Shop added.', v_client_id, v_account_id, v_user, v_pass;
end;
$function$;

create or replace function wholesale_v2.v2_sales_set_client_discount(
  p_account_id uuid, p_client_id uuid, p_discount_pct numeric)
returns table(ok boolean, msg text)
language plpgsql
security definer
set search_path to 'wholesale_v2', 'extensions'
as $$
declare v_wid text := wholesale_v2.v2_sales_wid(p_account_id); v_refusal text;
begin
  if v_wid is null then return query select false, 'This login is no longer active.'; return; end if;
  if not exists (select 1 from v2_clients c where c.id = p_client_id and c.wid = v_wid) then
    return query select false, 'That shop is not on your list.'; return;
  end if;
  v_refusal := wholesale_v2.v2_sales_discount_refusal(p_account_id, p_discount_pct);
  if v_refusal is not null then return query select false, v_refusal; return; end if;
  update v2_clients set discount_pct = round(coalesce(p_discount_pct, 0), 2), updated_at = now()
  where id = p_client_id;
  insert into v2_audit_log (actor_label, action, target_type, target_id, details)
  values ((select actor_label from v2_portal_accounts where id = p_account_id), 'client_discount_by_sales',
          'client', p_client_id::text, jsonb_build_object('discount_pct', coalesce(p_discount_pct, 0)));
  return query select true, 'Saved.';
end;
$$;

-- -------------------------------------------- ordering for a customer -----
-- The client's own buyer account, if they have one; otherwise an ordering
-- account is made for them. Internal: not granted to anyone.
create or replace function wholesale_v2.v2_client_buyer_account(p_client_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'wholesale_v2', 'extensions'
as $$
declare v_c record; v_id uuid; v_user text; v_n int := 1;
begin
  select id into v_id from v2_portal_accounts
  where client_id = p_client_id and role = 'buyer' and active
  order by created_at limit 1;
  if v_id is not null then return v_id; end if;

  select * into v_c from v2_clients where id = p_client_id;
  if v_c.id is null then return null; end if;
  v_user := 'shop-' || substr(replace(p_client_id::text, '-', ''), 1, 8);
  while exists (select 1 from v2_portal_accounts a
                 where a.wid = v_c.wid and lower(a.username) = v_user and a.role = 'buyer') loop
    v_n := v_n + 1; v_user := 'shop-' || substr(replace(p_client_id::text, '-', ''), 1, 8) || '-' || v_n;
  end loop;
  insert into v2_portal_accounts (wid, role, username, password_hash, client_id, actor_label, must_change_password)
  values (v_c.wid, 'buyer', v_user,
          extensions.crypt(encode(extensions.gen_random_bytes(18), 'base64'), extensions.gen_salt('bf')),
          p_client_id, coalesce(nullif(btrim(v_c.owner_name), ''), v_c.shop_name), true)
  returning id into v_id;
  insert into v2_audit_log (actor_label, action, target_type, target_id, details)
  values (v_c.wid, 'ordering_account_made', 'client', p_client_id::text,
          jsonb_build_object('username', v_user, 'why', 'a salesperson ordered for a shop with no login'));
  return v_id;
end;
$$;

create or replace function wholesale_v2.v2_sales_act_as(p_account_id uuid, p_client_id uuid)
returns table(ok boolean, msg text, account_id uuid, wid text, wholesaler_name text, actor_label text,
              client_id uuid, shop_name text, discount_pct numeric)
language plpgsql
security definer
set search_path to 'wholesale_v2', 'extensions'
as $$
declare v_wid text := wholesale_v2.v2_sales_wid(p_account_id); v_c record; v_acc uuid;
begin
  if v_wid is null then
    return query select false, 'This login is no longer active.', null::uuid, null::text, null::text, null::text, null::uuid, null::text, null::numeric; return;
  end if;
  select * into v_c from v2_clients c where c.id = p_client_id and c.wid = v_wid;
  if v_c.id is null then
    return query select false, 'That shop is not on your list.', null::uuid, null::text, null::text, null::text, null::uuid, null::text, null::numeric; return;
  end if;
  if v_c.status::text <> 'active' then
    return query select false,
      case v_c.status::text when 'banned' then 'This shop is banned by the store owner.'
                            when 'pending' then 'This shop is still waiting for the owner''s approval.'
                            else 'This shop is not active.' end,
      null::uuid, null::text, null::text, null::text, null::uuid, null::text, null::numeric; return;
  end if;
  v_acc := wholesale_v2.v2_client_buyer_account(p_client_id);
  return query
    select true, null::text, a.id, a.wid, w.name, a.actor_label, v_c.id, v_c.shop_name, v_c.discount_pct
    from v2_portal_accounts a join v2_wholesalers w on w.wid = a.wid
    where a.id = v_acc;
end;
$$;

-- ------------------------------------- 6. S1: the signed-out client claim --
do $$
declare
  v_sig    regprocedure := 'wholesale_v2.v2_submit_order(text,text,uuid,jsonb,uuid,uuid,uuid,text)'::regprocedure;
  v_def    text := pg_get_functiondef(v_sig);
  v_anchor text := E'    p_buyer_label := v_account.actor_label;\n  end if;\n';
  v_patch  text := E'    p_buyer_label := v_account.actor_label;\n'
                || E'  -- 143 (S1): no account and no store session = no client. A signed-out\n'
                || E'  -- caller naming a client uuid would otherwise be priced as, and file the\n'
                || E'  -- order under, a client that is not them.\n'
                || E'  elsif not (coalesce(wholesale_v2.v2_is_owner(), false)\n'
                || E'             or coalesce(wholesale_v2.v2_my_wid() = p_wid, false)) then\n'
                || E'    p_client_id := null;\n'
                || E'  end if;\n';
  n int;
begin
  if position('143 (S1)' in v_def) > 0 then
    raise notice '143: v2_submit_order already patched'; return;
  end if;
  n := (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor);
  if n <> 1 then
    raise exception '143: expected the account block exactly once in v2_submit_order, found %', n;
  end if;
  execute replace(v_def, v_anchor, v_patch);
end $$;

create or replace function wholesale_v2.v2_sales_submit_order(
  p_account_id uuid, p_client_id uuid, p_location_id uuid, p_lines jsonb,
  p_catalog_id uuid default null, p_notes text default null)
returns wholesale_v2.v2_orders
language plpgsql
security definer
set search_path to 'wholesale_v2', 'extensions'
as $$
declare
  v_rights record; v_c record; v_acc uuid; v_order wholesale_v2.v2_orders;
begin
  select * into v_rights from wholesale_v2.v2_sales_rights(p_account_id);
  if v_rights.wid is null then
    raise exception 'your salesperson login is no longer active -- please sign in again';
  end if;
  select * into v_c from v2_clients c where c.id = p_client_id and c.wid = v_rights.wid;
  if v_c.id is null then raise exception 'that shop is not on your list'; end if;
  if v_c.status::text <> 'active' then raise exception 'this shop is not active (%)', v_c.status; end if;

  v_acc := wholesale_v2.v2_client_buyer_account(p_client_id);
  if v_acc is null then raise exception 'this shop has no ordering account'; end if;

  -- The ordinary order path, AS THE CLIENT. It re-derives wid, client and
  -- label from that account, checks the catalog claim against what the
  -- client may see, enforces MOQ / selling models / minimums, and prices
  -- every line itself. Nothing the salesperson's browser says about money
  -- is read.
  v_order := wholesale_v2.v2_submit_order(
    null, null, p_location_id, p_lines, null, v_acc, p_catalog_id, p_notes);

  update v2_orders
     set placed_by_account_id = p_account_id,
         placed_by_label      = v_rights.actor_label,
         updated_at           = now()
   where id = v_order.id
  returning * into v_order;

  insert into v2_audit_log (actor_label, action, target_type, target_id, details)
  values (coalesce(v_rights.actor_label, 'salesperson'), 'order_placed_by_sales', 'order', v_order.id::text,
          jsonb_build_object('client_id', p_client_id, 'sales_account', p_account_id, 'subtotal', v_order.subtotal));
  return v_order;
end;
$$;

-- ------------------------------------- the shop's price list, for the rep --
-- The rep's old "Manage pricing" picker read v2_products / v2_product_variants
-- straight from the browser. anon holds no grant on either (085), so for a
-- real salesperson the picker was always empty. One read, server-checked:
-- every live variant of the rep's store with its photo, list price, and what
-- THIS shop pays today if a negotiated price exists. Never cost.
create or replace function wholesale_v2.v2_sales_price_list(p_account_id uuid, p_client_id uuid)
returns table(variant_id uuid, product_id uuid, product_name text, sku text, color text, size text,
              list_price numeric, image_url text, images jsonb,
              override_id uuid, override_price numeric, override_note text, override_by text)
language plpgsql
stable
security definer
set search_path to 'wholesale_v2', 'extensions'
as $$
declare v_wid text := wholesale_v2.v2_sales_wid(p_account_id);
begin
  if v_wid is null then return; end if;
  if not exists (select 1 from v2_clients c where c.id = p_client_id and c.wid = v_wid) then return; end if;
  return query
  select v.id, p.id, p.name, v.sku, v.extra_attrs->>'color', v.extra_attrs->>'size',
         v.price, v.image_url, v.images,
         o.id, o.override_price, o.note, o.created_by
  from v2_products p
  join v2_product_variants v on v.product_id = p.id
  left join v2_client_price_overrides o on o.variant_id = v.id and o.client_id = p_client_id
  where p.wid = v_wid and not coalesce(p.archived, false) and not coalesce(v.archived, false)
  order by (o.id is null), p.name, v.extra_attrs->>'color', v.size_rank nulls last, v.sku;
end;
$$;

-- --------------------------------------------- 7. the owner's Team screen --
create or replace function wholesale_v2.v2_team_sales_rights()
returns table(id uuid, username text, actor_label text, active boolean,
              allow_price_changes boolean, max_discount_pct numeric)
language sql
stable
security definer
set search_path to 'wholesale_v2'
as $$
  select a.id, a.username, a.actor_label, a.active, a.allow_price_changes, a.max_discount_pct
  from v2_portal_accounts a
  where a.role = 'sales' and a.wid = wholesale_v2.v2_my_wid()
  order by a.actor_label;
$$;

create or replace function wholesale_v2.v2_set_sales_rights(
  p_account_id uuid, p_allow boolean, p_max_discount_pct numeric)
returns table(ok boolean, msg text)
language plpgsql
security definer
set search_path to 'wholesale_v2'
as $$
declare v_wid text;
begin
  select a.wid into v_wid from v2_portal_accounts a where a.id = p_account_id and a.role = 'sales';
  if v_wid is null then return query select false, 'That salesperson no longer exists.'; return; end if;
  if not (coalesce(wholesale_v2.v2_is_owner(), false) or coalesce(wholesale_v2.v2_my_wid() = v_wid, false)) then
    return query select false, 'Only the store owner can change this.'; return;
  end if;
  if p_max_discount_pct is null or p_max_discount_pct < 0 or p_max_discount_pct > 100 then
    return query select false, 'The limit is between 0% and 100%.'; return;
  end if;
  update v2_portal_accounts
     set allow_price_changes = coalesce(p_allow, false),
         max_discount_pct    = round(p_max_discount_pct, 2),
         updated_at          = now()
   where id = p_account_id;
  insert into v2_audit_log (actor_label, action, target_type, target_id, details)
  values (v_wid, 'sales_rights_changed', 'portal_account', p_account_id::text,
          jsonb_build_object('allow_price_changes', coalesce(p_allow, false), 'max_discount_pct', p_max_discount_pct));
  return query select true, 'Saved.';
end;
$$;

-- ------------------------------------------------------------------ grants --
revoke all on function wholesale_v2.v2_sales_rights(uuid)                                  from public;
revoke all on function wholesale_v2.v2_sales_discount_refusal(uuid, numeric)               from public, anon, authenticated;
revoke all on function wholesale_v2.v2_client_buyer_account(uuid)                          from public, anon, authenticated;
revoke all on function wholesale_v2.v2_sales_create_client(uuid, text, text, text, text[], numeric, text) from public;
revoke all on function wholesale_v2.v2_sales_set_client_discount(uuid, uuid, numeric)      from public;
revoke all on function wholesale_v2.v2_sales_act_as(uuid, uuid)                            from public;
revoke all on function wholesale_v2.v2_sales_submit_order(uuid, uuid, uuid, jsonb, uuid, text) from public;
revoke all on function wholesale_v2.v2_sales_price_list(uuid, uuid)                       from public;
revoke all on function wholesale_v2.v2_team_sales_rights()                                 from public, anon;
revoke all on function wholesale_v2.v2_set_sales_rights(uuid, boolean, numeric)            from public, anon;

-- The salesperson's browser runs as anon, like a buyer's; the account id is
-- re-checked inside each function (140's rule).
grant execute on function wholesale_v2.v2_sales_rights(uuid)                                  to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_create_client(uuid, text, text, text, text[], numeric, text) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_set_client_discount(uuid, uuid, numeric)      to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_act_as(uuid, uuid)                            to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_submit_order(uuid, uuid, uuid, jsonb, uuid, text) to anon, authenticated;
grant execute on function wholesale_v2.v2_sales_price_list(uuid, uuid)                       to anon, authenticated;
-- The owner's Team screen is a real Supabase Auth session.
grant execute on function wholesale_v2.v2_team_sales_rights()                                 to authenticated;
grant execute on function wholesale_v2.v2_set_sales_rights(uuid, boolean, numeric)            to authenticated;

-- ------------------------------------------------------------- self-test ----
do $$
declare n int;
begin
  select count(*) into n from wholesale_v2.v2_sales_rights(null);
  assert n = 0, '143 ASSERT 1: a null account has rights';
  assert position('143 (S1)' in pg_get_functiondef(
    'wholesale_v2.v2_submit_order(text,text,uuid,jsonb,uuid,uuid,uuid,text)'::regprocedure)) > 0,
    '143 ASSERT 2: v2_submit_order was not patched';
  assert not has_function_privilege('anon', 'wholesale_v2.v2_client_buyer_account(uuid)', 'execute'),
    '143 ASSERT 3: anon can make ordering accounts directly';
  assert not has_function_privilege('anon', 'wholesale_v2.v2_set_sales_rights(uuid, boolean, numeric)', 'execute'),
    '143 ASSERT 4: anon can change a salesperson''s limits';
  select count(*) into n from wholesale_v2.v2_portal_accounts where role = 'sales' and allow_price_changes;
  raise notice 'migration 143 self-test passed (% salesperson(s) currently allowed to change prices)', n;
end $$;
