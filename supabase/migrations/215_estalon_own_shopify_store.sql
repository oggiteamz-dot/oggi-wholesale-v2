-- 215 — Estalon: each company sends to its own Shopify store (Desk #1179, Dec 28 2026). First user: DESIC.
--
-- Orca keeps its own way (aistudio-lab + orca-shop + orca-media, target 'shopify'); nothing of it changes.
-- A store whose products are described in Estalon itself (price, sizes, name typed by the person who adds the product) goes another way:
--
--   every image of a product approved in Estalon
--     -> _t_file -> _publish_when_approved -> aistudio.auto_publish, target 'site', status 'site_queued'
--     -> edge function estalon-shopify ?hook=run : one product per item, photos grouped by colour, a DRAFT until auto_settings.shopify_live
--
-- aistudio.shops says which company owns which store. One store belongs to one company and the other way round, and two locks enforce it:
--   * auto_settings may only name the store of its own company
--   * a row for a store is refused when the batch belongs to another company
-- The keys are never here: Vault shopify_client_id:<shop> / shopify_client_secret:<shop>, one Shopify app per store.
-- A new store = one row in aistudio.shops, one update of auto_settings, its two keys in the Vault.

create table if not exists aistudio.shops (
  shop text primary key check (shop ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$'),
  wid text not null unique,
  name text not null,
  vendor text not null,
  source text not null check (source in ('orca', 'app')),
  extras jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
comment on table aistudio.shops is 'Which company owns which Shopify store (Desk #1179). source: orca = price, sizes and stock from Orca''s own system; app = from what is typed in Estalon.';
alter table aistudio.shops enable row level security;
revoke all on aistudio.shops from public, anon, authenticated;

insert into aistudio.shops (shop, wid, name, vendor, source, extras) values
  ('tfpgnc-k2.myshopify.com', 'orca', 'Orca website', 'Orca', 'orca', '{}'),
  ('0gst16-jt.myshopify.com', 'desic', 'DESIC website', 'DESIC', 'app', jsonb_build_object(
     'code_field', 'desic.style', 'tags', jsonb_build_array('new'),
     'types', jsonb_build_array(
        jsonb_build_array('\m(set|co-?ord|track ?suit|two-piece|2-piece)\M', 'Sets'),
        jsonb_build_array('\m(sweater|cardigan|knit(wear|ted)?|jumper|pullover)\M', 'Knitwear'),
        jsonb_build_array('\m(pants?|trousers?|leggings?|shorts?|skirts?|joggers?|sweatpants?|jeans)\M', 'Bottoms'),
        jsonb_build_array('\m(tops?|t-?shirts?|tees?|shirts?|blouses?|hoodies?|sweatshirts?|tanks?|bras?|bodysuits?|vests?)\M', 'Tops'))))
on conflict (shop) do nothing;

-- ---------------------------------------------------------------- lock 1: a company's settings may only name its own store
create or replace function aistudio._t_own_shop() returns trigger
language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
declare o text;
begin
  if new.shopify_shop is null then return new; end if;
  select wid into o from shops where shop = new.shopify_shop;
  if o is null then raise exception 'unknown_store: % is not in aistudio.shops', new.shopify_shop; end if;
  if lower(new.client) not in (o, 'wh:' || o) then raise exception 'wrong_store: % belongs to %, not to %', new.shopify_shop, o, new.client; end if;
  return new;
end $$;
drop trigger if exists own_shop on aistudio.auto_settings;
create trigger own_shop before insert or update of shopify_shop, client on aistudio.auto_settings for each row execute function aistudio._t_own_shop();

-- ---------------------------------------------------------------- lock 2: nothing is lined up for a store of another company
create or replace function aistudio._t_own_shop_row() returns trigger
language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
declare j record;
begin
  if new.target not in ('shopify', 'site') then return new; end if;
  select a.wid, s.shopify_shop, h.wid as owner, h.source into j from auto_jobs a join auto_settings s on s.client = a.client left join shops h on h.shop = s.shopify_shop
   where a.id = new.auto_job;
  if j.wid is not null and j.owner is not null and j.owner <> j.wid then raise exception 'wrong_store: a batch of % may not go to %', j.wid, j.shopify_shop; end if;
  if new.target = 'site' and (j.owner is null or j.source <> 'app') then raise exception 'wrong_way: % does not take products from the app', j.shopify_shop; end if;
  if new.target = 'shopify' and j.source = 'app' then raise exception 'wrong_way: % is not filled from Orca''s system', j.shopify_shop; end if;
  return new;
end $$;
drop trigger if exists own_shop_row on aistudio.auto_publish;
create trigger own_shop_row before insert or update of target, auto_job on aistudio.auto_publish for each row execute function aistudio._t_own_shop_row();

-- Orca's helpers (photo order by orca-media, "look again" by liveTick) work from these two dates: never for a store that is not Orca's way
create or replace function aistudio._t_app_shop_quiet() returns trigger
language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
begin
  if exists (select 1 from shops where shop = new.shop and source = 'app') then new.media_due_at := null; new.retry_at := null; end if;
  return new;
end $$;
drop trigger if exists app_shop_quiet on aistudio.shopify_products;
create trigger app_shop_quiet before insert or update on aistudio.shopify_products for each row execute function aistudio._t_app_shop_quiet();

-- ---------------------------------------------------------------- the sender
create or replace function aistudio._site_ready(p_shop text) returns boolean
language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $$
  select (select count(*) from vault.secrets where name in ('shopify_client_id:' || p_shop, 'shopify_client_secret:' || p_shop)) = 2 $$;
create or replace function aistudio._site_kick() returns void
language plpgsql security definer set search_path to 'aistudio', 'public', 'pg_temp' as $$
begin
  if coalesce(current_setting('aistudio.site_kicked', true), '') = txid_current()::text then return; end if;
  perform set_config('aistudio.site_kicked', txid_current()::text, true);
  perform net.http_post(url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/estalon-shopify?hook=run&s=' ||
    (select decrypted_secret from vault.decrypted_secrets where name = 'studio_hook_secret'), body := '{}'::jsonb, timeout_milliseconds := 5000);
end $$;
-- every 5 minutes: what was cut off goes back in line; a store without its keys just waits (its rows stay 'site_queued')
create or replace function aistudio.site_sweep() returns integer
language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare n int;
begin
  update auto_publish set status = case when tries < 5 then 'site_queued' else 'site_failed' end, error = case when tries < 5 then error else coalesce(error, 'stuck: gave up after 5 tries') end
   where target = 'site' and status = 'site_running' and coalesce(claimed_at, created_at) < now() - interval '5 minutes';
  select count(*) into n from auto_publish q join auto_jobs a on a.id = q.auto_job join auto_settings s on s.client = a.client
   where q.target = 'site' and q.status = 'site_queued' and _site_ready(s.shopify_shop);
  if n > 0 or exists (select 1 from shopify_products p join shops h on h.shop = p.shop and h.source = 'app'
       where p.product_id like 'gid:%' and p.updated_at < now() - interval '1 hour' and _site_ready(p.shop)) then perform _site_kick(); end if;
  return n;
end $$;
revoke all on function aistudio._t_own_shop(), aistudio._t_own_shop_row(), aistudio._t_app_shop_quiet(), aistudio._site_ready(text), aistudio._site_kick(), aistudio.site_sweep() from public, anon, authenticated;

-- ---------------------------------------------------------------- approved -> in line. Orca and the wholesale stores: word for word as in 166
create or replace function aistudio._publish_when_approved(p_item bigint) returns integer
language plpgsql security definer set search_path to 'aistudio', 'desk', 'public', 'pg_temp' as $function$
declare n int; app boolean;
begin
  perform pg_advisory_xact_lock(hashtext('estalon-approve-first'), p_item::int);      -- two people approving at the same moment
  if exists (select 1 from aistudio.runs where auto_item = p_item and status in ('queued', 'running')) then return 0; end if;
  if exists (select 1 from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
              where r.auto_item = p_item and f.status in ('review', 'changes')) then return 0; end if;
  select h.source = 'app' and s.publish_to = 'shopify' into app from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job join aistudio.auto_settings s on s.client = a.client
    join aistudio.shops h on h.shop = s.shopify_shop where i.id = p_item;      -- 215
  insert into aistudio.auto_publish (job_file_id, run_id, auto_job, target, status)
  select f.id, r.id, i.auto_job, case when app then 'site' when s.publish_to = 'shopify' then 'shopify' else 'storefront' end, case when app then 'site_queued' else 'queued' end
    from aistudio.runs r join desk.job_files f on f.id = r.job_file_id join aistudio.auto_items i on i.id = r.auto_item
    join aistudio.auto_jobs a on a.id = i.auto_job join aistudio.auto_settings s on s.client = a.client
   where r.auto_item = p_item and f.status = 'approved' and s.approve_first and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store'
     and not exists (select 1 from aistudio.auto_publish q where q.job_file_id = f.id)
   order by array_position(array['main','worn','closeup','colour'], r.slot) nulls last, r.id
  on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then
    if app then perform aistudio._site_kick(); else perform aistudio._kick('hook=auto_publish'); end if;
  end if;
  return n;
end $function$;

-- ---------------------------------------------------------------- the link of a live product is kept for these stores too (199)
do $mig$
declare d text;
begin
  d := pg_get_functiondef('aistudio._link_auto(text,text,text,boolean,timestamptz)'::regprocedure);
  if position('source = ''app''' in d) = 0 then
    if position('shopify_shop = p_shop and auto_live loop' in d) = 0 then raise exception '_link_auto changed, look again'; end if;
    execute replace(d, 'shopify_shop = p_shop and auto_live loop', 'shopify_shop = p_shop and (auto_live or exists (select 1 from shops h where h.shop = p_shop and h.source = ''app'')) loop');
  end if;
  -- naming the colour of a picture: these stores get the product sent again, in the right order
  d := pg_get_functiondef('wholesale_v2.v2_estalon_set_colour(bigint,text)'::regprocedure);
  if position('_site_again' in d) = 0 then
    if position('  if st.shopify_shop is not null then' in d) = 0 then raise exception 'v2_estalon_set_colour changed, look again'; end if;
    execute replace(d, '  if st.shopify_shop is not null then', '  if aistudio._site_again(w, cd) then null;      -- 215' || chr(10) || '  elsif st.shopify_shop is not null then');
  end if;
end $mig$;
create or replace function aistudio._site_again(p_wid text, p_code text) returns boolean
language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
begin
  if not exists (select 1 from shops where wid = p_wid and source = 'app') then return false; end if;
  update auto_publish q set status = 'site_queued', tries = 0, error = null from runs r, auto_items i, auto_jobs a
   where q.target = 'site' and q.status in ('done', 'site_failed') and r.id = q.run_id and i.id = r.auto_item and a.id = i.auto_job and a.wid = p_wid and i.code = p_code;
  if found then perform _site_kick(); end if;
  return true;
end $$;
revoke all on function aistudio._site_again(text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- the Desk's "paste the app key" box: the store of exactly this client. Before, any
-- client of the same company could answer (DESIC counts in Orca's monthly limit, so it is "Orca" there)
create or replace function aistudio._shop_for(p_label text) returns text
language sql stable security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
  select coalesce((select h.shop from aistudio.shops h where lower(p_label) in (h.wid, 'wh:' || h.wid, lower(h.vendor))),
    (select s.shopify_shop from aistudio.auto_settings s join aistudio.shops h on h.shop = s.shopify_shop and h.source = 'orca'
      where aistudio._company_of(s.client) = aistudio._company_of(p_label) limit 1)) $$;

-- ---------------------------------------------------------------- what Estalon shows (v2_estalon_shop): `site` for these stores
create or replace function wholesale_v2._est_site(p_wid text) returns jsonb
language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select jsonb_build_object('name', h.name, 'draft', not s.shopify_live, 'ready', aistudio._site_ready(h.shop),
    'items', coalesce((select jsonb_object_agg(i.id::text, jsonb_strip_nulls(jsonb_build_object(
        'state', case when p.live then 'live' when fq.failed or p.hidden_why = 'deleted in Shopify' then 'problem' when p.product_id like 'gid:%' then 'draft' end,
        'why', case when fq.failed then coalesce(p.hidden_why, fq.err) else p.hidden_why end,
        'price', nullif(i.details->>'price', ''),
        'url', case when p.live then p.url when p.product_id like 'gid:%' then 'https://admin.shopify.com/store/' || split_part(h.shop, '.', 1) || '/products/' || split_part(p.product_id, '/', 5) end)))
      from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
      cross join lateral (select coalesce(bool_or(q.status = 'site_failed'), false) failed, max(q.error) filter (where q.status = 'site_failed') err
          from aistudio.auto_publish q join aistudio.runs r on r.id = q.run_id where r.auto_item = i.id and q.target = 'site') fq
      left join aistudio.shopify_products p on p.shop = h.shop and p.code = i.code
     where a.wid = p_wid and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store' and a.created_at > now() - interval '120 days'), '{}'::jsonb))
  from aistudio.shops h join aistudio.auto_settings s on s.client = 'wh:' || h.wid and s.shopify_shop = h.shop
  where h.wid = p_wid and h.source = 'app' and s.publish_to = 'shopify' $$;
revoke all on function wholesale_v2._est_site(text) from public, anon, authenticated;
do $mig$
declare d text; a text := $a$then return jsonb_build_object('live', false, 'fixed', coalesce(st.fixed_set, false)); end if;$a$;
begin
  d := pg_get_functiondef('wholesale_v2.v2_estalon_shop()'::regprocedure);
  if position('_est_site' in d) = 0 then
    if position(a in d) = 0 then raise exception 'v2_estalon_shop changed, look again'; end if;
    execute replace(d, a, $b$then return jsonb_strip_nulls(jsonb_build_object('live', false, 'fixed', coalesce(st.fixed_set, false), 'site', wholesale_v2._est_site(w))); end if;$b$);
  end if;
end $mig$;

-- ---------------------------------------------------------------- DESIC: on. A person approves every image; products arrive as drafts
update aistudio.auto_settings set publish_to = 'shopify', shopify_shop = '0gst16-jt.myshopify.com', approve_first = true, shopify_live = false, auto_live = false, fixed_set = true, updated_at = now(),
  note = note || ' · Dec 28 2026 (Desk #1179): approved products go into DESIC''s OWN Shopify (0gst16-jt) as drafts, price and sizes from what is typed in Estalon. fixed_set: every colour gets its own picture, the website needs it. Live instead of draft: shopify_live = true.'
 where client = 'wh:desic' and shopify_shop is null;
update wholesale_v2.v2_desk_links set default_channel = 'store' where wid = 'desic' and default_channel = 'drive';

select cron.schedule('estalon-site-sweep', '*/5 * * * *', 'select aistudio.site_sweep()');
