-- 199 — Estalon: the link of everything that is published, in one list (Desk #1106, Dec 24 2026)
-- Website: the moment a product is live on the store's website its link is saved here by itself; hidden again = kept, marked not live.
-- Social media: Estalon saves those images to Drive and a person posts them, so that person pastes the link of the post (v2_estalon_link_add).
-- Every new link is also written on the Desk task of the batch.
create table if not exists wholesale_v2.v2_estalon_links (
  id bigint generated always as identity primary key,
  wid text not null, code text not null, auto_item bigint,
  place text not null check (place in ('website', 'instagram', 'facebook', 'tiktok', 'youtube', 'other')),
  url text not null check (url ~ '^https?://' and length(url) <= 600),
  source text not null check (source in ('auto', 'hand')),
  live boolean not null default true, added_by text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create unique index if not exists v2_estalon_links_auto on wholesale_v2.v2_estalon_links (wid, code) where source = 'auto';
create unique index if not exists v2_estalon_links_hand on wholesale_v2.v2_estalon_links (wid, code, url) where source = 'hand';
alter table wholesale_v2.v2_estalon_links enable row level security;      -- no policy: only the functions below
revoke all on wholesale_v2.v2_estalon_links from public, anon, authenticated;

-- the customer's address of a product: the shop's own domain when it has one (the myshopify address only forwards there)
create or replace function aistudio._shop_link(p_shop text, p_url text) returns text language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $$
  select case when p_url like 'https://' || p_shop || '/%' then
    coalesce((select substring(x.url from '^https://[^/]+') from shopify_products x where x.shop = p_shop and x.url is not null and x.url not like '%.myshopify.com/%'
               order by x.updated_at desc limit 1), 'https://' || p_shop) || substr(p_url, length('https://' || p_shop) + 1) else p_url end
$$;

create or replace function aistudio._link_auto(p_shop text, p_code text, p_url text, p_live boolean, p_at timestamptz default now()) returns void
language plpgsql security definer set search_path to 'aistudio', 'wholesale_v2', 'pg_temp' as $$
declare s record; it bigint;
begin
  for s in select substr(client, 4) as wid from auto_settings where client like 'wh:%' and shopify_shop = p_shop and auto_live loop
    if not coalesce(p_live, false) then
      update v2_estalon_links set live = false, updated_at = now() where wid = s.wid and code = p_code and source = 'auto' and live;
    elsif p_url ~ '^https?://' then
      select i.id into it from auto_items i join auto_jobs a on a.id = i.auto_job
       where i.code = p_code and (a.wid = s.wid or (a.wid is null and exists (select 1 from auto_settings z where z.client = a.client and z.shopify_shop = p_shop)))
       order by i.id desc limit 1;
      insert into v2_estalon_links as l (wid, code, auto_item, place, url, source, added_by, created_at)
      values (s.wid, p_code, it, 'website', _shop_link(p_shop, p_url), 'auto', 'Estalon', p_at)
      on conflict (wid, code) where source = 'auto' do update set url = excluded.url, live = true, auto_item = coalesce(excluded.auto_item, l.auto_item), updated_at = now()
        where l.url is distinct from excluded.url or not l.live or l.auto_item is distinct from coalesce(excluded.auto_item, l.auto_item);
    end if;
  end loop;
end $$;
create or replace function aistudio._t_shop_link() returns trigger language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
begin
  perform aistudio._link_auto(new.shop, new.code, new.url, new.live);
  return null;
exception when others then return null;      -- a link may never stop a product from going live
end $$;
drop trigger if exists shop_link on aistudio.shopify_products;
create trigger shop_link after insert or update of url, live on aistudio.shopify_products for each row execute function aistudio._t_shop_link();

-- what is live already (before the Desk note exists: no notes for old products)
select aistudio._link_auto(shop, code, url, live, coalesce(orca_synced_at, updated_at)) from aistudio.shopify_products where live and url is not null;

create or replace function wholesale_v2._t_link_note() returns trigger language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare j bigint;
begin
  select a.desk_job into j from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where i.id = new.auto_item;
  if j is not null then
    insert into desk.history (job_id, by_name, kind, note) values (j, coalesce(new.added_by, 'Estalon'), 'update',
      new.code || case new.place when 'website' then ' is on the website: ' when 'instagram' then ' is on Instagram: ' when 'facebook' then ' is on Facebook: '
        when 'tiktok' then ' is on TikTok: ' when 'youtube' then ' is on YouTube: ' else ' is published: ' end || new.url);
  end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists link_note on wholesale_v2.v2_estalon_links;
create trigger link_note after insert on wholesale_v2.v2_estalon_links for each row execute function wholesale_v2._t_link_note();

-- the list: every product with a link, and the social media products that still wait for one
create or replace function wholesale_v2.v2_estalon_links() returns jsonb language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
#variable_conflict use_column
declare w text := wholesale_v2._est_wid();
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return jsonb_build_object('products', coalesce((
    with own as (
      select i.id, i.code, a.id as batch, coalesce(a.channel, 'store') as channel, a.created_at,
             exists (select 1 from aistudio.runs r join desk.job_files f on f.id = r.job_file_id where r.auto_item = i.id and f.status = 'approved') as approved
        from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where a.wid = w and a.source = 'wholesale'),
    codes as (
      select l.code, max(l.auto_item) as item, max(l.created_at) as at from v2_estalon_links l where l.wid = w group by l.code
      union all
      select o.code, max(o.id), max(o.created_at) from own o where o.channel = 'social' and o.approved
         and not exists (select 1 from v2_estalon_links l where l.wid = w and l.code = o.code) group by o.code),
    top as (select * from codes order by at desc, code limit 1000)
    select jsonb_agg(jsonb_build_object('code', t.code, 'at', t.at, 'item', coalesce((select max(o.id) from own o where o.code = t.code), t.item),
        'batch', (select o.batch from own o where o.code = t.code order by o.id desc limit 1),
        'photo', (select r.pub_path from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
                   where r.auto_item in (select t.item union select o.id from own o where o.code = t.code) and r.pub_path is not null and f.status not in ('replaced', 'removed')
                   order by array_position(array['worn', 'hero', 'main', 'colours'], r.slot) nulls last, r.id desc limit 1),
        'links', (select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'place', l.place, 'url', l.url, 'live', l.live, 'hand', l.source = 'hand', 'by', l.added_by, 'at', l.created_at)
                   order by l.source, l.created_at), '[]'::jsonb) from v2_estalon_links l where l.wid = w and l.code = t.code)) order by t.at desc, t.code) from top t), '[]'::jsonb));
end $$;

create or replace function wholesale_v2.v2_estalon_link_add(p_code text, p_url text) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
#variable_conflict use_variable
declare w text := wholesale_v2._est_wid(); u text := btrim(coalesce(p_url, '')); c text := btrim(coalesce(p_code, '')); hst text; pl text; it bigint; who text; k bigint;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if u <> '' and u !~* '^https?://' then u := 'https://' || u; end if;
  if length(u) > 600 or u !~* '^https?://([a-z0-9-]+\.)+[a-z]{2,}([/?#]\S*)?$' then raise exception 'bad_link'; end if;
  select max(i.id) into it from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where a.wid = w and a.source = 'wholesale' and i.code = c;
  if it is null then select max(l.auto_item) into it from v2_estalon_links l where l.wid = w and l.code = c;
    if not found or not exists (select 1 from v2_estalon_links l where l.wid = w and l.code = c) then raise exception 'not_found'; end if; end if;
  if (select count(*) from v2_estalon_links l where l.wid = w and l.code = c) >= 50 then raise exception 'too_many'; end if;
  hst := lower(substring(u from '^https?://([^/?#]+)'));
  pl := case when hst ~ '(^|\.)instagram\.com$' then 'instagram' when hst ~ '(^|\.)(facebook\.com|fb\.watch|fb\.com)$' then 'facebook' when hst ~ '(^|\.)tiktok\.com$' then 'tiktok'
             when hst ~ '(^|\.)(youtube\.com|youtu\.be)$' then 'youtube' else 'other' end;
  if pl = 'instagram' then u := regexp_replace(u, '[?#].*$', ''); end if;      -- Instagram's Share button adds who shared it
  select p.actor_label into who from v2_user_profiles p where p.id = auth.uid();
  insert into v2_estalon_links (wid, code, auto_item, place, url, source, added_by) values (w, c, it, pl, u, 'hand', coalesce(nullif(who, ''), 'Estalon app'))
  on conflict (wid, code, url) where source = 'hand' do nothing returning id into k;
  return jsonb_build_object('ok', true, 'place', pl, 'url', u, 'again', k is null);
end $$;

create or replace function wholesale_v2.v2_estalon_link_remove(p_id bigint) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := wholesale_v2._est_wid(); n int;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  delete from v2_estalon_links where id = p_id and wid = w and source = 'hand';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'not_found'; end if;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function aistudio._shop_link(text, text), aistudio._link_auto(text, text, text, boolean, timestamptz), aistudio._t_shop_link(), wholesale_v2._t_link_note(),
  wholesale_v2.v2_estalon_links(), wholesale_v2.v2_estalon_link_add(text, text), wholesale_v2.v2_estalon_link_remove(bigint) from public, anon, authenticated;
grant execute on function wholesale_v2.v2_estalon_links(), wholesale_v2.v2_estalon_link_add(text, text), wholesale_v2.v2_estalon_link_remove(bigint) to authenticated;
