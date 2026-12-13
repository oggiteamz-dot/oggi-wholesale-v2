-- =============================================================================
-- 153 — Customer tiers (Default → Diamond) and seats on the plan
-- Recording 164, 13 Dec 2026, Desk #826
-- =============================================================================
-- Hadi (22:35–25:20): "When we create the customer we can give him a permanent discount on everything … or we put
-- him in a tier: Bronze, Silver, Gold, Platinum and last Diamond … we set the % … the wholesaler does it by hand for
-- each customer; if he forgets, he is Default." No automatic upgrade at $5,000 for now ("let's not, now").
--
-- Hadi (25:42–26:28): "The first plan has only the owner and the salesperson. A second, third, fourth salesperson:
-- $20 each. Another owner: $30 more, because an owner is a higher level. Accountant, warehouse manager, stock
-- manager … that's another monthly add-on, per person."
--
-- WHAT THIS MIGRATION DOES
--   1. v2_customer_tiers      — per store, tiers 1..5 (Bronze, Silver, Gold, Platinum, Diamond), each with a %.
--                               Every store starts at 0% on every tier: nothing anybody pays today changes.
--   2. v2_clients.price_tier  — null = Default (no tier discount).
--   3. v2_client_customer_pct — the customer's own share: the BIGGER of his personal discount and his tier's %.
--                               They never stack (decision in the plan).
--   4. v2_store_discount_pct  — the live definition with ONE line changed: the customer's share comes from (3).
--      v2_buyer_login, v2_demo_buyer_session, v2_sales_act_as — the discount they hand to the session comes from (3),
--      so the prices the buyer SEES equal the prices the server CHARGES.
--   5. Seats: v2_seat_prices (rows, editable: extra salesperson $20, extra owner $30, staff $15 — the $15 is a
--      placeholder), v2_wholesaler_seats (how many extra seats each store has), and the readers/writers.
--      A record, like the plans (migration 150): money is still collected by hand.
-- Tables carry NO grants to anon/authenticated; everything goes through SECURITY DEFINER functions.
-- =============================================================================

------------------------------------------------------------------ 1. tiers
create table if not exists wholesale_v2.v2_customer_tiers (
  wid          text     not null,
  tier         smallint not null check (tier between 1 and 5),
  name_en      text     not null check (length(btrim(name_en)) between 1 and 30),
  name_ar      text     not null check (length(btrim(name_ar)) between 1 and 30),
  discount_pct numeric(5,2) not null default 0 check (discount_pct >= 0 and discount_pct <= 90),
  updated_at   timestamptz not null default now(),
  primary key (wid, tier)
);
alter table wholesale_v2.v2_customer_tiers enable row level security;
revoke all on table wholesale_v2.v2_customer_tiers from anon, authenticated;

create or replace function wholesale_v2.v2_tier_default_name(p_tier smallint, p_lang text default 'en')
returns text language sql immutable as $fn$
  select case p_lang when 'ar' then (array['برونزي','فضي','ذهبي','بلاتيني','ماسي'])[p_tier]
                     else (array['Bronze','Silver','Gold','Platinum','Diamond'])[p_tier] end;
$fn$;

------------------------------------------------------------------ 2. the client's tier
alter table wholesale_v2.v2_clients add column if not exists price_tier smallint;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'v2_clients_price_tier_range') then
    alter table wholesale_v2.v2_clients add constraint v2_clients_price_tier_range check (price_tier is null or price_tier between 1 and 5);
  end if;
end $$;
comment on column wholesale_v2.v2_clients.price_tier is
  'Recording 164: 1 Bronze, 2 Silver, 3 Gold, 4 Platinum, 5 Diamond; null = Default (no tier discount).';

------------------------------------------------------------------ 3. the customer's share
create or replace function wholesale_v2.v2_client_customer_pct(p_client_id uuid)
returns numeric
language sql stable security definer
set search_path = wholesale_v2, public
as $fn$
  select greatest(coalesce(c.discount_pct, 0), coalesce(t.discount_pct, 0))
  from wholesale_v2.v2_clients c
  left join wholesale_v2.v2_customer_tiers t on t.wid = c.wid and t.tier = c.price_tier
  where c.id = p_client_id;
$fn$;
revoke all on function wholesale_v2.v2_client_customer_pct(uuid) from public, anon, authenticated;

------------------------------------------------------------------ 4. the readers that price
create or replace function wholesale_v2.v2_store_discount_pct(p_wid text, p_client_id uuid)
 returns numeric
 language plpgsql
 stable security definer
 set search_path to 'wholesale_v2', 'public'
as $function$
declare
  v_store_pct numeric;
  v_mode      text;
  v_cust_pct  numeric;
begin
  if p_wid is not null then
    select discount_pct, discount_mode into v_store_pct, v_mode
    from wholesale_v2.v2_wholesalers where wid = p_wid;
  end if;

  if p_client_id is not null then
    -- 153: the bigger of the personal discount and the tier's (never both)
    v_cust_pct := wholesale_v2.v2_client_customer_pct(p_client_id);
  end if;

  v_store_pct := coalesce(v_store_pct, 0);
  v_cust_pct  := coalesce(v_cust_pct, 0);
  v_mode      := coalesce(v_mode, 'combine');

  if v_mode = 'catalog_only' then
    return v_store_pct;
  elsif v_mode = 'customer_only' then
    return case when v_cust_pct = 0 then v_store_pct else v_cust_pct end;
  else
    return v_store_pct + v_cust_pct;
  end if;
end;
$function$;

-- The three session-makers hand the buyer's own share to the screens. Each live definition is rewritten with that
-- ONE expression swapped, and the migration refuses if the expression is not there exactly once.
do $$
declare
  r record; v_def text; v_new text; v_from text; v_to text;
begin
  for r in select * from (values
    ('v2_buyer_login',        'c.shop_name, c.discount_pct, a.actor_label', 'c.shop_name, wholesale_v2.v2_client_customer_pct(c.id), a.actor_label'),
    ('v2_demo_buyer_session', 'c.shop_name, c.discount_pct, a.actor_label', 'c.shop_name, wholesale_v2.v2_client_customer_pct(c.id), a.actor_label'),
    ('v2_sales_act_as',       'v_c.shop_name, v_c.discount_pct',            'v_c.shop_name, wholesale_v2.v2_client_customer_pct(v_c.id)')
  ) as x(fn, f, t) loop
    select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'wholesale_v2' and p.proname = r.fn;
    if v_def is null then raise exception '153: % is missing', r.fn; end if;
    if position(r.t in v_def) > 0 then continue; end if;   -- already applied
    if (length(v_def) - length(replace(v_def, r.f, ''))) / length(r.f) <> 1 then
      raise exception '153: % does not contain "%" exactly once', r.fn, r.f;
    end if;
    execute replace(v_def, r.f, r.t);
  end loop;
end $$;

------------------------------------------------------------------ tier readers / writers (the store's own wholesaler)
create or replace function wholesale_v2.v2_my_tiers()
returns table (tier smallint, name_en text, name_ar text, discount_pct numeric, customers bigint)
language plpgsql stable security definer
set search_path = wholesale_v2, public
as $fn$
declare v_wid text := wholesale_v2.v2_my_wid();
begin
  if v_wid is null then return; end if;
  return query
  select g.tier::smallint,
         coalesce(t.name_en, wholesale_v2.v2_tier_default_name(g.tier::smallint, 'en')),
         coalesce(t.name_ar, wholesale_v2.v2_tier_default_name(g.tier::smallint, 'ar')),
         coalesce(t.discount_pct, 0),
         (select count(*) from wholesale_v2.v2_clients c where c.wid = v_wid and c.price_tier = g.tier and coalesce(c.active, true))
  from generate_series(1, 5) g(tier)
  left join wholesale_v2.v2_customer_tiers t on t.wid = v_wid and t.tier = g.tier
  order by g.tier;
end;
$fn$;
revoke all on function wholesale_v2.v2_my_tiers() from public, anon;
grant execute on function wholesale_v2.v2_my_tiers() to authenticated;

create or replace function wholesale_v2.v2_save_tier(p_tier smallint, p_pct numeric)
returns table (ok boolean, msg text)
language plpgsql volatile security definer
set search_path = wholesale_v2, public
as $fn$
declare v_wid text := wholesale_v2.v2_my_wid();
begin
  if v_wid is null then return query select false, 'Sign in as the store.'; return; end if;
  if p_tier is null or p_tier not between 1 and 5 then return query select false, 'Pick a tier.'; return; end if;
  if p_pct is null or p_pct < 0 or p_pct > 90 then return query select false, 'A tier discount is between 0% and 90%.'; return; end if;
  insert into wholesale_v2.v2_customer_tiers (wid, tier, name_en, name_ar, discount_pct)
  values (v_wid, p_tier, wholesale_v2.v2_tier_default_name(p_tier, 'en'), wholesale_v2.v2_tier_default_name(p_tier, 'ar'), round(p_pct, 2))
  on conflict (wid, tier) do update set discount_pct = excluded.discount_pct, updated_at = now();
  return query select true, 'Saved.';
end;
$fn$;
revoke all on function wholesale_v2.v2_save_tier(smallint, numeric) from public, anon;
grant execute on function wholesale_v2.v2_save_tier(smallint, numeric) to authenticated;

create or replace function wholesale_v2.v2_set_client_tier(p_client_id uuid, p_tier smallint)
returns table (ok boolean, msg text)
language plpgsql volatile security definer
set search_path = wholesale_v2, public
as $fn$
declare v_wid text := wholesale_v2.v2_my_wid();
begin
  if v_wid is null or not exists (select 1 from wholesale_v2.v2_clients c where c.id = p_client_id and c.wid = v_wid) then
    return query select false, 'That customer is not yours.'; return;
  end if;
  if p_tier is not null and p_tier not between 1 and 5 then return query select false, 'Pick a tier.'; return; end if;
  update wholesale_v2.v2_clients set price_tier = p_tier where id = p_client_id;
  return query select true, 'Saved.';
end;
$fn$;
revoke all on function wholesale_v2.v2_set_client_tier(uuid, smallint) from public, anon;
grant execute on function wholesale_v2.v2_set_client_tier(uuid, smallint) to authenticated;

create or replace function wholesale_v2.v2_my_client_tiers()
returns table (client_id uuid, price_tier smallint)
language plpgsql stable security definer
set search_path = wholesale_v2, public
as $fn$
declare v_wid text := wholesale_v2.v2_my_wid();
begin
  if v_wid is null then return; end if;
  return query select c.id, c.price_tier from wholesale_v2.v2_clients c where c.wid = v_wid;
end;
$fn$;
revoke all on function wholesale_v2.v2_my_client_tiers() from public, anon;
grant execute on function wholesale_v2.v2_my_client_tiers() to authenticated;

------------------------------------------------------------------ 5. seats
create table if not exists wholesale_v2.v2_seat_prices (
  code          text primary key check (code in ('extra_sales', 'extra_owner', 'staff')),
  name_en       text not null,
  name_ar       text not null,
  monthly_price numeric(10,2) not null check (monthly_price >= 0 and monthly_price <= 10000),
  sort_order    integer not null default 0,
  updated_at    timestamptz not null default now()
);
alter table wholesale_v2.v2_seat_prices enable row level security;
revoke all on table wholesale_v2.v2_seat_prices from anon, authenticated;
insert into wholesale_v2.v2_seat_prices (code, name_en, name_ar, monthly_price, sort_order) values
  ('extra_sales', 'Extra salesperson', 'مندوب مبيعات إضافي', 20, 1),
  ('extra_owner', 'Extra owner / manager', 'مالك / مدير إضافي', 30, 2),
  ('staff', 'Staff seat (accountant, warehouse or stock manager)', 'مقعد موظف (محاسب، مدير مستودع أو مخزون)', 15, 3)
on conflict (code) do nothing;

create table if not exists wholesale_v2.v2_wholesaler_seats (
  wid        text not null,
  code       text not null references wholesale_v2.v2_seat_prices(code),
  qty        integer not null default 0 check (qty between 0 and 500),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (wid, code)
);
alter table wholesale_v2.v2_wholesaler_seats enable row level security;
revoke all on table wholesale_v2.v2_wholesaler_seats from anon, authenticated;

-- Every store's seats and their monthly total: the store sees its own, OGGI's owner any store.
create or replace function wholesale_v2.v2_seats(p_wid text default null)
returns table (code text, name_en text, name_ar text, monthly_price numeric, qty integer, line_total numeric)
language plpgsql stable security definer
set search_path = wholesale_v2, public
as $fn$
declare v_wid text;
begin
  if coalesce(wholesale_v2.v2_is_owner(), false) and p_wid is not null then v_wid := p_wid;
  else v_wid := wholesale_v2.v2_my_wid(); end if;
  if v_wid is null then return; end if;
  return query
  select s.code, s.name_en, s.name_ar, s.monthly_price, coalesce(w.qty, 0), round(s.monthly_price * coalesce(w.qty, 0), 2)
  from wholesale_v2.v2_seat_prices s
  left join wholesale_v2.v2_wholesaler_seats w on w.code = s.code and w.wid = v_wid
  order by s.sort_order;
end;
$fn$;
revoke all on function wholesale_v2.v2_seats(text) from public, anon;
grant execute on function wholesale_v2.v2_seats(text) to authenticated;

create or replace function wholesale_v2.v2_set_seats(p_wid text, p_code text, p_qty integer)
returns table (ok boolean, msg text)
language plpgsql volatile security definer
set search_path = wholesale_v2, public
as $fn$
begin
  if not coalesce(wholesale_v2.v2_is_owner(), false) then return query select false, 'Only OGGI sets seats.'; return; end if;
  if not exists (select 1 from wholesale_v2.v2_wholesalers w where w.wid = p_wid) then return query select false, 'No such store.'; return; end if;
  if not exists (select 1 from wholesale_v2.v2_seat_prices s where s.code = p_code) then return query select false, 'No such seat.'; return; end if;
  if p_qty is null or p_qty < 0 or p_qty > 500 then return query select false, 'Between 0 and 500 seats.'; return; end if;
  insert into wholesale_v2.v2_wholesaler_seats (wid, code, qty, updated_by) values (p_wid, p_code, p_qty, auth.uid())
  on conflict (wid, code) do update set qty = excluded.qty, updated_at = now(), updated_by = auth.uid();
  return query select true, 'Saved.';
end;
$fn$;
revoke all on function wholesale_v2.v2_set_seats(text, text, integer) from public, anon;
grant execute on function wholesale_v2.v2_set_seats(text, text, integer) to authenticated;

create or replace function wholesale_v2.v2_save_seat_price(p_code text, p_price numeric)
returns table (ok boolean, msg text)
language plpgsql volatile security definer
set search_path = wholesale_v2, public
as $fn$
begin
  if not coalesce(wholesale_v2.v2_is_owner(), false) then return query select false, 'Only OGGI sets seat prices.'; return; end if;
  if p_price is null or p_price < 0 or p_price > 10000 then return query select false, 'Enter a price.'; return; end if;
  update wholesale_v2.v2_seat_prices set monthly_price = round(p_price, 2), updated_at = now() where code = p_code;
  if not found then return query select false, 'No such seat.'; return; end if;
  return query select true, 'Saved.';
end;
$fn$;
revoke all on function wholesale_v2.v2_save_seat_price(text, numeric) from public, anon;
grant execute on function wholesale_v2.v2_save_seat_price(text, numeric) to authenticated;
