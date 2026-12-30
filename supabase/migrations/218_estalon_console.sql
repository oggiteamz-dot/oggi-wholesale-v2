-- 218 (Desk #1279, Hadi, Dec 30 2026): the Estalon control console, /estalon/console.
-- One door, public.estalon_console(token, do, data). The token is a Desk sign-in; only the people in v2_estalon_console_people get in (Hadi).
-- Being an owner on the Desk is not enough: machine logins and demo logins are owners too.
-- A "client" here = what a monthly limit belongs to (aistudio._company_of): Orca (Orca + DESIC), Square (its three companies), or one store.
-- Only adds: no existing function, table or limit is changed. Every change made in the console is written in v2_audit_log (never a password).
-- Undo: checks/undo/218_undo.sql

create table wholesale_v2.v2_estalon_console_people (desk_user uuid primary key references desk.users(id) on delete cascade, added_at timestamptz not null default now());
create table wholesale_v2.v2_estalon_paused (client text primary key, logins uuid[] not null default '{}', paused_by text, paused_at timestamptz not null default now());
alter table wholesale_v2.v2_estalon_console_people enable row level security;
alter table wholesale_v2.v2_estalon_paused enable row level security;
revoke all on wholesale_v2.v2_estalon_console_people, wholesale_v2.v2_estalon_paused from public, anon, authenticated;
insert into wholesale_v2.v2_estalon_console_people (desk_user)
select id from desk.users where name = 'Hadi Hamza' and role = 'owner' and disabled_at is null;
do $c$ begin if (select count(*) from wholesale_v2.v2_estalon_console_people) <> 1 then raise exception '218: expected exactly one Hadi'; end if; end $c$;

-- the companies (stores) of one client
create function wholesale_v2._con_wids(p_client text) returns setof text
language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  select w.wid from v2_wholesalers w where aistudio._company_of('wh:' || w.wid) = p_client $f$;

create function wholesale_v2._con_name(p_client text) returns text
language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  select coalesce((select name from desk.companies where id = p_client),
                  (select coalesce(nullif(brand, ''), name) from v2_wholesalers where 'wh:' || wid = p_client), p_client) $f$;

create function wholesale_v2._con_log(p_by text, p_action text, p_client text, p_details jsonb default '{}') returns void
language sql security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  insert into v2_audit_log (actor_label, action, target_type, target_id, details) values (p_by, 'console_' || p_action, 'estalon_client', p_client, coalesce(p_details, '{}')) $f$;

-- every client on one screen, worked out in one pass
create function wholesale_v2._con_list() returns jsonb
language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  with m as (select aistudio._month() d),
  st as materialized (select w.wid, aistudio._company_of('wh:' || w.wid) client from v2_wholesalers w),
  cl as materialized (select x.client label, aistudio._company_of(x.client) client from (select distinct client from aistudio.auto_jobs where source in ('desk', 'wholesale')) x),
  it as materialized (select c.client, i.id, i.plan_id, i.status, i.counted_month, coalesce(i.details->>'kind', '') kind, a.created_at
                        from aistudio.auto_jobs a join cl c on c.label = a.client join aistudio.auto_items i on i.auto_job = a.id where a.source in ('desk', 'wholesale')),
  us as (select client, count(*) filter (where counted_month = (select d from m) and status <> 'held' and kind <> 'colours') used,
                count(*) filter (where status = 'held') held, max(created_at) last from it group by 1),
  sp as (select client, sum(usd) usd from (
           select it.client, r.usd from aistudio.runs r join it on it.id = r.auto_item where r.usd is not null and aistudio._month(coalesce(r.finished_at, r.created_at)) = (select d from m)
           union all
           select it.client, p.usd from aistudio.plans p join it on it.plan_id = p.id where p.usd is not null and aistudio._month(coalesce(p.finished_at, p.created_at)) = (select d from m)) q group by 1),
  ks as (select company client from aistudio.caps where company not like 'wh:%' or company in (select client from st) union select client from st where client is not null union select client from us where client is not null)
  select jsonb_build_object('month', to_char((select d from m), 'FMMonth YYYY'), 'renews', to_char((select d from m) + interval '1 month', 'FMDD FMMonth'),
    'clients', coalesce(jsonb_agg(jsonb_build_object('client', k.client, 'name', _con_name(k.client), 'cap', coalesce(c.monthly_items, 0), 'set', c.company is not null,
        'used', coalesce(us.used, 0), 'held', coalesce(us.held, 0), 'usd', round(coalesce(sp.usd, 0), 2), 'last', us.last, 'paused', z.client is not null,
        'companies', (select coalesce(jsonb_agg(coalesce(nullif(w.brand, ''), w.name) order by w.created_at), '[]') from st join v2_wholesalers w on w.wid = st.wid where st.client = k.client),
        'logins', (select count(*) from st join v2_user_profiles p on p.wid = st.wid and p.role = 'wholesaler' where st.client = k.client))
      order by coalesce(us.used, 0) + coalesce(us.held, 0) desc, _con_name(k.client)), '[]'))
  from ks k left join aistudio.caps c on c.company = k.client left join us on us.client = k.client left join sp on sp.client = k.client left join v2_estalon_paused z on z.client = k.client $f$;

create function wholesale_v2._con_client(p_client text) returns jsonb
language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  with ws as materialized (select x wid from _con_wids(p_client) x),
  js as materialized (select a.id from aistudio.auto_jobs a where a.source in ('desk', 'wholesale') and a.client in
          (select q.client from (select distinct client from aistudio.auto_jobs) q where aistudio._company_of(q.client) = p_client))
  select (select x from jsonb_array_elements(_con_list()->'clients') x where x->>'client' = p_client) || jsonb_build_object(
    'can_rename', p_client like 'wh:%',
    'limit_by', (select set_by from aistudio.caps where company = p_client), 'limit_at', (select set_at from aistudio.caps where company = p_client),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object('wid', w.wid, 'name', coalesce(nullif(w.brand, ''), w.name), 'shop', 'website' = any (p.unlocks), 'on', 'desk' = any (p.unlocks),
                 'code', coalesce((select s.code_on_image from aistudio.auto_settings s where s.client = 'wh:' || w.wid), true)) order by w.created_at), '[]')
                 from ws join v2_wholesalers w on w.wid = ws.wid left join v2_plans p on p.code = w.plan_code),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', u.actor_label, 'username', replace(a.email, '@oggiwholesale.app', ''), 'company', coalesce(nullif(w.brand, ''), w.name),
                 'last_in', a.last_sign_in_at, 'off', coalesce(a.banned_until > now(), false), 'group', g.group_id is not null,
                 'main', case when g.group_id is null then u.id = (select x.id from v2_user_profiles x where x.wid = u.wid and x.role = 'wholesaler' order by x.created_at, x.id limit 1)
                              else exists (select 1 from v2_estalon_admins d where d.user_id = u.id and d.group_id = g.group_id) end) order by u.created_at), '[]')
                 from ws join v2_user_profiles u on u.wid = ws.wid and u.role = 'wholesaler' join auth.users a on a.id = u.id join v2_wholesalers w on w.wid = u.wid
                 left join v2_estalon_group_stores g on g.wid = u.wid),
    'months', (select coalesce(jsonb_agg(jsonb_build_object('month', to_char(d, 'Mon'), 'n', n) order by d), '[]') from (
                 select d::date d, (select count(*) from aistudio.auto_items i join js on js.id = i.auto_job where i.counted_month = d::date and i.status <> 'held' and coalesce(i.details->>'kind', '') <> 'colours') n
                   from generate_series(aistudio._month() - interval '5 months', aistudio._month(), interval '1 month') d) q),
    'log', (select coalesce(jsonb_agg(jsonb_build_object('at', l.created_at, 'by', l.actor_label, 'do', substr(l.action, 9), 'd', l.details) order by l.id desc), '[]')
              from (select * from v2_audit_log where target_type = 'estalon_client' and target_id = p_client order by id desc limit 30) l)) $f$;

-- a login for one company; the same rows the join link makes (v2_access_link_join)
create function wholesale_v2._con_login(p_wid text, p_name text, p_username text, p_password text) returns uuid
language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp' as $f$
declare u text := lower(btrim(coalesce(p_username, ''))); nm text := left(btrim(coalesce(p_name, '')), 80); mail text; v uuid := gen_random_uuid();
begin
  if nm = '' then raise exception 'no_name'; end if;
  if u !~ '^[a-z0-9][a-z0-9-]{2,29}$' then raise exception 'bad_username'; end if;
  if length(coalesce(p_password, '')) < 8 or octet_length(p_password) > 72 then raise exception 'bad_password'; end if;
  mail := u || '@oggiwholesale.app';
  if exists (select 1 from auth.users x where lower(x.email) = mail) or exists (select 1 from v2_wholesalers w where w.wid = u and w.wid <> p_wid) then raise exception 'username_taken'; end if;
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous,
    confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', mail, crypt(p_password, gen_salt('bf')), now(), now(), now(),
    '{"provider":"email","providers":["email"]}', '{"email_verified":true}', false, false, '', '', '', '', '', '', '', '');
  insert into auth.identities (id, user_id, provider, provider_id, identity_data, created_at, updated_at)
  values (gen_random_uuid(), v, 'email', v::text, jsonb_build_object('sub', v::text, 'email', mail, 'email_verified', true, 'phone_verified', false), now(), now());
  insert into v2_user_profiles (id, role, wid, wholesaler_name, actor_label)
  select v, 'wholesaler', w.wid, coalesce(nullif(w.brand, ''), w.name), nm from v2_wholesalers w where w.wid = p_wid;
  if not found then raise exception 'no_company'; end if;
  return v;
end $f$;

create function public.estalon_console(p_token text, p_do text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp' as $f$
declare u desk.users; me text; c text := p->>'client'; n int; old int; freed int := 0; w text; g text; nm text := left(btrim(regexp_replace(coalesce(p->>'name', ''), '[[:cntrl:][:space:]]+', ' ', 'g')), 40);
  usr text := lower(btrim(coalesce(p->>'username', ''))); r record; ids uuid[]; pid uuid; shop boolean := coalesce((p->>'shop')::boolean, false); st aistudio.auto_settings;
begin
  select x.* into u from desk.sessions s join desk.users x on x.id = s.user_id
   where s.token = coalesce(p_token, '') and s.expires_at > now() and x.disabled_at is null;
  if u.id is null then raise exception 'signed_out'; end if;
  if u.role <> 'owner' or not exists (select 1 from v2_estalon_console_people k where k.desk_user = u.id) then raise exception 'not_allowed'; end if;
  me := u.name;

  if p_do = 'list' then return _con_list() || jsonb_build_object('me', me); end if;

  if p_do in ('create', 'limit') then
    if coalesce(p->>'items', '') !~ '^[0-9]{1,6}$' or (p->>'items')::int > 100000 then raise exception 'bad_limit'; end if;
    n := (p->>'items')::int;
  end if;

  if p_do = 'create' then      -- a new client, or (with "client") the Estalon app for a client that only exists on the Desk, like Turbo
    if c is not null then
      if not exists (select 1 from desk.companies d where d.id = c) or exists (select 1 from _con_wids(c)) then raise exception 'has_app'; end if;
      nm := _con_name(c);
    elsif length(nm) < 2 then raise exception 'no_name';
    elsif exists (select 1 from v2_wholesalers x where lower(coalesce(nullif(x.brand, ''), x.name)) = lower(nm)) or exists (select 1 from desk.companies d where lower(d.name) = lower(nm)) then raise exception 'name_taken'; end if;
    if usr !~ '^[a-z0-9][a-z0-9-]{2,29}$' then raise exception 'bad_username'; end if;
    if length(coalesce(p->>'password', '')) < 8 or octet_length(p->>'password') > 72 then raise exception 'bad_password'; end if;
    if exists (select 1 from auth.users x where lower(x.email) = usr || '@oggiwholesale.app') or exists (select 1 from v2_wholesalers x where x.wid = usr) or exists (select 1 from public.wholesalers x where x.wid = usr)
       or exists (select 1 from desk.brands b where b.id = usr) or exists (select 1 from desk.companies d where d.id in (usr, 'wh-' || usr) and d.id is distinct from c) then raise exception 'username_taken'; end if;
    select * into r from _create_wholesaler(usr, nm, p->>'password');
    if not coalesce(r.ok, false) then raise exception 'other: %', r.error; end if;
    w := usr;
    update v2_wholesalers x set plan_code = case when shop then 'desk_website' else 'desk_only' end, active = shop, owner_notes = 'Made in the Estalon console' where x.wid = w;      -- Estalon only = hidden, not a shop (like Orca)
    if not shop then update public.wholesalers x set active = false where x.wid = w; end if;
    if nullif(btrim(p->>'person'), '') is not null then update v2_user_profiles x set actor_label = left(btrim(p->>'person'), 80) where x.wid = w; end if;
    if c is not null then
      perform _ensure_desk_link(w);
      update v2_desk_links l set company = c, cap_key = c, brand = (select min(b.id) from desk.brands b where b.company_id = c having count(*) = 1) where l.wid = w;
      update desk.users x set company = c where x.login = 'estalon-' || w;
      delete from desk.companies d where d.id = 'wh-' || w and d.id <> c and not exists (select 1 from desk.users x where x.company = d.id);
      perform aistudio._ensure_wh_settings(w);
      select * into st from aistudio.auto_settings s where s.client not like 'wh:%' and s.client not like 'TEST%' and aistudio._company_of(s.client) = c order by s.enabled desc, s.client limit 1;
      if st.client is not null then update aistudio.auto_settings s set style_doc = st.style_doc, code_on_image = st.code_on_image where s.client = 'wh:' || w; end if;      -- keeps its look
    else c := 'wh:' || w; end if;
    if aistudio._company_of('wh:' || w) is distinct from c then raise exception 'other: the limit would land on another client'; end if;
    select monthly_items into old from aistudio.caps where company = c;
    insert into aistudio.caps (company, monthly_items, set_by, set_at) values (c, n, me, now()) on conflict (company) do update set monthly_items = excluded.monthly_items, set_by = excluded.set_by, set_at = now();
    if n > coalesce(old, 0) then freed := aistudio.cap_release(c); end if;
    perform _con_log(me, 'created', c, jsonb_build_object('name', nm, 'username', usr, 'items', n, 'shop', shop));
    return jsonb_build_object('client', c, 'username', usr, 'started', freed);
  end if;

  if c is null or not (exists (select 1 from aistudio.caps where company = c) or exists (select 1 from desk.companies d where d.id = c) or exists (select 1 from _con_wids(c))) then raise exception 'no_client'; end if;

  if p_do = 'client' then null;

  elsif p_do = 'limit' then
    select monthly_items into old from aistudio.caps where company = c;
    insert into aistudio.caps (company, monthly_items, set_by, set_at) values (c, n, me, now()) on conflict (company) do update set monthly_items = excluded.monthly_items, set_by = excluded.set_by, set_at = now();
    if n > coalesce(old, 0) and not exists (select 1 from v2_estalon_paused z where z.client = c) then freed := aistudio.cap_release(c); end if;      -- what was waiting starts, as on the Desk
    perform _con_log(me, 'limit', c, jsonb_build_object('from', coalesce(old, 0), 'to', n, 'started', freed));

  elsif p_do = 'login_add' then
    w := p->>'wid';
    if w is null or not exists (select 1 from _con_wids(c) x where x = w) then raise exception 'no_company'; end if;
    if exists (select 1 from v2_estalon_paused z where z.client = c) then raise exception 'is_paused'; end if;
    perform _con_login(w, p->>'name', usr, p->>'password');
    perform _con_log(me, 'login_added', c, jsonb_build_object('username', usr, 'name', p->>'name'));

  elsif p_do in ('login_password', 'login_off', 'login_on', 'login_main') then
    select x.id, x.wid, replace(a.email, '@oggiwholesale.app', '') uname into r from v2_user_profiles x join auth.users a on a.id = x.id
     where x.id::text = p->>'login' and x.role = 'wholesaler' and x.wid in (select _con_wids(c));
    if r.id is null then raise exception 'no_login'; end if;
    pid := r.id;
    if p_do = 'login_password' then
      if length(coalesce(p->>'password', '')) < 8 or octet_length(p->>'password') > 72 then raise exception 'bad_password'; end if;
      update auth.users a set encrypted_password = crypt(p->>'password', gen_salt('bf')), updated_at = now() where a.id = pid;
      delete from auth.sessions s where s.user_id = pid;      -- whoever still has the old one is signed out
    elsif p_do = 'login_off' then
      update auth.users a set banned_until = '2999-01-01' where a.id = pid;
      delete from auth.sessions s where s.user_id = pid;
    elsif p_do = 'login_on' then
      if exists (select 1 from v2_estalon_paused z where z.client = c) then raise exception 'is_paused'; end if;
      update auth.users a set banned_until = null where a.id = pid;
    else
      select x.group_id into g from v2_estalon_group_stores x where x.wid = r.wid;
      if g is null then raise exception 'one_company'; end if;
      if coalesce((p->>'on')::boolean, false) then insert into v2_estalon_admins (user_id, group_id) values (pid, g) on conflict do nothing;
      else
        if not exists (select 1 from v2_estalon_admins d where d.group_id = g and d.user_id <> pid) then raise exception 'last_main'; end if;
        delete from v2_estalon_admins d where d.user_id = pid and d.group_id = g;
      end if;
    end if;
    perform _con_log(me, p_do, c, jsonb_build_object('username', r.uname) || case when p_do = 'login_main' then jsonb_build_object('on', p->'on') else '{}' end);

  elsif p_do = 'company_add' then
    if length(nm) < 2 then raise exception 'no_name'; end if;
    perform pg_advisory_xact_lock(hashtext('estalon-console-company:' || c));
    select x.group_id into g from v2_estalon_group_stores x where x.wid in (select _con_wids(c)) order by x.sort limit 1;
    select x.wid into w from v2_wholesalers x left join v2_desk_links l on l.wid = x.wid where x.wid in (select _con_wids(c)) order by (x.wid = g) desc nulls last, exists (select 1 from v2_user_profiles q where q.wid = x.wid) desc, x.created_at limit 1;
    if w is null then raise exception 'no_app'; end if;
    if exists (select 1 from v2_wholesalers x where x.wid in (select _con_wids(c)) and lower(coalesce(nullif(x.brand, ''), x.name)) = lower(nm)) then raise exception 'name_taken'; end if;
    if g is null then      -- its first company beside its own store: now it is a group (as v2_estalon_company_add does)
      g := w;
      insert into v2_estalon_groups (id, name) values (g, _con_name(c));
      insert into v2_estalon_group_stores (wid, group_id, sort) values (w, g, 1);
      insert into v2_estalon_admins (user_id, group_id) select x.id, g from v2_user_profiles x where x.wid = w and x.role = 'wholesaler' order by x.created_at, x.id limit 1;
    end if;
    w := _est_company_make(g, nm, w);
    if aistudio._company_of('wh:' || w) is distinct from c then raise exception 'other: the company would land on another client'; end if;
    perform _con_log(me, 'company_added', c, jsonb_build_object('name', nm));

  elsif p_do = 'rename' then      -- only a client that stands alone: Orca, Square and Turbo are found by their name in other places
    if c not like 'wh:%' then raise exception 'fixed_name'; end if;
    if length(nm) < 2 then raise exception 'no_name'; end if;
    w := substr(c, 4);
    if exists (select 1 from v2_wholesalers x where x.wid <> w and lower(coalesce(nullif(x.brand, ''), x.name)) = lower(nm)) or exists (select 1 from desk.companies d where d.id <> 'wh-' || w and lower(d.name) = lower(nm)) then raise exception 'name_taken'; end if;
    perform _con_log(me, 'renamed', c, jsonb_build_object('from', _con_name(c), 'to', nm));
    update v2_wholesalers x set brand = nm, name = nm where x.wid = w;
    update public.wholesalers x set brand = nm, name = nm where x.wid = w;
    update v2_user_profiles x set wholesaler_name = nm where x.wid = w;
    update desk.companies d set name = nm where d.id = 'wh-' || w;

  elsif p_do = 'code' then      -- the item code printed on the images, per company
    w := p->>'wid';
    if w is null or not exists (select 1 from _con_wids(c) x where x = w) then raise exception 'no_company'; end if;
    perform aistudio._ensure_wh_settings(w);
    update aistudio.auto_settings s set code_on_image = coalesce((p->>'on')::boolean, true), updated_at = now() where s.client = 'wh:' || w;
    perform _con_log(me, 'code', c, jsonb_build_object('company', (select coalesce(nullif(x.brand, ''), x.name) from v2_wholesalers x where x.wid = w), 'on', p->'on'));

  elsif p_do = 'pause' then      -- nobody of this client gets in; nothing is deleted, the limit stays
    if exists (select 1 from v2_estalon_paused z where z.client = c) then raise exception 'is_paused'; end if;
    select coalesce(array_agg(a.id), '{}') into ids from v2_user_profiles x join auth.users a on a.id = x.id
     where x.role = 'wholesaler' and x.wid in (select _con_wids(c)) and coalesce(a.banned_until <= now(), true);
    if cardinality(ids) = 0 then raise exception 'no_app'; end if;
    insert into v2_estalon_paused (client, logins, paused_by) values (c, ids, me);
    update auth.users a set banned_until = '2999-01-01' where a.id = any (ids);
    delete from auth.sessions s where s.user_id = any (ids);
    perform _con_log(me, 'paused', c, jsonb_build_object('logins', cardinality(ids)));

  elsif p_do = 'resume' then      -- exactly the logins the pause closed; one that was off before stays off
    delete from v2_estalon_paused z where z.client = c returning z.logins into ids;
    if ids is null then raise exception 'not_paused'; end if;
    update auth.users a set banned_until = null where a.id = any (ids);
    perform _con_log(me, 'resumed', c);

  else raise exception 'unknown'; end if;

  return _con_client(c) || jsonb_build_object('started', freed);
end $f$;

revoke execute on function wholesale_v2._con_wids(text), wholesale_v2._con_name(text), wholesale_v2._con_log(text, text, text, jsonb), wholesale_v2._con_list(), wholesale_v2._con_client(text),
  wholesale_v2._con_login(text, text, text, text) from public, anon, authenticated;
revoke execute on function public.estalon_console(text, text, jsonb) from public;
grant execute on function public.estalon_console(text, text, jsonb) to anon, authenticated;
