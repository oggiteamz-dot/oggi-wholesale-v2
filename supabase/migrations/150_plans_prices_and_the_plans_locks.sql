-- =============================================================================
-- 150 — Plans, per-item generation prices, and the plan's locks on the server
-- Chat 10 of the Dec 10 walkthrough brief, Desk job #778, 12 Dec 2026
-- =============================================================================
-- Hadi, voice note 163 (28:29–32:40): three subscriptions — Desk only, website
-- only, Desk + website. The Desk is paid per item, and the price depends on how
-- many images the item gets. Numbers said out loud, not final: $20 a month,
-- $4 per item up to 6 images, $6 for 6–10, about $1 per extra image; Desk +
-- website $100 a month.
--
-- The brief's open point, decided: "Kept in a settings table, not in code ... the
-- settings table lets him change them without a build." So every price below is
-- a ROW, and the owner console edits rows.
--
-- WHAT THIS MIGRATION DOES
--   1. v2_plans               — the three plans, what each unlocks ('desk',
--                               'website'), their list prices, EN + AR names.
--   2. v2_generation_pricing  — one row: up to 6 images $4, up to 10 $6, +$1
--                               per image above 10.
--   3. v2_wholesalers.plan_code — every EXISTING store is put on Desk + website,
--                               so nothing anybody uses today switches off
--                               (zero feature loss). New stores default to Desk
--                               + website too: a cheaper plan is a choice Hadi
--                               makes when he sells one, never a surprise lockout.
--                               A negotiated price_amount still wins over the
--                               plan's list price (CR-0002's rule: a per-store
--                               price is never overwritten by a global one).
--   4. v2_has_module(wid, m)  — the ONE question every lock asks.
--   5. THE LOCKS LIVE ON THE SERVER. docs/PRICING-AND-MODULES.md: "Hiding a nav
--      entry is not an entitlement ... a module gated in the browser is not
--      sold, it is suggested." So:
--        website → v2__storefront_by_slug (every public storefront read goes
--                  through it) and v2_buyer_catalogs (every buyer and
--                  salesperson catalogue read goes through it).
--        desk    → v2_photo_request (photos → Estalon generation).
--      Each is the live definition with lines INSERTED, nothing removed.
--   6. v2_generation_charges  — the price QUOTED for each item when it is sent.
--      Hadi still collects money by hand, so this is a record, not a charge.
--   7. Readers and the owner's writers: v2_plans_list, v2_generation_pricing_get,
--      v2_generation_quote, v2_my_plan, v2_my_generation_charges,
--      v2_owner_plans_overview, v2_set_wholesaler_plan, v2_save_plan,
--      v2_save_generation_pricing. Plan changes go into the append-only money
--      trail (v2_subscription_events, new action 'plan_change').
--
-- Tables carry NO grants to anon/authenticated (149a's lesson: the project's
-- default privileges hand them out). Everything is read and written through
-- SECURITY DEFINER functions that check who is asking.
-- =============================================================================

------------------------------------------------------------------ 1. plans
create table if not exists wholesale_v2.v2_plans (
  code          text primary key check (code ~ '^[a-z][a-z_]{1,29}$'),
  name_en       text not null check (length(btrim(name_en)) between 1 and 60),
  name_ar       text not null check (length(btrim(name_ar)) between 1 and 60),
  blurb_en      text not null default '' check (length(blurb_en) <= 300),
  blurb_ar      text not null default '' check (length(blurb_ar) <= 300),
  monthly_price numeric(10,2) not null check (monthly_price >= 0 and monthly_price <= 100000),
  currency      text not null default '$' check (length(currency) between 1 and 5),
  unlocks       text[] not null check (cardinality(unlocks) between 1 and 2
                                       and unlocks <@ array['desk', 'website']::text[]),
  sort_order    integer not null default 0,
  active        boolean not null default true,
  updated_at    timestamptz not null default now(),
  updated_by    uuid
);
alter table wholesale_v2.v2_plans enable row level security;
revoke all on table wholesale_v2.v2_plans from anon, authenticated;

insert into wholesale_v2.v2_plans (code, name_en, name_ar, blurb_en, blurb_ar, monthly_price, unlocks, sort_order) values
  ('desk_only',    'Desk only',       'المكتب فقط',
   'AI product photos made on the Desk, approved by you, sent on WhatsApp. Paid per item.',
   'صور منتجات بالذكاء الاصطناعي على المكتب، توافق عليها، وترسلها على واتساب. الدفع عن كل منتج.',
   20,  array['desk'], 1),
  ('website_only', 'Website only',    'الموقع فقط',
   'Your own store website: catalogues, storefronts, buyers order from their phone.',
   'موقع متجرك الخاص: الكتالوجات وواجهات المتجر، والزبائن يطلبون من هاتفهم.',
   50,  array['website'], 2),
  ('desk_website', 'Desk + website',  'المكتب + الموقع',
   'Everything: AI photos go straight onto your own store website once you approve them.',
   'كل شيء: صور الذكاء الاصطناعي تذهب مباشرة إلى موقع متجرك بعد موافقتك.',
   100, array['desk', 'website'], 3)
on conflict (code) do nothing;

------------------------------------------------- 2. per-item generation price
create table if not exists wholesale_v2.v2_generation_pricing (
  id                boolean primary key default true check (id),   -- exactly one row
  small_max_images  integer not null default 6  check (small_max_images between 1 and 50),
  small_price       numeric(10,2) not null default 4 check (small_price >= 0),
  large_max_images  integer not null default 10 check (large_max_images between 1 and 100),
  large_price       numeric(10,2) not null default 6 check (large_price >= 0),
  extra_per_image   numeric(10,2) not null default 1 check (extra_per_image >= 0),
  currency          text not null default '$' check (length(currency) between 1 and 5),
  updated_at        timestamptz not null default now(),
  updated_by        uuid,
  check (large_max_images > small_max_images)
);
alter table wholesale_v2.v2_generation_pricing enable row level security;
revoke all on table wholesale_v2.v2_generation_pricing from anon, authenticated;
insert into wholesale_v2.v2_generation_pricing (id) values (true) on conflict (id) do nothing;

------------------------------------------------------- 3. a plan on every store
alter table wholesale_v2.v2_wholesalers add column if not exists plan_code text;
update wholesale_v2.v2_wholesalers set plan_code = 'desk_website' where plan_code is null;
alter table wholesale_v2.v2_wholesalers alter column plan_code set default 'desk_website';
alter table wholesale_v2.v2_wholesalers alter column plan_code set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'v2_wholesalers_plan_code_fkey') then
    alter table wholesale_v2.v2_wholesalers
      add constraint v2_wholesalers_plan_code_fkey foreign key (plan_code)
      references wholesale_v2.v2_plans (code) on update cascade;
  end if;
end $$;

-- The money trail learns one more word. Additive: every old action stays legal.
alter table wholesale_v2.v2_subscription_events drop constraint if exists v2_subscription_events_action_check;
alter table wholesale_v2.v2_subscription_events add constraint v2_subscription_events_action_check
  check (action = any (array['extend', 'cancel', 'reactivate', 'price_change', 'terminate', 'plan_change']));

----------------------------------------------------------- 4. the one question
create or replace function wholesale_v2.v2_has_module(p_wid text, p_module text)
returns boolean
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select coalesce((
    select p_module = any (p.unlocks)
      from wholesale_v2.v2_wholesalers w
      join wholesale_v2.v2_plans p on p.code = w.plan_code
     where w.wid = p_wid), false);
$fn$;
revoke all on function wholesale_v2.v2_has_module(text, text) from public, anon, authenticated;

------------------------------------------------- 6. what each item was quoted
create table if not exists wholesale_v2.v2_generation_charges (
  id         bigint generated always as identity primary key,
  wid        text not null references wholesale_v2.v2_wholesalers (wid) on delete cascade,
  desk_job   bigint,
  auto_job   bigint,
  item_n     integer not null,
  code       text not null default '',
  images     integer not null check (images >= 1),
  price      numeric(10,2) not null check (price >= 0),
  currency   text not null default '$',
  created_at timestamptz not null default now()
);
create index if not exists v2_generation_charges_wid_month on wholesale_v2.v2_generation_charges (wid, created_at desc);
alter table wholesale_v2.v2_generation_charges enable row level security;
revoke all on table wholesale_v2.v2_generation_charges from anon, authenticated;

-- The price for one item with p_images images. Pure arithmetic on the one row.
create or replace function wholesale_v2.v2_generation_quote(p_images integer)
returns numeric
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select case
           when greatest(coalesce(p_images, 1), 1) <= g.small_max_images then g.small_price
           when greatest(coalesce(p_images, 1), 1) <= g.large_max_images then g.large_price
           else g.large_price + (greatest(coalesce(p_images, 1), 1) - g.large_max_images) * g.extra_per_image
         end
    from wholesale_v2.v2_generation_pricing g
   limit 1;
$fn$;
revoke all on function wholesale_v2.v2_generation_quote(integer) from public;
grant execute on function wholesale_v2.v2_generation_quote(integer) to authenticated;

create or replace function wholesale_v2._record_generation_quote(p_wid text, p_desk_job bigint, p_auto_job bigint,
                                                                  p_n integer, p_code text, p_images integer)
returns void
language sql
security definer
set search_path = wholesale_v2, public
as $fn$
  insert into wholesale_v2.v2_generation_charges (wid, desk_job, auto_job, item_n, code, images, price, currency)
  select p_wid, p_desk_job, p_auto_job, p_n, coalesce(p_code, ''), greatest(coalesce(p_images, 1), 1),
         wholesale_v2.v2_generation_quote(p_images), g.currency
    from wholesale_v2.v2_generation_pricing g limit 1;
$fn$;
revoke all on function wholesale_v2._record_generation_quote(text, bigint, bigint, integer, text, integer) from public, anon, authenticated;

------------------------------------------------------------------ 5. the locks
-- website → the storefront chokepoint. Live definition (146) + one line.
create or replace function wholesale_v2.v2__storefront_by_slug(p_slug text)
returns uuid
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select s.id
    from wholesale_v2.v2_storefronts s
    join wholesale_v2.v2_wholesalers w on w.wid = s.wid and coalesce(w.active, true)
   where s.active
     and wholesale_v2.v2_has_module(s.wid, 'website')   -- 150 (Chat 10): the plan includes the website
     and (s.slug = lower(btrim(coalesce(p_slug, '')))
          or (s.is_main and lower(s.wid) = lower(btrim(coalesce(p_slug, '')))))
   order by (s.slug = lower(btrim(coalesce(p_slug, '')))) desc
   limit 1;
$fn$;
revoke all on function wholesale_v2.v2__storefront_by_slug(text) from public, anon, authenticated;

-- website → the buyer / salesperson catalogue chokepoint. Live definition (120) + two lines.
create or replace function wholesale_v2.v2_buyer_catalogs(p_account_id uuid)
 returns table(id uuid, name text, description text, is_default boolean, access_tier smallint)
 language plpgsql
 stable security definer
 set search_path to 'wholesale_v2', 'public'
as $function$
declare
  v_acct wholesale_v2.v2_portal_accounts%rowtype;
begin
  select * into v_acct from wholesale_v2.v2_portal_accounts
  where v2_portal_accounts.id = p_account_id
    and role in ('buyer', 'sales') and active;

  if v_acct.id is null then
    return;
  end if;
  -- 150 (Chat 10): a store whose plan has no website shows its buyers nothing.
  if not wholesale_v2.v2_has_module(v_acct.wid, 'website') then return; end if;

  -- MOD-07: the client's tier was read here and compared below. Both are gone.
  -- What remains is the only boundary that ever mattered: c.wid = v_acct.wid.
  return query
  select c.id, c.name, c.description, c.is_default, c.access_tier
  from wholesale_v2.v2_catalogs c
  where c.wid = v_acct.wid
    and c.active
  order by c.is_default desc, c.name;
end;
$function$;

-- desk → product photos by Estalon. Live definition (148) + inserted lines.
create or replace function wholesale_v2.v2_photo_request(p_items jsonb, p_note text default ''::text)
returns jsonb language plpgsql security definer
set search_path = wholesale_v2, public, extensions, pg_temp as $$
declare w text := wholesale_v2.v2_my_wid(); wh record; jid bigint; aid bigint; it jsonb; n int := 0; paths jsonb; words jsonb; dy text;
  p text; task jsonb; plan jsonb; lk wholesale_v2.v2_desk_links; who text; lbl text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  -- 150 (Chat 10): product photos by Estalon are part of the Desk. A store whose plan has no Desk is told so.
  if not wholesale_v2.v2_has_module(w, 'desk') then raise exception 'plan_no_desk'; end if;
  select wid, coalesce(nullif(brand, ''), name) as brand into wh from v2_wholesalers where wid = w;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'no_items'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'too_many_items'; end if;
  if (select count(*) from aistudio.auto_jobs where wid = w and source = 'wholesale' and created_at > now() - interval '1 day') >= 20 then
    raise exception 'too_many_requests_today';
  end if;
  lk := wholesale_v2._desk_link(w);
  who := coalesce((select name from desk.users where id = lk.desk_user), wh.brand || ' (wholesale app)');
  lbl := coalesce((select name from desk.brands where id = lk.brand), (select name from desk.companies where id = lk.company), 'Wholesale apps');
  dy := to_char(now() at time zone 'Asia/Beirut', 'FMDD Mon');
  insert into desk.jobs (title, owner_label, type, status, request_text, summary, summary_at, waiting_for, where_text, worked_by, worked_chat, worked_since, worked_at,
                         company, brand, requested_by)
  values ('Product photos · ' || wh.brand || ' (wholesale app) · ' || dy, lbl, 'upload', 'in_progress', left(coalesce(p_note, ''), 4000),
          wh.brand || ' asked for product images from the wholesale app (' || jsonb_array_length(p_items) || ' item' ||
            case when jsonb_array_length(p_items) = 1 then '' else 's' end || '). Estalon is making them automatically.',
          now(), 'Estalon (automatic): making the images', 'Wholesale app › ' || wh.brand, 'Estalon auto', 'aistudio-lab', now(), now(),
          lk.company, lk.brand, lk.desk_user)
  returning id into jid;
  insert into desk.history (job_id, by_name, kind, status, note)
  values (jid, who, 'created', 'in_progress', 'Sent a product-images request from the wholesale app.');
  insert into aistudio.auto_jobs (desk_job, client, source, wid, status) values (jid, 'wh:' || w, 'wholesale', w, 'starting') returning id into aid;
  for it in select * from jsonb_array_elements(p_items) loop
    n := n + 1;
    paths := '[]'::jsonb;
    for p in select * from jsonb_array_elements_text(coalesce(it->'photos', '[]'::jsonb)) loop
      if p not like w || '/_requests/%' or p like '%..%' then raise exception 'bad_photo_path'; end if;
      paths := paths || to_jsonb('pub:' || p);
    end loop;
    if jsonb_array_length(paths) = 0 then raise exception 'item % has no photos', n; end if;
    if coalesce(btrim(it->>'code'), '') = '' then raise exception 'item % has no code', n; end if;
    words := jsonb_build_array('Item code: ' || btrim(it->>'code'))
      || case when coalesce(it->>'name', '') <> '' then jsonb_build_array('Name: ' || (it->>'name')) else '[]'::jsonb end
      || case when jsonb_array_length(coalesce(it->'colours', '[]'::jsonb)) > 0 then jsonb_build_array('Colours: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(it->'colours') x)) else '[]'::jsonb end
      || case when jsonb_array_length(coalesce(it->'sizes', '[]'::jsonb)) > 0 then jsonb_build_array('Sizes: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(it->'sizes') x)) else '[]'::jsonb end
      || case when coalesce(it->>'note', '') <> '' then jsonb_build_array('Additional info: ' || (it->>'note')) else '[]'::jsonb end
      || case when coalesce(p_note, '') <> '' then jsonb_build_array('Request: ' || p_note) else '[]'::jsonb end;
    task := case when jsonb_array_length(coalesce(it->'styles', '[]'::jsonb)) > 0
                 then (select jsonb_agg(x) from jsonb_array_elements_text(it->'styles') x where x in ('hero', 'closeup', 'colours', 'creative'))
                 else null end;
    insert into aistudio.auto_items (auto_job, n, code, words, task, photo_paths, details, status)
    values (aid, n, left(btrim(it->>'code'), 40), words, task, paths,
            jsonb_build_object('name', it->>'name', 'colours', coalesce(it->'colours', '[]'::jsonb), 'sizes', coalesce(it->'sizes', '[]'::jsonb),
                               'price', it->>'price', 'category', it->>'category'), 'held');
    -- 150 (Chat 10): what this item costs, quoted from the price table at the moment it is sent.
    perform wholesale_v2._record_generation_quote(w, jid, aid, n, left(btrim(it->>'code'), 40), greatest(coalesce(jsonb_array_length(task), 3), 1));
  end loop;
  plan := aistudio._cap_plan_wholesale(aid);
  return jsonb_build_object('ok', true, 'request', aid, 'desk_job', jid, 'items', n,
                            'started', coalesce((plan->>'allowed')::int, 0), 'waiting', coalesce((plan->>'held')::int, 0),
                            -- 150 (Chat 10)
                            'quoted', (select coalesce(sum(price), 0) from wholesale_v2.v2_generation_charges where auto_job = aid),
                            'currency', (select currency from wholesale_v2.v2_generation_pricing limit 1));
end $$;

------------------------------------------------------------- 7. readers
-- The price list. Public on purpose: it is a pricing page.
create or replace function wholesale_v2.v2_plans_list()
returns table (code text, name_en text, name_ar text, blurb_en text, blurb_ar text,
               monthly_price numeric, currency text, unlocks text[], sort_order integer, active boolean)
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select p.code, p.name_en, p.name_ar, p.blurb_en, p.blurb_ar, p.monthly_price, p.currency, p.unlocks, p.sort_order, p.active
    from wholesale_v2.v2_plans p
   where p.active or wholesale_v2.v2_is_owner()
   order by p.sort_order, p.code;
$fn$;
revoke all on function wholesale_v2.v2_plans_list() from public;
grant execute on function wholesale_v2.v2_plans_list() to anon, authenticated;

create or replace function wholesale_v2.v2_generation_pricing_get()
returns table (small_max_images integer, small_price numeric, large_max_images integer,
               large_price numeric, extra_per_image numeric, currency text, updated_at timestamptz)
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select g.small_max_images, g.small_price, g.large_max_images, g.large_price, g.extra_per_image, g.currency, g.updated_at
    from wholesale_v2.v2_generation_pricing g limit 1;
$fn$;
revoke all on function wholesale_v2.v2_generation_pricing_get() from public;
grant execute on function wholesale_v2.v2_generation_pricing_get() to anon, authenticated;

-- The signed-in wholesaler's own plan, what it unlocks, what they pay, and this
-- month's quoted generation. Their negotiated price wins over the list price.
create or replace function wholesale_v2.v2_my_plan()
returns jsonb
language plpgsql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
declare
  w text := wholesale_v2.v2_my_wid();
  r record;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  select wh.wid, wh.plan_code, wh.price_amount, wh.price_currency, wh.billing_period, wh.paid_until,
         p.name_en, p.name_ar, p.unlocks, p.monthly_price, p.currency,
         b.is_paid_up, b.days_remaining, b.status_label
    into r
    from wholesale_v2.v2_wholesalers wh
    join wholesale_v2.v2_plans p on p.code = wh.plan_code
    left join wholesale_v2.v2_wholesaler_billing b on b.wid = wh.wid
   where wh.wid = w;
  return jsonb_build_object(
    'plan', r.plan_code, 'name_en', r.name_en, 'name_ar', r.name_ar, 'unlocks', to_jsonb(r.unlocks),
    'list_price', r.monthly_price, 'currency', coalesce(r.price_currency, r.currency),
    'my_price', coalesce(r.price_amount, r.monthly_price), 'negotiated', r.price_amount is not null,
    'period', coalesce(r.billing_period, 'monthly'), 'paid_until', r.paid_until,
    'is_paid_up', coalesce(r.is_paid_up, false), 'days_remaining', r.days_remaining, 'status_label', r.status_label,
    'month_items', (select count(*) from wholesale_v2.v2_generation_charges c
                     where c.wid = w and c.created_at >= date_trunc('month', now())),
    'month_quoted', (select coalesce(sum(c.price), 0) from wholesale_v2.v2_generation_charges c
                      where c.wid = w and c.created_at >= date_trunc('month', now())));
end;
$fn$;
revoke all on function wholesale_v2.v2_my_plan() from public, anon;
grant execute on function wholesale_v2.v2_my_plan() to authenticated;

-- The store's own quoted items, newest first.
create or replace function wholesale_v2.v2_my_generation_charges(p_limit integer default 100)
returns table (created_at timestamptz, code text, images integer, price numeric, currency text, desk_job bigint)
language plpgsql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
declare w text := wholesale_v2.v2_my_wid();
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return query
    select c.created_at, c.code, c.images, c.price, c.currency, c.desk_job
      from wholesale_v2.v2_generation_charges c
     where c.wid = w
     order by c.created_at desc
     limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$fn$;
revoke all on function wholesale_v2.v2_my_generation_charges(integer) from public, anon;
grant execute on function wholesale_v2.v2_my_generation_charges(integer) to authenticated;

-- OGGI owner: every store's plan and this month's quoted generation.
create or replace function wholesale_v2.v2_owner_plans_overview()
returns table (wid text, brand text, plan_code text, month_items bigint, month_quoted numeric, all_items bigint, all_quoted numeric)
language plpgsql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
begin
  perform wholesale_v2.v2_require_owner();
  return query
    select w.wid, coalesce(nullif(w.brand, ''), w.name), w.plan_code,
           count(c.id) filter (where c.created_at >= date_trunc('month', now())),
           coalesce(sum(c.price) filter (where c.created_at >= date_trunc('month', now())), 0),
           count(c.id), coalesce(sum(c.price), 0)
      from wholesale_v2.v2_wholesalers w
      left join wholesale_v2.v2_generation_charges c on c.wid = w.wid
     group by w.wid, w.brand, w.name, w.plan_code
     order by 2;
end;
$fn$;
revoke all on function wholesale_v2.v2_owner_plans_overview() from public, anon;
grant execute on function wholesale_v2.v2_owner_plans_overview() to authenticated;

-------------------------------------------------------- the owner's writers
create or replace function wholesale_v2.v2_set_wholesaler_plan(p_wid text, p_plan text)
returns table (ok boolean, error text)
language plpgsql
security definer
set search_path = wholesale_v2, public
as $fn$
declare v_old text;
begin
  perform wholesale_v2.v2_require_owner();
  select plan_code into v_old from wholesale_v2.v2_wholesalers where wid = p_wid for update;
  if not found then return query select false, 'No such store.'; return; end if;
  if not exists (select 1 from wholesale_v2.v2_plans where code = p_plan) then
    return query select false, 'No such plan.'; return;
  end if;
  if v_old = p_plan then return query select true, ''::text; return; end if;
  update wholesale_v2.v2_wholesalers set plan_code = p_plan, updated_at = now() where wid = p_wid;
  insert into wholesale_v2.v2_subscription_events (wid, action, note, actor_label, actor_id)
  values (p_wid, 'plan_change', 'Plan: ' || v_old || ' → ' || p_plan, 'OGGI owner', auth.uid());
  return query select true, ''::text;
end;
$fn$;
revoke all on function wholesale_v2.v2_set_wholesaler_plan(text, text) from public, anon;
grant execute on function wholesale_v2.v2_set_wholesaler_plan(text, text) to authenticated;

-- Edit a plan's names, prices and what it unlocks. The code itself never changes,
-- and the last plan that unlocks a module cannot be switched off while a store uses it.
create or replace function wholesale_v2.v2_save_plan(p jsonb)
returns table (ok boolean, error text)
language plpgsql
security definer
set search_path = wholesale_v2, public
as $fn$
declare v_code text := p ->> 'code'; v_unlocks text[]; v_active boolean;
begin
  perform wholesale_v2.v2_require_owner();
  if not exists (select 1 from wholesale_v2.v2_plans where code = v_code) then
    return query select false, 'No such plan.'; return;
  end if;
  v_unlocks := coalesce((select array_agg(x) from jsonb_array_elements_text(p -> 'unlocks') x),
                        (select unlocks from wholesale_v2.v2_plans where code = v_code));
  v_active := coalesce((p ->> 'active')::boolean, true);
  if not v_active and exists (select 1 from wholesale_v2.v2_wholesalers where plan_code = v_code) then
    return query select false, 'Stores are on this plan. Move them to another plan first.'; return;
  end if;
  begin
    update wholesale_v2.v2_plans set
      name_en       = coalesce(nullif(btrim(p ->> 'name_en'), ''), name_en),
      name_ar       = coalesce(nullif(btrim(p ->> 'name_ar'), ''), name_ar),
      blurb_en      = coalesce(p ->> 'blurb_en', blurb_en),
      blurb_ar      = coalesce(p ->> 'blurb_ar', blurb_ar),
      monthly_price = coalesce((p ->> 'monthly_price')::numeric, monthly_price),
      currency      = coalesce(nullif(btrim(p ->> 'currency'), ''), currency),
      unlocks       = v_unlocks,
      active        = v_active,
      updated_at    = now(),
      updated_by    = auth.uid()
     where code = v_code;
  exception when check_violation or invalid_text_representation then
    return query select false, 'Check the price and that the plan unlocks at least one thing.'; return;
  end;
  return query select true, ''::text;
end;
$fn$;
revoke all on function wholesale_v2.v2_save_plan(jsonb) from public, anon;
grant execute on function wholesale_v2.v2_save_plan(jsonb) to authenticated;

create or replace function wholesale_v2.v2_save_generation_pricing(p jsonb)
returns table (ok boolean, error text)
language plpgsql
security definer
set search_path = wholesale_v2, public
as $fn$
begin
  perform wholesale_v2.v2_require_owner();
  begin
    update wholesale_v2.v2_generation_pricing set
      small_max_images = coalesce((p ->> 'small_max_images')::integer, small_max_images),
      small_price      = coalesce((p ->> 'small_price')::numeric, small_price),
      large_max_images = coalesce((p ->> 'large_max_images')::integer, large_max_images),
      large_price      = coalesce((p ->> 'large_price')::numeric, large_price),
      extra_per_image  = coalesce((p ->> 'extra_per_image')::numeric, extra_per_image),
      currency         = coalesce(nullif(btrim(p ->> 'currency'), ''), currency),
      updated_at       = now(),
      updated_by       = auth.uid();
  exception when check_violation or invalid_text_representation then
    return query select false, 'Check the numbers: the second tier must hold more images than the first, and no price can be below 0.'; return;
  end;
  return query select true, ''::text;
end;
$fn$;
revoke all on function wholesale_v2.v2_save_generation_pricing(jsonb) from public, anon;
grant execute on function wholesale_v2.v2_save_generation_pricing(jsonb) to authenticated;
