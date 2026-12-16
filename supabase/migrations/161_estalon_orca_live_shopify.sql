-- 161 — Estalon for Orca: products go live on Orca's Shopify by themselves (Desk #860, Dec 16 2026)
--
-- Hadi: "The second it goes in, the system looks at their system, figures out the pricing and everything else, and immediately puts it
-- into the website." Three logins share Orca's one place (wid 'orca'); they are ordinary store logins (v2_user_profiles), made by hand,
-- never in this file.
--
--   product added in the app
--     -> _t_live_item       the code is tidied (a scanned 12-digit barcode becomes its 7-digit item code), the website image set is fixed
--     -> _t_live_item_look  Orca's own system is asked about the code at once (orca-shop ?hook=item -> orcashop.items)
--     -> aistudio-lab       makes the images (STYLE_ORCA_v3_web, 4:5: main, worn, close-ups, one per other colour)
--     -> aistudio-lab autoLive: approved by the system -> _t_file -> auto_publish target 'shopify'
--     -> orca-shop ?hook=sync with live=true: price, sizes, colours, stock, menus -> published
--   A code that isn't in Orca's system, has no price or no stock, or doesn't match the photos stays hidden, with the reason in
--   aistudio.shopify_products.hidden_why, and is tried again by itself for 14 days (aistudio-lab liveTick).
--
-- 160 is another, still waiting, update (Desk #853). This one doesn't need it and works with or without it.

alter table aistudio.auto_settings add column if not exists auto_live boolean not null default false;
comment on column aistudio.auto_settings.auto_live is 'Hands-free: images made for this client''s website batches in the Estalon app are approved by the system and go live (Desk #860).';
alter table aistudio.shopify_products
  add column if not exists hidden_why text,
  add column if not exists url text,
  add column if not exists retry_at timestamptz,
  add column if not exists retries int not null default 0,
  add column if not exists media_due_at timestamptz,
  add column if not exists media_tries int not null default 0;

-- ---------------------------------------------------------------- Orca's place (not a shop: hidden, only so Estalon can file its batches)
insert into public.wholesalers (wid, brand, name, active) values ('orca', 'Orca', 'Orca', false) on conflict (wid) do nothing;
insert into wholesale_v2.v2_wholesalers (wid, brand, name, currency, active, plan_code, owner_notes)
values ('orca', 'Orca', 'Orca', '$', false, 'desk_only', 'Not a wholesale shop: Orca''s place in the Estalon app (Desk #860). Its products go to Orca''s Shopify.')
on conflict (wid) do nothing;
insert into desk.users (name, login, pass_hash, role, company, brands, phone, lang)
select 'Orca (Estalon app)', 'estalon-orca', extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), 'client', 'orca', array['orca'], 'estalon-orca', 'en'
 where not exists (select 1 from desk.users where login = 'estalon-orca');
insert into wholesale_v2.v2_desk_links (wid, company, brand, desk_user)
select 'orca', 'orca', 'orca', id from desk.users where login = 'estalon-orca' on conflict (wid) do nothing;

insert into aistudio.auto_settings (client, enabled, enabled_at, prompter, image_model, fallback_model, size, task, rulebook, style_doc,
  profile_client, budget_client, publish_to, wid, note, aspect, shopify_shop, shopify_live, auto_live)
select 'wh:orca', true, now(), prompter, image_model, fallback_model, size, task, rulebook, style_doc, profile_client, budget_client, 'shopify', null,
  'Orca in the Estalon app (Desk #860): same website guide as the Desk''s Orca row, but hands-free — images are approved by the system and the product goes live with Orca''s own price and stock.',
  aspect, shopify_shop, true, true
from aistudio.auto_settings where client = 'Orca'
on conflict (client) do nothing;

-- Orca's app items count in Orca's own monthly cap (same lines as in 160)
CREATE OR REPLACE FUNCTION aistudio._company_of(p_client text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'desk', 'aistudio', 'pg_temp'
AS $function$
  select case when p_client like 'wh:%' then
      coalesce((select coalesce((select company_id from desk.brands where lower(name) = lower(s.client) limit 1),
                                desk._company_for(s.client),
                                (select id from desk.companies where lower(name) = lower(s.client) limit 1))
                  from aistudio.auto_settings s where s.wid = substr(p_client, 4) and s.client not like 'TEST%' limit 1),
               (select l.company from wholesale_v2.v2_desk_links l where l.wid = substr(p_client, 4) and l.company not like 'wh-%'),
               p_client)
    else coalesce((select company_id from desk.brands where lower(name) = lower(p_client) limit 1),
                  desk._company_for(p_client),
                  (select id from desk.companies where lower(name) = lower(p_client) or id = lower(p_client) limit 1)) end
$function$;

-- ---------------------------------------------------------------- a product is added
create or replace function aistudio._t_live_item() returns trigger
language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
declare st aistudio.auto_settings; aj aistudio.auto_jobs; d text; old text; who text;
begin
  select * into aj from aistudio.auto_jobs where id = new.auto_job;
  if aj.source is distinct from 'wholesale' then return new; end if;
  select * into st from aistudio.auto_settings where client = aj.client;
  if not coalesce(st.auto_live, false) then return new; end if;
  select p.actor_label into who from wholesale_v2.v2_user_profiles p where p.id = auth.uid();
  if who is not null then new.details := coalesce(new.details, '{}'::jsonb) || jsonb_build_object('by', who); end if;
  if coalesce(aj.channel, 'store') <> 'store' then return new; end if;
  old := new.code;
  d := regexp_replace(coalesce(new.code, ''), '[^0-9]', '', 'g');
  if length(d) = 12 then new.code := right(d, 7);        -- the barcode of one size/colour: 5 digits + the 7-digit item code
  elsif length(d) = 7 then new.code := d; end if;
  new.task := st.task;                                   -- the website always gets the same set of images
  new.words := coalesce((select jsonb_agg(case when x like 'Item code: %' then 'Item code: ' || new.code else x end order by o)
                 from jsonb_array_elements_text(coalesce(new.words, '[]'::jsonb)) with ordinality t(x, o) where x not like 'Images asked for: %'), '[]'::jsonb);
  return new;
end $$;
drop trigger if exists live_item on aistudio.auto_items;
create trigger live_item before insert on aistudio.auto_items for each row execute function aistudio._t_live_item();

create or replace function aistudio._t_live_item_look() returns trigger
language plpgsql security definer set search_path to 'aistudio', 'public', 'pg_temp' as $$
begin
  if new.code ~ '^[0-9]{5,12}$' and exists (select 1 from aistudio.auto_jobs a join aistudio.auto_settings s on s.client = a.client
       where a.id = new.auto_job and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store' and s.auto_live) then
    perform net.http_get(
      url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/orca-shop?hook=item&code=' || new.code || '&s=' ||
             (select decrypted_secret from vault.decrypted_secrets where name = 'studio_hook_secret'), timeout_milliseconds := 20000);
  end if;
  return null;
exception when others then return null;      -- the early look is a help, never a reason to lose a product
end $$;
drop trigger if exists live_item_look on aistudio.auto_items;
create trigger live_item_look after insert on aistudio.auto_items for each row execute function aistudio._t_live_item_look();

-- ---------------------------------------------------------------- approved image -> where it goes (+ Estalon stores whose shop is a Shopify)
CREATE OR REPLACE FUNCTION aistudio._t_file()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'aistudio', 'desk', 'public', 'pg_temp'
AS $function$
declare r aistudio.runs; aj aistudio.auto_jobs; st aistudio.auto_settings;
begin
  if new.status <> 'approved' or old.status = 'approved' then return null; end if;
  select * into r from aistudio.runs where job_file_id = new.id order by id desc limit 1;
  if r.id is null then return null; end if;
  select a.* into aj from aistudio.auto_jobs a join aistudio.auto_items i on i.auto_job = a.id where i.id = r.auto_item;
  if aj.id is null then return null; end if;
  select * into st from aistudio.auto_settings where client = aj.client;
  if aj.source = 'wholesale' and coalesce(aj.channel, 'store') <> 'store' then
    return null;   -- Estalon batch for social / WhatsApp / Drive: delivered by v2_estalon_approve, never into the store
  elsif aj.source = 'wholesale' then
    insert into aistudio.auto_publish (job_file_id, run_id, auto_job, target)
    values (new.id, r.id, aj.id, case when st.publish_to = 'shopify' then 'shopify' else 'storefront' end) on conflict do nothing;
  elsif st.publish_to in ('storefront', 'shopify') then
    insert into aistudio.auto_publish (job_file_id, run_id, auto_job, target) values (new.id, r.id, aj.id, st.publish_to) on conflict do nothing;
  else return null;
  end if;
  perform aistudio._kick('hook=auto_publish');
  return null;
exception when others then return null;
end $function$;

-- ---------------------------------------------------------------- the look: the website keeps its one fixed look (no Style Guide picks on
-- top of the grey packshots); Orca batches for social / WhatsApp / Drive use the app's own rulebook and Orca's general look instead
CREATE OR REPLACE FUNCTION aistudio._t_plan_style()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'aistudio', 'pg_temp'
AS $function$
declare w text; ch text; t text; lv boolean;
begin
  if new.plan_meta ? 'auto_item' then
    select coalesce(a.wid, (select s.wid from aistudio.auto_settings s where s.client = a.client)), a.channel,
           a.source = 'wholesale' and coalesce((select s.auto_live from aistudio.auto_settings s where s.client = a.client), false)
      into w, ch, lv
      from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where i.id = (new.plan_meta->>'auto_item')::bigint;
    if lv and coalesce(ch, 'store') = 'store' then
      new.plan_meta := new.plan_meta || jsonb_build_object('extra', '');
      return new;
    elsif lv then
      new.plan_meta := new.plan_meta || jsonb_build_object('rulebook', 'RULEBOOK_v3_nb3_app', 'style', 'STYLE_ORCA_v1', 'aspect', '3:4');
    end if;
    if w is not null then
      t := coalesce(aistudio.live_style_text(w, ch), '') ||
           case ch when 'social' then E'\n\nWHERE THESE IMAGES GO: the client''s social media feed (Instagram / Facebook posts). Make them scroll-stopping and editorial while the garment stays the hero.'
                   when 'whatsapp' then E'\n\nWHERE THESE IMAGES GO: sent to buyers on WhatsApp, seen small on a phone. Keep the garment large, clear and easy to read.'
                   when 'store' then E'\n\nWHERE THESE IMAGES GO: the product pages of the client''s online wholesale store. Clean, consistent e-commerce images.'
                   else '' end;
      if t <> '' then
        new.plan_meta := jsonb_set(new.plan_meta, '{extra}', to_jsonb(coalesce(new.plan_meta->>'extra', '') || t));
      end if;
    end if;
  end if;
  return new;
exception when others then return new;
end $function$;

-- ---------------------------------------------------------------- for the app: is this store's shop a website that fills itself, and where is each product
create or replace function wholesale_v2.v2_estalon_shop()
returns jsonb language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := wholesale_v2.v2_my_wid(); st aistudio.auto_settings;
begin
  if w is null and to_regprocedure('wholesale_v2._est_wid()') is not null then execute 'select wholesale_v2._est_wid()' into w; end if;   -- 160
  if w is null then raise exception 'not_signed_in'; end if;
  select * into st from aistudio.auto_settings where client = 'wh:' || w;
  if not coalesce(st.auto_live, false) or st.shopify_shop is null then return jsonb_build_object('live', false); end if;
  return jsonb_build_object('live', true, 'name', (select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w) || ' website',
    'items', coalesce((select jsonb_object_agg(i.id::text, jsonb_strip_nulls(jsonb_build_object(
        'state', case when p.live then 'live'
                      when p.hidden_why is not null then 'hidden'
                      when o.ok is false and o.error not like 'network%' and coalesce(o.http_status, 0) not in (0, 429) and coalesce(o.http_status, 0) < 500 then 'problem'
                      when o.ok then 'found' end,
        'why', case when p.live then null else coalesce(p.hidden_why,
                 case when o.ok is false then 'this code is not in Orca''s system'
                      when o.ok and jsonb_array_length(coalesce(o.data->'data'->'variants', '[]'::jsonb)) = 0 then 'Orca''s system has no sizes or colours for this code'
                      when o.ok and coalesce((o.data->'data'->>'price')::numeric, 0) <= 0 then 'no price in Orca''s system' end) end,
        'price', case when o.ok then (o.data->'data'->>'price')::numeric end,
        'stock', case when o.ok then (select sum(greatest(coalesce((x->>'available')::numeric, 0), 0)) from jsonb_array_elements(coalesce(o.data->'data'->'variants', '[]'::jsonb)) x) end,
        'url', case when p.live then coalesce(p.url, 'https://' || st.shopify_shop || '/search?q=' || i.code) end)))
      from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
      left join orcashop.items o on o.code = i.code
      left join aistudio.shopify_products p on p.shop = st.shopify_shop and p.code = i.code
     where a.wid = w and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store' and a.created_at > now() - interval '120 days'), '{}'::jsonb));
end $$;
revoke all on function wholesale_v2.v2_estalon_shop() from public, anon;
grant execute on function wholesale_v2.v2_estalon_shop() to authenticated;
revoke all on function aistudio._t_live_item(), aistudio._t_live_item_look() from public, anon, authenticated;
