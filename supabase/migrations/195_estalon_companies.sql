-- 195 — COMPANIES IN ESTALON   (Desk #1079, 24 Dec 2026)
-- Hadi: "everyone who signs in ... before anything else, they choose the company. The main client can create as many companies as he
-- wants; the people under him only pick. Each company has its own mood boards and its own batches."
--
-- A company = a store id (wid), as before. A GROUP ties the companies of one client together. A login belongs to the group its own store
-- is in, so a new employee (join link of any store in the group) is in it by himself.
--   * WHICH company is said on EVERY request (header x-estalon-company), never remembered on the login: two phones on one login can sit in
--     two companies and nothing lands in the wrong one. A company outside the group is refused (not_your_company), never replaced by another.
--   * ONLY the Estalon functions listen to it (_est_wid). v2_my_wid(), and with it orders, shops, prices and every table rule of the
--     wholesale app, stays on the login's own store.
--   * Boards: v2_desk_links.style_company = the Style Guide of this company when it differs from the Desk company its batches belong to.
--   * Monthly limit: v2_desk_links.cap_key. A company made in the app shares the limit of the client that made it.
-- Undo: checks/undo/195_undo.sql

create table if not exists wholesale_v2.v2_estalon_groups (
  id text primary key, name text not null,
  admin_seat_wid text,                -- the next owner link of this store that is used makes a main client (Khalil), then this empties
  created_at timestamptz not null default now());
create table if not exists wholesale_v2.v2_estalon_group_stores (
  wid text primary key references wholesale_v2.v2_wholesalers(wid) on delete cascade,
  group_id text not null references wholesale_v2.v2_estalon_groups(id), sort int not null default 0,
  created_by uuid, created_at timestamptz not null default now());
create index if not exists v2_estalon_group_stores_group on wholesale_v2.v2_estalon_group_stores (group_id);
create table if not exists wholesale_v2.v2_estalon_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  group_id text not null references wholesale_v2.v2_estalon_groups(id), created_at timestamptz not null default now());
alter table wholesale_v2.v2_estalon_groups enable row level security;
alter table wholesale_v2.v2_estalon_group_stores enable row level security;
alter table wholesale_v2.v2_estalon_admins enable row level security;
revoke all on wholesale_v2.v2_estalon_groups, wholesale_v2.v2_estalon_group_stores, wholesale_v2.v2_estalon_admins from public, anon, authenticated;

alter table wholesale_v2.v2_desk_links
  add column if not exists style_company text references desk.companies(id),
  add column if not exists cap_key text;

-- ------------------------------------------------------------------------------------------------ who may be where
create or replace function wholesale_v2._est_wids() returns setof text
 language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  with me as (select p.wid from v2_user_profiles p where p.id = auth.uid() and p.role = 'wholesaler')
  select me.wid from me
  union
  select c.wid from me join v2_estalon_group_stores m on m.wid = me.wid join v2_estalon_group_stores c on c.group_id = m.group_id
$f$;
grant execute on function wholesale_v2._est_wids() to authenticated;      -- used by the upload rule below; answers only for the person asking

create or replace function wholesale_v2._est_wid() returns text
 language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
declare home text := v2_my_wid(); asked text;
begin
  asked := nullif(btrim(coalesce(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-estalon-company', '')), '');
  if asked is null or asked = home then return home; end if;
  if exists (select 1 from _est_wids() x where x = asked) then return asked; end if;
  raise exception 'not_your_company';
end $f$;

-- the main client of a group; a store that is in no group yet: its first login
create or replace function wholesale_v2._est_admin() returns boolean
 language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
declare home text := v2_my_wid(); g text;
begin
  if auth.uid() is null or home is null or coalesce(v2_my_role(), '') <> 'wholesaler' then return false; end if;
  select group_id into g from v2_estalon_group_stores where wid = home;
  if g is not null then return exists (select 1 from v2_estalon_admins a where a.user_id = auth.uid() and a.group_id = g); end if;
  return auth.uid() = (select p.id from v2_user_profiles p where p.wid = home and p.role = 'wholesaler' order by p.created_at, p.id limit 1);
end $f$;

-- ------------------------------------------------------------------------------------------------ the Estalon functions ask _est_wid()
-- Same bodies as today, one word changed in each. Taken from the live database, not from an older file.
do $mig$
declare n text; f record; d text; k int;
begin
  foreach n in array array['_cats_wid', '_colour_wid', '_sg_identity', 'v2_estalon_add_item', 'v2_estalon_approve', 'v2_estalon_ask_change',
      'v2_estalon_batches', 'v2_estalon_close', 'v2_estalon_delete', 'v2_estalon_deliver', 'v2_estalon_dest_info', 'v2_estalon_restore',
      'v2_estalon_review', 'v2_estalon_shop'] loop
    k := 0;
    for f in select p.oid from pg_proc p where p.pronamespace = 'wholesale_v2'::regnamespace and p.proname = n loop
      d := regexp_replace(pg_get_functiondef(f.oid), '(wholesale_v2\.)?v2_my_wid\(\)', 'wholesale_v2._est_wid()', 'g');
      if n = '_sg_identity' then d := replace(d, 'v.wid = w), w), lk.company;', 'v.wid = w), w), coalesce(lk.style_company, lk.company);'); end if;
      if n = 'v2_estalon_add_item' then d := replace(d, '(select x.company from v2_desk_links x where x.wid = w)', '(select coalesce(x.style_company, x.company) from v2_desk_links x where x.wid = w)'); end if;
      if d !~ '_est_wid\(\)' or (n in ('_sg_identity', 'v2_estalon_add_item') and d !~ 'style_company') then raise exception '195: % is not what it was', n; end if;
      execute d; k := k + 1;
    end loop;
    if k <> 1 then raise exception '195: % functions called %', k, n; end if;
  end loop;

  d := pg_get_functiondef('aistudio.live_style_text(text,text,jsonb)'::regprocedure);
  d := replace(d, 'select company into co from wholesale_v2.v2_desk_links where wid = p_wid;', 'select coalesce(style_company, company) into co from wholesale_v2.v2_desk_links where wid = p_wid;');
  if d !~ 'style_company' then raise exception '195: live_style_text'; end if;
  execute d;
  d := pg_get_functiondef('aistudio._board_company(text,text)'::regprocedure);
  d := replace(d, '(select l.company from wholesale_v2.v2_desk_links l', '(select coalesce(l.style_company, l.company) from wholesale_v2.v2_desk_links l');
  if d !~ 'style_company' then raise exception '195: _board_company'; end if;
  execute d;
  d := pg_get_functiondef('aistudio._company_of(text)'::regprocedure);
  d := replace(d, E'case when p_client like ''wh:%'' then\n      coalesce(', E'case when p_client like ''wh:%'' then\n      coalesce((select l.cap_key from wholesale_v2.v2_desk_links l where l.wid = substr(p_client, 4)),\n               ');
  if d !~ 'cap_key' then raise exception '195: _company_of'; end if;
  execute d;

  -- the owner link of a store with an open seat makes a main client, once
  d := pg_get_functiondef('wholesale_v2.v2_access_link_join(text,text,text,text)'::regprocedure);
  d := replace(d, '''wholesaler'', l.wid, v_store, left(nm, 80));',
    E'''wholesaler'', l.wid, v_store, left(nm, 80));\n    insert into v2_estalon_admins (user_id, group_id) select v_uid, g.id from v2_estalon_groups g where g.admin_seat_wid = l.wid;      -- 195\n    update v2_estalon_groups set admin_seat_wid = null where admin_seat_wid = l.wid;');
  if d !~ 'admin_seat_wid' then raise exception '195: v2_access_link_join'; end if;
  execute d;
end $mig$;

-- ------------------------------------------------------------------------------------------------ photos of any company of the group
create policy v2_product_img_estalon_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'v2-product-img' and (storage.foldername(name))[2] in ('_requests', '_style') and (storage.foldername(name))[1] in (select wholesale_v2._est_wids()));
create policy v2_product_img_estalon_update on storage.objects for update to authenticated using (
  bucket_id = 'v2-product-img' and (storage.foldername(name))[2] in ('_requests', '_style') and (storage.foldername(name))[1] in (select wholesale_v2._est_wids()))
  with check (
  bucket_id = 'v2-product-img' and (storage.foldername(name))[2] in ('_requests', '_style') and (storage.foldername(name))[1] in (select wholesale_v2._est_wids()));

-- ------------------------------------------------------------------------------------------------ making a company
create or replace function wholesale_v2._est_company_make(p_group text, p_name text, p_home text, p_wid text default null, p_aliases text[] default '{}')
returns text language plpgsql security definer set search_path to 'wholesale_v2', 'desk', 'pg_temp' as $f$
declare base text; w text; k int := 1; hl wholesale_v2.v2_desk_links; cap text; du uuid;
begin
  hl := wholesale_v2._ensure_desk_link(p_home);
  cap := aistudio._company_of('wh:' || p_home);
  base := btrim(left(btrim(regexp_replace(lower(p_name), '[^a-z0-9]+', '-', 'g'), '-'), 24), '-');
  if length(base) < 2 then base := 'co-' || substr(md5(gen_random_uuid()::text), 1, 6); end if;       -- a name in Arabic, for example
  w := coalesce(p_wid, base);
  while exists (select 1 from wholesale_v2.v2_wholesalers x where x.wid = w) or exists (select 1 from public.wholesalers x where x.wid = w)
     or exists (select 1 from auth.users u where lower(u.email) = w || '@oggiwholesale.app')
     or exists (select 1 from desk.brands b where b.id = w and p_wid is null) or exists (select 1 from desk.companies c where c.id = 'wh-' || w) loop
    if p_wid is not null then raise exception 'id_taken %', p_wid; end if;
    k := k + 1; w := base || '-' || k;
  end loop;
  insert into public.wholesalers (wid, brand, name, currency, active) values (w, p_name, p_name, '$', false);
  insert into wholesale_v2.v2_wholesalers (wid, brand, name, currency, active, plan_code, created_by, owner_notes)      -- hidden, not a shop (like Orca)
  values (w, p_name, p_name, '$', false, 'desk_only', auth.uid(), 'Company made in Estalon (195), group ' || p_group);
  insert into wholesale_v2.v2_locations (wid, name, is_default, archived) values (w, 'Main Warehouse', true, false);
  insert into desk.companies (id, name) values ('wh-' || w, p_name);                                                   -- its own Style Guide
  insert into desk.brands (id, company_id, name, sort, aliases)
  values (w, hl.company, p_name, coalesce((select max(sort) from desk.brands where company_id = hl.company), 0) + 1, p_aliases) on conflict (id) do nothing;
  insert into desk.users (name, login, pass_hash, role, company, brands, phone, lang)                                  -- who its batches and changes come from; nobody signs in with it
  values (p_name || ' (Estalon app)', 'estalon-' || w, extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), 'client', hl.company, array[w], 'estalon-app:' || w, 'en')
  returning id into du;
  insert into wholesale_v2.v2_desk_links (wid, company, brand, desk_user, style_company, cap_key, default_channel) values (w, hl.company, w, du, 'wh-' || w, cap, 'drive');
  perform aistudio._ensure_wh_settings(w);
  insert into wholesale_v2.v2_estalon_group_stores (wid, group_id, sort, created_by)
  values (w, p_group, coalesce((select max(sort) from wholesale_v2.v2_estalon_group_stores where group_id = p_group), 0) + 1, auth.uid());
  return w;
end $f$;

-- ------------------------------------------------------------------------------------------------ what the app calls
create or replace function wholesale_v2.v2_estalon_companies()
returns jsonb language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
declare home text := v2_my_wid();
begin
  if home is null or coalesce(v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return jsonb_build_object('home', home, 'admin', _est_admin(),
    'group', coalesce((select g.name from v2_estalon_groups g join v2_estalon_group_stores s on s.group_id = g.id where s.wid = home),
                      (select coalesce(nullif(brand, ''), name) from v2_wholesalers where wid = home)),
    'companies', (select jsonb_agg(jsonb_build_object('wid', w.wid, 'name', coalesce(nullif(w.brand, ''), w.name),
        'batches', (select count(*) from aistudio.auto_jobs a where a.wid = w.wid and a.source = 'wholesale' and a.created_at > now() - interval '120 days'),
        'review', (select count(distinct f.id) from aistudio.auto_jobs a join aistudio.auto_items i on i.auto_job = a.id join aistudio.runs r on r.auto_item = i.id
                     join desk.job_files f on f.id = r.job_file_id
                    where a.wid = w.wid and a.source = 'wholesale' and a.created_at > now() - interval '120 days' and r.pub_path is not null and f.status = 'review'),
        'covers', (select coalesce(jsonb_agg(q.u), '[]'::jsonb) from (select r.pub_path u from aistudio.auto_jobs a join aistudio.auto_items i on i.auto_job = a.id
                     join aistudio.runs r on r.auto_item = i.id join desk.job_files f on f.id = r.job_file_id
                    where a.wid = w.wid and a.source = 'wholesale' and r.pub_path is not null and f.status not in ('replaced', 'removed') order by r.id desc limit 4) q))
        order by s.sort nulls last, w.name)
      from _est_wids() x join v2_wholesalers w on w.wid = x left join v2_estalon_group_stores s on s.wid = w.wid));
end $f$;
grant execute on function wholesale_v2.v2_estalon_companies() to authenticated;

create or replace function wholesale_v2.v2_estalon_company_add(p_name text)
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
declare home text := v2_my_wid(); g text; nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), 40); w text;
begin
  if not _est_admin() then raise exception 'not_admin'; end if;
  if length(nm) < 2 then raise exception 'no_name'; end if;
  perform pg_advisory_xact_lock(hashtext('estalon-company:' || home));
  select group_id into g from v2_estalon_group_stores where wid = home;
  if g is null then                                                        -- the first company beside his own store: now it is a group
    g := home;
    insert into v2_estalon_groups (id, name) values (g, (select coalesce(nullif(brand, ''), name) from v2_wholesalers where wid = home));
    insert into v2_estalon_group_stores (wid, group_id, sort, created_by) values (home, g, 1, auth.uid());
    insert into v2_estalon_admins (user_id, group_id) values (auth.uid(), g);
  end if;
  perform pg_advisory_xact_lock(hashtext('estalon-group:' || g));
  if exists (select 1 from v2_estalon_group_stores s join v2_wholesalers x on x.wid = s.wid where s.group_id = g and lower(coalesce(nullif(x.brand, ''), x.name)) = lower(nm)) then
    raise exception 'name_taken'; end if;
  if (select count(*) from v2_estalon_group_stores where group_id = g and created_at > now() - interval '1 day') >= 50 then raise exception 'too_many_today'; end if;
  w := _est_company_make(g, nm, home);
  insert into v2_audit_log (actor_label, action, target_type, target_id, details)
  values ((select actor_label from v2_user_profiles where id = auth.uid()), 'estalon_company_added', 'wholesaler', w, jsonb_build_object('name', nm, 'group', g));
  return jsonb_build_object('ok', true, 'wid', w, 'name', nm);
end $f$;
grant execute on function wholesale_v2.v2_estalon_company_add(text) to authenticated;

-- ------------------------------------------------------------------------------------------------ Square and Orca
insert into wholesale_v2.v2_estalon_groups (id, name, admin_seat_wid) values ('square', 'Square', 'sq'), ('orca', 'Orca', null) on conflict (id) do nothing;
insert into wholesale_v2.v2_estalon_group_stores (wid, group_id, sort) values ('sq', 'square', 1), ('square-kids', 'square', 3), ('orca', 'orca', 1) on conflict (wid) do nothing;
insert into desk.companies (id, name) values ('wh-square-kids', 'Square Kids') on conflict (id) do nothing;      -- Kids gets its own boards
update wholesale_v2.v2_desk_links set style_company = 'wh-square-kids' where wid = 'square-kids';
do $mig$
begin
  if not exists (select 1 from wholesale_v2.v2_wholesalers where wid = 'square-retail') then
    perform wholesale_v2._est_company_make('square', 'Square Retail', 'sq', 'square-retail');
    update wholesale_v2.v2_estalon_group_stores set sort = 2 where wid = 'square-retail';
    update aistudio.auto_settings t set style_doc = s.style_doc, task = s.task, budget_client = s.budget_client, profile_client = s.profile_client,
      note = 'Square Retail in the Estalon app (195). Same look as Square Wholesale, men only. Counts in Square''s monthly limit.'
      from aistudio.auto_settings s where s.client = 'wh:sq' and t.client = 'wh:square-retail';
  end if;
  if not exists (select 1 from wholesale_v2.v2_wholesalers where wid = 'desic') then
    perform wholesale_v2._est_company_make('orca', 'DESIC', 'orca', 'desic', array['desic']);
    update aistudio.auto_settings set note = 'DESIC, women''s sportswear, a company of Orca (195). House look + its own boards. NEVER Orca''s Shopify. Counts in Orca''s monthly limit.'
     where client = 'wh:desic';
  end if;
end $mig$;
insert into wholesale_v2.v2_estalon_admins (user_id, group_id)
select u.id, x.g from (values ('square@oggiwholesale.app', 'square'), ('zhz@oggiwholesale.app', 'orca')) x(mail, g) join auth.users u on lower(u.email) = x.mail
on conflict (user_id) do nothing;
