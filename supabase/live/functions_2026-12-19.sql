-- EVERY FUNCTION OF wholesale_v2 AS IT WAS LIVE ON 19 DEC 2026, 15:40 BEIRUT, word for word, before migration 192.
-- A picture of the database, not a migration: never run the whole file. Use it to read what was live, or to copy one function back.
-- 89 of these differ in the text from the last file that made them, because many migrations changed a function in place.

-- wholesale_v2._access_link(text,text,boolean)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._access_link(p_wid text, p_role text, p_new boolean DEFAULT false)
 RETURNS wholesale_v2.v2_access_links
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare l wholesale_v2.v2_access_links;
begin
  perform pg_advisory_xact_lock(hashtext('access|' || p_wid || '|' || p_role));
  if p_new then
    update v2_access_links set revoked_at = now() where wid = p_wid and kind = 'role' and role = p_role and revoked_at is null;
  end if;
  select * into l from v2_access_links where wid = p_wid and kind = 'role' and role = p_role
     and revoked_at is null and uses < max_uses and expires_at > now() order by created_at desc limit 1;
  if l.id is null then
    insert into v2_access_links (wid, kind, role, max_uses, expires_at, created_by)
    values (p_wid, 'role', p_role, case p_role when 'owner' then 1 else 10 end,
            now() + case p_role when 'owner' then interval '7 days' else interval '30 days' end, auth.uid())
    returning * into l;
  end if;
  return l;
end $function$;

-- wholesale_v2._cat_info(text,uuid)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._cat_info(p_wid text, p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  with recursive up as (select c.*, 0 d from v2_store_categories c where c.id = p_id and c.wid = p_wid
                        union all select c.*, up.d + 1 from v2_store_categories c join up on c.id = up.parent where up.d < 8),
  p as (select up.*, row_number() over (order by d desc) lvl from up),
  t as (select p.*, string_agg(slug, '-') over (order by lvl) tag, bool_or(base is null) over (order by lvl) own, string_agg(name, ' · ' ) over (order by lvl) title from p)
  select case when count(*) = 0 then null else jsonb_build_object('id', p_id, 'path', jsonb_agg(name order by lvl), 'label', string_agg(name, ' · ' order by lvl),
      'gender', max(case when lvl = 1 and base in ('men', 'women', 'kids') then initcap(base) end),
      'dept', (array_agg(base order by lvl desc) filter (where base in ('clothing', 'shoes', 'accessories')))[1],
      'tags', coalesce(jsonb_agg(jsonb_build_object('tag', 'cat-' || tag, 'title', title, 'name', name, 'level', lvl,
                 'parent', (select case when q.own then 'cat-' || q.tag else q.tag end from t q where q.lvl = t.lvl - 1)) order by lvl) filter (where own), '[]'::jsonb)) end from t
$function$;

-- wholesale_v2._cats_seed(text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._cats_seed(p_wid text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
begin
  if exists (select 1 from v2_store_categories where wid = p_wid) then return; end if;
  perform pg_advisory_xact_lock(hashtext('store-categories'), hashtext(p_wid));
  if exists (select 1 from v2_store_categories where wid = p_wid) then return; end if;
  insert into v2_store_categories (wid, base, name, slug, sort) values (p_wid, 'men', 'Men', 'men', 1), (p_wid, 'women', 'Women', 'women', 2), (p_wid, 'kids', 'Kids', 'kids', 3);
  if exists (select 1 from aistudio.auto_settings s where s.client = 'wh:' || p_wid and s.auto_live) then
    insert into v2_store_categories (wid, parent, base, name, slug, sort)
      select p_wid, c.id, x.b, initcap(x.b), x.b, x.n from v2_store_categories c, (values ('clothing', 1), ('shoes', 2), ('accessories', 3)) x(b, n) where c.wid = p_wid and c.parent is null;
  end if;
end $function$;

-- wholesale_v2._cats_wid()   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._cats_wid()
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := v2_my_wid();
begin
  if w is null or coalesce(v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return w;
end $function$;

-- wholesale_v2._colour_runs(text,text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._colour_runs(p_wid text, p_code text)
 RETURNS TABLE(run bigint, slot text, colour text, url text, out_path text, fstatus text, item bigint, batch bigint, channel text, src text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  select r.id, r.slot, r.colour, r.pub_path, r.out_path, f.status, i.id, a.id, a.channel, a.source
    from aistudio.runs r join aistudio.auto_items i on i.id = r.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
    join desk.job_files f on f.id = r.job_file_id
   where i.code = p_code and f.status not in ('replaced', 'removed') and r.slot in ('main', 'colour', 'hero', 'worn')
     and (a.wid = p_wid or (a.source = 'desk' and aistudio._company_of(a.client) = aistudio._company_of('wh:' || p_wid)))
$function$;

-- wholesale_v2._colour_state(text,text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._colour_state(p_wid text, p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare st aistudio.auto_settings; sp aistudio.shopify_products; live boolean; out jsonb; pid uuid;
begin
  select * into st from aistudio.auto_settings where client = 'wh:' || p_wid;
  live := coalesce(st.auto_live, false) and st.shopify_shop is not null;
  if live then select * into sp from aistudio.shopify_products where shop = st.shopify_shop and code = p_code; end if;
  if not live then
    select id into pid from v2_products where wid = p_wid and upper(regexp_replace(coalesce(source_ref, ''), '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'))
     order by archived, created_at desc limit 1;
  end if;
  with names as (
    select v->>'color_name' as c, sum(greatest(coalesce((v->>'available')::numeric, 0), 0)) as stock, min(o) as o
      from orcashop.items x, jsonb_array_elements(coalesce(x.data->'data'->'variants', '[]'::jsonb)) with ordinality t(v, o)
     where live and x.code = p_code and coalesce(v->>'color_name', '') <> '' group by 1
    union all
    select v.extra_attrs->>'color', null, min(extract(epoch from v.created_at))::bigint from v2_product_variants v
     where not live and v.product_id = pid and not v.archived and coalesce(v.extra_attrs->>'color', '') <> '' group by 1
  ), runs as (
    select r.*, row_number() over (partition by lower(r.colour) order by (r.fstatus = 'approved') desc, r.run desc) k from wholesale_v2._colour_runs(p_wid, p_code) r where r.colour is not null
  ), going as (
    select distinct lower(r.colour) c from aistudio.runs r join aistudio.auto_items i on i.id = r.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
     where i.code = p_code and a.wid = p_wid and r.colour is not null and r.status in ('queued', 'running')
  ), all_names as (
    select c, stock, o from names
    union all
    select r.colour, null, 1000000 + r.run from runs r where r.k = 1 and not exists (select 1 from names n where lower(n.c) = lower(r.colour))
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', a.c, 'stock', a.stock, 'url', r.url, 'run', r.run, 'batch', r.batch,
      'state', case when g.c is not null then 'making'
                    when r.fstatus in ('review', 'changes') then 'review'
                    when r.fstatus = 'approved' then 'have'
                    when live and exists (select 1 from jsonb_object_keys(coalesce(sp.colours->'have', '{}'::jsonb)) k where lower(k) = lower(a.c)) then 'have'
                    when not live and exists (select 1 from aistudio.plans pl join aistudio.auto_items i on i.plan_id = pl.id join aistudio.auto_jobs j on j.id = i.auto_job,
                           jsonb_array_elements(coalesce(pl.plan->'facts'->'colourways', '[]'::jsonb)) cw where i.code = p_code and j.wid = p_wid and lower(cw->>'name') = lower(a.c)) then 'have'
                    when not live and not exists (select 1 from wholesale_v2._colour_runs(p_wid, p_code))
                         and exists (select 1 from v2_product_variants v where v.product_id = pid and v.extra_attrs->>'color' = a.c and v.image_url is not null) then 'have'
                    else 'missing' end)) order by a.o)
    into out from all_names a left join runs r on r.k = 1 and lower(r.colour) = lower(a.c) left join going g on g.c = lower(a.c);
  return coalesce(out, '[]'::jsonb);
end $function$;

-- wholesale_v2._colour_wid()   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._colour_wid()
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid();
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return w;
end $function$;

-- wholesale_v2._create_wholesaler(text,text,text,text,text,text,text,text,text,text[],text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._create_wholesaler(p_handle text, p_brand text, p_password text, p_name text DEFAULT NULL::text, p_industry text DEFAULT NULL::text, p_location text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_currency text DEFAULT '$'::text, p_categories text[] DEFAULT '{}'::text[], p_notes text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, error text, wid text, login_email text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid text; v_login text; v_uid uuid := gen_random_uuid();
  v_cat text; v_catid uuid;
begin

  v_wid := lower(trim(coalesce(p_handle, '')));
  if v_wid !~ '^[a-z0-9][a-z0-9-]{1,29}$' then
    return query select false,
      'Handle must be 2-30 characters, lowercase letters, numbers or hyphens, e.g. "square"',
      null::text, null::text;
    return;
  end if;

  if coalesce(trim(p_brand), '') = '' then
    return query select false, 'Brand name is required', null::text, null::text;
    return;
  end if;

  if length(coalesce(p_password, '')) < 8 then
    return query select false, 'Password must be at least 8 characters', null::text, null::text;
    return;
  end if;

  v_login := v_wid || '@oggiwholesale.app';

  if exists (select 1 from public.wholesalers w where w.wid = v_wid)
     or exists (select 1 from wholesale_v2.v2_wholesalers w where w.wid = v_wid) then
    return query select false, format('The handle "%s" is already taken', v_wid), null::text, null::text;
    return;
  end if;

  if exists (select 1 from auth.users u where lower(u.email) = v_login) then
    return query select false, format('A login for %s already exists', v_login), null::text, null::text;
    return;
  end if;

  insert into auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous,
    confirmation_token, recovery_token, email_change, email_change_token_new,
    email_change_token_current, phone_change, phone_change_token, reauthentication_token
  ) values (
    v_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
    v_login, extensions.crypt(p_password, extensions.gen_salt('bf')),
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"email_verified":true}'::jsonb,
    false, false,
    '', '', '', '', '', '', '', ''
  );

  insert into auth.identities (
    id, user_id, provider, provider_id, identity_data, created_at, updated_at, last_sign_in_at
  ) values (
    gen_random_uuid(), v_uid, 'email', v_uid::text,
    jsonb_build_object('sub', v_uid::text, 'email', v_login,
                       'email_verified', true, 'phone_verified', false),
    now(), now(), null
  );

  insert into public.wholesalers (wid, brand, name, currency, active, owner_phone)
  values (v_wid, trim(p_brand), coalesce(nullif(trim(p_name), ''), trim(p_brand)),
          coalesce(nullif(trim(p_currency), ''), '$'), true, nullif(trim(p_phone), ''));

  insert into wholesale_v2.v2_wholesalers
    (wid, brand, name, currency, active, industry, location,
     contact_phone, contact_email, owner_notes, created_by)
  values
    (v_wid, trim(p_brand), coalesce(nullif(trim(p_name), ''), trim(p_brand)),
     coalesce(nullif(trim(p_currency), ''), '$'), true,
     nullif(trim(p_industry), ''), nullif(trim(p_location), ''),
     nullif(trim(p_phone), ''), nullif(trim(p_email), ''),
     nullif(trim(p_notes), ''), auth.uid());

  -- ===== THE FIX (migration 043) =====
  insert into wholesale_v2.v2_locations (wid, name, is_default, archived)
  values (v_wid, 'Main Warehouse', true, false);
  -- ===================================

  insert into public.profiles (id, role, wid) values (v_uid, 'wholesaler', v_wid)
    on conflict (id) do update set role = 'wholesaler', wid = excluded.wid;

  insert into wholesale_v2.v2_user_profiles (id, role, wid, wholesaler_name, actor_label)
  values (v_uid, 'wholesaler', v_wid, trim(p_brand), trim(p_brand))
    on conflict (id) do update
      set role = 'wholesaler', wid = excluded.wid,
          wholesaler_name = excluded.wholesaler_name, actor_label = excluded.actor_label;

  foreach v_cat in array coalesce(p_categories, '{}')
  loop
    if coalesce(trim(v_cat), '') = '' then continue; end if;
    select c.id into v_catid from wholesale_v2.v2_categories c
      where lower(c.name) = lower(trim(v_cat));
    if v_catid is null then
      insert into wholesale_v2.v2_categories (name) values (trim(v_cat)) returning id into v_catid;
    end if;
    insert into wholesale_v2.v2_wholesaler_categories (wid, category_id)
      values (v_wid, v_catid) on conflict do nothing;
    v_catid := null;
  end loop;

  return query select true, ''::text, v_wid, v_login;
end;
$function$;

-- wholesale_v2._desk_link(text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._desk_link(p_wid text)
 RETURNS wholesale_v2.v2_desk_links
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  select * from wholesale_v2.v2_desk_links where wid = p_wid
$function$;

-- wholesale_v2._ensure_desk_link(text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._ensure_desk_link(p_wid text)
 RETURNS wholesale_v2.v2_desk_links
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'desk', 'extensions', 'pg_temp'
AS $function$
declare lk wholesale_v2.v2_desk_links; wbrand text; wphone text; cid text; duid uuid;
begin
  select * into lk from wholesale_v2.v2_desk_links where wid = p_wid;
  if lk.wid is not null and lk.company is not null and lk.desk_user is not null then return lk; end if;
  select coalesce(nullif(v.brand, ''), v.name, v.wid), v.contact_phone into wbrand, wphone from wholesale_v2.v2_wholesalers v where v.wid = p_wid;
  if wbrand is null then raise exception 'unknown_store'; end if;
  perform pg_advisory_xact_lock(hashtext('estalon-desk-link:' || p_wid));
  select * into lk from wholesale_v2.v2_desk_links where wid = p_wid;
  cid := coalesce(lk.company, 'wh-' || regexp_replace(lower(p_wid), '[^a-z0-9-]', '-', 'g'));
  insert into desk.companies (id, name) values (cid, wbrand) on conflict (id) do nothing;
  duid := lk.desk_user;
  if duid is null then
    select u.id into duid from desk.users u where u.login = 'estalon-' || p_wid;
    if duid is null then
      insert into desk.users (name, login, pass_hash, role, company, phone, lang)
      values (wbrand || ' (Estalon app)', 'estalon-' || p_wid, extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')),
              'client', cid, case when nullif(btrim(wphone), '') is not null and not exists (select 1 from desk.users x where x.phone = btrim(wphone))
                   then btrim(wphone) else 'estalon-app:' || p_wid end, 'en')
      returning id into duid;
    end if;
  end if;
  insert into wholesale_v2.v2_desk_links (wid, company, brand, desk_user) values (p_wid, cid, lk.brand, duid)
  on conflict (wid) do update set company = coalesce(v2_desk_links.company, excluded.company),
                                  desk_user = coalesce(v2_desk_links.desk_user, excluded.desk_user);
  select * into lk from wholesale_v2.v2_desk_links where wid = p_wid;
  return lk;
end $function$;

-- wholesale_v2._est_delivered(bigint)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._est_delivered(p_file bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  select exists (select 1 from wholesale_v2.v2_estalon_deliveries d where d.file_id = p_file)
      or exists (select 1 from desk.wa_sends s where s.file_key = p_file::text and s.status in ('sent', 'sending'))
      or exists (select 1 from desk.send_requests q where q.status <> 'failed'
                  and q.files @> jsonb_build_array(jsonb_build_object('file_id', p_file)));
$function$;

-- wholesale_v2._est_state(bigint,text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._est_state(p_file bigint, p_channel text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare f desk.job_files; pub text;
begin
  select * into f from desk.job_files where id = p_file;
  if f.id is null then return 'review'; end if;
  if f.status = 'approved' then
    if coalesce(p_channel, 'store') = 'store' then
      select p.status into pub from aistudio.auto_publish p where p.job_file_id = f.id order by p.id desc limit 1;
      return case when pub = 'done' then 'delivered' else 'sending' end;
    elsif p_channel = 'whatsapp' then
      if exists (select 1 from desk.wa_sends s where s.file_key = f.id::text and s.status = 'sent') then return 'delivered'; end if;
      return case when wholesale_v2._est_delivered(f.id) then 'sending' else 'approved' end;
    else
      return case when exists (select 1 from wholesale_v2.v2_estalon_deliveries d where d.file_id = f.id) then 'delivered' else 'approved' end;
    end if;
  end if;
  if f.status = 'changes' then
    if exists (select 1 from aistudio.runs r where r.redo_of_file = f.id and r.status in ('queued', 'running'))
       or exists (select 1 from desk.file_notes n where n.file_id = f.id and n.kind = 'changes' and n.status = 'open'
                    and n.created_at > now() - interval '5 minutes'
                    and not exists (select 1 from aistudio.runs r where r.redo_note_id = n.id and r.status = 'failed'))
    then return 'redoing'; end if;
    return 'changes';
  end if;
  return 'review';
end $function$;

-- wholesale_v2._my_account(uuid,uuid)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._my_account(p_account_id uuid, p_client_id uuid DEFAULT NULL::uuid)
 RETURNS wholesale_v2.v2_portal_accounts
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare a wholesale_v2.v2_portal_accounts; v_wid text;
begin
  if p_account_id is null and p_client_id is not null then
    select c.wid into v_wid from v2_clients c where c.id = p_client_id;
    if v_wid is null or not (v2_is_owner() or coalesce(v2_my_wid() = v_wid, false)) then return null; end if;
    select x.id into p_account_id from v2_portal_accounts x where x.client_id = p_client_id and x.role = 'buyer' order by x.active desc, x.created_at limit 1;
    if p_account_id is null then p_account_id := v2_client_buyer_account(p_client_id); end if;   -- a customer who never had a sign-in gets one
  end if;
  select * into a from v2_portal_accounts x where x.id = p_account_id and x.username <> '__store_preview';
  if a.id is null or not (v2_is_owner() or coalesce(v2_my_wid() = a.wid, false)) then return null; end if;
  return a;
end $function$;

-- wholesale_v2._photo_act(text,bigint,text,text,text,text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._photo_act(p_wid text, p_file bigint, p_kind text, p_text text, p_b64 text, p_mime text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare lk wholesale_v2.v2_desk_links := wholesale_v2._desk_link(p_wid); u desk.users; j desk.jobs;
begin
  select jb.* into j from desk.jobs jb join desk.job_files f on f.job_id = jb.id where f.id = p_file;
  if lk.wid is not null then
    select * into u from desk.users where id = lk.desk_user and disabled_at is null;
    if u.id is not null and desk._client_can_see(u, j) then
      return desk._file_act(u, 'client', p_file, p_kind, p_text, p_b64, p_mime, null, null);
    end if;
  end if;
  select * into u from desk.users where login = 'wholesale-app';
  return desk._file_act(u, 'team', p_file, p_kind, p_text, p_b64, p_mime, null, null);
end $function$;

-- wholesale_v2._photo_file(text,bigint)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._photo_file(p_wid text, p_run bigint)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  select x.job_file_id
    from aistudio.runs x
    join aistudio.auto_items i on i.id = x.auto_item
    join aistudio.auto_jobs a on a.id = i.auto_job
   where x.id = p_run and x.job_file_id is not null
     and (   (a.source = 'wholesale' and a.wid = p_wid)
          or (a.source = 'desk' and exists (select 1 from aistudio.auto_settings s where s.client = a.client and s.wid = p_wid)))
$function$;

-- wholesale_v2._record_generation_quote(text,bigint,bigint,integer,text,integer)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._record_generation_quote(p_wid text, p_desk_job bigint, p_auto_job bigint, p_n integer, p_code text, p_images integer)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  insert into wholesale_v2.v2_generation_charges (wid, desk_job, auto_job, item_n, code, images, price, currency)
  select p_wid, p_desk_job, p_auto_job, p_n, coalesce(p_code, ''), greatest(coalesce(p_images, 1), 1),
         wholesale_v2.v2_generation_quote(p_images), g.currency
    from wholesale_v2.v2_generation_pricing g limit 1;
$function$;

-- wholesale_v2._sg_identity()   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._sg_identity()
 RETURNS TABLE(out_user uuid, out_name text, out_company text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); lk wholesale_v2.v2_desk_links;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'signed_out'; end if;
  lk := wholesale_v2._ensure_desk_link(w);
  return query select lk.desk_user,
    coalesce((select coalesce(nullif(v.brand, ''), v.name) from wholesale_v2.v2_wholesalers v where v.wid = w), w), lk.company;
end $function$;

-- wholesale_v2._submit_for_client(text,uuid,uuid,jsonb,uuid,text,text,uuid,boolean,numeric)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._submit_for_client(p_wid text, p_client_id uuid, p_location_id uuid, p_lines jsonb, p_catalog_id uuid, p_notes text, p_by text, p_by_account uuid, p_may_price boolean, p_max_pct numeric)
 RETURNS wholesale_v2.v2_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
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
      update v2_order_items set list_price = nullif(r.unit_price, 0), unit_price = v_new, line_total = round(v_new * r.qty, 2) where id = r.id;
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

-- wholesale_v2._t_product_in_store()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2._t_product_in_store()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
begin
  insert into v2_catalog_products (catalog_id, product_id) select c.id, new.id from v2_catalogs c where c.wid = new.wid and c.is_default on conflict do nothing;
  insert into v2_catalog_products (catalog_id, product_id, sort_order)
  select sc.catalog_id, new.id, 0 from v2_storefronts s join v2_storefront_catalogs sc on sc.storefront_id = s.id where s.wid = new.wid and s.is_main on conflict do nothing;
  return new;
end $function$;

-- wholesale_v2.v2__catalog_pack_rows(uuid)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__catalog_pack_rows(p_catalog_id uuid)
 RETURNS TABLE(pack_id uuid, pack_name text, pack_color text, source text, product_id uuid, component_id uuid, variant_id uuid, qty_per_pack integer, sku text, unit_price numeric, extra_attrs jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select
    d.id, d.name, d.color, d.source, d.product_id,
    c.id, c.variant_id, c.qty_per_pack,
    v.sku, v.price, v.extra_attrs
  from wholesale_v2.v2_catalog_products cp
  join wholesale_v2.v2_products p
    on p.id = cp.product_id and not p.archived
  join wholesale_v2.v2_pack_definitions d
    on d.product_id = p.id and not d.archived
  -- LEFT JOIN on components for the same reason 080 left-joins variants: a
  -- pack whose components have not been written yet must come back as a pack
  -- with nothing in it, not vanish. A vanished pack looks exactly like the bug
  -- above -- "cannot be ordered" -- and would be indistinguishable from it.
  left join wholesale_v2.v2_pack_components c
    on c.pack_id = d.id
  left join wholesale_v2.v2_product_variants v
    on v.id = c.variant_id and not v.archived
  where cp.catalog_id = p_catalog_id
  -- Packs newest first (matching the order the app has always shown), then
  -- components by size so a box reads S/M/L rather than in insertion order.
  order by d.created_at desc, d.id, (v.extra_attrs->>'size'), c.id;
$function$;

-- wholesale_v2.v2__catalog_rows(uuid)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__catalog_rows(p_catalog_id uuid)
 RETURNS TABLE(product_id uuid, product_name text, description text, category text, created_at timestamp with time zone, selling_model text, ratio_curve jsonb, moq_qty integer, moq_reorder_qty integer, base_unit integer, moq_per_colour integer, catalog_only boolean, highlighted boolean, sort_order integer, variant_id uuid, sku text, price numeric, compare_at_price numeric, retail_price numeric, extra_attrs jsonb, variant_moq_qty integer, barcode text, image_url text, images jsonb, total_on_hand numeric, total_reserved numeric, total_available numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select
    p.id, p.name, p.description, p.category, p.created_at,
    p.selling_model, p.ratio_curve, 1, null::integer,
    p.base_unit, null::integer, p.catalog_only,
    cp.highlighted, cp.sort_order,
    v.id, v.sku, v.price, v.compare_at_price, v.retail_price,
    v.extra_attrs, 1, v.barcode, v.image_url, v.images,
    -- Cast, do not inherit: v2_inventory_by_variant aggregates an INTEGER
    -- column, so sum() returns bigint. See 080 for the full note.
    inv.total_on_hand::numeric,
    inv.total_reserved::numeric,
    inv.total_available::numeric
  from wholesale_v2.v2_catalog_products cp
  join wholesale_v2.v2_products p
    on p.id = cp.product_id and not p.archived
  -- ⚠️ LEFT JOIN: a catalog_only product, or one whose colours are not added
  -- yet, must still APPEAR (un-orderable) rather than vanish. See 080.
  left join wholesale_v2.v2_product_variants v
    on v.product_id = p.id and not v.archived
  -- ⚠️ v2_inventory_by_variant, never v2_inventory_balances -- the table's
  -- qty_reserved counter ignores expires_at. That is the 20 Aug leak.
  left join wholesale_v2.v2_inventory_by_variant inv
    on inv.variant_id = v.id
  where cp.catalog_id = p_catalog_id
  order by cp.highlighted desc, cp.sort_order, cp.added_at, v.id;
$function$;

-- wholesale_v2.v2__catalog_tier_rows(uuid)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__catalog_tier_rows(p_catalog_id uuid)
 RETURNS TABLE(product_id uuid, min_qty integer, unit_price numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select t.product_id, t.min_qty, t.unit_price
  from wholesale_v2.v2_catalog_products cp
  join wholesale_v2.v2_products p
    on p.id = cp.product_id and not p.archived
  join wholesale_v2.v2_pricing_tiers t
    on t.product_id = p.id
  where cp.catalog_id = p_catalog_id
  order by t.product_id, t.min_qty;
$function$;

-- wholesale_v2.v2__image_kind(text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__image_kind(p_url text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_temp'
AS $function$
  select coalesce(substring(p_url from '/(main|hero|worn|closeup|colours|colour|creative)-[0-9]+\.[A-Za-z0-9]+$'), 'photo');
$function$;

-- wholesale_v2.v2__link_picture(uuid,text,text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__link_picture(p_product uuid, p_url text, p_colour text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare n int;
begin
  update v2_product_variants v
     set images = coalesce(v.images, '[]'::jsonb) - p_url,
         image_url = case when v.image_url = p_url then (coalesce(v.images, '[]'::jsonb) - p_url)->>0 else v.image_url end, updated_at = now()
   where v.product_id = p_product and not v.archived and lower(coalesce(v.extra_attrs->>'color', '')) <> lower(p_colour)
     and (v.image_url = p_url or coalesce(v.images, '[]'::jsonb) ? p_url);
  update v2_product_variants v
     set images = jsonb_build_array(p_url) || (coalesce(v.images, '[]'::jsonb) - p_url), image_url = p_url, updated_at = now()
   where v.product_id = p_product and not v.archived and lower(v.extra_attrs->>'color') = lower(p_colour);
  get diagnostics n = row_count;
  return n;
end $function$;

-- wholesale_v2.v2__small_pictures_claim(integer)   rights: {postgres=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__small_pictures_claim(p_n integer DEFAULT 1)
 RETURNS TABLE(path text, mime text, cache text, gone boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(hashtext('v2_small_pictures'));   -- two callers never take the same picture
  return query
  with w as (select * from v2__small_pictures_waiting() limit greatest(1, least(coalesce(p_n, 1), 5))),
  t as (insert into v2_small_pictures as s (path, etag, tries, claimed_at, done_at, error)
        select w.path, w.etag, 1, now(), null, null from w
        on conflict (path) do update set claimed_at = now(), done_at = null, error = null, etag = excluded.etag,
          tries = case when s.etag is distinct from excluded.etag then 1 else s.tries + 1 end
        returning s.path)
  select w.path, w.mime, w.cache, w.gone from w;
end $function$;

-- wholesale_v2.v2__small_pictures_done(text,text)   rights: {postgres=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__small_pictures_done(p_path text, p_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
begin
  if p_error is null and not exists (select 1 from storage.objects o where o.bucket_id = 'v2-product-img' and o.name = p_path) then
    delete from v2_small_pictures where path = p_path; return;
  end if;
  update v2_small_pictures set done_at = case when p_error is null then now() end, error = p_error where path = p_path;
end $function$;

-- wholesale_v2.v2__small_pictures_tick(integer)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__small_pictures_tick(p_max integer DEFAULT 12)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare n integer;
begin
  select count(*) into n from (select 1 from v2__small_pictures_waiting() limit greatest(1, least(p_max, 40))) x;
  for i in 1..n loop
    perform net.http_post(url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/small-pictures',
                          body := '{}'::jsonb, headers := '{"content-type":"application/json"}'::jsonb, timeout_milliseconds := 60000);
  end loop;
  return n;
end $function$;

-- wholesale_v2.v2__small_pictures_waiting()   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__small_pictures_waiting()
 RETURNS TABLE(path text, etag text, mime text, cache text, gone boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  (select o.name, o.metadata ->> 'eTag', o.metadata ->> 'mimetype', o.metadata ->> 'cacheControl', false
     from storage.objects o left join v2_small_pictures s on s.path = o.name
    where o.bucket_id = 'v2-product-img' and o.name not like '\_s/%' and o.name not like '%/\_requests/%'
      and o.metadata ->> 'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
      and (o.metadata ->> 'size')::bigint between 1 and 15000000
      and (s.path is null or s.etag is distinct from o.metadata ->> 'eTag'
           or (s.done_at is null and s.tries < 5 and s.claimed_at < now() - interval '2 minutes'))
    order by o.created_at desc)
  union all
  (select s.path, s.etag, null, null, true from v2_small_pictures s
    where (s.claimed_at is null or s.claimed_at < now() - interval '2 minutes')
      and not exists (select 1 from storage.objects o where o.bucket_id = 'v2-product-img' and o.name = s.path))
$function$;

-- wholesale_v2.v2__storefront_by_slug(text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__storefront_by_slug(p_slug text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select s.id
    from wholesale_v2.v2_storefronts s
    join wholesale_v2.v2_wholesalers w on w.wid = s.wid and coalesce(w.active, true)
   where s.active
     and wholesale_v2.v2_has_module(s.wid, 'website')   -- 150 (Chat 10): the plan includes the website
     and (s.slug = lower(btrim(coalesce(p_slug, '')))
          or (s.is_main and lower(s.wid) = lower(btrim(coalesce(p_slug, '')))))
   order by (s.slug = lower(btrim(coalesce(p_slug, '')))) desc
   limit 1;
$function$;

-- wholesale_v2.v2__storefront_list(uuid)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__storefront_list(p_storefront uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare v uuid; s v2_storefronts%rowtype;
begin
  select id into v from v2_catalogs where storefront_id = p_storefront;
  if v is null then
    select * into s from v2_storefronts where id = p_storefront;
    insert into v2_catalogs (wid, name, description, is_default, active, storefront_id)
    values (s.wid, s.name, 'The products of this storefront.', false, true, s.id) returning id into v;
  end if;
  update v2_catalogs set active = true where id = v and not active;
  delete from v2_storefront_catalogs where storefront_id = p_storefront and catalog_id <> v;
  insert into v2_storefront_catalogs (storefront_id, catalog_id, sort_order) values (p_storefront, v, 1) on conflict do nothing;
  return v;
end $function$;

-- wholesale_v2.v2__storefront_products(uuid)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2__storefront_products(p_storefront uuid)
 RETURNS TABLE(product_id uuid, sort_key integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  with sf as (select s.id, s.wid from wholesale_v2.v2_storefronts s where s.id = p_storefront),
  picked as (
    select sc.catalog_id, sc.sort_order
      from wholesale_v2.v2_storefront_catalogs sc
      join wholesale_v2.v2_catalogs c on c.id = sc.catalog_id and c.active
     where sc.storefront_id = p_storefront
  )
  select cp.product_id, min(pk.sort_order * 100000 + coalesce(cp.sort_order, 0))::integer
    from picked pk
    join wholesale_v2.v2_catalog_products cp on cp.catalog_id = pk.catalog_id
    join wholesale_v2.v2_products p on p.id = cp.product_id and not coalesce(p.archived, false)
   group by cp.product_id
  union all
  select p.id, 0
    from sf
    join wholesale_v2.v2_products p on p.wid = sf.wid and not coalesce(p.archived, false)
   where not exists (select 1 from picked);
$function$;

-- wholesale_v2.v2_access_actor()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_access_actor()
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  return coalesce(
    (select p.actor_label from wholesale_v2.v2_user_profiles p where p.id = auth.uid()),
    nullif(wholesale_v2.v2_my_wid(), ''),
    case when wholesale_v2.v2_is_owner() then 'owner' end,
    current_user::text);
exception when others then
  return current_user::text;
end $function$;

-- wholesale_v2.v2_access_link_facts(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_access_link_facts(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare l wholesale_v2.v2_access_links; a wholesale_v2.v2_portal_accounts; v_store text; v_on boolean;
begin
  if not v2_rate_limit_check('alink|' || left(coalesce(p_token,''), 40), 60, 600) then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  select * into l from v2_access_links where token = p_token;
  select w.name, w.active into v_store, v_on from v2_wholesalers w where w.wid = l.wid;
  if l.id is null or l.revoked_at is not null or not coalesce(v_on, false) then return jsonb_build_object('ok', false, 'error', 'dead'); end if;
  if l.kind = 'role' then
    if l.uses >= l.max_uses then return jsonb_build_object('ok', false, 'error', 'used', 'store', v_store, 'role', l.role); end if;
    if l.expires_at <= now() then return jsonb_build_object('ok', false, 'error', 'dead'); end if;
    return jsonb_build_object('ok', true, 'kind', 'role', 'role', l.role, 'store', v_store, 'wid', l.wid);
  end if;
  select * into a from v2_portal_accounts where id = l.account_id;
  if a.id is null or not a.active then return jsonb_build_object('ok', false, 'error', 'dead'); end if;
  return jsonb_build_object('ok', true, 'kind', 'account', 'role', a.role, 'store', v_store, 'wid', l.wid, 'username', a.username, 'name', a.actor_label,
    'sets_password', l.sets_password and l.uses < l.max_uses and l.expires_at > now());
end $function$;

-- wholesale_v2.v2_access_link_join(text,text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_access_link_join(p_token text, p_name text, p_username text, p_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare l wholesale_v2.v2_access_links; usr text := lower(btrim(coalesce(p_username, ''))); nm text := nullif(btrim(coalesce(p_name, '')), '');
  v_store text; v_uid uuid := gen_random_uuid(); v_login text;
begin
  if not v2_rate_limit_check('alinkjoin|' || left(coalesce(p_token,''), 40), 20, 900) then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'name'); end if;
  if usr !~ '^[a-z0-9][a-z0-9._-]{2,29}$' then return jsonb_build_object('ok', false, 'error', 'username'); end if;
  if length(coalesce(p_password, '')) < 8 or octet_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'password'); end if;
  select * into l from v2_access_links where token = p_token and kind = 'role' for update;
  select w.name into v_store from v2_wholesalers w where w.wid = l.wid and w.active;
  if l.id is null or v_store is null or l.revoked_at is not null or l.uses >= l.max_uses or l.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'dead'); end if;

  -- The role comes from the link. Nothing the visitor sends can change it.
  if l.role = 'sales' then
    if exists (select 1 from v2_portal_accounts a where a.role = 'sales' and lower(a.username) = usr) then return jsonb_build_object('ok', false, 'error', 'taken'); end if;
    insert into v2_portal_accounts (wid, role, username, password_hash, actor_label)
    values (l.wid, 'sales', usr, crypt(p_password, gen_salt('bf')), left(nm, 80));
  elsif l.role = 'owner' then
    v_login := usr || '@oggiwholesale.app';
    if exists (select 1 from auth.users u where lower(u.email) = v_login) then return jsonb_build_object('ok', false, 'error', 'taken'); end if;
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
      raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous,
      confirmation_token, recovery_token, email_change, email_change_token_new, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
    values (v_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_login, crypt(p_password, gen_salt('bf')), now(), now(), now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{"email_verified":true}'::jsonb, false, false, '', '', '', '', '', '', '', '');
    insert into auth.identities (id, user_id, provider, provider_id, identity_data, created_at, updated_at, last_sign_in_at)
    values (gen_random_uuid(), v_uid, 'email', v_uid::text,
      jsonb_build_object('sub', v_uid::text, 'email', v_login, 'email_verified', true, 'phone_verified', false), now(), now(), null);
    insert into v2_user_profiles (id, role, wid, wholesaler_name, actor_label) values (v_uid, 'wholesaler', l.wid, v_store, left(nm, 80));
  else
    return jsonb_build_object('ok', false, 'error', 'dead');
  end if;
  update v2_access_links set uses = uses + 1 where id = l.id;
  insert into v2_audit_log (actor_label, action, target_type, target_id, details)
  values (nm, 'joined_by_role_link', 'wholesaler', l.wid, jsonb_build_object('role', l.role, 'username', usr));
  return jsonb_build_object('ok', true, 'role', l.role, 'wid', l.wid, 'store', v_store, 'username', usr, 'login', v_login);
end $function$;

-- wholesale_v2.v2_access_link_password(text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_access_link_password(p_token text, p_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare l wholesale_v2.v2_access_links; a wholesale_v2.v2_portal_accounts;
begin
  if not v2_rate_limit_check('alinkpw|' || left(coalesce(p_token,''), 40), 20, 900) then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  if length(coalesce(p_password, '')) < 6 or octet_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'password'); end if;
  select * into l from v2_access_links where token = p_token and kind = 'account' for update;
  if l.id is null or l.revoked_at is not null or not l.sets_password or l.uses >= l.max_uses or l.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'dead'); end if;
  update v2_portal_accounts set password_hash = crypt(p_password, gen_salt('bf')), must_change_password = false, updated_at = now()
   where id = l.account_id and active returning * into a;
  if a.id is null then return jsonb_build_object('ok', false, 'error', 'dead'); end if;
  update v2_access_links set uses = uses + 1, expires_at = 'infinity' where id = l.id;   -- the link stays theirs, for signing in
  delete from v2_login_throttle t where t.key = 'door|' || lower(a.username);
  return jsonb_build_object('ok', true, 'username', a.username, 'wid', a.wid);
end $function$;

-- wholesale_v2.v2_access_reapply_standing(uuid,text,text,text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_access_reapply_standing(p_person uuid, p_wid text, p_name text DEFAULT NULL::text, p_phone text DEFAULT NULL::text)
 RETURNS TABLE(state text, latest_id uuid, next_attempt integer, can_reapply boolean, next_at timestamp with time zone, needs_note boolean, last_note text, last_reason text, attempts_used integer, max_attempts integer, advice text, matched_on text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_latest wholesale_v2.v2_signup_requests%rowtype;
  v_pol    wholesale_v2.v2_access_reapply_policy%rowtype;
  v_key    text;
  v_ph     text;
  v_by     text;
  v_used   integer;
  v_next   timestamptz;
begin
  v_key := wholesale_v2.v2_shop_key(p_name);
  v_ph  := wholesale_v2.v2_normalise_channel('phone', p_phone);

  if coalesce(p_wid,'') = '' or (p_person is null and v_ph is null and v_key is null) then
    return query select 'unknown'::text, null::uuid, 1, false, null::timestamptz,
                        false, null::text, null::text, 0, 0, null::text, 'nothing'::text;
    return;
  end if;

  v_by := case when p_person is not null then 'person'
               when v_ph is not null     then 'phone'
               else 'name' end;

  if p_person is not null and exists (
       select 1 from wholesale_v2.v2_person_memberships m
        where m.person_id = p_person and m.wid = p_wid and m.active) then
    return query select 'member'::text, null::uuid, 0, false, null::timestamptz,
                        false, null::text, null::text, 0, 0, null::text, v_by;
    return;
  end if;

  select count(*) into v_used
    from wholesale_v2.v2_signup_requests r
   where r.wid = p_wid
     and case v_by
           when 'person' then r.person_id = p_person
           when 'phone'  then r.phone_key = v_ph
           else wholesale_v2.v2_shop_key(r.buyer_name) = v_key
         end;

  select * into v_latest
    from wholesale_v2.v2_signup_requests r
   where r.wid = p_wid
     and case v_by
           when 'person' then r.person_id = p_person
           when 'phone'  then r.phone_key = v_ph
           else wholesale_v2.v2_shop_key(r.buyer_name) = v_key
         end
   order by r.created_at desc, r.attempt desc, r.id desc limit 1;

  if v_latest.id is null then
    return query select 'first_time'::text, null::uuid, 1, true, null::timestamptz,
                        false, null::text, null::text, 0, 0, null::text, v_by;
    return;
  end if;

  if v_latest.status = 'pending' then
    return query select 'pending'::text, v_latest.id, v_latest.attempt, false,
                        null::timestamptz, false, v_latest.sells, null::text,
                        v_used, 0, null::text, v_by;
    return;
  end if;

  if v_latest.status = 'approved' then
    return query select 'approved'::text, v_latest.id, v_latest.attempt, false,
                        null::timestamptz, false, v_latest.sells, null::text,
                        v_used, 0, null::text, v_by;
    return;
  end if;

  select * into v_pol from wholesale_v2.v2_access_reapply_policy
   where reason_code = coalesce(nullif(v_latest.reason_code,''), '__unknown__');
  if v_pol.reason_code is null then
    select * into v_pol from wholesale_v2.v2_access_reapply_policy
     where reason_code = '__unknown__';
  end if;
  if v_pol.reason_code is null then
    v_pol.reason_code   := '__missing__';
    v_pol.reappliable   := true;
    v_pol.cooldown_days := 30;
    v_pol.requires_note := true;
    v_pol.max_attempts  := 3;
    v_pol.buyer_advice  := 'Say a little about your shop.';
  end if;

  v_next := coalesce(v_latest.decided_at, v_latest.reviewed_at, v_latest.created_at)
            + make_interval(days => v_pol.cooldown_days);

  if not v_pol.reappliable then
    return query select 'blocked'::text, v_latest.id, v_latest.attempt, false,
                        null::timestamptz, false, v_latest.sells,
                        v_latest.reason_code, v_used, v_pol.max_attempts,
                        v_pol.buyer_advice, v_by;
    return;
  end if;

  if v_used >= v_pol.max_attempts then
    return query select 'exhausted'::text, v_latest.id, v_latest.attempt, false,
                        null::timestamptz, false, v_latest.sells,
                        v_latest.reason_code, v_used, v_pol.max_attempts,
                        v_pol.buyer_advice, v_by;
    return;
  end if;

  if now() < v_next then
    return query select 'wait'::text, v_latest.id, v_latest.attempt + 1, false,
                        v_next, v_pol.requires_note, v_latest.sells,
                        v_latest.reason_code, v_used, v_pol.max_attempts,
                        v_pol.buyer_advice, v_by;
    return;
  end if;

  return query select 'ok'::text, v_latest.id, v_latest.attempt + 1, true,
                      v_next, v_pol.requires_note, v_latest.sells,
                      v_latest.reason_code, v_used, v_pol.max_attempts,
                      v_pol.buyer_advice, v_by;
end $function$;

-- wholesale_v2.v2_account_can_act(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_account_can_act(p_account_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select exists (
    select 1
      from wholesale_v2.v2_portal_accounts a
     where a.id = p_account_id
       and a.active = true
       and (a.client_id is null
            or not wholesale_v2.v2_is_client_banned(a.wid, a.client_id))
  );
$function$;

-- wholesale_v2.v2_apply_offer_pct(numeric,numeric,boolean)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_apply_offer_pct(p_base_pct numeric, p_offer_pct numeric, p_combine boolean)
 RETURNS numeric
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select case
    when coalesce(p_offer_pct, 0) <= 0 then coalesce(p_base_pct, 0)
    when coalesce(p_combine, false)    then coalesce(p_base_pct, 0) + p_offer_pct
    else greatest(coalesce(p_base_pct, 0), p_offer_pct)
  end
$function$;

-- wholesale_v2.v2_apply_ratio(uuid,uuid,text[],integer,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_apply_ratio(p_ratio_id uuid, p_product_id uuid, p_colors text[] DEFAULT NULL::text[], p_multiplier integer DEFAULT 1, p_name text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text, packs_created integer, packs_replaced integer, pieces_per_pack integer, colors_done text[], sizes_unmatched text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_ratio   wholesale_v2.v2_size_ratios%rowtype;
  v_product wholesale_v2.v2_products%rowtype;
  v_wid     text;
  v_colors  text[];
  v_unmatched text[];
  v_created int := 0;
  v_replaced int := 0;
  v_pieces  int;
  v_color   text;
  v_pack_id uuid;
  v_comp    int;
begin
  select * into v_ratio from wholesale_v2.v2_size_ratios where id = p_ratio_id;
  if v_ratio.id is null then
    return query select false, 'No such ratio.', 0, 0, 0, null::text[], null::text[]; return;
  end if;
  select * into v_product from wholesale_v2.v2_products where id = p_product_id;
  if v_product.id is null then
    return query select false, 'No such product.', 0, 0, 0, null::text[], null::text[]; return;
  end if;

  v_wid := wholesale_v2.v2_my_wid();
  if not (wholesale_v2.v2_is_owner() or (v_wid = v_product.wid and v_wid = v_ratio.wid)) then
    return query select false, 'Not your product.', 0, 0, 0, null::text[], null::text[]; return;
  end if;

  if coalesce(p_multiplier, 1) < 1 then
    return query select false, 'Multiplier must be at least 1.', 0, 0, 0, null::text[], null::text[]; return;
  end if;

  if p_colors is null or array_length(p_colors, 1) is null then
    select array_agg(distinct v.extra_attrs->>'color')
      into v_colors
      from wholesale_v2.v2_product_variants v
     where v.product_id = p_product_id and v.extra_attrs->>'color' is not null;
  else
    v_colors := p_colors;
  end if;

  if v_colors is null or array_length(v_colors, 1) is null then
    return query select false, 'This product has no colours to apply a ratio to.', 0, 0, 0, null::text[], null::text[]; return;
  end if;

  select array_agg(s) into v_unmatched
    from unnest(v_ratio.sizes) s
   where not exists (
     select 1 from wholesale_v2.v2_product_variants v
      where v.product_id = p_product_id and v.extra_attrs->>'size' = s
   );

  v_pieces := (select coalesce(sum(w), 0) from unnest(v_ratio.weights) w) * p_multiplier;

  foreach v_color in array v_colors loop
    update wholesale_v2.v2_pack_definitions
       set archived = true, updated_at = now()
     where product_id = p_product_id
       and ratio_id = p_ratio_id
       and color is not distinct from v_color
       and not archived;
    if found then v_replaced := v_replaced + 1; end if;

    insert into wholesale_v2.v2_pack_definitions
      (product_id, wid, name, color, source, ratio_id, multiplier)
    values
      (p_product_id, v_product.wid,
       coalesce(nullif(btrim(coalesce(p_name,'')),''), v_ratio.name), v_color,
       'manual', p_ratio_id, p_multiplier)
    returning id into v_pack_id;

    insert into wholesale_v2.v2_pack_components (pack_id, variant_id, qty_per_pack)
    select v_pack_id, v.id, w.weight * p_multiplier
      from unnest(v_ratio.sizes, v_ratio.weights) as w(size, weight)
      join wholesale_v2.v2_product_variants v
        on v.product_id = p_product_id
       and v.extra_attrs->>'size'  = w.size
       and v.extra_attrs->>'color' = v_color
     where w.weight > 0;

    get diagnostics v_comp = row_count;
    if v_comp = 0 then
      delete from wholesale_v2.v2_pack_definitions where id = v_pack_id;
    else
      v_created := v_created + 1;
    end if;
  end loop;

  update wholesale_v2.v2_products
     set ratio_curve = (
           select jsonb_object_agg(w.size, w.weight * p_multiplier)
             from unnest(v_ratio.sizes, v_ratio.weights) as w(size, weight)
            where w.weight > 0
         ),
         updated_at = now()
   where id = p_product_id;

  insert into wholesale_v2.v2_audit_log (actor_label, action, target_type, target_id, details)
  values (coalesce(v_wid,'owner'), 'ratio_applied', 'product', p_product_id::text,
          jsonb_build_object('ratio', v_ratio.name, 'multiplier', p_multiplier,
                             'colors', v_colors, 'pieces_per_pack', v_pieces,
                             'sizes_unmatched', v_unmatched));

  return query select true,
    case when v_unmatched is null then 'Ratio applied.'
         else 'Ratio applied, but this product has no ' || array_to_string(v_unmatched, ', ') || '.' end,
    v_created, v_replaced, v_pieces, v_colors, v_unmatched;
end;
$function$;

-- wholesale_v2.v2_approve_signup_request(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_approve_signup_request(p_id uuid, p_username text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text, username text, temp_password text, client_id uuid, account_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_req        wholesale_v2.v2_signup_requests%rowtype;
  v_client_id  uuid;
  v_account_id uuid;
  v_username   text;
  v_password   text;
  v_note       text;
  v_person     uuid;
begin
  select * into v_req from wholesale_v2.v2_signup_requests where id = p_id for update;
  if v_req.id is null then
    return query select false, 'Signup request not found', null::text, null::text, null::uuid, null::uuid;
    return;
  end if;
  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() = v_req.wid) then
    return query select false, 'Not authorized', null::text, null::text, null::uuid, null::uuid;
    return;
  end if;
  if v_req.status = 'approved' then
    return query select false, 'Already approved', null::text, null::text, null::uuid, null::uuid;
    return;
  end if;

  -- ⭐ ADDED BY 126, and BEFORE the client insert for the same reason as the
  -- invite path: if the store is not on the marketplace, refuse before writing
  -- anything rather than after. This check used to live inside the person
  -- branch only, so the anonymous branch could create a client for a store
  -- that could not carry a membership.
  if not exists (select 1 from wholesale_v2.v2_wholesalers w where w.wid = v_req.wid) then
    return query select false,
      'This store is not set up on the marketplace yet, so access cannot be granted. Tell OGGI before approving.',
      null::text, null::text, null::uuid, null::uuid;
    return;
  end if;

  -- ⭐ ADDED BY 126. The same clash 006's unique (wid, shop_name) has always
  -- been able to raise here, in words rather than as Postgres error text.
  if exists (select 1 from wholesale_v2.v2_clients c
              where c.wid = v_req.wid and c.shop_name = v_req.buyer_name) then
    return query select false,
      'You already have a client with that shop name. Open their record instead, or ask this applicant which name to use.',
      null::text, null::text, null::uuid, null::uuid;
    return;
  end if;

  v_note := trim(both ' ' from concat_ws(' -- ', v_req.location, v_req.volume, v_req.sells));

  insert into wholesale_v2.v2_clients (wid, shop_name, note, active, phone, buyer_kind)
  values (v_req.wid, v_req.buyer_name, v_note, true, v_req.phone, coalesce(v_req.buyer_kind, 'trader'))
  returning id into v_client_id;

  -- 186: the username they chose when they signed up is the one they will type. It used to be thrown away.
  v_username := nullif(lower(btrim(coalesce(v_req.username, ''))), '');
  if v_username is not null and exists (select 1 from wholesale_v2.v2_portal_accounts a
       where a.wid = v_req.wid and a.role = 'buyer' and lower(a.username) = v_username) then v_username := null; end if;
  v_username := coalesce(v_username, nullif(lower(trim(p_username)), ''),
                         lower(regexp_replace(v_req.buyer_name, '[^a-z0-9]+', '', 'gi'))
                         || floor(random() * 900 + 100)::text);

  ---------------------------------------------------------------- the person
  -- ⭐ ADDED BY 126. Both branches now have one. An applicant who came through
  -- the public form carries a phone (108 requires it), so this is a real
  -- marketplace identity, not a placeholder.
  v_person := coalesce(v_req.person_id,
                       wholesale_v2.v2_ensure_person(v_req.phone, v_req.buyer_name, null));

  if v_req.person_id is not null then
    -- Unchanged from 107: an existing OGGI buyer needs no password, because
    -- they already have one. The random hash is never shown to anyone and
    -- exists so crypt() has something to compare against (107:68-80).
    insert into wholesale_v2.v2_portal_accounts
      (wid, role, username, password_hash, client_id, actor_label, person_id)
    values (v_req.wid, 'buyer', v_username,
            extensions.crypt(encode(extensions.gen_random_bytes(18), 'hex'),
                             extensions.gen_salt('bf')),
            v_client_id, v_req.buyer_name, v_person)
    returning id into v_account_id;
  else
    -- The anonymous applicant. They get a one-time password to relay by hand,
    -- exactly as before -- AND, new in 126, that password becomes their OGGI
    -- credential too, so the login they are given works on the marketplace and
    -- not only on this one store.
    v_password := encode(extensions.gen_random_bytes(9), 'base64');
    v_password := replace(replace(replace(v_password, '/', '2'), '+', '9'), '=', '');

    insert into wholesale_v2.v2_portal_accounts
      (wid, role, username, password_hash, client_id, actor_label, person_id)
    values (v_req.wid, 'buyer', v_username,
            extensions.crypt(v_password, extensions.gen_salt('bf')),
            v_client_id, v_req.buyer_name, v_person)
    returning id into v_account_id;

    perform wholesale_v2.v2_ensure_person_credential(v_person, v_password);
  end if;

  -- The membership, for BOTH branches now. This is the row that puts the store
  -- in their switcher and makes the directory say 'member'; 107 exists because
  -- approval used to write none.
  insert into wholesale_v2.v2_person_memberships
    (person_id, wid, client_id, account_id, role, active)
  values (v_person, v_req.wid, v_client_id, v_account_id, 'buyer', true)
  on conflict (person_id, wid, role) do update
    set active = true, client_id = excluded.client_id,
        account_id = excluded.account_id, revoked_at = null;

  update wholesale_v2.v2_signup_requests
     set status = 'approved',
         reviewed_by = coalesce(wholesale_v2.v2_my_wid(), 'owner'),
         reviewed_at = now(),
         decided_at  = now()
   where id = p_id;

  if v_req.person_id is not null then
    return query select true,
      'They can shop your store now. There is no password to send — they already sign in to OGGI, and your store has just appeared in their app.',
      null::text, null::text, v_client_id, v_account_id;
  else
    -- ⭐ ADDED BY 126, and it is a message about a HALF state rather than a
    -- failure. A person needs a CHANNEL to be findable by v2_marketplace_login;
    -- 108 made the phone required on the public form, but requests submitted
    -- BEFORE 108 have none, and production is holding two of them right now.
    -- Such an applicant gets a person and a membership -- so the store works
    -- and the account is not the permanent dead end it used to be -- and cannot
    -- sign in to OGGI itself until a number is on file.
    --
    -- Saying so is the whole point. A silent half-state is how "they are signed
    -- up to the marketplace" becomes true of some buyers and not others with
    -- nothing on any screen to tell them apart.
    if not exists (select 1 from wholesale_v2.v2_person_channels ch
                    where ch.person_id = v_person and ch.kind = 'phone') then
      return query select true,
        'Approved, and here is their login for your store. They have no phone number on file, so they cannot sign in to OGGI itself yet — add their number to their client record and they will be able to.',
        v_username, v_password, v_client_id, v_account_id;
      return;
    end if;

    return query select true, '', v_username, v_password, v_client_id, v_account_id;
  end if;
end;
$function$;

-- wholesale_v2.v2_archive_location(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_archive_location(p_location_id uuid)
 RETURNS TABLE(ok boolean, error text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_default boolean; v_active int; v_units bigint;
begin
  select l.wid, l.is_default into v_wid, v_default
    from wholesale_v2.v2_locations l where l.id = p_location_id and not l.archived;
  if v_wid is null then return query select false, 'That location does not exist, or is already archived.'; return; end if;
  perform wholesale_v2.v2_require_owner_or_own(v_wid);
  select count(*) into v_active from wholesale_v2.v2_locations l
    where l.wid = v_wid and not l.archived;
  if v_active <= 1 then
    return query select false, 'This is your only location. Create another one before archiving this.'; return;
  end if;
  select coalesce(sum(b.qty_on_hand), 0) into v_units
    from wholesale_v2.v2_inventory_balances b where b.location_id = p_location_id;
  if v_units > 0 then
    return query select false, format(
      'There are still %s unit(s) here. Transfer them to another location first — nothing will be moved for you.', v_units);
    return;
  end if;
  update wholesale_v2.v2_locations set archived = true, is_default = false where id = p_location_id;
  if v_default then
    update wholesale_v2.v2_locations set is_default = true
      where id = (select l.id from wholesale_v2.v2_locations l
                  where l.wid = v_wid and not l.archived
                  order by l.created_at asc limit 1);
  end if;
  return query select true, ''::text;
end; $function$;

-- wholesale_v2.v2_assemble_kit(uuid,uuid,integer,uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_assemble_kit(p_kit_id uuid, p_location_id uuid, p_qty integer, p_actor_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS wholesale_v2.v2_inventory_balances
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_kit v2_kit_definitions;
  v_comp record;
  v_dec v2_inventory_balances;
  v_result v2_inventory_balances;
begin
  if p_qty <= 0 then raise exception 'qty must be positive'; end if;

  select * into v_kit from v2_kit_definitions where id = p_kit_id and active = true;
  if v_kit is null then
    raise exception 'kit % not found or inactive', p_kit_id;
  end if;

  if not exists (select 1 from v2_kit_components where kit_id = p_kit_id) then
    raise exception 'kit % has no components defined', p_kit_id;
  end if;

  for v_comp in select * from v2_kit_components where kit_id = p_kit_id loop
    select * into v_dec from v2_decrement_stock(
      v_comp.component_variant_id, p_location_id, v_comp.qty_per_kit * p_qty,
      'adjustment', 'kit_assembly', p_kit_id, p_actor_id,
      coalesce(p_note, 'Kit assembly: ' || p_qty || 'x ' || v_kit.name)
    );
    if v_dec is null then
      raise exception 'insufficient stock for component % (need % units) to assemble % of kit %',
        v_comp.component_variant_id, v_comp.qty_per_kit * p_qty, p_qty, v_kit.name;
    end if;
  end loop;

  select * into v_result from v2_receive_stock(
    v_kit.kit_variant_id, p_location_id, p_qty,
    'kit_assembly', p_kit_id, p_actor_id,
    coalesce(p_note, 'Kit assembly: produced ' || p_qty || 'x ' || v_kit.name)
  );

  return v_result;
end;
$function$;

-- wholesale_v2.v2_assign_internal_barcodes(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_assign_internal_barcodes(p_product_id uuid DEFAULT NULL::uuid, p_wid text DEFAULT NULL::text)
 RETURNS TABLE(variant_id uuid, sku text, barcode text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid  text;
  v_next bigint;
begin
  v_wid := case
             when wholesale_v2.v2_is_owner() and p_wid is not null then p_wid
             else wholesale_v2.v2_my_wid()
           end;
  if v_wid is null then
    return;
  end if;

  -- The next free internal serial, taken across the WHOLE table rather than
  -- per wholesaler: the unique index is global, so the counter must be too.
  select coalesce(max(substring(b.barcode from 3 for 10)::bigint), 0) + 1
    into v_next
    from v2_product_variants b
   where b.barcode ~ '^2[0-9][0-9]{10}[0-9]$';

  return query
  with target as (
    select v.id, v.sku,
           row_number() over (order by v.sku) - 1 as n
      from v2_product_variants v
      join v2_products p on p.id = v.product_id
     where p.wid = v_wid
       and v.archived = false
       and p.archived = false
       -- Never overwrite. An existing code is a fact about the goods.
       and (v.barcode is null or v.barcode = '')
       and (p_product_id is null or p.id = p_product_id)
  ),
  minted as (
    select t.id, t.sku,
           ('20' || lpad((v_next + t.n)::text, 10, '0')) as first12
      from target t
  ),
  final as (
    select m.id, m.sku,
           m.first12 || wholesale_v2.v2_ean13_check_digit(m.first12)::text as code
      from minted m
  ),
  upd as (
    update v2_product_variants v
       set barcode = f.code, updated_at = now()
      from final f
     where v.id = f.id
     returning v.id, v.sku, v.barcode
  )
  select upd.id, upd.sku, upd.barcode from upd order by upd.sku;
end;
$function$;

-- wholesale_v2.v2_audit_access_request()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_audit_access_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_action text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then
    return null;
  end if;

  v_action := case
    when tg_op = 'INSERT'         then 'access_requested'
    when new.status = 'approved'  then 'access_approved'
    when new.status = 'rejected'  then 'access_declined'
    else 'access_status_changed'
  end;

  insert into wholesale_v2.v2_audit_log (actor_label, action, target_type, target_id, details)
  values (
    case when tg_op = 'INSERT' then coalesce(new.buyer_name, 'a buyer')
         else wholesale_v2.v2_access_actor() end,
    v_action, 'signup_request', new.id::text,
    jsonb_strip_nulls(jsonb_build_object(
      'wid',         new.wid,
      'buyer_name',  new.buyer_name,
      'from_status', case when tg_op = 'UPDATE' then old.status end,
      'to_status',   new.status,
      'reason_code', new.reason_code,
      'reason_text', new.reason_text)));
  return null;
end $function$;

-- wholesale_v2.v2_audit_buyer_invite()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_audit_buyer_invite()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_action text;
begin
  if tg_op = 'INSERT' then
    v_action := 'invite_issued';
  elsif new.revoked_at is not null and old.revoked_at is null then
    v_action := 'invite_revoked';
  elsif new.redeemed_at is not null and old.redeemed_at is null then
    v_action := 'invite_redeemed';
  else
    return null;
  end if;

  insert into wholesale_v2.v2_audit_log (actor_label, action, target_type, target_id, details)
  values (wholesale_v2.v2_access_actor(), v_action, 'buyer_invite', new.id::text,
    jsonb_strip_nulls(jsonb_build_object(
      'wid', new.wid, 'shop_name', new.shop_name,
      'phone_last4', right(nullif(new.phone,''), 4))));
  return null;
end $function$;

-- wholesale_v2.v2_auto_attach_image(text,text,text,text,jsonb,jsonb)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_auto_attach_image(p_wid text, p_code text, p_url text, p_slot text, p_facts jsonb DEFAULT '{}'::jsonb, p_details jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions', 'pg_temp'
AS $function$
declare pid uuid; made boolean := false; nm text; key text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  colours text[]; sizes text[]; price numeric; c text; z text; nvar int := 0; cat uuid;
  rid bigint; shows text; kind text; linked text; isnew boolean := false; ab text; used text[] := '{}'; i int := 0;
begin
  if key = '' then raise exception 'no product code'; end if;
  perform pg_advisory_xact_lock(hashtext('v2-attach-image'), hashtext(p_wid || '/' || key));      -- 172
  select id into pid from v2_products
   where wid = p_wid and upper(regexp_replace(coalesce(source_ref, ''), '[^A-Za-z0-9]', '', 'g')) = key
   order by archived, created_at desc limit 1;
  if pid is null then
    price := nullif(regexp_replace(coalesce(p_details->>'price', ''), '[^0-9.]', '', 'g'), '')::numeric;
    nm := coalesce(nullif(btrim(p_details->>'name'), ''), initcap(coalesce(nullif(p_facts->>'garment_type', ''), 'Product')));
    if position(upper(p_code) in upper(nm)) = 0 then nm := nm || ' ' || p_code; end if;
    insert into v2_products (wid, name, description, category, source_ref, archived, catalog_only)      -- 173: stock is not counted until some is entered
    values (p_wid, left(nm, 140),
            nullif(concat_ws(' · ', nullif(p_facts->>'fabric', ''), nullif(lower(p_facts->>'fit_cut'), '')), ''),
            nullif(btrim(p_details->>'category'), ''), p_code, price is null, true)
    returning id into pid;
    made := true;
    select array_agg(btrim(x)) into colours from jsonb_array_elements_text(coalesce(nullif(p_details->'colours', 'null'::jsonb), '[]'::jsonb)) x where btrim(x) <> '';
    if colours is null then
      select array_agg(x->>'name') into colours from jsonb_array_elements(coalesce(p_facts->'colourways', '[]'::jsonb)) x where coalesce(x->>'name', '') <> '';
    end if;
    select array_agg(btrim(x)) into sizes from jsonb_array_elements_text(coalesce(nullif(p_details->'sizes', 'null'::jsonb), '[]'::jsonb)) x where btrim(x) <> '';
    colours := coalesce(colours, array['One colour']);
    sizes := coalesce(sizes, array['One size']);
    foreach c in array colours[1:12] loop
      -- 173: two colours starting the same ("white with blue", "white with black") had the same code, and the second was dropped
      ab := upper(left(regexp_replace(c, '[^A-Za-z0-9]', '', 'g'), 4));
      if ab = '' or ab = any(used) then ab := ab || (i + 1)::text; end if;
      used := used || ab;
      foreach z in array sizes[1:12] loop
        insert into v2_product_variants (product_id, sku, price, extra_attrs)
        values (pid, left(p_code || '-' || ab || '-' || upper(regexp_replace(z, '\s+', '', 'g')), 80),
                price, jsonb_build_object('color', c, 'size', z, 'colorRank', i))
        on conflict do nothing;
        nvar := nvar + 1;
      end loop;
      i := i + 1;
    end loop;
    if made then   -- 163: filed even without a price; hidden (archived) until the wholesaler finishes it
      select sc.catalog_id into cat
        from v2_storefronts s
        join v2_storefront_catalogs sc on sc.storefront_id = s.id
        join v2_catalogs k on k.id = sc.catalog_id and k.active and coalesce(k.kind, 'normal') <> 'offer'
       where s.wid = p_wid and s.is_main
       order by sc.sort_order limit 1;
      if cat is null then select id into cat from v2_catalogs where wid = p_wid and is_default and active limit 1; end if;
      if cat is null then
        select id into cat from v2_catalogs where wid = p_wid and active and coalesce(v2_catalogs.kind, 'normal') <> 'offer' order by created_at limit 1;
      end if;
      if cat is not null then insert into v2_catalog_products (catalog_id, product_id) values (cat, pid) on conflict do nothing; end if;
    end if;
  end if;

  -- 173: the picture goes on the PRODUCT. Sending the same one again changes nothing: whatever the wholesaler did with it stands.
  if exists (select 1 from v2_products where id = pid and p_url = any(gallery_removed)) then
    return jsonb_build_object('product_id', pid, 'created', made, 'variants', nvar, 'catalog', cat, 'removed_by_store', true);
  end if;
  kind := case when p_slot in ('main','hero','worn','closeup','colours','colour','creative') then p_slot else v2__image_kind(p_url) end;
  update v2_products set gallery = gallery || jsonb_build_array(jsonb_build_object('url', p_url, 'kind', kind)), updated_at = now()
   where id = pid and not (gallery @> jsonb_build_array(jsonb_build_object('url', p_url)));
  isnew := found;
  if isnew and p_slot in ('main', 'hero', 'colour') then      -- one colour on its own: it belongs to that colour and no other
    rid := nullif(substring(p_url from '-([0-9]+)\.[A-Za-z0-9]+$'), '')::bigint;
    if rid is not null then shows := aistudio._run_shows_colour(rid); end if;
    if shows is not null then
      select v.extra_attrs->>'color' into linked from v2_product_variants v
       where v.product_id = pid and not v.archived and lower(v.extra_attrs->>'color') = lower(shows) limit 1;
    end if;
    if linked is null and p_slot <> 'colour'
       and not exists (select 1 from v2_product_variants v where v.product_id = pid and not v.archived and v.image_url is not null) then
      select v.extra_attrs->>'color' into linked from v2_product_variants v where v.product_id = pid and not v.archived
       order by (v.extra_attrs->>'colorRank')::numeric nulls last, v.created_at, v.id limit 1;
    end if;
    if linked is not null then
      perform v2__link_picture(pid, p_url, linked);
      update aistudio.runs set colour = linked where id = rid and colour is null and shows is not null;
    end if;
  end if;
  if isnew and p_slot in ('main', 'hero') then                 -- the cover, until the wholesaler picks another
    update v2_product_variants set extra_attrs = extra_attrs || jsonb_build_object('heroImage', p_url)
     where product_id = pid and not archived and coalesce(extra_attrs->>'heroImage', '') = '';
  end if;
  return jsonb_build_object('product_id', pid, 'created', made, 'variants', nvar, 'catalog', cat, 'colour', linked);
end $function$;

-- wholesale_v2.v2_backfill_person_identity()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_backfill_person_identity()
 RETURNS TABLE(people_created integer, accounts_joined integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  a        record;
  v_person uuid;
  v_chan   record;
  v_norm   text;
  n_people int := 0;
  n_merged int := 0;
begin
  for a in
    select pa.id, pa.wid, pa.role, pa.username, pa.actor_label, pa.client_id,
           c.phone, c.phone2, c.email, c.shop_name
      from wholesale_v2.v2_portal_accounts pa
      left join wholesale_v2.v2_clients c on c.id = pa.client_id
     where pa.person_id is null
     order by pa.created_at, pa.id
  loop
    v_person := null;

    -- Does any channel on this account already belong to a known person?
    for v_chan in
      select 'phone'::text as kind, x as val from unnest(array[a.phone, a.phone2]) x
      union all
      select 'email'::text, a.email
    loop
      v_norm := wholesale_v2.v2_normalise_channel(v_chan.kind, v_chan.val);
      if v_norm is not null and v_person is null then
        select ch.person_id into v_person
          from wholesale_v2.v2_person_channels ch
         where ch.kind = v_chan.kind and ch.normalised = v_norm;
        if v_person is not null then n_merged := n_merged + 1; end if;
      end if;
    end loop;

    if v_person is null then
      insert into wholesale_v2.v2_people (display_name)
      values (coalesce(nullif(btrim(a.actor_label), ''), a.shop_name, a.username))
      returning id into v_person;
      n_people := n_people + 1;
    end if;

    -- Attach every channel this account can offer. `on conflict do nothing`
    -- because the unique index is the authority on who owns a number.
    for v_chan in
      select 'phone'::text as kind, x as val from unnest(array[a.phone, a.phone2]) x
      union all
      select 'email'::text, a.email
    loop
      v_norm := wholesale_v2.v2_normalise_channel(v_chan.kind, v_chan.val);
      if v_norm is not null then
        insert into wholesale_v2.v2_person_channels
          (person_id, kind, raw, normalised, source)
        values (v_person, v_chan.kind, v_chan.val, v_norm, 'backfill-090')
        on conflict (kind, normalised) do nothing;
      end if;
    end loop;

    insert into wholesale_v2.v2_person_memberships
      (person_id, wid, client_id, account_id, role, active)
    values (v_person, a.wid, a.client_id, a.id,
            case when a.role = 'sales' then 'sales' else 'buyer' end, true)
    on conflict (person_id, wid, role) do nothing;

    update wholesale_v2.v2_portal_accounts set person_id = v_person where id = a.id;
  end loop;

  return query select n_people, n_merged;
end;
$function$;

-- wholesale_v2.v2_ban_client(uuid,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ban_client(p_client_id uuid, p_reason_code text, p_reason_text text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text, ban_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_client wholesale_v2.v2_clients%rowtype;
  v_actor  text;
  v_ban_id uuid;
begin
  select * into v_client from wholesale_v2.v2_clients where id = p_client_id;
  if v_client.id is null then
    return query select false, 'No such client.', null::uuid; return;
  end if;

  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() = v_client.wid) then
    return query select false, 'Not your client.', null::uuid; return;
  end if;

  if p_reason_code = 'other' and (p_reason_text is null or length(btrim(p_reason_text)) = 0) then
    return query select false, 'A reason is required when the code is "other".', null::uuid; return;
  end if;

  if wholesale_v2.v2_is_client_banned(v_client.wid, p_client_id) then
    return query select false, 'This client is already banned.', null::uuid; return;
  end if;

  v_actor := coalesce(wholesale_v2.v2_my_wid(), 'owner');

  insert into wholesale_v2.v2_client_bans (wid, client_id, reason_code, reason_text, banned_by)
  values (v_client.wid, p_client_id, p_reason_code, nullif(btrim(coalesce(p_reason_text,'')), ''), v_actor)
  returning id into v_ban_id;

  update wholesale_v2.v2_clients set status = 'banned', updated_at = now() where id = p_client_id;

  update wholesale_v2.v2_portal_accounts
     set active = false, updated_at = now()
   where client_id = p_client_id and wid = v_client.wid;

  insert into wholesale_v2.v2_audit_log (actor_label, action, target_type, target_id, details)
  values (v_actor, 'client_banned', 'client', p_client_id::text,
          jsonb_build_object('reason_code', p_reason_code, 'reason_text', p_reason_text, 'wid', v_client.wid));

  return query select true, 'Client banned.', v_ban_id;
end;
$function$;

-- wholesale_v2.v2_best_seller_ids(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_best_seller_ids(p_account_id uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select p.id
    from wholesale_v2.v2_portal_accounts a
    join wholesale_v2.v2_products p on p.wid = a.wid and p.best_seller and not p.archived
   where p_account_id is not null
     and a.id = p_account_id
     and wholesale_v2.v2_account_can_act(p_account_id)
   order by p.created_at desc
   limit 24;
$function$;

-- wholesale_v2.v2_bulk_price_preview(text,numeric,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_bulk_price_preview(p_wid text DEFAULT NULL::text, p_pct numeric DEFAULT 0, p_include_archived boolean DEFAULT false)
 RETURNS TABLE(variant_count integer, min_before numeric, max_before numeric, min_after numeric, max_after numeric, total_before numeric, total_after numeric, skipped_archived integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_wid text := coalesce(p_wid, wholesale_v2.v2_my_wid());
begin
  if v_wid is null or not wholesale_v2.v2_can_manage_prices(v_wid) then
    raise exception 'not allowed to preview price changes for this wholesaler';
  end if;

  return query
  with candidate as (
    select v.id, v.price, (p.archived or v.archived) as is_archived
      from wholesale_v2.v2_product_variants v
      join wholesale_v2.v2_products p on p.id = v.product_id
     where p.wid = v_wid and v.price is not null
  ), chosen as (
    select * from candidate where p_include_archived or not is_archived
  )
  select
    (select count(*) from chosen)::int,
    (select min(price) from chosen),
    (select max(price) from chosen),
    (select min(round(price * (1 + p_pct / 100.0), 2)) from chosen),
    (select max(round(price * (1 + p_pct / 100.0), 2)) from chosen),
    (select round(coalesce(sum(price), 0), 2) from chosen),
    (select round(coalesce(sum(round(price * (1 + p_pct / 100.0), 2)), 0), 2) from chosen),
    (select count(*) from candidate where is_archived and not p_include_archived)::int;
end;
$function$;

-- wholesale_v2.v2_bulk_update_prices(text,numeric,boolean,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_bulk_update_prices(p_wid text DEFAULT NULL::text, p_pct numeric DEFAULT 0, p_include_archived boolean DEFAULT false, p_reason text DEFAULT 'bulk'::text)
 RETURNS TABLE(batch_id uuid, variant_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_wid   text := coalesce(p_wid, wholesale_v2.v2_my_wid());
  v_batch uuid := gen_random_uuid();
  v_count int;
begin
  if v_wid is null or not wholesale_v2.v2_can_manage_prices(v_wid) then
    raise exception 'not allowed to change prices for this wholesaler';
  end if;

  -- A 0% change writes nothing. Without this the log fills with runs that
  -- did not do anything, and "revert the last batch" starts landing on one
  -- of them and appearing to do nothing.
  if p_pct is null or p_pct = 0 then
    raise exception 'a bulk price change of 0%% would do nothing -- enter a percentage';
  end if;

  -- Floors at zero. A -150%% entry is a typo, not an instruction to invent
  -- negative prices that every downstream sum would then quietly carry.
  with target as (
    select v.id, v.price as old_price,
           greatest(round(v.price * (1 + p_pct / 100.0), 2), 0) as new_price
      from wholesale_v2.v2_product_variants v
      join wholesale_v2.v2_products p on p.id = v.product_id
     where p.wid = v_wid
       and v.price is not null
       and (p_include_archived or not (p.archived or v.archived))
  ), upd as (
    update wholesale_v2.v2_product_variants v
       set price = t.new_price, updated_at = now()
      from target t
     where v.id = t.id
    returning v.id, t.old_price, t.new_price
  )
  insert into wholesale_v2.v2_price_changes (batch_id, wid, variant_id, old_price, new_price, pct_delta, reason, changed_by)
  select v_batch, v_wid, upd.id, upd.old_price, upd.new_price, p_pct, coalesce(p_reason, 'bulk'), auth.uid()
    from upd;

  get diagnostics v_count = row_count;

  if v_count = 0 then
    raise exception 'nothing to reprice -- this wholesaler has no priced variants matching that selection';
  end if;

  return query select v_batch, v_count;
end;
$function$;

-- wholesale_v2.v2_buy_it_again(uuid,integer)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buy_it_again(p_account_id uuid, p_limit integer DEFAULT 12)
 RETURNS TABLE(product_id uuid, product_name text, wid text, wholesaler_name text, image_url text, price_from numeric, currency text, times_ordered bigint, last_ordered_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_person uuid;
  v_wids   text[];
  v_clients uuid[];
begin
  if p_account_id is null or not wholesale_v2.v2_account_can_act(p_account_id) then
    return;
  end if;

  select a.person_id into v_person
    from wholesale_v2.v2_portal_accounts a where a.id = p_account_id;

  -- ACTIVE memberships only, recomputed every call. See the header: this is a
  -- live offer, not a receipt, and a revoked store must fall out of it at once.
  select array_agg(distinct m.wid), array_agg(distinct m.client_id)
    into v_wids, v_clients
    from wholesale_v2.v2_person_memberships m
   where v_person is not null and m.person_id = v_person and m.active
     and m.client_id is not null;

  -- An account that predates the person layer still sees its own store's
  -- history. person_id is nullable on purpose (090).
  if v_wids is null then
    select array[a.wid], array[a.client_id] into v_wids, v_clients
      from wholesale_v2.v2_portal_accounts a
     where a.id = p_account_id and a.client_id is not null;
  end if;

  if v_wids is null or v_clients is null then return; end if;

  if p_limit is null or p_limit < 1 then p_limit := 12; end if;
  if p_limit > 50 then p_limit := 50; end if;

  return query
  select
    p.id,
    p.name,
    p.wid,
    coalesce(nullif(btrim(w.name), ''), w.brand, p.wid),
    (select coalesce(v2.image_url, v2.images->>0)
       from wholesale_v2.v2_product_variants v2
      where v2.product_id = p.id and coalesce(v2.image_url, v2.images->>0) is not null
      limit 1),
    (select min(v3.price) from wholesale_v2.v2_product_variants v3
      where v3.product_id = p.id and v3.price is not null),
    coalesce(w.currency, '$'),
    count(distinct o.id)::bigint,
    max(o.created_at)
  from wholesale_v2.v2_orders o
  join wholesale_v2.v2_order_items i on i.order_id = o.id
  join wholesale_v2.v2_product_variants v on v.id = i.variant_id
  join wholesale_v2.v2_products p on p.id = v.product_id
  join public.wholesalers w on w.wid = p.wid
  where o.client_id = any(v_clients)     -- their own orders, by their own clients
    and o.wid = any(v_wids)              -- ...in a store they can STILL enter
    and p.wid = any(v_wids)
    and coalesce(p.archived, false) = false
    and w.active
  group by p.id, p.name, p.wid, w.name, w.brand, w.currency
  -- Most recent first: a shop's rhythm matters more than its all-time totals.
  order by max(o.created_at) desc, count(distinct o.id) desc, p.name
  limit p_limit;
end;
$function$;

-- wholesale_v2.v2_buyer_account(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_account(p_account_id uuid)
 RETURNS TABLE(username text, shop_name text, owner_name text, phone text, buyer_kind text, sells text[], wholesaler_name text, must_change_password boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select a.username, c.shop_name, c.owner_name, c.phone, c.buyer_kind, c.sells, w.name,
         coalesce(a.must_change_password, false)
    from wholesale_v2.v2_portal_accounts a
    join wholesale_v2.v2_clients c on c.id = a.client_id
    join wholesale_v2.v2_wholesalers w on w.wid = a.wid
   where a.id = p_account_id and a.role = 'buyer' and a.active;
$function$;

-- wholesale_v2.v2_buyer_account_update(uuid,text,text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_account_update(p_account_id uuid, p_current_password text, p_new_username text, p_new_password text, p_buyer_kind text)
 RETURNS TABLE(ok boolean, msg text, username text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_acc   wholesale_v2.v2_portal_accounts%rowtype;
  v_cred  text;
  v_user  text;
  v_kind  text;
  v_done  text[] := '{}';
begin
  if not wholesale_v2.v2_rate_limit_check('acct|' || coalesce(p_account_id::text, ''), 10, 600) then
    return query select false, 'Too many attempts. Try again in a few minutes.', null::text;
    return;
  end if;

  select * into v_acc from wholesale_v2.v2_portal_accounts a
   where a.id = p_account_id and a.role = 'buyer' and a.active
   for update;
  if v_acc.id is null then
    return query select false, 'This account could not be found. Sign in again.', null::text;
    return;
  end if;

  if v_acc.person_id is not null then
    select c.password_hash into v_cred from wholesale_v2.v2_person_credentials c
     where c.person_id = v_acc.person_id;
  end if;

  -- The current password: this store's own, or the phone sign-in one.
  if coalesce(p_current_password, '') = ''
     or not ( (v_acc.password_hash is not null
               and extensions.crypt(p_current_password, v_acc.password_hash) = v_acc.password_hash)
           or (v_cred is not null
               and extensions.crypt(p_current_password, v_cred) = v_cred) ) then
    return query select false, 'That is not your current password.', null::text;
    return;
  end if;

  -- Username.
  v_user := lower(btrim(coalesce(p_new_username, '')));
  if v_user <> '' and v_user <> lower(v_acc.username) then
    if length(v_user) < 3 then
      return query select false, 'Your username needs at least 3 characters.', null::text;
      return;
    end if;
    if exists (select 1 from wholesale_v2.v2_portal_accounts a
                where a.wid = v_acc.wid and a.role = 'buyer'
                  and lower(a.username) = v_user and a.id <> v_acc.id) then
      return query select false, 'That username is taken for this store. Try another.', null::text;
      return;
    end if;
    update wholesale_v2.v2_portal_accounts a set username = v_user, updated_at = now()
     where a.id = v_acc.id;
    v_done := v_done || 'username'::text;
  end if;

  -- Password. Changes this store's login AND, when there is one, the phone
  -- sign-in, so the two never disagree about what their password is.
  if coalesce(p_new_password, '') <> '' then
    if length(p_new_password) < 6 then
      return query select false, 'Your new password needs at least 6 characters.', null::text;
      return;
    end if;
    update wholesale_v2.v2_portal_accounts a
       set password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
           must_change_password = false, updated_at = now()
     where a.id = v_acc.id;
    if v_cred is not null then
      update wholesale_v2.v2_person_credentials c
         set password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
             must_change = false, updated_at = now()
       where c.person_id = v_acc.person_id;
    end if;
    v_done := v_done || 'password'::text;
  end if;

  -- Trader or regular customer.
  v_kind := lower(btrim(coalesce(p_buyer_kind, '')));
  if v_kind <> '' then
    if v_kind not in ('trader', 'customer') then
      return query select false, 'Choose trader or regular customer.', null::text;
      return;
    end if;
    update wholesale_v2.v2_clients c set buyer_kind = v_kind, updated_at = now()
     where c.id = v_acc.client_id and c.buyer_kind is distinct from v_kind;
    v_done := v_done || 'kind'::text;
  end if;

  return query
    select true,
           case when cardinality(v_done) = 0 then 'Nothing to change.' else 'Saved.' end,
           (select a.username from wholesale_v2.v2_portal_accounts a where a.id = v_acc.id);
end;
$function$;

-- wholesale_v2.v2_buyer_catalog_packs(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_catalog_packs(p_account_id uuid, p_catalog_id uuid)
 RETURNS TABLE(pack_id uuid, pack_name text, pack_color text, source text, product_id uuid, component_id uuid, variant_id uuid, qty_per_pack integer, sku text, unit_price numeric, extra_attrs jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if p_account_id is null or p_catalog_id is null then
    return;
  end if;
  if not exists (
    select 1 from wholesale_v2.v2_buyer_catalogs(p_account_id) bc
     where bc.id = p_catalog_id
  ) then
    return;
  end if;
  return query select * from wholesale_v2.v2__catalog_pack_rows(p_catalog_id);
end;
$function$;

-- wholesale_v2.v2_buyer_catalog_products(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_catalog_products(p_account_id uuid, p_catalog_id uuid)
 RETURNS TABLE(product_id uuid, sort_order integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if not exists (
    select 1 from wholesale_v2.v2_buyer_catalogs(p_account_id) bc where bc.id = p_catalog_id
  ) then
    return;
  end if;

  return query
  select cp.product_id, cp.sort_order
  from wholesale_v2.v2_catalog_products cp
  join wholesale_v2.v2_products p on p.id = cp.product_id
  where cp.catalog_id = p_catalog_id
    and not p.archived
  order by cp.sort_order, cp.added_at;
end;
$function$;

-- wholesale_v2.v2_buyer_catalog_read(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_catalog_read(p_account_id uuid, p_catalog_id uuid)
 RETURNS TABLE(product_id uuid, product_name text, description text, category text, created_at timestamp with time zone, selling_model text, ratio_curve jsonb, moq_qty integer, moq_reorder_qty integer, base_unit integer, moq_per_colour integer, catalog_only boolean, highlighted boolean, sort_order integer, variant_id uuid, sku text, price numeric, compare_at_price numeric, retail_price numeric, extra_attrs jsonb, variant_moq_qty integer, barcode text, image_url text, images jsonb, total_on_hand numeric, total_reserved numeric, total_available numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  -- The gate is re-applied HERE, not assumed from the caller having been
  -- shown the catalog. Copied in intent, not by trust, from 055.
  if p_account_id is null or p_catalog_id is null then
    return;
  end if;

  if not exists (
    select 1 from wholesale_v2.v2_buyer_catalogs(p_account_id) bc
     where bc.id = p_catalog_id
  ) then
    return;
  end if;

  return query select * from wholesale_v2.v2__catalog_rows(p_catalog_id);
end;
$function$;

-- wholesale_v2.v2_buyer_catalog_tiers(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_catalog_tiers(p_account_id uuid, p_catalog_id uuid)
 RETURNS TABLE(product_id uuid, min_qty integer, unit_price numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if p_account_id is null or p_catalog_id is null then return; end if;
  if not exists (
    select 1 from wholesale_v2.v2_buyer_catalogs(p_account_id) bc where bc.id = p_catalog_id
  ) then return; end if;
  return query select * from wholesale_v2.v2__catalog_tier_rows(p_catalog_id);
end;
$function$;

-- wholesale_v2.v2_buyer_catalogs(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_catalogs(p_account_id uuid)
 RETURNS TABLE(id uuid, name text, description text, is_default boolean, access_tier smallint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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

-- wholesale_v2.v2_buyer_discount_pct(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_discount_pct(p_account_id uuid, p_catalog_id uuid DEFAULT NULL::uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_acct wholesale_v2.v2_portal_accounts%rowtype;
begin
  if p_account_id is null then
    return 0;
  end if;

  -- THE GATE THAT REMAINS, and the only one that ever mattered here: is this a
  -- real, active buyer or sales account? The catalogue check that used to sit
  -- below it decided which SHELF's rate to hand back, and there is no longer a
  -- shelf rate to hand back.
  select * into v_acct from wholesale_v2.v2_portal_accounts a
   where a.id = p_account_id and a.role in ('buyer','sales') and a.active;
  if v_acct.id is null then
    return 0;
  end if;

  return wholesale_v2.v2_store_discount_pct(v_acct.wid, v_acct.client_id);
end;
$function$;

-- wholesale_v2.v2_buyer_list_prices(uuid,uuid[])   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_list_prices(p_account_id uuid, p_variant_ids uuid[])
 RETURNS TABLE(variant_id uuid, price numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if p_account_id is null or p_variant_ids is null or array_length(p_variant_ids, 1) is null then
    return;
  end if;
  return query
  select distinct v.id, v.price
    from wholesale_v2.v2_product_variants v
    join wholesale_v2.v2_products p
      on p.id = v.product_id and not p.archived
    join wholesale_v2.v2_catalog_products cp
      on cp.product_id = p.id
    join wholesale_v2.v2_buyer_catalogs(p_account_id) bc
      on bc.id = cp.catalog_id
   where v.id = any(p_variant_ids)
     and not v.archived;
end;
$function$;

-- wholesale_v2.v2_buyer_login(text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_login(p_wid text, p_user text, p_pass text)
 RETURNS TABLE(ok boolean, account_id uuid, client_id uuid, wid text, wholesaler_name text, shop_name text, discount_pct numeric, actor_label text, status text, banned_by_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_key text := 'buyer|' || lower(coalesce(p_wid,'')) || '|' || lower(coalesce(p_user,''));
  v_row wholesale_v2.v2_login_throttle%rowtype;
  v_acct wholesale_v2.v2_portal_accounts%rowtype;
  v_wname text;
  MAX_FAILS constant integer := 10;
  WINDOW_LEN constant interval := interval '15 minutes';
  LOCK_LEN constant interval := interval '15 minutes';
begin
  select * into v_row from wholesale_v2.v2_login_throttle where key = v_key for update;

  if v_row.key is not null and v_row.locked_until is not null and v_row.locked_until > now() then
    return query select false, null::uuid, null::uuid, null::text, null::text, null::text,
                        null::numeric, null::text, 'bad'::text, null::text;
    return;
  end if;

  if v_row.key is not null and v_row.window_start < now() - WINDOW_LEN then
    update wholesale_v2.v2_login_throttle set fails = 0, window_start = now(), locked_until = null where key = v_key;
    v_row.fails := 0;
  end if;

  select a.* into v_acct
  from wholesale_v2.v2_portal_accounts a
  join wholesale_v2.v2_wholesalers w on w.wid = a.wid
  where a.wid = p_wid and lower(a.username) = lower(p_user) and a.role = 'buyer'
    and w.active = true
    and a.password_hash = crypt(p_pass, a.password_hash)
  limit 1;

  if v_acct.id is null then
    insert into wholesale_v2.v2_login_throttle(key, fails, window_start) values (v_key, 1, now())
    on conflict (key) do update
      set fails = wholesale_v2.v2_login_throttle.fails + 1,
          locked_until = case when wholesale_v2.v2_login_throttle.fails + 1 >= MAX_FAILS
                              then now() + LOCK_LEN else null end;
    return query select false, null::uuid, null::uuid, null::text, null::text, null::text,
                        null::numeric, null::text, 'bad'::text, null::text;
    return;
  end if;

  delete from wholesale_v2.v2_login_throttle where key = v_key;

  if v_acct.client_id is not null
     and wholesale_v2.v2_is_client_banned(v_acct.wid, v_acct.client_id) then
    select w.name into v_wname from wholesale_v2.v2_wholesalers w where w.wid = v_acct.wid;
    return query select false, null::uuid, null::uuid, null::text, null::text, null::text,
                        null::numeric, null::text, 'banned'::text, v_wname;
    return;
  end if;

  if not v_acct.active then
    return query select false, null::uuid, null::uuid, null::text, null::text, null::text,
                        null::numeric, null::text, 'bad'::text, null::text;
    return;
  end if;

  return query
  select true, a.id, a.client_id, a.wid, w.name, c.shop_name, wholesale_v2.v2_client_customer_pct(c.id), a.actor_label,
         'ok'::text, null::text
  from wholesale_v2.v2_portal_accounts a
  join wholesale_v2.v2_wholesalers w on w.wid = a.wid
  left join wholesale_v2.v2_clients c on c.id = a.client_id
  where a.id = v_acct.id;
end;
$function$;

-- wholesale_v2.v2_buyer_pack(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_pack(p_account_id uuid, p_pack_id uuid)
 RETURNS TABLE(pack_id uuid, pack_name text, pack_color text, source text, product_id uuid, component_id uuid, variant_id uuid, qty_per_pack integer, sku text, unit_price numeric, extra_attrs jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if p_account_id is null or p_pack_id is null then
    return;
  end if;

  if not exists (
    select 1
      from wholesale_v2.v2_pack_definitions d
      join wholesale_v2.v2_catalog_products cp on cp.product_id = d.product_id
      join wholesale_v2.v2_buyer_catalogs(p_account_id) bc on bc.id = cp.catalog_id
     where d.id = p_pack_id and not d.archived
  ) then
    return;
  end if;

  return query
  select
    d.id, d.name, d.color, d.source, d.product_id,
    c.id, c.variant_id, c.qty_per_pack,
    v.sku, v.price, v.extra_attrs
  from wholesale_v2.v2_pack_definitions d
  left join wholesale_v2.v2_pack_components c on c.pack_id = d.id
  left join wholesale_v2.v2_product_variants v on v.id = c.variant_id and not v.archived
  where d.id = p_pack_id and not d.archived
  order by (v.extra_attrs->>'size'), c.id;
end;
$function$;

-- wholesale_v2.v2_buyer_price_overrides(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_price_overrides(p_account_id uuid)
 RETURNS TABLE(variant_id uuid, override_price numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_account wholesale_v2.v2_portal_accounts%rowtype;
begin
  select * into v_account from wholesale_v2.v2_portal_accounts
  where id = p_account_id and role = 'buyer' and active;

  if v_account.id is null or v_account.client_id is null then
    return;
  end if;

  return query
    select o.variant_id, o.override_price
    from wholesale_v2.v2_client_price_overrides o
    join wholesale_v2.v2_clients c on c.id = o.client_id
    join wholesale_v2.v2_product_variants v on v.id = o.variant_id
    join wholesale_v2.v2_products p on p.id = v.product_id
    where o.client_id = v_account.client_id
      and c.wid = v_account.wid
      and p.wid = v_account.wid;
end;
$function$;

-- wholesale_v2.v2_buyer_product_fabrics(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_product_fabrics(p_account_id uuid, p_token text DEFAULT NULL::text)
 RETURNS TABLE(product_id uuid, material text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
  with cats as (
    select bc.id
      from wholesale_v2.v2_buyer_catalogs(p_account_id) bc
     where p_account_id is not null
    union
    select t.id
      from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) t
     where p_token is not null and t.status = 'ok'
  ),
  prods as (
    select distinct r.product_id
      from cats c
      cross join lateral wholesale_v2.v2__catalog_rows(c.id) r
  )
  select p.id, btrim(p.material)
    from wholesale_v2.v2_products p
    join prods on prods.product_id = p.id
   where p.material is not null and btrim(p.material) <> '';
$function$;

-- wholesale_v2.v2_buyer_product_media(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_product_media(p_account_id uuid, p_token text DEFAULT NULL::text)
 RETURNS TABLE(product_id uuid, gallery jsonb, hide_closeups boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
  with cats as (
    select bc.id from wholesale_v2.v2_buyer_catalogs(p_account_id) bc where p_account_id is not null
    union
    select t.id from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) t where p_token is not null and t.status = 'ok'
  ), prods as (select distinct cp.product_id from cats c join wholesale_v2.v2_catalog_products cp on cp.catalog_id = c.id)
  select p.id, p.gallery, p.hide_closeups from wholesale_v2.v2_products p join prods on prods.product_id = p.id
   where not p.archived and (jsonb_array_length(p.gallery) > 0 or p.hide_closeups);
$function$;

-- wholesale_v2.v2_buyer_reopen_order(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_reopen_order(p_account_id uuid, p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_account wholesale_v2.v2_portal_accounts%rowtype;
  v_order   wholesale_v2.v2_orders%rowtype;
  v_items   jsonb;
  r         record;
begin
  select * into v_account from wholesale_v2.v2_portal_accounts
   where id = p_account_id and role = 'buyer' and active = true;
  if v_account.id is null then
    raise exception 'invalid or inactive buyer session -- please log in again';
  end if;
  select * into v_order from wholesale_v2.v2_orders where id = p_order_id for update;
  if v_order.id is null
     or v_order.wid <> v_account.wid
     or not (
          (v_account.client_id is not null and v_order.client_id = v_account.client_id)
       or (v_account.client_id is null and v_order.buyer_label = v_account.actor_label)
     ) then
    raise exception 'that order is not in your account';
  end if;
  if v_order.status <> 'new' then
    raise exception 'the wholesaler has already started on this order -- ask them to change it';
  end if;
  if v_order.location_id is null then
    raise exception 'this order has no stock location, so it cannot be changed here -- ask the wholesaler';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'variantId',   oi.variant_id,
           'productId',   pv.product_id,
           'qty',         oi.qty,
           'unitPrice',   oi.unit_price,
           'lineTotal',   oi.line_total,
           'sku',         pv.sku,
           'productName', p.name,
           'color',       pv.extra_attrs->>'color',
           'size',        pv.extra_attrs->>'size',
           'packId',      oi.pack_id,
           'packLineId',  oi.pack_line_id,
           'packQty',     oi.pack_qty,
           'buyerNote',   oi.buyer_note,
           'imageUrl',    coalesce(pv.image_url, pv.images->>0)
         ) order by oi.id), '[]'::jsonb)
    into v_items
    from wholesale_v2.v2_order_items oi
    join wholesale_v2.v2_product_variants pv on pv.id = oi.variant_id
    join wholesale_v2.v2_products p on p.id = pv.product_id
   where oi.order_id = p_order_id;
  for r in
    select oi.variant_id, sum(oi.qty)::int as qty
      from wholesale_v2.v2_order_items oi
     where oi.order_id = p_order_id
       and exists (select 1 from wholesale_v2.v2_inventory_movements m where m.reference_id = p_order_id and m.variant_id = oi.variant_id and m.movement_type = 'sale')      -- 173: only stock that was counted out goes back
     group by oi.variant_id
  loop
    update wholesale_v2.v2_inventory_balances
       set qty_on_hand = qty_on_hand + r.qty, updated_at = now()
     where variant_id = r.variant_id and location_id = v_order.location_id;
    insert into wholesale_v2.v2_inventory_movements
      (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id)
    values (r.variant_id, v_order.location_id, 'sale_reversal', r.qty, 'order', p_order_id);
  end loop;
  update wholesale_v2.v2_orders
     set status = 'cancelled',
         fulfil_note = concat_ws(E'\n', nullif(btrim(fulfil_note), ''),
           'Changed by the buyer on ' || to_char(now() at time zone 'Asia/Beirut', 'DD Mon HH24:MI')
           || ' -- their new order replaces this one.'),
         updated_at = now()
   where id = p_order_id;
  insert into wholesale_v2.v2_audit_log (actor_label, action, target_type, target_id, details)
  values (v_account.actor_label, 'buyer_reopened_order', 'order', p_order_id::text,
          jsonb_build_object('wid', v_order.wid, 'subtotal', v_order.subtotal,
                             'lines', jsonb_array_length(v_items)));
  return jsonb_build_object(
    'orderId',    p_order_id,
    'locationId', v_order.location_id,
    'catalogId',  v_order.catalog_id,
    'notes',      v_order.notes,
    'createdAt',  v_order.created_at,
    'subtotal',   v_order.subtotal,
    'items',      v_items
  );
end;
$function$;

-- wholesale_v2.v2_buyer_store_read(uuid)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_buyer_store_read(p_account_id uuid)
 RETURNS TABLE(product_id uuid, product_name text, description text, category text, created_at timestamp with time zone, selling_model text, ratio_curve jsonb, moq_qty integer, moq_reorder_qty integer, base_unit integer, moq_per_colour integer, catalog_only boolean, highlighted boolean, sort_order integer, variant_id uuid, sku text, price numeric, compare_at_price numeric, retail_price numeric, extra_attrs jsonb, variant_moq_qty integer, barcode text, image_url text, images jsonb, total_on_hand numeric, total_reserved numeric, total_available numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  -- Same guard shape as v2_buyer_catalog_read: a null account returns nothing
  -- rather than raising, so a signed-out caller looks like an empty store
  -- instead of confirming that anything is there.
  if p_account_id is null then
    return;
  end if;

  return query
  with cats as (
    -- THE GATE. Not re-implemented here on purpose -- re-deriving "which
    -- catalogues may this account see" in a second place is how the two
    -- answers drift apart, and the day they do, the wider one wins silently.
    select bc.id, row_number() over () as rk
      from wholesale_v2.v2_buyer_catalogs(p_account_id) bc
  ),
  raw as (
    select r.*, c.rk
      from cats c
      cross join lateral wholesale_v2.v2__catalog_rows(c.id) r
  ),
  dedup as (
    select distinct on (raw.product_id, raw.variant_id) raw.*
      from raw
     order by raw.product_id, raw.variant_id, raw.rk
  )
  select d.product_id, d.product_name, d.description, d.category, d.created_at,
         d.selling_model, d.ratio_curve, d.moq_qty, d.moq_reorder_qty,
         d.base_unit, d.moq_per_colour, d.catalog_only, d.highlighted,
         d.sort_order, d.variant_id, d.sku, d.price, d.compare_at_price,
         d.retail_price, d.extra_attrs, d.variant_moq_qty, d.barcode,
         d.image_url, d.images, d.total_on_hand, d.total_reserved,
         d.total_available
    from dedup d
   order by d.rk, d.sort_order nulls last, d.product_name, d.variant_id;
end;
$function$;

-- wholesale_v2.v2_can_manage_prices(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_can_manage_prices(p_wid text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
  select exists (
    select 1 from wholesale_v2.v2_user_profiles p
     where p.id = auth.uid()
       and (p.role = 'owner' or (p.role = 'wholesaler' and p.wid = p_wid))
  );
$function$;

-- wholesale_v2.v2_cancel_subscription(text,text,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_cancel_subscription(p_wid text, p_reason text DEFAULT NULL::text, p_immediate boolean DEFAULT false)
 RETURNS TABLE(ok boolean, error text, paid_until date)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_before date; v_after date; v_label text;
begin
  if not wholesale_v2.v2_is_owner() then
    return query select false, 'Only the owner can change a subscription', null::date; return;
  end if;

  select w.paid_until into v_before from wholesale_v2.v2_wholesalers w where w.wid = p_wid;
  if not found then
    return query select false, format('No wholesaler with id "%s"', p_wid), null::date; return;
  end if;

  -- Immediate termination ends access today. A plain cancel leaves
  -- paid_until alone: they paid for that time, they keep it.
  v_after := case when p_immediate then current_date else v_before end;

  select actor_label into v_label from wholesale_v2.v2_user_profiles where id = auth.uid();

  update wholesale_v2.v2_wholesalers
     set subscription_status = 'cancelled',
         paid_until   = v_after,
         cancelled_at = now(),
         cancel_reason = nullif(trim(coalesce(p_reason,'')), ''),
         updated_at   = now()
   where wid = p_wid;

  insert into wholesale_v2.v2_subscription_events
    (wid, action, paid_until_before, paid_until_after, note, actor_label, actor_id)
  values (p_wid, case when p_immediate then 'terminate' else 'cancel' end,
          v_before, v_after, p_reason, coalesce(v_label,'Owner'), auth.uid());

  return query select true, ''::text, v_after;
end; $function$;

-- wholesale_v2.v2_catalog_by_token(text,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_catalog_by_token(p_token text, p_account_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(status text, id uuid, name text, description text, wid text, is_public boolean, access_tier smallint, wholesaler_name text, billboard_enabled boolean, billboard_image_url text, billboard_media_type text, billboard_product_id uuid, billboard_cta text, highlight_label text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_cat  wholesale_v2.v2_catalogs%rowtype;
  v_acct wholesale_v2.v2_portal_accounts%rowtype;
  v_wname text;
begin
  select * into v_cat from wholesale_v2.v2_catalogs c
   where c.share_token = p_token and c.active;

  if v_cat.id is null then
    return query select 'not_found'::text, null::uuid, null::text, null::text, null::text,
                        null::boolean, null::smallint, null::text,
                        false, null::text, null::text, null::uuid, null::text, null::text;
    return;
  end if;

  select w.name into v_wname from wholesale_v2.v2_wholesalers w where w.wid = v_cat.wid;

  if v_cat.is_public then
    return query select 'ok'::text, v_cat.id, v_cat.name, v_cat.description, v_cat.wid,
                        v_cat.is_public, v_cat.access_tier, v_wname,
                        v_cat.billboard_enabled, v_cat.billboard_image_url, v_cat.billboard_media_type,
                        v_cat.billboard_product_id, v_cat.billboard_cta, v_cat.highlight_label;
    return;
  end if;

  if p_account_id is null then
    return query select 'login_required'::text, null::uuid, null::text, null::text, v_cat.wid,
                        false, v_cat.access_tier, v_wname,
                        false, null::text, null::text, null::uuid, null::text, null::text;
    return;
  end if;

  select * into v_acct from wholesale_v2.v2_portal_accounts a
   where a.id = p_account_id and a.role in ('buyer','sales') and a.active;

  -- THE TENANT BOUNDARY. Not the tier gate, and deliberately left standing.
  -- The tier check that used to sit immediately below this one returned the
  -- SAME 'denied' string from an adjacent block, which is exactly why removing
  -- the wrong one would be so hard to see. This one is which SHOP you belong
  -- to; the deleted one was your RANK inside it.
  if v_acct.id is null or v_acct.wid is distinct from v_cat.wid then
    return query select 'denied'::text, null::uuid, null::text, null::text, null::text,
                        null::boolean, null::smallint, v_wname,
                        false, null::text, null::text, null::uuid, null::text, null::text;
    return;
  end if;

  -- MOD-07: `if v_tier < v_cat.access_tier then -> denied` stood here.
  return query select 'ok'::text, v_cat.id, v_cat.name, v_cat.description, v_cat.wid,
                      v_cat.is_public, v_cat.access_tier, v_wname,
                      v_cat.billboard_enabled, v_cat.billboard_image_url, v_cat.billboard_media_type,
                      v_cat.billboard_product_id, v_cat.billboard_cta, v_cat.highlight_label;
end;
$function$;

-- wholesale_v2.v2_catalog_discount_pct(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_catalog_discount_pct(p_catalog_id uuid, p_client_id uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_cat_pct  numeric;
  v_mode     text;
  v_cust_pct numeric;
begin
  if p_catalog_id is not null then
    select discount_pct, discount_mode into v_cat_pct, v_mode
    from wholesale_v2.v2_catalogs where id = p_catalog_id;
  end if;

  if p_client_id is not null then
    select discount_pct into v_cust_pct
    from wholesale_v2.v2_clients where id = p_client_id;
  end if;

  v_cat_pct  := coalesce(v_cat_pct, 0);
  v_cust_pct := coalesce(v_cust_pct, 0);
  v_mode     := coalesce(v_mode, 'combine');

  if v_mode = 'catalog_only' then
    return v_cat_pct;
  elsif v_mode = 'customer_only' then
    return case when v_cust_pct = 0 then v_cat_pct else v_cust_pct end;
  else
    return v_cat_pct + v_cust_pct;
  end if;
end;
$function$;

-- wholesale_v2.v2_catalog_packs(text,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_catalog_packs(p_token text, p_account_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(pack_id uuid, pack_name text, pack_color text, source text, product_id uuid, component_id uuid, variant_id uuid, qty_per_pack integer, sku text, unit_price numeric, extra_attrs jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_cat_id uuid;
begin
  select r.id into v_cat_id
    from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) r
   where r.status = 'ok';
  if v_cat_id is null then
    return;
  end if;
  return query select * from wholesale_v2.v2__catalog_pack_rows(v_cat_id);
end;
$function$;

-- wholesale_v2.v2_catalog_products_by_token(text,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_catalog_products_by_token(p_token text, p_account_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(product_id uuid, sort_order integer, highlighted boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_cat_id uuid;
begin
  select r.id into v_cat_id
    from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) r
   where r.status = 'ok';

  if v_cat_id is null then
    return;
  end if;

  -- Highlighted first, and that ordering is decided HERE rather than left to
  -- the browser. "No matter what order they put them in, always the
  -- highlighted items will be on the top" is a property of the catalog, not a
  -- rendering preference, and a second sort in JavaScript is a second place
  -- for it to be got wrong.
  return query
  select cp.product_id, cp.sort_order, cp.highlighted
    from wholesale_v2.v2_catalog_products cp
    join wholesale_v2.v2_products p on p.id = cp.product_id
   where cp.catalog_id = v_cat_id and not p.archived
   order by cp.highlighted desc, cp.sort_order, cp.added_at;
end;
$function$;

-- wholesale_v2.v2_catalog_products_same_tenant()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_catalog_products_same_tenant()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare v_cat_wid text; v_prod_wid text;
begin
  select c.wid into v_cat_wid  from wholesale_v2.v2_catalogs  c where c.id = new.catalog_id;
  select p.wid into v_prod_wid from wholesale_v2.v2_products  p where p.id = new.product_id;
  if v_cat_wid is distinct from v_prod_wid then
    raise exception
      'Catalog belongs to wholesaler "%" but product belongs to "%" -- a product cannot be filed in another wholesaler''s catalog',
      v_cat_wid, v_prod_wid
      using errcode = '23514';
  end if;
  return new;
end;
$function$;

-- wholesale_v2.v2_catalog_read(text,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_catalog_read(p_token text, p_account_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(product_id uuid, product_name text, description text, category text, created_at timestamp with time zone, selling_model text, ratio_curve jsonb, moq_qty integer, moq_reorder_qty integer, base_unit integer, moq_per_colour integer, catalog_only boolean, highlighted boolean, sort_order integer, variant_id uuid, sku text, price numeric, compare_at_price numeric, retail_price numeric, extra_attrs jsonb, variant_moq_qty integer, barcode text, image_url text, images jsonb, total_on_hand numeric, total_reserved numeric, total_available numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_cat_id uuid;
begin
  select r.id into v_cat_id
    from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) r
   where r.status = 'ok';

  if v_cat_id is null then
    return;
  end if;

  return query select * from wholesale_v2.v2__catalog_rows(v_cat_id);
end;
$function$;

-- wholesale_v2.v2_catalog_stock_state(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_catalog_stock_state(p_wid text)
 RETURNS TABLE(product_id uuid, stock_state text, on_hand numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select p.id,
         case
           when p.catalog_only then 'not_tracked'
           when coalesce(sum(b.qty_on_hand), 0) <= 0 then 'out'
           else 'in'
         end,
         coalesce(sum(b.qty_on_hand), 0)
    from wholesale_v2.v2_products p
    left join wholesale_v2.v2_product_variants v
           on v.product_id = p.id and not v.archived
    left join wholesale_v2.v2_inventory_balances b
           on b.variant_id = v.id
   where p.wid = p_wid
     and (wholesale_v2.v2_is_owner() or p.wid = wholesale_v2.v2_my_wid())
   group by p.id, p.catalog_only;
$function$;

-- wholesale_v2.v2_catalog_tiers(text,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_catalog_tiers(p_token text, p_account_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(product_id uuid, min_qty integer, unit_price numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_cat_id uuid;
begin
  select r.id into v_cat_id
    from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) r
   where r.status = 'ok';
  if v_cat_id is null then return; end if;
  return query select * from wholesale_v2.v2__catalog_tier_rows(v_cat_id);
end;
$function$;

-- wholesale_v2.v2_catalogs_touch()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_catalogs_touch()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin new.updated_at := now(); return new; end;
$function$;

-- wholesale_v2.v2_client_buyer_account(uuid)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_client_buyer_account(p_client_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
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
$function$;

-- wholesale_v2.v2_client_customer_pct(uuid)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_client_customer_pct(p_client_id uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select greatest(coalesce(c.discount_pct, 0), coalesce(t.discount_pct, 0))
  from wholesale_v2.v2_clients c
  left join wholesale_v2.v2_customer_tiers t on t.wid = c.wid and t.tier = c.price_tier
  where c.id = p_client_id;
$function$;

-- wholesale_v2.v2_client_overrides_list(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_client_overrides_list(p_account_id uuid, p_client_id uuid)
 RETURNS TABLE(id uuid, variant_id uuid, override_price numeric, note text, base_price numeric, sku text, product_name text, color text, size text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text;
begin
  select c.wid into v_wid from wholesale_v2.v2_clients c where c.id = p_client_id;
  if v_wid is null or wholesale_v2.v2_override_actor_can_act(p_account_id, v_wid) is not true then
    return;
  end if;

  return query
    select o.id, o.variant_id, o.override_price, o.note,
           v.price, v.sku, p.name,
           v.extra_attrs->>'color', v.extra_attrs->>'size'
    from wholesale_v2.v2_client_price_overrides o
    join wholesale_v2.v2_product_variants v on v.id = o.variant_id
    join wholesale_v2.v2_products p on p.id = v.product_id
    where o.client_id = p_client_id and p.wid = v_wid
    order by o.created_at desc;
end;
$function$;

-- wholesale_v2.v2_confirm_reservation(bigint,uuid,uuid)   rights: {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_confirm_reservation(p_reservation_id bigint, p_order_id uuid DEFAULT NULL::uuid, p_actor_id uuid DEFAULT NULL::uuid)
 RETURNS wholesale_v2.v2_inventory_balances
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_res v2_stock_reservations; v_row v2_inventory_balances;
begin
  select * into v_res from v2_stock_reservations where id = p_reservation_id and status = 'active';
  if v_res is null then raise exception 'reservation not active or not found'; end if;
  if v_res.untracked then update v2_stock_reservations set status = 'confirmed' where id = p_reservation_id; return null; end if;      -- 173

  update v2_inventory_balances
    set qty_on_hand = qty_on_hand - v_res.qty, qty_reserved = qty_reserved - v_res.qty, updated_at = now()
    where variant_id = v_res.variant_id and location_id = v_res.location_id
    returning * into v_row;

  update v2_stock_reservations set status = 'confirmed' where id = p_reservation_id;

  insert into v2_inventory_movements
    (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id, actor_id)
    values (v_res.variant_id, v_res.location_id, 'sale', -v_res.qty, 'order', p_order_id, p_actor_id);

  return v_row;
end; $function$;

-- wholesale_v2.v2_create_client(text,text,text,text[],text,text,numeric,smallint,jsonb)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_create_client(p_shop_name text, p_owner_name text, p_phone text, p_sells text[], p_username text, p_password text DEFAULT NULL::text, p_discount_pct numeric DEFAULT 0, p_access_tier smallint DEFAULT 1, p_extra jsonb DEFAULT '{}'::jsonb)
 RETURNS TABLE(ok boolean, msg text, client_id uuid, account_id uuid, username text, temp_password text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid text; v_client_id uuid; v_account_id uuid; v_user text; v_pass text; v_generated boolean := false;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then
    return query select false, 'Only a wholesaler can add a client.', null::uuid, null::uuid, null::text, null::text; return;
  end if;
  if coalesce(btrim(p_shop_name), '') = '' then
    return query select false, 'Company name is required.', null::uuid, null::uuid, null::text, null::text; return; end if;
  if coalesce(btrim(p_owner_name), '') = '' then
    return query select false, 'Owner name is required.', null::uuid, null::uuid, null::text, null::text; return; end if;
  if coalesce(btrim(p_phone), '') = '' then
    return query select false, 'Owner phone is required.', null::uuid, null::uuid, null::text, null::text; return; end if;
  if coalesce(btrim(p_username), '') = '' then
    return query select false, 'Username is required.', null::uuid, null::uuid, null::text, null::text; return; end if;

  v_user := lower(btrim(p_username));

  -- Desk #963: the same phone may hold several shops (one owner, several shops), so a known number is no refusal.
  if exists (select 1 from wholesale_v2.v2_portal_accounts a
              where a.wid = v_wid and lower(a.username) = v_user and a.role = 'buyer') then
    return query select false, 'That username is already taken.', null::uuid, null::uuid, null::text, null::text; return; end if;
  if exists (select 1 from wholesale_v2.v2_clients c2 where c2.wid = v_wid and c2.shop_name = btrim(p_shop_name)) then
    return query select false, 'You already have a client with that company name.', null::uuid, null::uuid, null::text, null::text; return; end if;

  if p_password is null or btrim(p_password) = '' then
    v_pass := encode(extensions.gen_random_bytes(9), 'base64');
    v_pass := replace(replace(replace(v_pass, '/', '2'), '+', '9'), '=', '');
    v_generated := true;
  else
    if length(p_password) < 6 then
      return query select false, 'A typed password must be at least 6 characters.', null::uuid, null::uuid, null::text, null::text; return; end if;
    v_pass := p_password;
  end if;

  insert into wholesale_v2.v2_clients (
    wid, shop_name, owner_name, phone, sells, discount_pct, access_tier, status,
    city, area, address, country, phone2, email, business_type,
    branches, years_in_business, instagram, language, heard_from, commercial_reg, vat_number, note, buyer_kind
  ) values (
    v_wid, btrim(p_shop_name), btrim(p_owner_name), btrim(p_phone), coalesce(p_sells, '{}'::text[]),
    coalesce(p_discount_pct, 0), coalesce(p_access_tier, 1), 'active',
    nullif(btrim(coalesce(p_extra->>'city','')),''), nullif(btrim(coalesce(p_extra->>'area','')),''),
    nullif(btrim(coalesce(p_extra->>'address','')),''), nullif(btrim(coalesce(p_extra->>'country','')),''),
    nullif(btrim(coalesce(p_extra->>'phone2','')),''), nullif(btrim(coalesce(p_extra->>'email','')),''),
    nullif(btrim(coalesce(p_extra->>'business_type','')),''),
    nullif(p_extra->>'branches','')::smallint, nullif(p_extra->>'years_in_business','')::smallint,
    nullif(btrim(coalesce(p_extra->>'instagram','')),''), nullif(btrim(coalesce(p_extra->>'language','')),''),
    nullif(btrim(coalesce(p_extra->>'heard_from','')),''), nullif(btrim(coalesce(p_extra->>'commercial_reg','')),''),
    nullif(btrim(coalesce(p_extra->>'vat_number','')),''), nullif(btrim(coalesce(p_extra->>'note','')),''), 'trader'
  ) returning id into v_client_id;

  insert into wholesale_v2.v2_portal_accounts (wid, role, username, password_hash, client_id, actor_label, must_change_password)
  values (v_wid, 'buyer', v_user, extensions.crypt(v_pass, extensions.gen_salt('bf')), v_client_id, btrim(p_owner_name), v_generated)
  returning id into v_account_id;

  insert into wholesale_v2.v2_audit_log (actor_label, action, target_type, target_id, details)
  values (v_wid, 'client_created', 'client', v_client_id::text,
          jsonb_build_object('shop_name', btrim(p_shop_name), 'username', v_user, 'password_generated', v_generated));

  return query select true, 'Client created.', v_client_id, v_account_id, v_user,
                      case when v_generated then v_pass else null end;
end;
$function$;

-- wholesale_v2.v2_create_invite(text,text,text,integer)   rights: {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_create_invite(p_role text, p_wid text, p_wholesaler_name text, p_expires_in_days integer DEFAULT 14)
 RETURNS TABLE(ok boolean, msg text, code text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
declare
  v_code text;
begin
  if not v2_is_owner() then
    return query select false, 'Only an owner can create invites', null::text;
    return;
  end if;
  if p_role not in ('owner','wholesaler') then
    return query select false, 'Invalid role for an invite', null::text;
    return;
  end if;
  if p_role = 'wholesaler' and (p_wid is null or not exists (select 1 from v2_wholesalers w where w.wid = p_wid)) then
    return query select false, 'A wholesaler invite needs a valid existing wid', null::text;
    return;
  end if;

  v_code := encode(gen_random_bytes(18), 'base64');
  v_code := replace(replace(replace(v_code, '/', '_'), '+', '-'), '=', '');

  insert into v2_invites (code, role, wid, wholesaler_name, created_by, expires_at)
  values (v_code, p_role, p_wid, p_wholesaler_name, auth.uid(), now() + make_interval(days => p_expires_in_days));

  return query select true, '', v_code;
end;
$function$;

-- wholesale_v2.v2_create_location(text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_create_location(p_wid text, p_name text)
 RETURNS TABLE(ok boolean, error text, id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_name text; v_id uuid; v_first boolean;
begin
  perform wholesale_v2.v2_require_owner_or_own(p_wid);
  v_name := trim(coalesce(p_name, ''));
  if v_name = '' then
    return query select false, 'Give the location a name.', null::uuid; return;
  end if;
  if exists (select 1 from wholesale_v2.v2_locations l
             where l.wid = p_wid and not l.archived and lower(l.name) = lower(v_name)) then
    return query select false, format('You already have a location called "%s".', v_name), null::uuid; return;
  end if;
  v_first := not exists (select 1 from wholesale_v2.v2_locations l
                         where l.wid = p_wid and not l.archived);
  insert into wholesale_v2.v2_locations (wid, name, is_default, archived)
  values (p_wid, v_name, v_first, false)
  returning wholesale_v2.v2_locations.id into v_id;
  return query select true, ''::text, v_id;
end; $function$;

-- wholesale_v2.v2_create_portal_account(text,text,text,text,uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_create_portal_account(p_role text, p_wid text, p_username text, p_password text, p_client_id uuid DEFAULT NULL::uuid, p_actor_label text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text, account_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
declare
  v_id uuid;
begin
  if not (v2_is_owner() or v2_my_wid() = p_wid) then
    return query select false, 'Not authorized', null::uuid;
    return;
  end if;
  if p_role not in ('buyer','sales') then
    return query select false, 'Invalid role', null::uuid;
    return;
  end if;

  p_username := lower(trim(p_username));
  if p_username = '' or p_password is null or length(p_password) < 6 then
    return query select false, 'Username and a password (6+ characters) are required', null::uuid;
    return;
  end if;

  if p_role = 'buyer' and exists (select 1 from v2_portal_accounts where wid = p_wid and role = 'buyer' and lower(username) = p_username) then
    return query select false, 'That username is already used by another buyer at this wholesaler', null::uuid;
    return;
  end if;
  if p_role = 'sales' and exists (select 1 from v2_portal_accounts where role = 'sales' and lower(username) = p_username) then
    return query select false, 'That username is taken -- pick another', null::uuid;
    return;
  end if;

  insert into v2_portal_accounts (wid, role, username, password_hash, client_id, actor_label)
  values (p_wid, p_role, p_username, crypt(p_password, gen_salt('bf')), p_client_id, coalesce(nullif(trim(p_actor_label), ''), p_username))
  returning id into v_id;

  return query select true, '', v_id;
end;
$function$;

-- wholesale_v2.v2_create_share_link(text,text,text,numeric,integer,uuid,integer,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_create_share_link(p_kind text DEFAULT 'one_time'::text, p_invitee_name text DEFAULT NULL::text, p_invitee_phone text DEFAULT NULL::text, p_discount_pct numeric DEFAULT NULL::numeric, p_max_uses integer DEFAULT NULL::integer, p_catalog_id uuid DEFAULT NULL::uuid, p_days integer DEFAULT 30, p_note text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text, link_id uuid, token text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid   text;
  v_key   text;
  v_row   wholesale_v2.v2_share_links%rowtype;
  v_clash text;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then
    return query select false, 'Only a wholesaler can make a share link.',
      null::uuid, null::text, null::timestamptz;
    return;
  end if;

  if p_kind is null or p_kind not in ('one_time','unlimited','approval','capped') then
    return query select false, 'Choose a link type: one person, unlimited, approval needed, or a set number.',
      null::uuid, null::text, null::timestamptz;
    return;
  end if;

  -- EVERY REFUSAL BELOW IS ALSO A CHECK CONSTRAINT ON THE TABLE (127), and
  -- that duplication is deliberate. The constraint is what makes the rule
  -- true; these sentences are what make it USABLE. Without them the wholesaler
  -- gets Postgres error text; without the constraint, a second caller written
  -- next year gets no rule at all.
  v_key := wholesale_v2.v2_normalise_channel('phone', p_invitee_phone);

  if p_kind = 'one_time' and v_key is null then
    return query select false,
      'A one-person link needs their phone number — that number is what proves it is them.',
      null::uuid, null::text, null::timestamptz;
    return;
  end if;

  if p_kind = 'capped' and (p_max_uses is null or p_max_uses < 1) then
    return query select false, 'How many shops should this link let in automatically?',
      null::uuid, null::text, null::timestamptz;
    return;
  end if;
  if p_kind <> 'capped' and p_max_uses is not null then
    return query select false,
      'Only a "set number" link takes a number. Choose that type, or leave the number blank.',
      null::uuid, null::text, null::timestamptz;
    return;
  end if;

  -- Decision D-5, in a sentence rather than as a constraint violation.
  if p_discount_pct is not null and p_kind <> 'one_time' then
    return query select false,
      'A discount can only go on a one-person link. Anyone can forward the other kinds, and a rate you agreed with one shop would go with it.',
      null::uuid, null::text, null::timestamptz;
    return;
  end if;
  if p_discount_pct is not null and (p_discount_pct < -100 or p_discount_pct > 100) then
    return query select false, 'A discount has to be between -100 and 100.',
      null::uuid, null::text, null::timestamptz;
    return;
  end if;

  -- The shelf must be theirs. The composite foreign key from 127 already makes
  -- this impossible to store; saying it here turns "foreign key violation" into
  -- a sentence, and the gate asserts BOTH.
  if p_catalog_id is not null
     and not exists (select 1 from wholesale_v2.v2_catalogs c
                      where c.id = p_catalog_id and c.wid = v_wid) then
    return query select false, 'That catalogue is not one of yours.',
      null::uuid, null::text, null::timestamptz;
    return;
  end if;

  ----------------------------------------------------------------- D-2
  if v_key is not null then
    select c.shop_name into v_clash
      from wholesale_v2.v2_clients c
     where c.wid = v_wid
       and wholesale_v2.v2_normalise_channel('phone', c.phone) = v_key
     limit 1;
    if v_clash is not null then
      return query select false,
        format('%s is already your customer on that number. Change their discount on their client record instead — a second link would give them a second account.', v_clash),
        null::uuid, null::text, null::timestamptz;
      return;
    end if;
  end if;

  -- Decision D-6. Clamped rather than trusted, exactly as 089 clamps its own:
  -- a caller-supplied 36500 is a link that never dies, which is the same as no
  -- expiry at all.
  if p_days is null or p_days < 1 then p_days := 30; end if;
  if p_days > 180 then p_days := 180; end if;

  insert into wholesale_v2.v2_share_links
    (wid, kind, catalog_id, max_uses, invitee_name, invitee_phone, discount_pct,
     note, created_by, expires_at)
  values
    (v_wid, p_kind, p_catalog_id, p_max_uses,
     nullif(btrim(p_invitee_name), ''), nullif(btrim(p_invitee_phone), ''),
     p_discount_pct, nullif(btrim(p_note), ''), auth.uid(),
     now() + make_interval(days => p_days))
  returning * into v_row;

  return query select true, 'ok'::text, v_row.id, v_row.token, v_row.expires_at;
end;
$function$;

-- wholesale_v2.v2_create_staff_account(text,text,text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_create_staff_account(p_wid text, p_desk text, p_username text, p_password text, p_actor_label text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text, staff_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_id uuid;
  v_user text := lower(trim(coalesce(p_username,'')));
begin
  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() = p_wid) then
    return query select false, 'Not authorized', null::uuid; return;
  end if;
  if p_desk not in ('warehouse','finance') then
    return query select false, 'A desk is either warehouse or finance', null::uuid; return;
  end if;
  if v_user = '' then
    return query select false, 'A username is required', null::uuid; return;
  end if;
  if length(coalesce(p_password,'')) < 8 then
    return query select false, 'Use at least 8 characters', null::uuid; return;
  end if;
  if exists (select 1 from wholesale_v2.v2_staff_accounts
              where wid = p_wid and lower(username) = v_user) then
    return query select false, 'Somebody at this store already uses that name', null::uuid; return;
  end if;

  insert into wholesale_v2.v2_staff_accounts (wid, desk, username, password_hash, actor_label, created_by)
  values (p_wid, p_desk, v_user,
          extensions.crypt(p_password, extensions.gen_salt('bf')),
          nullif(trim(coalesce(p_actor_label,'')),''), auth.uid())
  returning id into v_id;

  return query select true, 'Created', v_id;
end;
$function$;

-- wholesale_v2.v2_create_wholesaler(text,text,text,text,text,text,text,text,text,text[],text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_create_wholesaler(p_handle text, p_brand text, p_password text, p_name text DEFAULT NULL::text, p_industry text DEFAULT NULL::text, p_location text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_email text DEFAULT NULL::text, p_currency text DEFAULT '$'::text, p_categories text[] DEFAULT '{}'::text[], p_notes text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, error text, wid text, login_email text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
begin
  if not wholesale_v2.v2_is_owner() then
    return query select false, 'Only the owner can create a wholesaler', null::text, null::text;
    return;
  end if;
  return query select c.ok, c.error, c.wid, c.login_email
    from wholesale_v2._create_wholesaler(p_handle, p_brand, p_password, p_name, p_industry, p_location, p_phone, p_email, p_currency, p_categories, p_notes) c;
end $function$;

-- wholesale_v2.v2_decline_signup_request(uuid,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_decline_signup_request(p_id uuid, p_reason_code text, p_reason_text text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_req wholesale_v2.v2_signup_requests%rowtype;
begin
  select * into v_req from wholesale_v2.v2_signup_requests where id = p_id for update;
  if v_req.id is null then
    return query select false, 'That request no longer exists.'; return;
  end if;

  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() = v_req.wid) then
    return query select false, 'Not authorized'; return;
  end if;

  if v_req.status = 'approved' then
    return query select false,
      'That request was already approved. To take their access away, ban the client instead — it is reversible and it actually closes the login.';
    return;
  end if;

  if coalesce(p_reason_code,'') = '' then
    return query select false,
      'Choose a reason. It is recorded, and it is what the buyer is told — a decline nobody can explain is the complaint that comes back.';
    return;
  end if;

  update wholesale_v2.v2_signup_requests
     set status      = 'rejected',
         reason_code = p_reason_code,
         reason_text = nullif(btrim(coalesce(p_reason_text,'')), ''),
         reviewed_by = wholesale_v2.v2_access_actor(),
         reviewed_at = now(),
         decided_at  = now()
   where id = p_id;

  return query select true, 'Declined, and the reason is recorded.';
end $function$;

-- wholesale_v2.v2_decrement_stock(uuid,uuid,integer,text,text,uuid,uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_decrement_stock(p_variant_id uuid, p_location_id uuid, p_qty integer, p_movement_type text, p_reference_type text DEFAULT NULL::text, p_reference_id uuid DEFAULT NULL::uuid, p_actor_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS wholesale_v2.v2_inventory_balances
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_row v2_inventory_balances;
begin
  if p_qty <= 0 then raise exception 'qty must be positive'; end if;

  update v2_inventory_balances
    set qty_on_hand = qty_on_hand - p_qty, updated_at = now()
    where variant_id = p_variant_id and location_id = p_location_id
      and qty_on_hand >= p_qty
    returning * into v_row;

  if v_row is null then
    return null;
  end if;

  insert into v2_inventory_movements
    (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id, actor_id, note)
    -- 070: see v2_receive_stock above.
    values (p_variant_id, p_location_id, p_movement_type, -p_qty, p_reference_type, p_reference_id,
            coalesce(p_actor_id, auth.uid()), p_note);

  return v_row;
end; $function$;

-- wholesale_v2.v2_demo_buyer_session(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_demo_buyer_session(p_wid text)
 RETURNS TABLE(ok boolean, account_id uuid, client_id uuid, wid text, wholesaler_name text, shop_name text, discount_pct numeric, actor_label text, main_slug text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
  select true, a.id, a.client_id, a.wid, w.name, c.shop_name, wholesale_v2.v2_client_customer_pct(c.id), a.actor_label,
         (select s.slug from wholesale_v2.v2_storefronts s where s.wid = a.wid and s.is_main and s.active limit 1)
  from wholesale_v2.v2_demo_stores d
  join wholesale_v2.v2_portal_accounts a on a.id = d.account_id and a.wid = d.wid and a.role = 'buyer' and a.active
  join wholesale_v2.v2_wholesalers w on w.wid = a.wid and w.active
  left join wholesale_v2.v2_clients c on c.id = a.client_id
  where d.wid = p_wid
$function$;

-- wholesale_v2.v2_desk_accept(uuid,uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_desk_accept(p_staff_id uuid, p_order_id uuid, p_desk text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_state text;
begin
  if p_desk not in ('warehouse','finance') then
    return query select false, 'Not authorized'; return;
  end if;
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, p_desk);
  if v_wid is null then return query select false, 'Not authorized'; return; end if;

  update wholesale_v2.v2_order_desk_assignments
     set state = 'accepted', accepted_at = now(), accepted_by = p_staff_id, updated_at = now()
   where order_id = p_order_id and wid = v_wid and desk = p_desk and state = 'sent'
  returning state into v_state;

  if v_state is null then
    return query select false, 'That order is not waiting on this desk'; return;
  end if;
  return query select true, 'Accepted';
end;
$function$;

-- wholesale_v2.v2_desk_complete(uuid,uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_desk_complete(p_staff_id uuid, p_order_id uuid, p_desk text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_state text;
begin
  if p_desk not in ('warehouse','finance') then
    return query select false, 'Not authorized'; return;
  end if;
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, p_desk);
  if v_wid is null then return query select false, 'Not authorized'; return; end if;

  update wholesale_v2.v2_order_desk_assignments
     set state = 'done', completed_at = now(), completed_by = p_staff_id, updated_at = now()
   where order_id = p_order_id and wid = v_wid and desk = p_desk
     and state in ('sent','accepted')
  returning state into v_state;

  if v_state is null then
    return query select false, 'That order is not open on this desk'; return;
  end if;
  return query select true, 'Marked done';
end;
$function$;

-- wholesale_v2.v2_desk_note(uuid,uuid,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_desk_note(p_staff_id uuid, p_order_id uuid, p_desk text, p_note text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_n integer;
begin
  if p_desk not in ('warehouse','finance') then
    return query select false, 'Not authorized'; return;
  end if;
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, p_desk);
  if v_wid is null then return query select false, 'Not authorized'; return; end if;

  update wholesale_v2.v2_order_desk_assignments
     set desk_note = nullif(trim(coalesce(p_note,'')),''), updated_at = now()
   where order_id = p_order_id and wid = v_wid and desk = p_desk;
  get diagnostics v_n = row_count;
  if v_n = 0 then return query select false, 'That order is not on this desk'; return; end if;
  return query select true, 'Saved';
end;
$function$;

-- wholesale_v2.v2_desk_pick(uuid,uuid,bigint,integer)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_desk_pick(p_staff_id uuid, p_order_id uuid, p_order_item_id bigint, p_picked_qty integer)
 RETURNS TABLE(ok boolean, msg text, picked_qty integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_expected integer; v_variant uuid;
begin
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, 'warehouse');
  if v_wid is null then return query select false, 'Not authorized', 0; return; end if;

  select i.qty, i.variant_id into v_expected, v_variant
    from wholesale_v2.v2_order_items i
    join wholesale_v2.v2_orders o on o.id = i.order_id
    join wholesale_v2.v2_order_desk_assignments a
      on a.order_id = o.id and a.desk='warehouse' and a.wid = v_wid
   where i.id = p_order_item_id and i.order_id = p_order_id and o.wid = v_wid
     and a.state in ('sent','accepted');
  if v_expected is null then
    return query select false, 'That line is not on this desk', 0; return;
  end if;

  if p_picked_qty is null or p_picked_qty < 0 then
    return query select false, 'A picked count cannot be negative', 0; return;
  end if;
  if p_picked_qty > v_expected then
    return query select false, 'That is more than the order asks for (' || v_expected || ')', 0; return;
  end if;

  insert into wholesale_v2.v2_order_pick_items (order_id, order_item_id, variant_id, expected_qty, picked_qty, picked_at, updated_at)
  values (p_order_id, p_order_item_id, v_variant, v_expected, p_picked_qty,
          case when p_picked_qty > 0 then now() else null end, now())
  on conflict (order_item_id) do update
     set picked_qty = excluded.picked_qty,
         expected_qty = excluded.expected_qty,
         picked_at = case when excluded.picked_qty > 0 then now() else null end,
         updated_at = now();

  return query select true, 'Saved', p_picked_qty;
end;
$function$;

-- wholesale_v2.v2_desk_return(uuid,uuid,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_desk_return(p_staff_id uuid, p_order_id uuid, p_desk text, p_reason text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_state text; v_reason text := nullif(trim(coalesce(p_reason,'')),'');
begin
  if p_desk not in ('warehouse','finance') then
    return query select false, 'Not authorized'; return;
  end if;
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, p_desk);
  if v_wid is null then return query select false, 'Not authorized'; return; end if;

  if v_reason is null then
    return query select false, 'Say what is wrong, so the office can fix it'; return;
  end if;

  update wholesale_v2.v2_order_desk_assignments
     set state = 'returned', returned_at = now(), returned_by = p_staff_id,
         return_reason = v_reason, updated_at = now()
   where order_id = p_order_id and wid = v_wid and desk = p_desk
     and state in ('sent','accepted')
  returning state into v_state;

  if v_state is null then
    return query select false, 'That order is not open on this desk'; return;
  end if;
  return query select true, 'Handed back';
end;
$function$;

-- wholesale_v2.v2_desk_send(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_desk_send(p_order_id uuid, p_desk text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_status text;
begin
  select o.wid, o.status into v_wid, v_status
    from wholesale_v2.v2_orders o where o.id = p_order_id;
  if v_wid is null then return query select false, 'No such order'; return; end if;
  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() = v_wid) then
    return query select false, 'Not authorized'; return;
  end if;
  if p_desk not in ('warehouse','finance') then
    return query select false, 'A desk is either warehouse or finance'; return;
  end if;

  insert into wholesale_v2.v2_order_desk_assignments (order_id, wid, desk, sent_by, auto)
  values (p_order_id, v_wid, p_desk, auth.uid(), false)
  on conflict (order_id, desk) do update
     set state = case when wholesale_v2.v2_order_desk_assignments.state = 'returned'
                      then 'sent' else wholesale_v2.v2_order_desk_assignments.state end,
         return_reason = case when wholesale_v2.v2_order_desk_assignments.state = 'returned'
                              then null else wholesale_v2.v2_order_desk_assignments.return_reason end,
         returned_at = case when wholesale_v2.v2_order_desk_assignments.state = 'returned'
                            then null else wholesale_v2.v2_order_desk_assignments.returned_at end,
         sent_at = now(), sent_by = auth.uid(), auto = false, updated_at = now();

  return query select true, 'Sent to the ' || p_desk || ' desk';
end;
$function$;

-- wholesale_v2.v2_directory_list(uuid,text,integer,integer)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_directory_list(p_account_id uuid, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS TABLE(wid text, name text, brand text, logo text, categories text[], access text, access_sla_hours integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_person uuid;
  v_wid    text;
begin
  if p_account_id is null or not wholesale_v2.v2_account_can_act(p_account_id) then
    return;
  end if;

  select a.person_id, a.wid into v_person, v_wid
    from wholesale_v2.v2_portal_accounts a
   where a.id = p_account_id;

  if p_limit is null or p_limit < 1 then p_limit := 50; end if;
  if p_limit > 100 then p_limit := 100; end if;
  if p_offset is null or p_offset < 0 then p_offset := 0; end if;

  return query
  with declared as (
    select wc.wid, c.name, c.sort_order, 0 as src
      from wholesale_v2.v2_wholesaler_categories wc
      join wholesale_v2.v2_categories c on c.id = wc.category_id
     where c.active
  ),
  derived as (
    select distinct p.wid, btrim(p.category) as name, 9999 as sort_order, 1 as src
      from wholesale_v2.v2_products p
     where coalesce(p.archived, false) = false
       and p.category is not null and btrim(p.category) <> ''
  ),
  cats as (
    select u.wid, u.name, min(u.src) as src, min(u.sort_order) as sort_order
      from (select * from declared union all select * from derived) u
     group by u.wid, u.name
  ),
  cat_agg as (
    select cats.wid, array_agg(cats.name order by cats.src, cats.sort_order, cats.name) as names
      from cats group by cats.wid
  )
  select
    w.wid,
    coalesce(nullif(btrim(w.name), ''), w.brand, w.wid)  as name,
    w.brand,
    w.logo,
    coalesce(ca.names, array[]::text[])                  as categories,
    case
      when v_person is not null and exists (
             select 1 from wholesale_v2.v2_person_memberships m
              where m.person_id = v_person and m.wid = w.wid and m.active
           ) then 'member'
      when v_wid is not null and w.wid = v_wid then 'member'
      when v_person is not null and exists (
             select 1 from wholesale_v2.v2_signup_requests r
              where r.person_id = v_person and r.wid = w.wid and r.status = 'pending'
           ) then 'pending'
      else 'none'
    end as access,
    coalesce(v2w.access_sla_hours, 48) as access_sla_hours
  from public.wholesalers w
  left join cat_agg ca on ca.wid = w.wid
  left join wholesale_v2.v2_wholesalers v2w on v2w.wid = w.wid
  where w.active
    and (
      p_search is null or btrim(p_search) = ''
      or w.name  ilike '%' || btrim(p_search) || '%'
      or w.brand ilike '%' || btrim(p_search) || '%'
    )
  order by
    case when v_person is not null and exists (
           select 1 from wholesale_v2.v2_person_memberships m
            where m.person_id = v_person and m.wid = w.wid and m.active) then 0
         when v_wid is not null and w.wid = v_wid then 0
         else 1 end,
    coalesce(nullif(btrim(w.name), ''), w.brand, w.wid)
  limit p_limit offset p_offset;
end;
$function$;

-- wholesale_v2.v2_directory_request_access(text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_directory_request_access(p_account_id text, p_wid text, p_note text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_acc    uuid;
  v_person uuid;
  v_label  text;
  v_shop   text;
  v_st     record;
  v_note   text;
  v_name   text;
begin
  begin
    v_acc := p_account_id::uuid;
  exception when others then
    return query select false, 'Please sign in again.'; return;
  end;

  if not wholesale_v2.v2_account_can_act(v_acc) then
    return query select false, 'Please sign in again.'; return;
  end if;

  if p_wid is null or not exists (
       select 1 from public.wholesalers w where w.wid = p_wid and w.active) then
    return query select false, 'That wholesaler is not available.'; return;
  end if;

  select a.person_id, a.actor_label, c.shop_name
    into v_person, v_label, v_shop
    from wholesale_v2.v2_portal_accounts a
    left join wholesale_v2.v2_clients c on c.id = a.client_id
   where a.id = v_acc;

  v_name := coalesce(nullif(btrim(v_shop), ''), nullif(btrim(v_label), ''), 'A shop on OGGI');

  select * into v_st
    from wholesale_v2.v2_access_reapply_standing(v_person, p_wid, v_name);

  if v_st.state = 'member' then
    return query select false, 'You already have access to this wholesaler.'; return;
  end if;

  if v_st.state = 'pending' then
    return query select false, 'You have already asked this wholesaler. They have your request.'; return;
  end if;

  if v_st.state = 'approved' then
    return query select false, 'This wholesaler approved you already. If you cannot get in, ask them to check your login rather than sending another request.'; return;
  end if;

  if v_st.state = 'blocked' then
    return query select false, coalesce(v_st.advice,
      'Applying again will not help here — contact the store directly.'); return;
  end if;

  if v_st.state = 'exhausted' then
    return query select false,
      'You have asked this wholesaler ' || v_st.attempts_used ||
      ' times and they have said no. Another request will not be read differently — talk to them directly instead.'; return;
  end if;

  if v_st.state = 'wait' then
    return query select false,
      'You can ask this wholesaler again on ' ||
      to_char(v_st.next_at, 'FMDD Mon YYYY') || '. ' ||
      coalesce(v_st.advice, 'Nothing is lost — they can still see your earlier request.'); return;
  end if;

  v_note := nullif(btrim(coalesce(p_note,'')), '');

  if v_st.needs_note and (v_note is null or length(v_note) < 10) then
    return query select false,
      'Write a line or two about your shop before you ask again. ' ||
      coalesce(v_st.advice, 'The same request sent twice gets the same answer.'); return;
  end if;

  if v_st.needs_note and v_note is not null and v_st.last_note is not null
     and lower(regexp_replace(v_note, '\s+', ' ', 'g'))
       = lower(regexp_replace(v_st.last_note, '\s+', ' ', 'g')) then
    return query select false,
      'That is word for word what you sent last time, and it was turned down. Tell them something they did not have.'; return;
  end if;

  if not wholesale_v2.v2_rate_limit_check('signup_request|' || p_wid, 30, 3600) then
    return query select false, 'Too many requests for this wholesaler right now -- please try again later.'; return;
  end if;

  insert into wholesale_v2.v2_signup_requests
    (wid, buyer_name, location, volume, sells, status, person_id, supersedes, attempt)
  values (p_wid, v_name, null, null, v_note, 'pending', v_person,
          v_st.latest_id, greatest(1, coalesce(v_st.next_attempt, 1)));

  if coalesce(v_st.next_attempt, 1) > 1 then
    return query select true, 'Sent again, with your earlier request attached so they can see the whole story.';
  else
    return query select true, 'Sent. The wholesaler will see your request.';
  end if;
end;
$function$;

-- wholesale_v2.v2_dispatch_integration_event(text,text,text,jsonb)   rights: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_dispatch_integration_event(p_wid text, p_integration_type text, p_event_type text, p_payload jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'net'
AS $function$
declare
  v_settings record;
  v_event_id bigint;
  v_request_id bigint;
  v_webhook_url text;
begin
  select * into v_settings from v2_integration_settings
    where wid = p_wid and integration_type = p_integration_type and enabled = true;

  if not found then
    insert into v2_integration_events (wid, integration_type, event_type, direction, status, detail)
      values (p_wid, p_integration_type, p_event_type, 'outbound', 'skipped', 'integration not enabled')
      returning id into v_event_id;
    return v_event_id;
  end if;

  insert into v2_integration_events (wid, integration_type, event_type, direction, status)
    values (p_wid, p_integration_type, p_event_type, 'outbound', 'pending')
    returning id into v_event_id;

  if p_integration_type = 'zapier' then
    v_webhook_url := v_settings.config->>'webhook_url';
    if v_webhook_url is null or v_webhook_url = '' then
      update v2_integration_events set status = 'failed', detail = 'no webhook_url configured', updated_at = now() where id = v_event_id;
      return v_event_id;
    end if;
    select net.http_post(
      url := v_webhook_url,
      body := jsonb_build_object('event_type', p_event_type, 'wid', p_wid, 'data', p_payload, 'event_id', v_event_id),
      headers := jsonb_build_object('Content-Type', 'application/json')
    ) into v_request_id;
    update v2_integration_events set status = 'dispatched', detail = 'pg_net request id ' || v_request_id, updated_at = now() where id = v_event_id;
  else
    select net.http_post(
      url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/integration-dispatch',
      body := jsonb_build_object('event_id', v_event_id, 'wid', p_wid, 'integration_type', p_integration_type, 'event_type', p_event_type, 'payload', p_payload),
      headers := jsonb_build_object('Content-Type', 'application/json')
    ) into v_request_id;
    update v2_integration_events set status = 'dispatched', detail = 'pg_net request id ' || v_request_id, updated_at = now() where id = v_event_id;
  end if;

  update v2_integration_settings set last_sync_at = now(), updated_at = now() where wid = p_wid and integration_type = p_integration_type;

  return v_event_id;
exception when others then
  update v2_integration_events set status = 'failed', detail = sqlerrm, updated_at = now() where id = v_event_id;
  return v_event_id;
end;
$function$;

-- wholesale_v2.v2_ean13_check_digit(text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ean13_check_digit(p_first12 text)
 RETURNS integer
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare
  s int := 0;
  i int;
  d int;
begin
  if p_first12 !~ '^[0-9]{12}$' then
    raise exception 'v2_ean13_check_digit expects exactly 12 digits, got %', p_first12;
  end if;
  -- Weights alternate 3/1 counting from the RIGHT. Getting that backwards
  -- produces a checksum that is correct half the time, which is the worst
  -- possible behaviour for a checksum -- it passes just often enough to be
  -- trusted. barcode-decode.js reverses for the same reason and says so.
  for i in 1..12 loop
    d := substr(p_first12, 13 - i, 1)::int;
    s := s + d * (case when i % 2 = 1 then 3 else 1 end);
  end loop;
  return (10 - (s % 10)) % 10;
end;
$function$;

-- wholesale_v2.v2_effective_unit_price(uuid,uuid,uuid,bigint,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_effective_unit_price(p_product_id uuid, p_variant_id uuid, p_client_id uuid, p_aggregate_qty bigint, p_catalog_id uuid DEFAULT NULL::uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_price numeric;
  v_pct   numeric;
  v_wid   text;
  v_offer record;
begin
  -- A negotiated price is an absolute number and still wins outright: the
  -- store rate, the customer rate and any offer are all discarded.
  if p_client_id is not null then
    select override_price into v_price
    from wholesale_v2.v2_client_price_overrides
    where client_id = p_client_id and variant_id = p_variant_id;
    if v_price is not null then
      return v_price;
    end if;
  end if;

  -- The quantity break is chosen BEFORE the discount.
  select unit_price into v_price
  from wholesale_v2.v2_pricing_tiers
  where product_id = p_product_id and min_qty <= p_aggregate_qty
  order by min_qty desc
  limit 1;

  if v_price is null then
    select price into v_price from wholesale_v2.v2_product_variants where id = p_variant_id;
  end if;

  if v_price is null then
    return null;
  end if;

  -- 122: the buyer's normal rate comes from the STORE, never from the shelf.
  select p.wid into v_wid from wholesale_v2.v2_products p where p.id = p_product_id;
  v_pct := wholesale_v2.v2_store_discount_pct(v_wid, p_client_id);

  -- 145: a live offer on THIS PRODUCT -- the same for every buyer and every door.
  select * into v_offer from wholesale_v2.v2_offer_for_product(p_product_id);
  if v_offer.pct is not null then
    v_pct := wholesale_v2.v2_apply_offer_pct(v_pct, v_offer.pct, v_offer.combine);
  end if;

  if v_pct is null or v_pct = 0 then
    return round(v_price, 2);
  end if;

  return round(greatest(v_price * (1 - v_pct / 100.0), 0), 2);
end;
$function$;

-- wholesale_v2.v2_enforce_selling_model(uuid,boolean,text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_enforce_selling_model(p_product_id uuid, p_has_pack_line boolean, p_product_name text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_model text;
  v_min   integer;
  v_bad   record;
begin
  if current_setting('wholesale.floor_sale', true) = 'on' then return; end if;      -- 187
  select selling_model into v_model
    from v2_products where id = p_product_id;

  if v_model = 'series' and not p_has_pack_line then
    raise exception
      '"%" is sold as a full series -- every colour and size together. Add it as a series rather than as individual sizes.',
      p_product_name;
  end if;

  if v_model = 'prepack' and not p_has_pack_line then
    raise exception
      '"%" is sold in fixed cartons. Choose a colour and a number of cartons rather than individual sizes.',
      p_product_name;
  end if;

  if v_model = 'ratio' and not p_has_pack_line then
    raise exception
      '"%" is sold in ratio packs -- the size mix is set by the wholesaler. Choose a colour and a number of packs rather than individual sizes.',
      p_product_name;
  end if;

end;
$function$;

-- wholesale_v2.v2_ensure_main_storefront(text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ensure_main_storefront(p_wid text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_id uuid;
  w    wholesale_v2.v2_wholesalers%rowtype;
  c    wholesale_v2.v2_catalogs%rowtype;
begin
  select s.id into v_id from wholesale_v2.v2_storefronts s where s.wid = p_wid and s.is_main;
  if v_id is not null then return v_id; end if;
  select * into w from wholesale_v2.v2_wholesalers where wid = p_wid;
  if w.wid is null then return null; end if;
  select * into c from wholesale_v2.v2_catalogs
   where wid = p_wid and is_default and billboard_enabled and coalesce(billboard_image_url, '') <> ''
   limit 1;
  insert into wholesale_v2.v2_storefronts
    (wid, slug, name, is_main, show_before_approval, hero_url, hero_media_type, hero_cta, hero_product_id, sort_order)
  values
    (p_wid, wholesale_v2.v2_storefront_free_slug(p_wid), coalesce(nullif(btrim(w.name), ''), p_wid), true,
     coalesce(w.show_before_approval, false),
     c.billboard_image_url, coalesce(c.billboard_media_type, 'image'), c.billboard_cta, c.billboard_product_id, 0)
  returning id into v_id;
  return v_id;
end;
$function$;

-- wholesale_v2.v2_ensure_movement_partitions(integer)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ensure_movement_partitions(p_months_ahead integer DEFAULT 24)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_start   date := date_trunc('month', now())::date;
  v_month   date;
  v_name    text;
  v_created int := 0;
  i         int;
begin
  for i in 0..greatest(coalesce(p_months_ahead, 24), 0) loop
    v_month := (v_start + make_interval(months => i))::date;
    v_name  := format('v2_inventory_movements_%s', to_char(v_month, 'YYYY_MM'));

    if not exists (
      select 1 from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'wholesale_v2' and c.relname = v_name
    ) then
      execute format(
        'create table wholesale_v2.%I partition of wholesale_v2.v2_inventory_movements
           for values from (%L) to (%L)',
        v_name, v_month, (v_month + interval '1 month')::date);

      -- ⭐ THE TWO LINES 074 DID NOT HAVE.
      -- `create table ... partition of` does not inherit row security: it is a
      -- per-relation flag and a new partition starts OFF. No policy is added on
      -- purpose — every legitimate read goes through the parent, where the
      -- tenant policy lives, so a direct read of a partition must return
      -- nothing rather than something filtered.
      execute format('alter table wholesale_v2.%I enable row level security', v_name);

      v_created := v_created + 1;
    end if;
  end loop;

  return v_created;
end;
$function$;

-- wholesale_v2.v2_ensure_person(text,text,text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ensure_person(p_phone text DEFAULT NULL::text, p_name text DEFAULT NULL::text, p_email text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_phone_key text := wholesale_v2.v2_normalise_channel('phone', p_phone);
  v_email_key text := wholesale_v2.v2_normalise_channel('email', p_email);
  v_person    uuid;
  v_name      text := nullif(btrim(coalesce(p_name, '')), '');
begin
  -- FIND. The phone first, because it is the channel this platform actually
  -- has: 59 of 59 clients on production carry one that normalises, and the
  -- email column is mostly empty.
  if v_phone_key is not null then
    select ch.person_id into v_person
      from wholesale_v2.v2_person_channels ch
     where ch.kind = 'phone' and ch.normalised = v_phone_key;
  end if;

  if v_person is null and v_email_key is not null then
    select ch.person_id into v_person
      from wholesale_v2.v2_person_channels ch
     where ch.kind = 'email' and ch.normalised = v_email_key;
  end if;

  -- CREATE. A person with no channel at all is still created deliberately --
  -- it is what stops an account being a STRUCTURAL dead end, and a channel can
  -- be attached later without a merge. It is not yet a marketplace login, and
  -- the gate says so out loud rather than letting it look finished.
  if v_person is null then
    insert into wholesale_v2.v2_people (display_name)
    values (v_name)
    returning id into v_person;
  elsif v_name is not null then
    -- Fill in a name we did not have. Never overwrite one we did: the earlier
    -- record is the one somebody checked.
    update wholesale_v2.v2_people
       set display_name = v_name, updated_at = now()
     where id = v_person and coalesce(btrim(display_name), '') = '';
  end if;

  -- ATTACH. `on conflict (kind, normalised) do nothing` is the invariant in one
  -- line: if the number already belongs to somebody, this writes nothing and
  -- takes nobody's channel away. It cannot merge two people because it never
  -- UPDATEs an existing channel's person_id.
  if v_phone_key is not null then
    insert into wholesale_v2.v2_person_channels (person_id, kind, raw, normalised, source)
    values (v_person, 'phone', btrim(p_phone), v_phone_key, 'ensure-126')
    on conflict (kind, normalised) do nothing;
  end if;

  if v_email_key is not null then
    insert into wholesale_v2.v2_person_channels (person_id, kind, raw, normalised, source)
    values (v_person, 'email', btrim(p_email), v_email_key, 'ensure-126')
    on conflict (kind, normalised) do nothing;
  end if;

  return v_person;
end;
$function$;

-- wholesale_v2.v2_ensure_person_credential(uuid,text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ensure_person_credential(p_person uuid, p_password text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_made boolean := false;
begin
  if p_person is null or coalesce(length(p_password), 0) < 6 then
    return false;
  end if;

  -- ⛔ NEVER OVERWRITES. A person who already signs in to OGGI has a password
  -- they chose; letting a store invitation replace it would be a password reset
  -- performed by whoever holds a link, with no proof of anything. If they
  -- already have one, they keep it and this returns false -- which is not a
  -- failure, it is the answer.
  insert into wholesale_v2.v2_person_credentials (person_id, password_hash, adopted_from)
  values (p_person, extensions.crypt(p_password, extensions.gen_salt('bf')), null)
  on conflict (person_id) do nothing;

  get diagnostics v_made = row_count;
  return v_made;
end;
$function$;

-- wholesale_v2.v2_ensure_store_link(text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ensure_store_link(p_wid text)
 RETURNS wholesale_v2.v2_share_links
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_mode text;
  v_kind text;
  v_link wholesale_v2.v2_share_links%rowtype;
begin
  select w.access_mode into v_mode from wholesale_v2.v2_wholesalers w where w.wid = p_wid;
  if v_mode is null then return null; end if;
  v_kind := case when v_mode = 'open' then 'unlimited' else 'approval' end;

  select * into v_link from wholesale_v2.v2_share_links l
   where l.wid = p_wid and l.is_store_link and l.revoked_at is null
   for update;

  if v_link.id is null then
    insert into wholesale_v2.v2_share_links (wid, kind, is_store_link, expires_at, note)
    values (p_wid, v_kind, true, 'infinity', 'Store sign-up link')
    returning * into v_link;
  elsif v_link.kind <> v_kind then
    update wholesale_v2.v2_share_links l set kind = v_kind, updated_at = now()
     where l.id = v_link.id
    returning * into v_link;
  end if;
  return v_link;
end;
$function$;

-- wholesale_v2.v2_estalon_add_item(text,jsonb,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_add_item(p_batch_key text, p_item jsonb, p_note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); wh record; aj aistudio.auto_jobs; jid bigint; lk wholesale_v2.v2_desk_links; who text; lbl text;
  n int; paths jsonb := '[]'::jsonb; p text; words jsonb; task jsonb; styles jsonb; colours jsonb; sizes jsonb; imgs int; plan jsonb;
  code text; gender text; info text; key text; existing aistudio.auto_items; dy text; price text; ctg jsonb; bid bigint; bname text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if not wholesale_v2.v2_has_module(w, 'desk') then raise exception 'plan_no_desk'; end if;
  if coalesce(p_batch_key, '') !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'bad_batch'; end if;
  key := coalesce(nullif(btrim(p_item->>'key'), ''), gen_random_uuid()::text);
  code := left(btrim(coalesce(p_item->>'code', '')), 40);
  if code = '' then raise exception 'no_code'; end if;
  price := nullif(regexp_replace(coalesce(p_item->>'price', ''), '[^0-9.]', '', 'g'), '');
  select wid, coalesce(nullif(brand, ''), name) as brand into wh from v2_wholesalers where wid = w;
  perform aistudio._ensure_wh_settings(w);
  perform wholesale_v2._ensure_desk_link(w);

  perform pg_advisory_xact_lock(hashtext('estalon-batch:' || w || ':' || p_batch_key));
  select * into aj from aistudio.auto_jobs where wid = w and app_key = p_batch_key;
  if aj.id is null then
    if (select count(*) from aistudio.auto_jobs where wid = w and source = 'wholesale' and created_at > now() - interval '1 day') >= 40 then
      raise exception 'too_many_requests_today';
    end if;
    lk := wholesale_v2._desk_link(w);
    if coalesce(p_item->>'board', '') <> '' then     -- 167: only a board of this store (one deleted a moment ago still counts: it was picked)
      select sd.id into bid from desk.sg_directions sd where sd.id::text = p_item->>'board' and sd.company = (select x.company from v2_desk_links x where x.wid = w);
      if bid is null then raise exception 'bad_board'; end if;
    end if;
    who := coalesce((select name from desk.users where id = lk.desk_user), wh.brand || ' (Estalon app)');
    lbl := coalesce((select name from desk.brands where id = lk.brand), (select name from desk.companies where id = lk.company), 'Wholesale apps');
    dy := to_char(now() at time zone 'Asia/Beirut', 'FMDD Mon, HH24:MI');
    insert into desk.jobs (title, owner_label, type, status, request_text, summary, summary_at, waiting_for, where_text, worked_by, worked_chat,
                           worked_since, worked_at, company, brand, requested_by)
    values ('Estalon batch · ' || wh.brand || ' → ' || case p_item->>'dest' when 'social' then 'Social media' when 'whatsapp' then 'WhatsApp'
                when 'drive' then 'Google Drive' else 'Store' end || ' · ' || dy, lbl, 'upload', 'in_progress', left(coalesce(p_note, ''), 4000),
            wh.brand || ' is adding products in the Estalon app. Each product starts the moment it is added; Estalon makes the images automatically.',
            now(), 'Estalon (automatic): making the images', 'Estalon app › ' || wh.brand, 'Estalon auto', 'aistudio-lab', now(), now(),
            lk.company, lk.brand, lk.desk_user)
    returning id into jid;
    insert into desk.history (job_id, by_name, kind, status, note) values (jid, who, 'created', 'in_progress', 'Started a batch in the Estalon app.');
    insert into aistudio.auto_jobs (desk_job, client, source, wid, status, app_key, direction_id, channel, dest)
    values (jid, 'wh:' || w, 'wholesale', w, 'open', p_batch_key, bid,
            case when p_item->>'dest' in ('store','social','whatsapp','drive') then p_item->>'dest' else 'store' end,
            jsonb_strip_nulls(jsonb_build_object('wa', nullif(regexp_replace(coalesce(p_item->>'wa', ''), '[^0-9]', '', 'g'), ''))))
    returning * into aj;
    update desk.history h set note = h.note || ' Mood board: ' || (aj.board->>'name') || '.' where h.job_id = jid and h.kind = 'created' and aj.board ? 'name';
    if aj.channel = 'whatsapp' and aj.dest ? 'wa' then
      update v2_wholesalers set contact_phone = aj.dest->>'wa' where wid = w and coalesce(contact_phone, '') = '';
    end if;
  end if;

  select * into existing from aistudio.auto_items where auto_job = aj.id and details->>'key' = key;
  if existing.id is not null then
    return jsonb_build_object('ok', true, 'again', true, 'batch', aj.id, 'desk_job', aj.desk_job, 'n', existing.n, 'status', existing.status);
  end if;

  for p in select * from jsonb_array_elements_text(coalesce(p_item->'photos', '[]'::jsonb)) loop
    if p not like w || '/_requests/%' or p like '%..%' then raise exception 'bad_photo_path'; end if;
    paths := paths || to_jsonb('pub:' || p);
  end loop;
  if jsonb_array_length(paths) = 0 then raise exception 'no_photos'; end if;
  if jsonb_array_length(paths) > 14 then raise exception 'too_many_photos'; end if;

  colours := coalesce((select jsonb_agg(btrim(x)) from jsonb_array_elements_text(coalesce(p_item->'colours', '[]'::jsonb)) x where btrim(x) <> ''), '[]'::jsonb);
  sizes   := coalesce((select jsonb_agg(btrim(x)) from jsonb_array_elements_text(coalesce(p_item->'sizes', '[]'::jsonb)) x where btrim(x) <> ''), '[]'::jsonb);
  gender  := case lower(coalesce(p_item->>'gender', '')) when 'men' then 'Men' when 'women' then 'Women' when 'kids' then 'Kids' else null end;
  if coalesce(p_item->>'cat', '') ~ '^[0-9a-f-]{36}$' then      -- 182: one removed a moment ago still counts, it was picked
    ctg := wholesale_v2._cat_info(w, (p_item->>'cat')::uuid);
    if ctg is not null then gender := ctg->>'gender'; end if;
  end if;
  info    := left(btrim(coalesce(p_item->>'note', '')), 2000);
  styles  := coalesce((select jsonb_agg(x order by array_position(array['hero','colours','closeup','creative','colour'], x))
               from (select distinct x from jsonb_array_elements_text(coalesce(p_item->'styles', '[]'::jsonb)) x
                     where x in ('hero','colours','closeup','creative','colour')) s), '["hero","closeup","colours"]'::jsonb);
  task := styles;
  imgs := (select count(*) from jsonb_array_elements_text(styles) x where x <> 'colour')::int
          + case when styles ? 'colour' then greatest(jsonb_array_length(colours), 1) else 0 end;

  if exists (select 1 from aistudio.auto_settings s where s.client = 'wh:' || w and s.fixed_set) then   -- 165
    imgs := 4 + greatest(jsonb_array_length(colours), 1);
  end if;
  if jsonb_typeof(p_item->'set') = 'object' then      -- 181: the number of images this product asks for (one per colour is at least one)
    imgs := (select count(*) from jsonb_array_elements_text(aistudio._set_task(case when exists (select 1 from aistudio.auto_settings s where s.client = 'wh:' || w and (s.fixed_set or (s.auto_live and coalesce(p_item->>'dest', 'store') = 'store')))
              then (select s.task from aistudio.auto_settings s where s.client = 'wh:' || w) else task end, p_item->'set')) x where x <> 'colour')::int
            + case when styles ? 'colour' or exists (select 1 from aistudio.auto_settings s where s.client = 'wh:' || w and s.fixed_set) then greatest(jsonb_array_length(colours), 1) else 0 end;
  end if;
  words := jsonb_build_array('Item code: ' || code)
    || case when gender is not null then jsonb_build_array('Made for: ' || gender) else '[]'::jsonb end
    || case when ctg is not null and jsonb_array_length(ctg->'path') > 1 then jsonb_build_array('Category: ' || (ctg->>'label')) else '[]'::jsonb end
    || case when jsonb_array_length(colours) > 0 then jsonb_build_array('Colours: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(colours) x)) else '[]'::jsonb end
    || case when jsonb_array_length(sizes) > 0 then jsonb_build_array('Sizes: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(sizes) x)) else '[]'::jsonb end
    || case when info <> '' then jsonb_build_array('Additional info (what it is made of etc.): ' || info) else '[]'::jsonb end
    || jsonb_build_array('Images asked for: ' || (select string_agg(case x when 'hero' then 'Hero (full body or mid shot)' when 'colours' then 'Multicolour (all colours in one image)'
          when 'closeup' then 'Close-ups' when 'creative' then 'Creative' when 'colour' then 'Each colour on its own (one image per colour)' end, ', ')
          from jsonb_array_elements_text(styles) x))
    || case when coalesce(p_note, '') <> '' then jsonb_build_array('Batch note: ' || p_note) else '[]'::jsonb end;

  n := coalesce((select max(x.n) from aistudio.auto_items x where x.auto_job = aj.id), 0) + 1;
  insert into aistudio.auto_items (auto_job, n, code, words, task, photo_paths, details, status)
  values (aj.id, n, code, words, task, paths,
          jsonb_build_object('key', key, 'name', p_item->>'name', 'colours', colours, 'sizes', sizes, 'gender', gender, 'note', info,
                             'styles', styles, 'app', 'estalon', 'price', price, 'set', case when jsonb_typeof(p_item->'set') = 'object' then jsonb_build_object('hero', p_item->'set'->'hero', 'closeups', p_item->'set'->'closeups') end,      -- 181
                             
                             'missing', (select coalesce(jsonb_agg(distinct left(btrim(x), 40)), '[]'::jsonb) from (select x from jsonb_array_elements_text(coalesce(p_item->'missing', '[]'::jsonb)) x where btrim(x) <> '' limit 12) q),
                             'cat', ctg->'id', 'cat_path', ctg->'path', 'cat_tags', ctg->'tags',
                             'dept', case when ctg is not null then ctg->>'dept' when lower(p_item->>'dept') in ('clothing', 'shoes', 'accessories') then lower(p_item->>'dept') end,
                             'category', case when ctg is not null then ctg->>'label' when gender = 'Men' then 'Men' when gender = 'Women' then 'Women' when gender = 'Kids' then 'Kids' end), 'held');
  perform wholesale_v2._record_generation_quote(w, aj.desk_job, aj.id, n, code, imgs);

  update desk.jobs set status = 'in_progress', waiting_for = 'Estalon (automatic): making the images', worked_by = 'Estalon auto', updated_at = now()
   where id = aj.desk_job and status in ('awaiting_review', 'done', 'approved');
  update desk.jobs set summary = wh.brand || ' added ' || n || ' product' || case when n = 1 then '' else 's' end ||
       ' in the Estalon app. Each one starts the moment it is added; Estalon makes the images automatically.', summary_at = now(), updated_at = now()
   where id = aj.desk_job;
  insert into desk.history (job_id, by_name, kind, note) values (aj.desk_job, 'Estalon app', 'update',
    'Product ' || n || ' added: ' || code || ' (' || jsonb_array_length(paths) || ' photo' || case when jsonb_array_length(paths) = 1 then '' else 's' end ||
    ', ' || imgs || ' image' || case when imgs = 1 then '' else 's' end || ' asked for). Started straight away.');

  plan := aistudio._cap_plan_wholesale(aj.id);
  return jsonb_build_object('ok', true, 'batch', aj.id, 'desk_job', aj.desk_job, 'n', n, 'images', imgs,
    'started', coalesce((plan->>'allowed')::int, 0), 'waiting', coalesce((plan->>'held')::int, 0));
end $function$;

-- wholesale_v2.v2_estalon_approve(bigint[])   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_approve(p_runs bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); rv jsonb; b bigint; dv jsonb; sent_to text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  rv := wholesale_v2.v2_estalon_review(p_runs);
  for b in select distinct i.auto_job from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item
            join aistudio.auto_jobs a on a.id = i.auto_job
           where ru.id = any(coalesce(p_runs, '{}')) and a.wid = w and coalesce(a.channel, 'store') <> 'store' loop
    dv := wholesale_v2.v2_estalon_deliver(b, p_runs);
    sent_to := coalesce(dv->>'sent_to', sent_to);
  end loop;
  return jsonb_build_object('ok', true, 'approved', (rv->>'approved')::int, 'sent_to', sent_to);
end $function$;

-- wholesale_v2.v2_estalon_ask_change(bigint,text,text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_ask_change(p_run bigint, p_text text DEFAULT ''::text, p_voice text DEFAULT NULL::text, p_mime text DEFAULT NULL::text, p_draw text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); x record; lk wholesale_v2.v2_desk_links; u desk.users; used int; res jsonb; st text;
  txt text := left(btrim(coalesce(p_text, '')), 2000);
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if txt = '' and coalesce(p_voice, '') = '' and coalesce(p_draw, '') = '' then raise exception 'empty'; end if;
  if p_voice is not null and length(p_voice) > 6000000 then raise exception 'voice_too_long'; end if;
  if p_draw is not null and length(p_draw) > 4000000 then raise exception 'drawing_too_big'; end if;
  if txt = '' and coalesce(p_voice, '') = '' then txt := 'Fix the area marked in red on the image.'; end if;
  select ru.id as run_id, f.id as file_id, f.status as fstatus, f.first_id, a.desk_job, coalesce(a.channel, 'store') as channel
    into x
    from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
    join desk.job_files f on f.id = ru.job_file_id
   where ru.id = p_run and a.wid = w and a.source = 'wholesale';
  if x.run_id is null then raise exception 'not_found'; end if;
  perform 1 from desk.job_files where id = x.file_id for update;
  if x.fstatus in ('replaced', 'removed') then raise exception 'old_version'; end if;
  if x.fstatus = 'changes' then raise exception 'change_already_asked'; end if;
  st := wholesale_v2._est_state(x.file_id, x.channel);
  if st in ('delivered', 'sending') then raise exception 'already_delivered'; end if;
  select count(*) into used from desk.file_notes n join desk.job_files f on f.id = n.file_id
   where coalesce(f.first_id, f.id) = coalesce(x.first_id, x.file_id) and n.kind = 'changes' and n.status <> 'cancelled';
  if used >= 5 then raise exception 'too_many_changes'; end if;

  lk := wholesale_v2._ensure_desk_link(w);
  select * into u from desk.users where id = lk.desk_user;
  if u.id is null or u.disabled_at is not null then raise exception 'no_desk_user'; end if;
  update desk.jobs set company = coalesce(company, lk.company), requested_by = coalesce(requested_by, lk.desk_user) where id = x.desk_job
     and (company is null or requested_by is null);
  update desk.jobs set status = 'in_progress', worked_by = 'Estalon auto', worked_chat = 'aistudio-lab', worked_at = now(),
    waiting_for = 'Estalon (automatic): redoing the image the store asked to change', updated_at = now() where id = x.desk_job;
  res := desk._file_act(u, 'client', x.file_id, 'changes', txt, nullif(p_voice, ''), coalesce(nullif(p_mime, ''), 'audio/mp4'), null, nullif(p_draw, ''));
  update desk.jobs set worked_by = 'Estalon auto', worked_at = now(),
    waiting_for = 'Estalon (automatic): redoing the image the store asked to change' where id = x.desk_job;
  return jsonb_build_object('ok', true, 'file', x.file_id, 'drawing', res->'drawing', 'changes_left', 4 - used);
end $function$;

-- wholesale_v2.v2_estalon_batches(integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_batches(p_limit integer DEFAULT 40)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); co text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  co := aistudio._company_of('wh:' || w);
  return jsonb_build_object(
    'wid', w, 'store', (select coalesce(nullif(brand, ''), name) from v2_wholesalers where wid = w),
    'cap', aistudio.cap_status(co),
    'batches', coalesce((
    select jsonb_agg(b order by (b->>'id')::bigint desc) from (
      select jsonb_build_object('id', a.id, 'key', a.app_key, 'created_at', a.created_at, 'closed_at', a.closed_at, 'status', a.status,
        'desk_job', a.desk_job, 'channel', coalesce(a.channel, 'store'), 'wa', a.dest->>'wa', 'board', case when a.board ? 'name' then jsonb_build_object('id', a.direction_id, 'name', a.board->>'name', 'use_for', a.board->>'use_for', 'pending', a.board->'pending') end,
        'items', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', i.id, 'n', i.n, 'code', i.code, 'status', i.status, 'error', i.error, 'key', i.details->>'key', 'folder', i.drive_folder,
            'styles', coalesce(i.task, '[]'::jsonb), 'details', i.details,
            'photo', (select 'https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/v2-product-img/' || substr(x, 5)
                        from jsonb_array_elements_text(i.photo_paths) x where x like 'pub:%' limit 1),
            'photos', (select coalesce(jsonb_agg('https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/v2-product-img/' || substr(x, 5)), '[]'::jsonb)
                        from jsonb_array_elements_text(i.photo_paths) x where x like 'pub:%'),
            'planned', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.redo_of_file is null),
            'deleted', (select coalesce(jsonb_agg(jsonb_build_object('run', r.id, 'slot', r.slot, 'url', r.pub_path) order by f.decided_at desc, r.id), '[]'::jsonb)
                          from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
                         where r.auto_item = i.id and r.pub_path is not null and f.status = 'removed' and f.decided_by like '% (Estalon app)'),
            'making', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.redo_of_file is null and r.status in ('queued', 'running')),
            'redoing', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.redo_of_file is not null and r.status in ('queued', 'running')),
            'images', (select coalesce(jsonb_agg(m order by (m->>'pos')::int, (m->>'run')::bigint), '[]'::jsonb) from (
                 select jsonb_build_object('run', r.id, 'slot', r.slot, 'url', r.pub_path, 'status', f.status, 'file', f.id, 'v', f.version,
                          'pos', coalesce(f.first_id, f.id),
                          'state', wholesale_v2._est_state(f.id, coalesce(a.channel, 'store')),
                          'note', (select n.text from desk.file_notes n where n.file_id = f.id and n.kind = 'changes' and n.status = 'open' order by n.id desc limit 1),
                          'voice', (select n.voice is not null from desk.file_notes n where n.file_id = f.id and n.kind = 'changes' and n.status = 'open' order by n.id desc limit 1),
                          'drawn', (select n.drawing is not null from desk.file_notes n where n.file_id = f.id and n.kind = 'changes' and n.status = 'open' order by n.id desc limit 1),
                          'changes_left', greatest(0, 5 - (select count(*) from desk.file_notes n join desk.job_files ff on ff.id = n.file_id
                                    where coalesce(ff.first_id, ff.id) = coalesce(f.first_id, f.id) and n.kind = 'changes' and n.status <> 'cancelled')),
                          'drive', case when coalesce(a.channel, 'store') in ('drive', 'social')
                                          and exists (select 1 from wholesale_v2.v2_estalon_deliveries d where d.file_id = f.id) then f.drive_id end,
                          'store', (select p.status from aistudio.auto_publish p where p.run_id = r.id order by p.id desc limit 1),
                          'sent', (select s.status from desk.wa_sends s where s.file_key = r.job_file_id::text order by s.id desc limit 1)) as m
                   from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
                  where r.auto_item = i.id and r.pub_path is not null and f.status not in ('replaced', 'removed')) imgs))
            order by i.n), '[]'::jsonb) from aistudio.auto_items i where i.auto_job = a.id)) as b
        from aistudio.auto_jobs a
       where a.wid = w and a.source = 'wholesale' and a.created_at > now() - interval '120 days'
       order by a.id desc limit greatest(least(coalesce(p_limit, 40), 100), 1)) t), '[]'::jsonb));
end $function$;

-- wholesale_v2.v2_estalon_cat_add(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_cat_add(p_parent uuid, p_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := _cats_wid(); nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), 40); cid uuid; sl text; lv int := 0; isnew boolean := false;
begin
  perform _cats_seed(w);
  if nm = '' then raise exception 'no_name'; end if;
  if p_parent is not null then
    if not exists (select 1 from v2_store_categories where id = p_parent and wid = w and gone_at is null) then raise exception 'no_parent'; end if;
    lv := jsonb_array_length(_cat_info(w, p_parent)->'path');
  end if;
  if lv >= 5 then raise exception 'too_deep'; end if;
  if (select count(*) from v2_store_categories where wid = w and gone_at is null) >= 600 then raise exception 'too_many'; end if;
  select id into cid from v2_store_categories where wid = w and gone_at is null and parent is not distinct from p_parent and lower(name) = lower(nm);
  if cid is null then
    sl := btrim(regexp_replace(lower(nm), '[^a-z0-9]+', '-', 'g'), '-');
    cid := gen_random_uuid();
    if sl = '' or exists (select 1 from v2_store_categories where wid = w and gone_at is null and parent is not distinct from p_parent and slug = sl) then sl := btrim(sl || '-' || left(cid::text, 6), '-'); end if;
    insert into v2_store_categories (id, wid, parent, name, slug, created_by) values (cid, w, p_parent, nm, sl, auth.uid())
      on conflict (wid, coalesce(parent, '00000000-0000-0000-0000-000000000000'::uuid), lower(name)) where gone_at is null do nothing;
    isnew := found;
    if not isnew then select id into cid from v2_store_categories where wid = w and gone_at is null and parent is not distinct from p_parent and lower(name) = lower(nm); end if;
  end if;
  return jsonb_build_object('id', cid, 'new', isnew, 'cats', v2_estalon_cats());
end $function$;

-- wholesale_v2.v2_estalon_cat_remove(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_cat_remove(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := _cats_wid();
begin
  if not exists (select 1 from v2_store_categories where id = p_id and wid = w and gone_at is null and base is null) then raise exception 'not_yours'; end if;
  with recursive down as (select id from v2_store_categories where id = p_id and wid = w union all select c.id from v2_store_categories c join down on c.parent = down.id)
  update v2_store_categories set gone_at = now() where id in (select id from down) and gone_at is null;
  return v2_estalon_cats();
end $function$;

-- wholesale_v2.v2_estalon_cat_rename(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_cat_rename(p_id uuid, p_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := _cats_wid(); nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), 40);
begin
  if nm = '' then raise exception 'no_name'; end if;
  begin
    update v2_store_categories set name = nm where id = p_id and wid = w and gone_at is null and base is null;
    if not found then raise exception 'not_yours'; end if;
  exception when unique_violation then raise exception 'name_taken';
  end;
  return v2_estalon_cats();
end $function$;

-- wholesale_v2.v2_estalon_cats()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_cats()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := _cats_wid();
begin
  perform _cats_seed(w);
  return coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', c.id, 'parent', c.parent, 'name', c.name, 'base', c.base)) order by c.sort, c.created_at, c.name)
                     from v2_store_categories c where c.wid = w and c.gone_at is null), '[]'::jsonb);
end $function$;

-- wholesale_v2.v2_estalon_change(bigint,text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_change(p_run bigint, p_text text DEFAULT ''::text, p_voice text DEFAULT NULL::text, p_mime text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
  select wholesale_v2.v2_estalon_ask_change(p_run, p_text, p_voice, p_mime, null);
$function$;

-- wholesale_v2.v2_estalon_close(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_close(p_batch_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); aj aistudio.auto_jobs; c int;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  select * into aj from aistudio.auto_jobs where wid = w and app_key = p_batch_key;
  if aj.id is null then return jsonb_build_object('ok', true, 'empty', true); end if;
  if aj.closed_at is null then
    update aistudio.auto_jobs set closed_at = now() where id = aj.id;
    select count(*) into c from aistudio.auto_items where auto_job = aj.id;
    insert into desk.history (job_id, by_name, kind, note) values (aj.desk_job, 'Estalon app', 'update',
      'Finished adding products: ' || c || ' in this batch.');
  end if;
  return jsonb_build_object('ok', true, 'batch', aj.id);
end $function$;

-- wholesale_v2.v2_estalon_colours(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_colours(p_code text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := wholesale_v2._colour_wid(); st aistudio.auto_settings; live boolean; cd text := btrim(coalesce(p_code, '')); co text;
begin
  select * into st from aistudio.auto_settings where client = 'wh:' || w;
  live := coalesce(st.auto_live, false) and st.shopify_shop is not null;
  co := aistudio._company_of('wh:' || w);
  if cd <> '' then
    return jsonb_build_object('code', cd, 'colours', wholesale_v2._colour_state(w, cd),
      'name', case when live then (select x.data->'data'->>'description' from orcashop.items x where x.code = cd)
                   else (select p.name from v2_products p where p.wid = w and p.source_ref = cd order by p.archived, p.created_at desc limit 1) end,
      'image', (select r.url from wholesale_v2._colour_runs(w, cd) r where r.url is not null order by array_position(array['main','hero','worn','colour'], r.slot), r.run desc limit 1),
      'can', exists (select 1 from wholesale_v2._colour_runs(w, cd) r where r.out_path is not null),
      'unnamed', (select coalesce(jsonb_agg(jsonb_build_object('run', r.run, 'url', r.url) order by r.run), '[]'::jsonb) from wholesale_v2._colour_runs(w, cd) r
                   where r.colour is null and r.url is not null and r.slot in ('main', 'colour') and r.fstatus in ('approved', 'review')
                     and not (live and exists (select 1 from aistudio.shopify_products p, jsonb_each_text(coalesce(p.colours->'have', '{}'::jsonb)) h
                                                where p.shop = st.shopify_shop and p.code = cd and h.value = r.run::text))),
      'photos', (select coalesce(jsonb_agg(o.name order by o.created_at), '[]'::jsonb) from storage.objects o
                  where o.bucket_id = 'v2-product-img' and o.name like w || '/_requests/%' and split_part(o.name, '/', 3) in (
                    select i.details->>'key' from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where a.wid = w and i.code = cd and i.details ? 'key')));
  end if;
  return jsonb_build_object('products', (select coalesce(jsonb_agg(p order by (p->>'last')::bigint desc), '[]'::jsonb) from (
    select jsonb_build_object('code', q.code, 'last', q.last, 'image', (select r.url from wholesale_v2._colour_runs(w, q.code) r where r.url is not null order by array_position(array['main','hero','worn','colour'], r.slot), r.run desc limit 1),
             'missing', (select coalesce(jsonb_agg(c->>'name'), '[]'::jsonb) from jsonb_array_elements(q.s) c where c->>'state' = 'missing'), 'total', jsonb_array_length(q.s)) p
      from (select i.code, max(i.id) as last, wholesale_v2._colour_state(w, i.code) s from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
             where i.status = 'generating' and (a.wid = w or (not live and a.source = 'desk' and aistudio._company_of(a.client) = co)) and a.created_at > now() - interval '120 days'
             group by i.code order by max(i.id) desc limit 80) q
     where exists (select 1 from jsonb_array_elements(q.s) c where c->>'state' = 'missing')) z));
end $function$;

-- wholesale_v2.v2_estalon_delete(bigint[])   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_delete(p_runs bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); r record; who text; j bigint; x bigint; ch text; names text;
  ok_ids bigint[] := '{}'; files bigint[] := '{}'; jobs bigint[] := '{}'; items bigint[] := '{}'; busy int := 0; late int := 0; live int := 0;
  open_n int; appr_n int; left_n int; making int; n int;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if coalesce(array_length(p_runs, 1), 0) > 500 then raise exception 'too_many'; end if;
  who := coalesce((select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w), w) || ' (Estalon app)';
  for r in select ru.id as run_id, f.id as file_id, f.status as fstatus, a.desk_job, i.id as item_id, coalesce(a.channel, 'store') as channel
             from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
             join desk.job_files f on f.id = ru.job_file_id
            where ru.id = any(coalesce(p_runs, '{}')) and a.wid = w and a.source = 'wholesale'
            order by ru.id for update of f loop
    if r.fstatus not in ('review', 'changes', 'approved') then continue; end if;                       -- gone already, or an older version
    if r.fstatus = 'changes' and wholesale_v2._est_state(r.file_id, r.channel) = 'redoing' then busy := busy + 1; continue; end if;
    if r.fstatus = 'approved' then
      perform pg_advisory_xact_lock(hashtext('estalon-approve-first'), r.item_id::int);                -- not while the product is being handed over
      if wholesale_v2._est_delivered(r.file_id) or exists (select 1 from aistudio.auto_publish q where q.job_file_id = r.file_id) then
        late := late + 1; continue;
      end if;
    end if;
    update desk.job_files set status = 'removed', decided_by = who, decided_side = 'client', decided_at = now() where id = r.file_id;
    update desk.file_notes set status = 'cancelled' where file_id = r.file_id and kind = 'changes' and status = 'open';
    ok_ids := ok_ids || r.run_id; files := files || r.file_id;
    if not (r.desk_job = any(jobs)) then jobs := jobs || r.desk_job; end if;
    if r.channel = 'store' and not (r.item_id = any(items)) then items := items || r.item_id; end if;
  end loop;

  foreach x in array items loop live := live + aistudio._publish_when_approved(x); end loop;            -- does nothing unless the store approves first

  foreach j in array jobs loop
    select coalesce(a.channel, 'store') into ch from aistudio.auto_jobs a where a.desk_job = j limit 1;
    select count(*), left(string_agg(coalesce(nullif(btrim(f.item), ''), f.name), ', ' order by f.id), 300) into n, names
      from desk.job_files f where f.job_id = j and f.id = any(files);
    insert into desk.history (job_id, by_name, kind, note) values (j, who, 'update',
      'Deleted ' || n || ' image' || case when n = 1 then '' else 's' end || ' in the Estalon app (' || names || '). Never sent anywhere; can be put back from the batch.');
    select count(*) filter (where f.status in ('review', 'changes')), count(*) filter (where f.status = 'approved'),
           count(*) filter (where f.status = 'approved' and ch <> 'store' and not wholesale_v2._est_delivered(f.id))
      into open_n, appr_n, left_n from desk.job_files f where f.job_id = j and f.status not in ('replaced', 'removed');
    select count(*) into making from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
     where a.desk_job = j and (i.status in ('held', 'queued', 'photos', 'planning')
        or exists (select 1 from aistudio.runs ru where ru.auto_item = i.id and ru.status in ('queued', 'running')));
    if open_n > 0 or making > 0 then
      update desk.jobs set updated_at = now() where id = j;
    elsif left_n > 0 then
      update desk.jobs set status = 'approved', waiting_for = 'Store: tap "' || case ch when 'whatsapp' then 'Send to WhatsApp' else 'Save to Drive' end || '" in the Estalon app',
        updated_at = now() where id = j and status not in ('done', 'approved');
    else
      update desk.jobs set status = 'done', waiting_for = '', summary_at = now(), updated_at = now(),
        summary = case when appr_n = 0 then 'The store deleted every image of this batch in the Estalon app. Nothing was sent.'
                       else 'The store reviewed every image in the Estalon app: the approved ones were sent, the deleted ones never go out.' end
       where id = j and status <> 'done';
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'deleted', coalesce(array_length(ok_ids, 1), 0), 'runs', to_jsonb(ok_ids), 'redoing', busy, 'delivered', late, 'going_live', live);
end $function$;

-- wholesale_v2.v2_estalon_deliver(bigint,bigint[])   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_deliver(p_batch bigint, p_runs bigint[] DEFAULT NULL::bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions', 'pg_temp'
AS $function$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); aj aistudio.auto_jobs; store text; who text; files jsonb; lst jsonb; n int; t desk.send_targets; tgt jsonb;
  phone text; req bigint; sent_to text; open_n int;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  select * into aj from aistudio.auto_jobs where id = p_batch and wid = w and source = 'wholesale';
  if aj.id is null then raise exception 'not_found'; end if;
  if coalesce(aj.channel, 'store') = 'store' then
    return jsonb_build_object('ok', true, 'delivered', 0, 'note', 'store batches go into the store when approved');
  end if;
  perform pg_advisory_xact_lock(hashtext('estalon-deliver:' || aj.id));
  store := coalesce((select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w), w);
  who := store || ' (Estalon app)';

  select coalesce(jsonb_agg(jsonb_build_object('file_id', f.id, 'run_id', ru.id, 'drive_id', f.drive_id, 'kind', 'image', 'name', f.name, 'item', f.item)
                            order by f.id), '[]'::jsonb)
    into lst
    from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join desk.job_files f on f.id = ru.job_file_id
   where i.auto_job = aj.id and f.status = 'approved' and coalesce(f.drive_id, '') <> ''
     and (p_runs is null or ru.id = any(p_runs))
     and not wholesale_v2._est_delivered(f.id)
     and not exists (select 1 from desk.file_notes nn where nn.file_id = f.id and nn.kind = 'changes' and nn.status = 'open');
  n := jsonb_array_length(lst);
  if n = 0 then return jsonb_build_object('ok', true, 'delivered', 0); end if;

  if aj.channel = 'whatsapp' then
    t := desk._send_target(aj.desk_job);
    phone := coalesce(aj.dest->>'wa', regexp_replace(coalesce((select contact_phone from v2_wholesalers where wid = w), ''), '[^0-9]', '', 'g'));
    if t.id is not null then tgt := to_jsonb(t);
    elsif length(coalesce(phone, '')) >= 10 then
      tgt := jsonb_build_object('company', coalesce((select company from desk.jobs where id = aj.desk_job), (wholesale_v2._ensure_desk_link(w)).company),
                                'label', store || ' WhatsApp (' || phone || ')',
                                'chats', jsonb_build_array(jsonb_build_object('name', store, 'phone', phone)), 'as_zip', false);
    else raise exception 'no_whatsapp_number'; end if;
    select jsonb_agg(x - 'run_id') into files from jsonb_array_elements(lst) x;
    insert into desk.send_requests (job_id, asked_by, files, target) values (aj.desk_job, who, files, tgt) returning id into req;
    update desk.wa_settings set companies = array_append(companies, tgt->>'company'), updated_at = now()
     where id = 1 and not ((tgt->>'company') = any(companies));
    sent_to := tgt->>'label';
    insert into wholesale_v2.v2_estalon_deliveries (file_id, run_id, auto_job, wid, channel, request_id, by_name)
    select (x->>'file_id')::bigint, (x->>'run_id')::bigint, aj.id, w, 'whatsapp', req, who from jsonb_array_elements(lst) x on conflict (file_id) do nothing;
    begin perform desk.wa_tick(); exception when others then null; end;
    insert into desk.history (job_id, by_name, kind, note) values (aj.desk_job, who, 'update',
      'Sent ' || n || ' approved image' || case when n = 1 then '' else 's' end || ' from the Estalon app to WhatsApp: ' || coalesce(sent_to, '?') || '.');
  else
    insert into wholesale_v2.v2_estalon_deliveries (file_id, run_id, auto_job, wid, channel, by_name)
    select (x->>'file_id')::bigint, (x->>'run_id')::bigint, aj.id, w, aj.channel, who from jsonb_array_elements(lst) x on conflict (file_id) do nothing;
    sent_to := 'Google Drive';
    insert into desk.history (job_id, by_name, kind, note) values (aj.desk_job, who, 'update',
      'Saved ' || n || ' approved image' || case when n = 1 then '' else 's' end || ' to Google Drive from the Estalon app' ||
      case when aj.channel = 'social' then ' (social media)' else '' end || '.');
  end if;

  select count(*) into open_n from desk.job_files f where f.job_id = aj.desk_job and f.status not in ('replaced', 'removed')
     and (f.status in ('review', 'changes') or (f.status = 'approved' and not wholesale_v2._est_delivered(f.id)));
  if open_n = 0 then
    update desk.jobs set status = 'done', waiting_for = '',
      summary = 'The store approved and delivered every image in the Estalon app (' ||
        case aj.channel when 'whatsapp' then 'sent on WhatsApp' when 'social' then 'saved to Google Drive for social media' else 'saved to Google Drive' end || ').',
      summary_at = now(), updated_at = now() where id = aj.desk_job and status <> 'done';
  else
    update desk.jobs set updated_at = now() where id = aj.desk_job;
  end if;
  return jsonb_build_object('ok', true, 'delivered', n, 'sent_to', sent_to, 'request', req);
end $function$;

-- wholesale_v2.v2_estalon_dest_info()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_dest_info()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); lk wholesale_v2.v2_desk_links; t desk.send_targets;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  select * into lk from v2_desk_links where wid = w;
  if lk.company is not null then
    select * into t from desk.send_targets x where x.active and x.company = lk.company and (lk.brand is null or x.brand is null or x.brand = lk.brand)
     order by (x.brand is not null) desc, x.id desc limit 1;
  end if;
  return jsonb_build_object('wa', nullif(regexp_replace(coalesce((select contact_phone from v2_wholesalers where wid = w), ''), '[^0-9]', '', 'g'), ''),
    'wa_target', t.label,
    'last', (select a.channel from aistudio.auto_jobs a where a.wid = w and a.channel is not null order by a.id desc limit 1));
end $function$;

-- wholesale_v2.v2_estalon_request_colours(text,jsonb,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_request_colours(p_code text, p_colours jsonb, p_from text DEFAULT 'estalon'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions', 'pg_temp'
AS $function$
declare w text := wholesale_v2._colour_wid(); wh record; lk wholesale_v2.v2_desk_links; base record; who text; lbl text; jid bigint; aj aistudio.auto_jobs; iid bigint;
  c jsonb; nm text; ph text; cols jsonb := '[]'::jsonb; names text; n int; cd text := left(btrim(coalesce(p_code, '')), 40); src aistudio.auto_items; st jsonb; o aistudio.auto_jobs; co text;
begin
  if not wholesale_v2.v2_has_module(w, 'desk') then raise exception 'plan_no_desk'; end if;
  if cd = '' then raise exception 'no_code'; end if;
  if jsonb_typeof(p_colours) is distinct from 'array' then raise exception 'no_colours'; end if;
  select wid, coalesce(nullif(brand, ''), name) as brand into wh from v2_wholesalers where wid = w;
  perform aistudio._ensure_wh_settings(w);
  perform wholesale_v2._ensure_desk_link(w);
  perform pg_advisory_xact_lock(hashtext('estalon-colours:' || w || ':' || cd));
  co := aistudio._company_of('wh:' || w);
  if coalesce((select monthly_items from aistudio.caps where company = co), 0) = 0 then raise exception 'no_monthly_limit'; end if;
  if (select count(*) from aistudio.auto_jobs where wid = w and source = 'wholesale' and created_at > now() - interval '1 day') >= 80 then raise exception 'too_many_requests_today'; end if;

  st := wholesale_v2._colour_state(w, cd);
  for c in select * from jsonb_array_elements(p_colours) loop
    nm := left(btrim(regexp_replace(coalesce(c->>'name', ''), '[[:cntrl:]"]', ' ', 'g')), 40);
    if nm = '' then continue; end if;
    nm := coalesce((select x->>'name' from jsonb_array_elements(st) x where lower(x->>'name') = lower(nm) limit 1), nm);
    if exists (select 1 from jsonb_array_elements(cols) x where lower(x->>'name') = lower(nm)) then continue; end if;
    if exists (select 1 from jsonb_array_elements(st) x where lower(x->>'name') = lower(nm) and x->>'state' in ('making', 'review')) then continue; end if;
    ph := nullif(btrim(coalesce(c->>'photo', '')), '');
    if ph is not null and (ph not like w || '/_requests/%' or ph like '%..%') then raise exception 'bad_photo_path'; end if;
    cols := cols || jsonb_strip_nulls(jsonb_build_object('name', nm, 'photo', ph));
  end loop;
  n := jsonb_array_length(cols);
  if n = 0 then raise exception 'no_colours'; end if;
  if n > 12 then raise exception 'too_many_colours'; end if;

  select r.* into base from wholesale_v2._colour_runs(w, cd) r where r.out_path is not null and r.fstatus in ('approved', 'review')
   order by array_position(array['main','colour','hero','worn'], r.slot), (r.fstatus = 'approved') desc, r.run desc limit 1;
  if base.run is null then raise exception 'no_image_yet'; end if;
  select * into src from aistudio.auto_items where id = base.item;
  select * into o from aistudio.auto_jobs where id = base.batch;

  lk := wholesale_v2._desk_link(w);
  who := coalesce((select p.actor_label from v2_user_profiles p where p.id = auth.uid()), (select name from desk.users where id = lk.desk_user), wh.brand);
  lbl := coalesce((select name from desk.brands where id = lk.brand), (select name from desk.companies where id = lk.company), 'Wholesale apps');
  select string_agg(x->>'name', ', ') into names from jsonb_array_elements(cols) x;
  insert into desk.jobs (title, owner_label, type, status, request_text, summary, summary_at, waiting_for, where_text, worked_by, worked_chat, worked_since, worked_at, company, brand, requested_by)
  values ('Estalon colours · ' || wh.brand || ' · ' || cd || ' · ' || n || ' colour' || case when n = 1 then '' else 's' end, lbl, 'upload', 'in_progress',
          'Missing colours of ' || cd || ': ' || names, who || ' asked for ' || n || ' missing colour' || case when n = 1 then '' else 's' end || ' of ' || cd || ': ' || names || '.', now(),
          'Estalon (automatic): making the images', case when p_from = 'back end' then 'Product page › ' else 'Estalon app › ' end || wh.brand, 'Estalon auto', 'aistudio-lab', now(), now(), lk.company, lk.brand, lk.desk_user)
  returning id into jid;
  insert into desk.history (job_id, by_name, kind, status, note) values (jid, who, 'created', 'in_progress', 'Asked for missing colours of ' || cd || ': ' || names || '.');
  insert into aistudio.auto_jobs (desk_job, client, source, wid, status, app_key, channel, dest)
  values (jid, 'wh:' || w, 'wholesale', w, 'generating', 'colours-' || gen_random_uuid(), case when o.source = 'wholesale' then coalesce(o.channel, 'store') else 'store' end, case when o.source = 'wholesale' then o.dest end)
  returning * into aj;
  insert into aistudio.auto_items (auto_job, n, code, words, task, photo_paths, details, status)
  values (aj.id, 1, cd, jsonb_build_array('Item code: ' || cd, 'Missing colours: ' || names), '["colour"]'::jsonb,
          case when base.url like '%/v2-product-img/%' then jsonb_build_array('pub:' || split_part(base.url, '/v2-product-img/', 2)) else '[]'::jsonb end,
          (coalesce(src.details, '{}'::jsonb) - 'missing' - 'missing_done' - 'key' - 'by') || jsonb_build_object('key', gen_random_uuid(), 'app', 'estalon', 'kind', 'colours', 'asked', cols, 'from', p_from, 'styles', '["colour"]'::jsonb, 'by', who), 'generating')
  returning id into iid;
  perform wholesale_v2._record_generation_quote(w, jid, aj.id, 1, cd, n);
  perform aistudio._queue_colours(iid, base.run, 'auto-' || jid, cols);
  perform aistudio._kick('hook=next&test=auto-' || jid);
  return jsonb_build_object('ok', true, 'batch', aj.id, 'desk_job', jid, 'images', n, 'colours', cols);
end $function$;

-- wholesale_v2.v2_estalon_restore(bigint[])   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_restore(p_runs bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); r record; who text; n int := 0; jobs bigint[] := '{}'; j bigint;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if coalesce(array_length(p_runs, 1), 0) > 500 then raise exception 'too_many'; end if;
  who := coalesce((select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w), w) || ' (Estalon app)';
  for r in select f.id as file_id, a.desk_job
             from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
             join desk.job_files f on f.id = ru.job_file_id
            where ru.id = any(coalesce(p_runs, '{}')) and a.wid = w and a.source = 'wholesale' and f.status = 'removed' and f.decided_by like '% (Estalon app)'
            order by ru.id for update of f loop
    update desk.job_files set status = 'review', decided_by = null, decided_side = null, decided_at = null where id = r.file_id;
    n := n + 1;
    if not (r.desk_job = any(jobs)) then jobs := jobs || r.desk_job; end if;
  end loop;
  foreach j in array jobs loop
    insert into desk.history (job_id, by_name, kind, note) values (j, who, 'update', 'Put deleted images back to review in the Estalon app.');
    update desk.jobs set status = case when status in ('done', 'approved') then 'awaiting_review' else status end,
      waiting_for = case when status in ('done', 'approved') then 'Team: approve each image (or ask for a change)' else waiting_for end, updated_at = now() where id = j;
  end loop;
  return jsonb_build_object('ok', true, 'restored', n);
end $function$;

-- wholesale_v2.v2_estalon_review(bigint[])   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_review(p_runs bigint[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); r record; who text; n int := 0; skipped int := 0; jobs bigint[] := '{}'; j bigint;
  aj aistudio.auto_jobs; cnt int; ok_ids bigint[] := '{}'; open_n int; appr_n int; ch text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if coalesce(array_length(p_runs, 1), 0) > 500 then raise exception 'too_many'; end if;
  who := coalesce((select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w), w) || ' (Estalon app)';
  for r in select ru.id as run_id, f.id as file_id, f.status as fstatus, a.desk_job
             from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
             join desk.job_files f on f.id = ru.job_file_id
            where ru.id = any(coalesce(p_runs, '{}')) and a.wid = w and a.source = 'wholesale'
            order by ru.id for update of f loop
    if r.fstatus <> 'review' then skipped := skipped + 1; continue; end if;
    update desk.job_files set status = 'approved', decided_by = who, decided_side = 'client', decided_at = now() where id = r.file_id;
    n := n + 1; ok_ids := ok_ids || r.run_id;
    if not (r.desk_job = any(jobs)) then jobs := jobs || r.desk_job; end if;
  end loop;

  foreach j in array jobs loop
    select * into aj from aistudio.auto_jobs where desk_job = j;
    ch := coalesce(aj.channel, 'store');
    select count(*) into cnt from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item
      join desk.job_files f on f.id = ru.job_file_id where i.auto_job = aj.id and ru.id = any(ok_ids);
    insert into desk.history (job_id, by_name, kind, note) values (j, who, 'update',
      'Approved ' || cnt || ' image' || case when cnt = 1 then '' else 's' end || ' in the Estalon app' ||
      case ch when 'store' then ' — they go into the store by themselves.' else ' — waiting for the store to send them.' end);
    select count(*) filter (where status in ('review', 'changes')), count(*) filter (where status = 'approved')
      into open_n, appr_n from desk.job_files where job_id = j and status not in ('replaced', 'removed');
    if open_n = 0 then
      if ch = 'store' then
        update desk.jobs set status = 'done', waiting_for = '', summary = 'The store approved every image in the Estalon app; they were sent into its wholesale store.',
          summary_at = now(), updated_at = now() where id = j and status <> 'done';
      else
        update desk.jobs set status = 'approved', waiting_for = 'Store: tap "' || case ch when 'whatsapp' then 'Send to WhatsApp' else 'Save to Drive' end || '" in the Estalon app',
          updated_at = now() where id = j and status not in ('done', 'approved');
      end if;
    else
      update desk.jobs set updated_at = now() where id = j;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'approved', n, 'skipped', skipped, 'runs', to_jsonb(ok_ids));
end $function$;

-- wholesale_v2.v2_estalon_set_colour(bigint,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_set_colour(p_run bigint, p_colour text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := wholesale_v2._colour_wid(); cd text; nm text := left(btrim(coalesce(p_colour, '')), 40); st aistudio.auto_settings;
begin
  select i.code into cd from aistudio.runs r join aistudio.auto_items i on i.id = r.auto_item where r.id = p_run;
  if cd is null or not exists (select 1 from wholesale_v2._colour_runs(w, cd) x where x.run = p_run) then raise exception 'not_found'; end if;
  nm := (select x->>'name' from jsonb_array_elements(wholesale_v2._colour_state(w, cd)) x where lower(x->>'name') = lower(nm) limit 1);
  if nm is null then raise exception 'not_found'; end if;
  update aistudio.runs set colour = null where lower(colour) = lower(nm) and id in (select x.run from wholesale_v2._colour_runs(w, cd) x) and id <> p_run;
  update aistudio.runs set colour = nm where id = p_run;
  perform wholesale_v2.v2__link_picture(p.id, g->>'url', nm) from wholesale_v2.v2_products p, jsonb_array_elements(p.gallery) g      -- 173
    where p.wid = w and p.source_ref = cd and not p.archived and (g->>'url') ~ ('-' || p_run || '\.[A-Za-z0-9]+$');
  select * into st from aistudio.auto_settings where client = 'wh:' || w;
  if st.shopify_shop is not null then
    update aistudio.shopify_products set media_sig = null, media_due_at = now(), media_tries = 0 where shop = st.shopify_shop and code = cd and product_id like 'gid:%';
    perform aistudio._kick('hook=auto_tick');
  end if;
  return jsonb_build_object('ok', true, 'colours', wholesale_v2._colour_state(w, cd));
end $function$;

-- wholesale_v2.v2_estalon_shop()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_shop()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); st aistudio.auto_settings;
begin
  if w is null and to_regprocedure('wholesale_v2._est_wid()') is not null then execute 'select wholesale_v2._est_wid()' into w; end if;   -- 160
  if w is null then raise exception 'not_signed_in'; end if;
  select * into st from aistudio.auto_settings where client = 'wh:' || w;
  if not coalesce(st.auto_live, false) or st.shopify_shop is null then return jsonb_build_object('live', false, 'fixed', coalesce(st.fixed_set, false)); end if;
  return jsonb_build_object('live', true, 'approve', coalesce(st.approve_first, false), 'name', (select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w) || ' website',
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
end $function$;

-- wholesale_v2.v2_estalon_voice_start()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_estalon_voice_start()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := _cats_wid(); k int;
begin
  if not v2_has_module(w, 'desk') then raise exception 'plan_no_desk'; end if;
  insert into v2_estalon_voice_uses as u (wid, n) values (w, 1) on conflict (wid, day) do update set n = u.n + 1 returning n into k;
  if k > 300 then raise exception 'too_many_today'; end if;
  return jsonb_build_object('wid', w, 'n', k);
end $function$;

-- wholesale_v2.v2_extend_subscription(text,integer,numeric,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_extend_subscription(p_wid text, p_months integer, p_amount numeric DEFAULT NULL::numeric, p_note text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, error text, paid_until date)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_before date; v_after date; v_cur text; v_label text;
begin
  if not wholesale_v2.v2_is_owner() then
    return query select false, 'Only the owner can change a subscription', null::date; return;
  end if;
  if p_months is null or p_months <= 0 or p_months > 120 then
    return query select false, 'Months must be between 1 and 120', null::date; return;
  end if;

  select w.paid_until, w.price_currency into v_before, v_cur
    from wholesale_v2.v2_wholesalers w where w.wid = p_wid;
  if not found then
    return query select false, format('No wholesaler with id "%s"', p_wid), null::date; return;
  end if;

  -- THE STACKING RULE. Renewing someone already paid ahead extends from
  -- their existing end date; renewing someone lapsed starts from today.
  v_after := greatest(coalesce(v_before, current_date), current_date) + (p_months || ' months')::interval;

  select actor_label into v_label from wholesale_v2.v2_user_profiles where id = auth.uid();

  update wholesale_v2.v2_wholesalers
     set paid_until = v_after,
         subscription_status = 'active',
         -- Extending after a cancellation revives them: the cancellation
         -- is over, so its markers are cleared rather than left to
         -- contradict the new paid-up date.
         cancelled_at = null, cancel_reason = null,
         updated_at = now()
   where wid = p_wid;

  insert into wholesale_v2.v2_subscription_events
    (wid, action, months_added, amount, currency, paid_until_before, paid_until_after, note, actor_label, actor_id)
  values (p_wid, 'extend', p_months, p_amount, v_cur, v_before, v_after, p_note,
          coalesce(v_label,'Owner'), auth.uid());

  return query select true, ''::text, v_after;
end; $function$;

-- wholesale_v2.v2_finance_aging(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_finance_aging(p_staff_id uuid)
 RETURNS TABLE(client_id uuid, shop_name text, phone text, orders integer, outstanding numeric, bucket_0_30 numeric, bucket_31_60 numeric, bucket_61_90 numeric, bucket_90_plus numeric, oldest_days integer, currency text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text;
begin
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, 'finance');
  if v_wid is null then return; end if;
  return query
  with owed as (
    select o.id, o.client_id, coalesce(c.shop_name, o.buyer_label) as shop, c.phone as ph,
           o.subtotal - coalesce((select sum(r.amount) from wholesale_v2.v2_money_received r
                                   where r.order_id = o.id), 0) as due,
           greatest(0, (current_date - o.created_at::date))::integer as age
      from wholesale_v2.v2_orders o
      join wholesale_v2.v2_order_desk_assignments a
        on a.order_id = o.id and a.desk='finance' and a.wid = v_wid
      left join wholesale_v2.v2_clients c on c.id = o.client_id
     where o.wid = v_wid and o.status <> 'cancelled'
  )
  select owed.client_id, max(owed.shop), max(owed.ph), count(*)::integer,
         sum(owed.due),
         sum(case when owed.age <= 30 then owed.due else 0 end),
         sum(case when owed.age between 31 and 60 then owed.due else 0 end),
         sum(case when owed.age between 61 and 90 then owed.due else 0 end),
         sum(case when owed.age > 90 then owed.due else 0 end),
         max(owed.age),
         (select coalesce(w.currency,'$') from wholesale_v2.v2_wholesalers w where w.wid = v_wid)
  from owed where owed.due > 0
  group by owed.client_id order by sum(owed.due) desc;
end;
$function$;

-- wholesale_v2.v2_finance_order(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_finance_order(p_staff_id uuid, p_order_id uuid)
 RETURNS TABLE(order_item_id bigint, product_name text, sku text, colour text, size text, qty integer, unit_price numeric, line_total numeric, unit_cost numeric, line_cost numeric, line_margin numeric, buyer_note text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text;
begin
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, 'finance');
  if v_wid is null then return; end if;
  if not exists (
    select 1 from wholesale_v2.v2_orders o
      join wholesale_v2.v2_order_desk_assignments a
        on a.order_id = o.id and a.desk='finance' and a.wid = v_wid
     where o.id = p_order_id and o.wid = v_wid
  ) then return; end if;
  return query
  select i.id, coalesce(p.name,'Product'), v.sku,
         nullif(v.extra_attrs->>'color',''), nullif(v.extra_attrs->>'size',''),
         i.qty, i.unit_price, i.line_total, v.cost,
         case when v.cost is null then null else v.cost * i.qty end,
         case when v.cost is null then null else i.line_total - (v.cost * i.qty) end,
         i.buyer_note
  from wholesale_v2.v2_order_items i
  join wholesale_v2.v2_product_variants v on v.id = i.variant_id
  left join wholesale_v2.v2_products p on p.id = v.product_id
  where i.order_id = p_order_id
  order by coalesce(p.name,''), i.id;
end;
$function$;

-- wholesale_v2.v2_finance_order_head(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_finance_order_head(p_staff_id uuid, p_order_id uuid)
 RETURNS TABLE(order_id uuid, reference text, buyer_label text, shop_name text, phone text, email text, placed_at timestamp with time zone, order_status text, state text, subtotal numeric, received numeric, outstanding numeric, currency text, order_note text, lines_total integer, lines_costed integer, known_cost numeric, known_margin numeric, return_reason text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text;
begin
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, 'finance');
  if v_wid is null then return; end if;
  return query
  select o.id, upper(substr(o.id::text,1,8)), o.buyer_label,
         c.shop_name, c.phone, c.email,
         o.created_at, o.status, a.state,
         o.subtotal, coalesce(m.received,0), o.subtotal - coalesce(m.received,0),
         coalesce(w.currency,'$'), o.notes,
         (select count(*)::integer from wholesale_v2.v2_order_items i where i.order_id=o.id),
         (select count(*)::integer from wholesale_v2.v2_order_items i
            join wholesale_v2.v2_product_variants v on v.id=i.variant_id
           where i.order_id=o.id and v.cost is not null),
         (select sum(v.cost * i.qty) from wholesale_v2.v2_order_items i
            join wholesale_v2.v2_product_variants v on v.id=i.variant_id
           where i.order_id=o.id and v.cost is not null),
         (select sum(i.line_total - (v.cost * i.qty)) from wholesale_v2.v2_order_items i
            join wholesale_v2.v2_product_variants v on v.id=i.variant_id
           where i.order_id=o.id and v.cost is not null),
         a.return_reason
  from wholesale_v2.v2_orders o
  join wholesale_v2.v2_order_desk_assignments a
    on a.order_id=o.id and a.desk='finance' and a.wid = v_wid
  join wholesale_v2.v2_wholesalers w on w.wid = a.wid
  left join wholesale_v2.v2_clients c on c.id = o.client_id
  left join lateral (select sum(r.amount) received from wholesale_v2.v2_money_received r
                      where r.order_id = o.id) m on true
  where o.id = p_order_id and o.wid = v_wid;
end;
$function$;

-- wholesale_v2.v2_finance_queue(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_finance_queue(p_staff_id uuid)
 RETURNS TABLE(order_id uuid, reference text, buyer_label text, client_id uuid, placed_at timestamp with time zone, order_status text, state text, sent_at timestamp with time zone, subtotal numeric, received numeric, outstanding numeric, days_old integer, currency text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text;
begin
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, 'finance');
  if v_wid is null then return; end if;
  return query
  select o.id, upper(substr(o.id::text,1,8)), o.buyer_label, o.client_id,
         o.created_at, o.status, a.state, a.sent_at,
         o.subtotal, coalesce(m.received, 0), o.subtotal - coalesce(m.received, 0),
         greatest(0, (current_date - o.created_at::date))::integer,
         coalesce(w.currency, '$')
  from wholesale_v2.v2_order_desk_assignments a
  join wholesale_v2.v2_orders o on o.id = a.order_id
  join wholesale_v2.v2_wholesalers w on w.wid = a.wid
  left join lateral (select sum(r.amount) as received
      from wholesale_v2.v2_money_received r where r.order_id = o.id) m on true
  where a.wid = v_wid and a.desk = 'finance' and a.state in ('sent','accepted')
  order by o.created_at asc;
end;
$function$;

-- wholesale_v2.v2_first_party_wid()   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_first_party_wid()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select w.wid from wholesale_v2.v2_wholesalers w where w.is_first_party;
$function$;

-- wholesale_v2.v2_generation_pricing_get()   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_generation_pricing_get()
 RETURNS TABLE(small_max_images integer, small_price numeric, large_max_images integer, large_price numeric, extra_per_image numeric, currency text, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select g.small_max_images, g.small_price, g.large_max_images, g.large_price, g.extra_per_image, g.currency, g.updated_at
    from wholesale_v2.v2_generation_pricing g limit 1;
$function$;

-- wholesale_v2.v2_generation_quote(integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_generation_quote(p_images integer)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select case
           when greatest(coalesce(p_images, 1), 1) <= g.small_max_images then g.small_price
           when greatest(coalesce(p_images, 1), 1) <= g.large_max_images then g.large_price
           else g.large_price + (greatest(coalesce(p_images, 1), 1) - g.large_max_images) * g.extra_per_image
         end
    from wholesale_v2.v2_generation_pricing g
   limit 1;
$function$;

-- wholesale_v2.v2_get_buyer_orders(uuid)   rights: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_get_buyer_orders(p_account_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  -- SCHEMA-QUALIFIED. checks/check_migration_chain.mjs: an unqualified v2 type
  -- reference in a migration after 026 resolves against the RUNNER's
  -- search_path, not the function's. It is harmless here because the function
  -- sets its own -- and that is exactly the reasoning that lets the next one
  -- through, so the rule is kept mechanical.
  v_account wholesale_v2.v2_portal_accounts%rowtype;
  v_result jsonb;
begin
  select * into v_account from v2_portal_accounts
  where id = p_account_id and role = 'buyer' and active = true;

  if v_account.id is null then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(o_row order by o_row.created_at desc), '[]'::jsonb)
  into v_result
  from (
    select
      o.id, o.status, o.subtotal, o.notes, o.notes_voice, o.discount_pct, o.placed_by_label, o.created_at, o.location_id,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
          'variantId', oi.variant_id,
          'productId', pv.product_id,
          'qty', oi.qty,
          'unitPrice', oi.unit_price,
          'lineTotal', oi.line_total,
          'sku', pv.sku,
          'productName', p.name,
          'color', pv.extra_attrs->>'color',
          'size', pv.extra_attrs->>'size',
          'packId', oi.pack_id,
          'packLineId', oi.pack_line_id,
          'packQty', oi.pack_qty,
          -- Migration 087: the buyer's OWN words, returned to the buyer.
          -- The wholesaler's internal warehouse instruction is deliberately
          -- NOT here, and assertion 4 of migration 087 fails if it ever is.
          'buyerNote', oi.buyer_note,
          'buyerVoice', oi.buyer_voice,
          'listPrice', oi.list_price,
          -- Migration 141: the photograph of the thing they actually bought.
          -- THIS VARIANT's photograph, never a sibling's.
          'imageUrl', coalesce(pv.image_url, pv.images->>0)
        )), '[]'::jsonb)
        from v2_order_items oi
        join v2_product_variants pv on pv.id = oi.variant_id
        join v2_products p on p.id = pv.product_id
        where oi.order_id = o.id
      ) as items
    from v2_orders o
    where o.wid = v_account.wid
      and (
        (v_account.client_id is not null and o.client_id = v_account.client_id)
        or (v_account.client_id is null and o.buyer_label = v_account.actor_label)
      )
  ) o_row;

  return v_result;
end;
$function$;

-- wholesale_v2.v2_get_integration_secret(text,text,text)   rights: {postgres=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_get_integration_secret(p_wid text, p_integration_type text, p_secret_name text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'vault'
AS $function$
declare
  v_id uuid;
  v_value text;
begin
  select (config->'secret_refs'->>p_secret_name)::uuid into v_id
    from v2_integration_settings where wid = p_wid and integration_type = p_integration_type;
  if v_id is null then
    return null;
  end if;
  select decrypted_secret into v_value from vault.decrypted_secrets where id = v_id;
  return v_value;
end;
$function$;

-- wholesale_v2.v2_group_price_apply(text,numeric,text,uuid,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_group_price_apply(p_wid text DEFAULT NULL::text, p_pct numeric DEFAULT 0, p_category text DEFAULT NULL::text, p_catalog_id uuid DEFAULT NULL::uuid, p_include_archived boolean DEFAULT false)
 RETURNS TABLE(batch_id uuid, variant_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_wid text := coalesce(p_wid, wholesale_v2.v2_my_wid());
  v_batch uuid := gen_random_uuid(); v_count int; v_reason text;
begin
  if v_wid is null or not wholesale_v2.v2_can_manage_prices(v_wid) then
    raise exception 'not allowed to change prices for this wholesaler';
  end if;
  if p_pct is null or p_pct = 0 then
    raise exception 'a price change of 0%% would do nothing -- enter a percentage';
  end if;
  if nullif(btrim(coalesce(p_category, '')), '') is null and p_catalog_id is null then
    raise exception 'choose a category or a catalog -- the whole store is changed from "Bulk price change"';
  end if;
  v_reason := 'group: ' || coalesce('category ' || nullif(btrim(p_category), ''), '')
           || case when p_catalog_id is not null
                   then coalesce(' catalog ' || (select name from wholesale_v2.v2_catalogs where id = p_catalog_id), ' catalog')
                   else '' end;
  with target as (
    select t.variant_id, t.price as old_price, greatest(round(t.price * (1 + p_pct / 100.0), 2), 0) as new_price
      from wholesale_v2.v2_group_price_targets(v_wid, p_category, p_catalog_id, p_include_archived) t
     where p_include_archived or not t.is_archived
  ), upd as (
    update wholesale_v2.v2_product_variants v set price = t.new_price, updated_at = now()
      from target t where v.id = t.variant_id
    returning v.id, t.old_price, t.new_price
  )
  insert into wholesale_v2.v2_price_changes (batch_id, wid, variant_id, old_price, new_price, pct_delta, reason, changed_by)
  select v_batch, v_wid, upd.id, upd.old_price, upd.new_price, p_pct, left(v_reason, 200), auth.uid() from upd;
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'nothing to reprice -- no priced products in that group'; end if;
  return query select v_batch, v_count;
end;
$function$;

-- wholesale_v2.v2_group_price_preview(text,numeric,text,uuid,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_group_price_preview(p_wid text DEFAULT NULL::text, p_pct numeric DEFAULT 0, p_category text DEFAULT NULL::text, p_catalog_id uuid DEFAULT NULL::uuid, p_include_archived boolean DEFAULT false)
 RETURNS TABLE(variant_count integer, product_count integer, min_before numeric, max_before numeric, min_after numeric, max_after numeric, skipped_archived integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_wid text := coalesce(p_wid, wholesale_v2.v2_my_wid());
begin
  if v_wid is null or not wholesale_v2.v2_can_manage_prices(v_wid) then
    raise exception 'not allowed to preview price changes for this wholesaler';
  end if;
  return query
  with candidate as (
    select t.* from wholesale_v2.v2_group_price_targets(v_wid, p_category, p_catalog_id, p_include_archived) t
  ), chosen as (
    select * from candidate where p_include_archived or not is_archived
  )
  select
    (select count(*) from chosen)::int,
    (select count(distinct pv.product_id) from chosen c join wholesale_v2.v2_product_variants pv on pv.id = c.variant_id)::int,
    (select min(price) from chosen),
    (select max(price) from chosen),
    (select min(greatest(round(price * (1 + p_pct / 100.0), 2), 0)) from chosen),
    (select max(greatest(round(price * (1 + p_pct / 100.0), 2), 0)) from chosen),
    (select count(*) from candidate where is_archived and not p_include_archived)::int;
end;
$function$;

-- wholesale_v2.v2_group_price_targets(text,text,uuid,boolean)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_group_price_targets(p_wid text, p_category text, p_catalog_id uuid, p_include_archived boolean)
 RETURNS TABLE(variant_id uuid, price numeric, is_archived boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
  select v.id, v.price, (p.archived or v.archived)
    from wholesale_v2.v2_product_variants v
    join wholesale_v2.v2_products p on p.id = v.product_id
   where p.wid = p_wid
     and v.price is not null
     and (nullif(btrim(coalesce(p_category, '')), '') is null
          or lower(btrim(coalesce(p.category, ''))) = lower(btrim(p_category)))
     and (p_catalog_id is null
          or exists (select 1
                       from wholesale_v2.v2_catalog_products cp
                       join wholesale_v2.v2_catalogs c on c.id = cp.catalog_id
                      where cp.product_id = p.id and cp.catalog_id = p_catalog_id and c.wid = p_wid));
$function$;

-- wholesale_v2.v2_handoff_take(text)   rights: {postgres=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_handoff_take(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare h wholesale_v2.v2_account_handoffs; em text;
begin
  update v2_account_handoffs set used_at = now()
   where code = coalesce(p_code, '') and direction = 'to_store' and used_at is null and expires_at > now()
  returning * into h;
  if h.code is null then return jsonb_build_object('ok', false, 'error', 'expired'); end if;
  select u.email into em from v2_user_profiles p join auth.users u on u.id = p.id
   where p.wid = h.wid and p.role = 'wholesaler' order by p.created_at nulls last limit 1;
  if em is null then return jsonb_build_object('ok', false, 'error', 'no_store_login'); end if;
  return jsonb_build_object('ok', true, 'email', em, 'wid', h.wid);
end $function$;

-- wholesale_v2.v2_has_integration_secret(text,text,text)   rights: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_has_integration_secret(p_wid text, p_integration_type text, p_secret_name text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
  select (config->'secret_refs' ? p_secret_name)
  from v2_integration_settings
  where wid = p_wid and integration_type = p_integration_type;
$function$;

-- wholesale_v2.v2_has_module(text,text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_has_module(p_wid text, p_module text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select coalesce((
    select p_module = any (p.unlocks)
      from wholesale_v2.v2_wholesalers w
      join wholesale_v2.v2_plans p on p.code = w.plan_code
     where w.wid = p_wid), false);
$function$;

-- wholesale_v2.v2_home_storefront(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_home_storefront(p_wid text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  select s.slug from v2_storefronts s join v2_wholesalers w on w.wid = s.wid and coalesce(w.active, true)
   where s.wid = p_wid and s.active and v2_has_module(s.wid, 'website') order by s.is_main desc, s.sort_order, s.name limit 1;
$function$;

-- wholesale_v2.v2_inventory_integration_trigger()   rights: {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_inventory_integration_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_wid text;
  v_payload jsonb;
begin
  if new.qty_on_hand is not distinct from old.qty_on_hand then
    return new;
  end if;

  select p.wid into v_wid
    from v2_product_variants v join v2_products p on p.id = v.product_id
    where v.id = new.variant_id;

  if v_wid is null then
    return new;
  end if;

  v_payload := jsonb_build_object(
    'variant_id', new.variant_id, 'location_id', new.location_id,
    'qty_on_hand', new.qty_on_hand, 'qty_reserved', new.qty_reserved
  );
  perform v2_dispatch_integration_event(v_wid, 'shopify', 'stock_updated', v_payload);
  perform v2_dispatch_integration_event(v_wid, 'woocommerce', 'stock_updated', v_payload);

  return new;
end;
$function$;

-- wholesale_v2.v2_inventory_signals(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_inventory_signals(p_wid text DEFAULT NULL::text)
 RETURNS SETOF wholesale_v2.v2_inventory_signal
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text;
begin
  -- A wholesaler always gets their own data. Only an owner may name
  -- someone else's, and only explicitly.
  v_wid := case
             when wholesale_v2.v2_is_owner() and p_wid is not null then p_wid
             else wholesale_v2.v2_my_wid()
           end;
  if v_wid is null then
    return;
  end if;
  return query select * from wholesale_v2.v2_inventory_signals_for(v_wid);
end;
$function$;

-- wholesale_v2.v2_inventory_signals_for(text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_inventory_signals_for(p_wid text)
 RETURNS SETOF wholesale_v2.v2_inventory_signal
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  with cfg as (
    -- Zero setup: with no settings row this still yields exactly one row,
    -- made of defaults. Configuration tunes the signal; it is never
    -- required to create one.
    select
      coalesce(s.velocity_window_days,  90)  as velocity_window_days,
      coalesce(s.lead_time_days,        14)  as lead_time_days,
      coalesce(s.cover_target_days,     30)  as cover_target_days,
      coalesce(s.safety_days,            7)  as safety_days,
      coalesce(s.low_stock_threshold,   15)  as low_stock_threshold,
      coalesce(s.breakout_multiple,    1.5)  as breakout_multiple,
      coalesce(s.breakout_min_siblings,  3)  as breakout_min_siblings,
      coalesce(s.breakout_min_units,     5)  as breakout_min_units
    from (select 1) x
    left join v2_inventory_settings s on s.wid = p_wid
  ),
  vars as (
    select v.id, v.product_id, v.sku, v.reorder_point, v.reorder_qty, v.lead_time_days,
           p.name as product_name,
           nullif(v.extra_attrs->>'color','') as color,
           nullif(v.extra_attrs->>'size','')  as size
      from v2_product_variants v
      join v2_products p on p.id = v.product_id
     where p.wid = p_wid and v.archived = false and p.archived = false
  ),
  bal as (
    -- The LIVE view (064), never the raw balances table. A phantom
    -- "reserved" here becomes a wrong buying decision.
    select b.variant_id,
           sum(b.qty_on_hand)::int   as on_hand,
           sum(b.qty_reserved)::int  as reserved,
           sum(b.qty_available)::int as available
      from v2_inventory_balances_live b
      join vars v on v.id = b.variant_id
     group by b.variant_id
  ),
  demand as (
    -- Real demand only. A cancelled order is not demand.
    select oi.variant_id, sum(oi.qty)::int as units_sold
      from v2_order_items oi
      join v2_orders o on o.id = oi.order_id
      join vars v      on v.id = oi.variant_id
     cross join cfg
     where o.wid = p_wid
       and o.status <> 'cancelled'
       and o.created_at >= now() - make_interval(days => cfg.velocity_window_days)
     group by oi.variant_id
  ),
  base as (
    select
      v.id, v.product_id, v.product_name, v.sku, v.color, v.size,
      coalesce(b.on_hand,0)    as on_hand,
      coalesce(b.reserved,0)   as reserved,
      coalesce(b.available,0)  as available,
      -- 067: absence of a balance row is information, not a zero.
      (b.variant_id is not null) as has_balance,
      coalesce(d.units_sold,0) as units_sold,
      (coalesce(d.units_sold,0)::numeric / cfg.velocity_window_days) as velocity,
      coalesce(v.lead_time_days, cfg.lead_time_days) as lead_used,
      v.reorder_point as manual_rp,
      v.reorder_qty   as manual_rq,
      cfg.*
      from vars v
      left join bal    b on b.variant_id = v.id
      left join demand d on d.variant_id = v.id
     cross join cfg
  ),
  sib as (
    -- Sibling colourways: same product, same size. Comparing Red M to
    -- Blue M isolates the colour effect, which is the entire point.
    -- Red M against Blue XXL would just measure size-mix noise.
    -- Zero-velocity siblings are included on purpose: a colourway that
    -- sells nothing is real evidence about the group.
    -- percentile_disc, not _cont: returns a velocity one of these
    -- colourways actually has, rather than an interpolation no colourway
    -- ever achieved — this number is shown to a human.
    select b.id,
           (select percentile_disc(0.5) within group (order by s.velocity)
              from base s
             where s.product_id = b.product_id
               and coalesce(s.size,'') = coalesce(b.size,'')
               and s.id <> b.id) as sib_median,
           (select count(*) from base s
             where s.product_id = b.product_id
               and coalesce(s.size,'') = coalesce(b.size,'')
               and s.id <> b.id) as sib_count
      from base b
  )
  select
    b.id, b.product_id, b.product_name, b.sku, b.color, b.size,
    b.on_hand, b.reserved, b.available, b.units_sold,
    round(b.velocity, 4),
    case when b.velocity > 0 then round(b.available / b.velocity, 2) end,
    b.lead_used,
    -- An explicit reorder point always wins; otherwise derive it from the
    -- demand expected during the restock lead time, plus a buffer. Never
    -- invented where there is no demand data.
    case
      when b.manual_rp is not null then b.manual_rp
      when b.velocity > 0 then ceil(b.velocity * (b.lead_used + b.safety_days))::int
    end,
    case
      when b.manual_rp is not null then 'manual'
      when b.velocity > 0          then 'derived'
    end,
    -- Order-up-to: cover the lead time AND land on the cover target once
    -- it arrives, less what is on the shelf now.
    case
      when b.velocity <= 0 then null
      when b.manual_rq is not null then b.manual_rq
      else greatest(ceil(b.velocity * (b.cover_target_days + b.lead_used))::int - b.available, 0)
    end,
    -- not_tracked comes FIRST: a variant nothing was ever received into
    -- is a catalogue entry, not an emergency.
    case
      when not b.has_balance then 'not_tracked'
      when b.available <= 0  then 'out'
      when b.velocity  <= 0  then 'no_data'
      when b.available <= coalesce(b.manual_rp, ceil(b.velocity * (b.lead_used + b.safety_days))::int) then 'reorder'
      when (b.available / b.velocity) <= b.cover_target_days then 'low'
      else 'ok'
    end,
    -- Three guards, all required, so this stays a signal instead of noise:
    -- enough absolute sales to mean anything, enough siblings to compare
    -- against, and either it beats the sibling median by the multiple or
    -- every sibling is dead and this one is not.
    (
      b.velocity > 0
      and b.units_sold >= b.breakout_min_units
      and s.sib_count  >= b.breakout_min_siblings
      and (coalesce(s.sib_median, 0) = 0 or b.velocity >= s.sib_median * b.breakout_multiple)
    ),
    round(coalesce(s.sib_median, 0), 4),
    case when coalesce(s.sib_median,0) > 0 then round(b.velocity / s.sib_median, 2) end,
    s.sib_count::int
  from base b
  join sib s on s.id = b.id
$function$;

-- wholesale_v2.v2_inventory_valuation(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_inventory_valuation(p_wid text DEFAULT NULL::text)
 RETURNS TABLE(units_on_hand bigint, units_valued bigint, units_unvalued bigint, variants_total bigint, variants_valued bigint, variants_unvalued bigint, coverage_pct numeric, value_at_cost numeric, value_at_price numeric, margin_value numeric, margin_pct numeric, dead_units bigint, dead_variants bigint, dead_value_at_cost numeric, unknown_age_units bigint, unknown_age_variants bigint, dead_stock_days integer, velocity_window_days integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text;
begin
  v_wid := case
             when wholesale_v2.v2_is_owner() and p_wid is not null then p_wid
             else wholesale_v2.v2_my_wid()
           end;
  if v_wid is null then
    return;
  end if;

  return query
  with cfg as (
    -- cfg_ prefix: these names must not collide with this function's OUT
    -- parameters, or PL/pgSQL resolves the bare name to the variable.
    select coalesce(s.velocity_window_days, 90) as cfg_window_days,
           coalesce(s.dead_stock_days,      90) as cfg_dead_days
      from (select 1) x
      left join v2_inventory_settings s on s.wid = v_wid
  ),
  vars as (
    select v.id, v.cost, v.price
      from v2_product_variants v
      join v2_products p on p.id = v.product_id
     where p.wid = v_wid and v.archived = false and p.archived = false
  ),
  onhand as (
    -- On HAND, not available. Valuation asks what the stock in the building
    -- is worth, and a unit held for someone's cart is still on the shelf
    -- and still cost money to buy.
    select b.variant_id, sum(b.qty_on_hand)::bigint as qty
      from v2_inventory_balances b
      join vars v on v.id = b.variant_id
     group by b.variant_id
  ),
  sold as (
    select oi.variant_id, sum(oi.qty)::bigint as units_sold
      from v2_order_items oi
      join v2_orders o on o.id = oi.order_id
      join vars v on v.id = oi.variant_id
     cross join cfg
     where o.wid = v_wid
       and o.status <> 'cancelled'
       and o.created_at >= now() - make_interval(days => cfg.cfg_window_days)
     group by oi.variant_id
  ),
  last_in as (
    -- Age is measured from the last time stock ARRIVED, by any route.
    -- Counting only 'receive' would call a warehouse transfer old stock.
    select m.variant_id, max(m.created_at) as last_in_at
      from v2_inventory_movements m
      join vars v on v.id = m.variant_id
     where m.movement_type in ('receive','transfer_in')
     group by m.variant_id
  ),
  base as (
    select
      v.id,
      coalesce(h.qty, 0)                       as qty,
      v.cost,
      v.price,
      (v.cost  is not null and v.cost  > 0)    as has_cost,
      (v.price is not null and v.price > 0)    as has_price,
      coalesce(s.units_sold, 0)                as units_sold,
      l.last_in_at,
      cfg.cfg_dead_days,
      cfg.cfg_window_days
      from vars v
      left join onhand  h on h.variant_id = v.id
      left join sold    s on s.variant_id = v.id
      left join last_in l on l.variant_id = v.id
     cross join cfg
  ),
  scored as (
    select b.*,
      -- Dead requires POSITIVE EVIDENCE OF AGE. 072 treated "no inbound
      -- record" as old, which is the opposite of what the rest of this
      -- system does with missing information. On production that would
      -- have called 450 of demo's units dead stock purely because their
      -- arrival predates the movement ledger.
      (b.qty > 0
        and b.units_sold = 0
        and b.last_in_at is not null
        and b.last_in_at <= now() - make_interval(days => b.cfg_dead_days)
      ) as is_dead,
      -- Counted, not hidden. Stock we cannot date is a real category and
      -- the wholesaler can act on it; silently omitting it would make the
      -- dead-stock figure look better than the evidence supports.
      (b.qty > 0 and b.last_in_at is null) as age_unknown
    from base b
  )
  select
    coalesce(sum(qty), 0)::bigint,
    coalesce(sum(qty) filter (where has_cost), 0)::bigint,
    coalesce(sum(qty) filter (where not has_cost), 0)::bigint,
    count(*)::bigint,
    count(*) filter (where has_cost)::bigint,
    count(*) filter (where not has_cost)::bigint,
    -- Coverage by UNITS, not by variants: one uncosted SKU holding 1,400
    -- units matters far more than twenty uncosted SKUs holding none.
    case when coalesce(sum(qty),0) = 0 then null
         else round(100.0 * coalesce(sum(qty) filter (where has_cost),0) / sum(qty), 1)
    end,
    round(coalesce(sum(qty * cost)  filter (where has_cost), 0), 2),
    round(coalesce(sum(qty * price) filter (where has_price), 0), 2),
    -- Margin only over stock where BOTH numbers are known, otherwise it is
    -- a subtraction between two different populations.
    round(coalesce(sum(qty * (price - cost)) filter (where has_cost and has_price), 0), 2),
    case when coalesce(sum(qty * price) filter (where has_cost and has_price), 0) = 0 then null
         else round(100.0 * coalesce(sum(qty * (price - cost)) filter (where has_cost and has_price), 0)
                    / sum(qty * price) filter (where has_cost and has_price), 1)
    end,
    coalesce(sum(qty) filter (where is_dead), 0)::bigint,
    count(*) filter (where is_dead)::bigint,
    round(coalesce(sum(qty * cost) filter (where is_dead and has_cost), 0), 2),
    coalesce(sum(qty) filter (where age_unknown), 0)::bigint,
    count(*) filter (where age_unknown)::bigint,
    max(cfg_dead_days),
    max(cfg_window_days)
  from scored;
end;
$function$;

-- wholesale_v2.v2_invite_by_token(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_invite_by_token(p_token text)
 RETURNS TABLE(status text, wholesaler_name text, shop_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_inv wholesale_v2.v2_buyer_invites%rowtype;
  v_wname text;
begin
  select * into v_inv from wholesale_v2.v2_buyer_invites i where i.token = p_token;

  if v_inv.id is null then
    return query select 'not_found'::text, null::text, null::text; return;
  end if;

  select w.name into v_wname from wholesale_v2.v2_wholesalers w where w.wid = v_inv.wid;

  if v_inv.revoked_at is not null then
    return query select 'revoked'::text, v_wname, v_inv.shop_name; return;
  end if;
  if v_inv.redeemed_at is not null then
    return query select 'used'::text, v_wname, v_inv.shop_name; return;
  end if;
  if v_inv.expires_at < now() then
    return query select 'expired'::text, v_wname, v_inv.shop_name; return;
  end if;

  return query select 'ok'::text, v_wname, v_inv.shop_name;
end;
$function$;

-- wholesale_v2.v2_is_client_banned(text,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_is_client_banned(p_wid text, p_client_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select exists (
    select 1 from wholesale_v2.v2_client_bans
     where wid = p_wid and client_id = p_client_id and reversed_at is null
  );
$function$;

-- wholesale_v2.v2_is_owner()   rights: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_is_owner()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$ select coalesce(v2_my_role() = 'owner', false); $function$;

-- wholesale_v2.v2_issue_buyer_invite(text,text,text,integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_issue_buyer_invite(p_shop_name text DEFAULT NULL::text, p_phone text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_days integer DEFAULT 30)
 RETURNS TABLE(ok boolean, msg text, invite_id uuid, token text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid text;
  v_row wholesale_v2.v2_buyer_invites%rowtype;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then
    return query select false, 'Only a wholesaler can invite a shop.', null::uuid, null::text, null::timestamptz;
    return;
  end if;

  if p_days is null or p_days < 1 then p_days := 30; end if;
  if p_days > 180 then p_days := 180; end if;

  insert into wholesale_v2.v2_buyer_invites (wid, shop_name, phone, note, created_by, expires_at)
  values (v_wid, nullif(btrim(p_shop_name), ''), nullif(btrim(p_phone), ''),
          nullif(btrim(p_note), ''), coalesce(auth.jwt() ->> 'email', 'wholesaler'),
          now() + make_interval(days => p_days))
  returning * into v_row;

  return query select true, 'ok'::text, v_row.id, v_row.token, v_row.expires_at;
end;
$function$;

-- wholesale_v2.v2_issue_buyer_invites_bulk(jsonb,integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_issue_buyer_invites_bulk(p_rows jsonb, p_days integer DEFAULT 30)
 RETURNS TABLE(row_index integer, ok boolean, outcome text, shop_name text, phone text, invite_id uuid, token text, expires_at timestamp with time zone, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid   text;
  v_n     integer;
  v_i     integer := 0;
  v_row   jsonb;
  v_shop  text;
  v_phone text;
  v_note  text;
  v_key   text;
  v_live  wholesale_v2.v2_buyer_invites%rowtype;
  v_res   record;
  MAX_ROWS constant integer := 1000;   -- 142: Hadi, 10 Dec: "up to 1,000"
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then
    return query select 0, false, 'refused'::text, null::text, null::text,
                        null::uuid, null::text, null::timestamptz,
                        'Only a wholesaler can invite a shop.'::text;
    return;
  end if;

  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    return query select 0, false, 'refused'::text, null::text, null::text,
                        null::uuid, null::text, null::timestamptz,
                        'Nothing to invite.'::text;
    return;
  end if;

  v_n := jsonb_array_length(p_rows);
  if v_n = 0 then
    return query select 0, false, 'refused'::text, null::text, null::text,
                        null::uuid, null::text, null::timestamptz,
                        'Nothing to invite.'::text;
    return;
  end if;

  if v_n > MAX_ROWS then
    return query select 0, false, 'refused'::text, null::text, null::text,
                        null::uuid, null::text, null::timestamptz,
                        ('That is ' || v_n || ' shops in one go. Do at most ' || MAX_ROWS
                         || ' at a time, so a mistake in the list is a small one.')::text;
    return;
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_shop  := nullif(btrim(coalesce(v_row ->> 'shop_name', '')), '');
    v_phone := nullif(btrim(coalesce(v_row ->> 'phone', '')), '');
    v_note  := nullif(btrim(coalesce(v_row ->> 'note', '')), '');
    v_key   := wholesale_v2.v2_normalise_channel('phone', v_phone);

    if v_shop is null and v_key is null then
      return query select v_i, false, 'skipped'::text, v_shop, v_phone,
                          null::uuid, null::text, null::timestamptz,
                          'Neither a shop name nor a usable phone number.'::text;
      continue;
    end if;

    if v_phone is not null and v_key is null then
      return query select v_i, false, 'skipped'::text, v_shop, v_phone,
                          null::uuid, null::text, null::timestamptz,
                          'That is not a phone number.'::text;
      continue;
    end if;

    v_live := null;
    if v_key is not null then
      select * into v_live
        from wholesale_v2.v2_buyer_invites b
       where b.wid = v_wid
         and wholesale_v2.v2_normalise_channel('phone', b.phone) = v_key
         and b.redeemed_at is null
         and b.revoked_at is null
         and b.expires_at > now()
       order by b.created_at desc
       limit 1;
    end if;

    if v_live.id is not null then
      return query select v_i, true, 'existing'::text,
                          coalesce(v_live.shop_name, v_shop), v_live.phone,
                          v_live.id, v_live.token, v_live.expires_at,
                          'Already invited and still waiting — same link, not a second one.'::text;
      continue;
    end if;

    select * into v_res
      from wholesale_v2.v2_issue_buyer_invite(v_shop, v_phone, v_note, p_days);

    if coalesce(v_res.ok, false) then
      return query select v_i, true, 'invited'::text, v_shop, v_phone,
                          v_res.invite_id, v_res.token, v_res.expires_at, null::text;
    else
      return query select v_i, false, 'failed'::text, v_shop, v_phone,
                          null::uuid, null::text, null::timestamptz,
                          coalesce(v_res.msg, 'Could not create this invitation.');
    end if;
  end loop;
end $function$;

-- wholesale_v2.v2_login_details(uuid,uuid,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_login_details(p_account_id uuid DEFAULT NULL::uuid, p_client_id uuid DEFAULT NULL::uuid, p_choose boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare a wholesale_v2.v2_portal_accounts; l wholesale_v2.v2_access_links; c wholesale_v2.v2_clients;
begin
  a := _my_account(p_account_id, p_client_id);
  if a.id is null then return jsonb_build_object('ok', false, 'error', 'That account is not in your store.'); end if;
  select * into c from v2_clients x where x.id = a.client_id;
  perform pg_advisory_xact_lock(hashtext('alink|' || a.id::text));
  if p_choose then update v2_access_links set revoked_at = now() where account_id = a.id and revoked_at is null; end if;
  select * into l from v2_access_links where account_id = a.id and revoked_at is null order by created_at desc limit 1;
  if l.id is null then
    insert into v2_access_links (wid, kind, role, account_id, sets_password, expires_at, created_by)
    values (a.wid, 'account', a.role, a.id, p_choose, case when p_choose then now() + interval '14 days' else 'infinity'::timestamptz end, auth.uid())
    returning * into l;
  end if;
  return jsonb_build_object('ok', true, 'account_id', a.id, 'role', a.role, 'username', a.username, 'name', a.actor_label, 'active', a.active,
    'shop', c.shop_name, 'phone', c.phone, 'token', l.token, 'store', (select w.name from v2_wholesalers w where w.wid = a.wid),
    'chooses', l.sets_password and l.uses < l.max_uses and l.expires_at > now());
end $function$;

-- wholesale_v2.v2_main_storefront_follows_store()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_main_storefront_follows_store()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if new.show_before_approval is distinct from old.show_before_approval then
    update wholesale_v2.v2_storefronts s
       set show_before_approval = new.show_before_approval, updated_at = now()
     where s.wid = new.wid and s.is_main
       and s.show_before_approval is distinct from new.show_before_approval;
  end if;
  return new;
end;
$function$;

-- wholesale_v2.v2_marketplace_feed(uuid,integer,integer,text,text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_marketplace_feed(p_account_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 40, p_offset integer DEFAULT 0, p_category text DEFAULT NULL::text, p_sort text DEFAULT 'woven'::text)
 RETURNS TABLE(product_id uuid, product_name text, category text, wid text, wholesaler_name text, wholesaler_logo text, image_url text, price_from numeric, currency text, access text, is_promoted boolean, slot text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_person     uuid;
  v_mine       text[] := '{}';
  v_ads_pct    int;
  v_ad_slots   int;
  v_ad_total   int;
  v_ads_before int;
  v_ads_now    int;
  v_org_before int;
  v_org_now    int;
  v_page       int;
  v_sort       text;
  v_min_buyers int;
  v_days       int;
begin
  if p_limit is null or p_limit < 1 then p_limit := 40; end if;
  if p_limit > 100 then p_limit := 100; end if;
  if p_offset is null or p_offset < 0 then p_offset := 0; end if;

  -- An unknown sort behaves exactly like the default rather than erroring: a
  -- typo in a rail definition should show the ordinary browse, not a blank page.
  v_sort := lower(coalesce(p_sort, 'woven'));
  if v_sort not in ('woven', 'new', 'popular') then v_sort := 'woven'; end if;

  if p_account_id is not null then
    select a.person_id into v_person
      from wholesale_v2.v2_portal_accounts a where a.id = p_account_id;
    select coalesce(array_agg(distinct x), '{}') into v_mine
      from (select m.wid as x
              from wholesale_v2.v2_person_memberships m
             where v_person is not null and m.person_id = v_person and m.active
            union
            select a.wid from wholesale_v2.v2_portal_accounts a where a.id = p_account_id) s;
  end if;

  select coalesce(int_value, 20) into v_ads_pct
    from wholesale_v2.v2_ranking_config where key = 'feed_pct_ads';
  v_ads_pct  := least(greatest(coalesce(v_ads_pct, 20), 0), 100);
  v_ad_slots := floor(p_limit * v_ads_pct / 100.0);
  v_page     := floor(p_offset::numeric / p_limit);

  -- The SAME two rows RC-02 reads, so "popular" means one thing in this product.
  select coalesce(int_value, 3)  into v_min_buyers
    from wholesale_v2.v2_ranking_config where key = 'popular_min_buyers';
  select coalesce(int_value, 90) into v_days
    from wholesale_v2.v2_ranking_config where key = 'popular_window_days';
  v_min_buyers := coalesce(v_min_buyers, 3);
  v_days       := coalesce(v_days, 90);

  select count(*) into v_ad_total
    from (select distinct p.id
            from wholesale_v2.v2_products p
            join public.wholesalers w on w.wid = p.wid
            join wholesale_v2.v2_oggi_promoted op on op.product_id = p.id and op.active
           where p.is_public and w.active and coalesce(p.archived, false) = false
             and (p_category is null or p.category = p_category)) z;

  v_ads_before := least(v_ad_total, v_page * v_ad_slots);
  v_ads_now    := greatest(least(v_ad_slots, v_ad_total - v_ads_before), 0);
  v_org_before := greatest(p_offset - v_ads_before, 0);
  v_org_now    := greatest(p_limit - v_ads_now, 0);

  return query
  with eligible as (
    -- THE PUBLICNESS RULE, and still the only one. It now lives on the
    -- PRODUCT (MOD-03) rather than being reached through the catalog join.
    -- A product the wholesaler has not published never appears here, in any
    -- sort mode, for anyone. Scope is unchanged: 116 backfilled this flag
    -- from the join it replaces, and the two sets were compared in BOTH
    -- directions before either was trusted.
    select distinct p.id, p.name, p.category, p.wid, p.created_at
      from wholesale_v2.v2_products p
      join public.wholesalers w on w.wid = p.wid
     where p.is_public
       and w.active
       and coalesce(p.archived, false) = false
       and (p_category is null or p.category = p_category)
  ),
  scored as (
    select e.*,
           (select count(distinct o.client_id)
              from wholesale_v2.v2_orders o
              join wholesale_v2.v2_order_items i on i.order_id = o.id
              join wholesale_v2.v2_product_variants v on v.id = i.variant_id
             where v.product_id = e.id
               and o.status <> 'cancelled'
               and o.created_at > now() - make_interval(days => v_days)
           )::int as buyers
      from eligible e
  ),
  filtered as (
    select * from scored
     where v_sort <> 'popular' or buyers >= v_min_buyers
  ),
  shaped as (
    select
      f.id as product_id, f.name as product_name, f.category, f.wid, f.created_at, f.buyers,
      coalesce(nullif(btrim(w.name), ''), w.brand, f.wid) as wholesaler_name,
      w.logo as wholesaler_logo,
      (select coalesce(v.image_url, v.images->>0)
         from wholesale_v2.v2_product_variants v
        where v.product_id = f.id
          and coalesce(v.image_url, v.images->>0) is not null
        limit 1) as image_url,
      (select min(v.price) from wholesale_v2.v2_product_variants v
        where v.product_id = f.id and v.price is not null) as price_from,
      coalesce(w.currency, '$') as currency,
      case when f.wid = any(v_mine) then 'member' else 'none' end as access,
      exists (select 1 from wholesale_v2.v2_oggi_promoted op
               where op.product_id = f.id and op.active) as is_promoted
      from filtered f
      join public.wholesalers w on w.wid = f.wid
  ),
  woven as (
    select s.*,
           case v_sort
             when 'new'     then row_number() over (order by s.created_at desc, s.product_id)
             when 'popular' then row_number() over (order by s.buyers desc, s.created_at desc, s.product_id)
             -- THE WEAVE, for the browse: each store in rotation, so the page
             -- reads as a marketplace and no shop owns it.
             else row_number() over (partition by s.wid order by s.product_id)
           end as pos
      from shaped s
  ),
  ads as (
    select w2.*, row_number() over (order by w2.pos, w2.wholesaler_name, w2.product_id) as n
      from woven w2 where w2.is_promoted
  ),
  organic as (
    select w3.*, row_number() over (order by w3.pos, w3.wholesaler_name, w3.product_id) as n
      from woven w3 where not w3.is_promoted
  )
  select f.product_id, f.product_name, f.category, f.wid, f.wholesaler_name,
         f.wholesaler_logo, f.image_url, f.price_from, f.currency,
         f.access, f.is_promoted, f.slot
    from (
      select a.product_id, a.product_name, a.category, a.wid, a.wholesaler_name,
             a.wholesaler_logo, a.image_url, a.price_from, a.currency,
             a.access, a.is_promoted, 'promoted'::text as slot, 0 as band, a.n as ord
        from ads a
       where a.n > v_ads_before and a.n <= v_ads_before + v_ads_now
      union all
      select o.product_id, o.product_name, o.category, o.wid, o.wholesaler_name,
             o.wholesaler_logo, o.image_url, o.price_from, o.currency,
             o.access, o.is_promoted, 'organic'::text as slot, 1 as band, o.n as ord
        from organic o
       where o.n > v_org_before and o.n <= v_org_before + v_org_now
    ) f
   order by f.band, f.ord;
end;
$function$;

-- wholesale_v2.v2_marketplace_login(text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_marketplace_login(p_identifier text, p_password text)
 RETURNS TABLE(ok boolean, msg text, session_id uuid, session_token text, person_id uuid, display_name text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_norm    text;
  v_kind    text;
  v_person  uuid;
  v_hash    text;
  v_name    text;
  v_secret  text;
  v_sid     uuid;
  v_exp     timestamptz;
  v_key     text;
  v_row     wholesale_v2.v2_login_throttle%rowtype;
  MAX_FAILS  constant integer  := 10;
  WINDOW_LEN constant interval := interval '15 minutes';
  LOCK_LEN   constant interval := interval '15 minutes';
  SESSION_LEN constant interval := interval '30 days';
begin
  -- An email contains '@'; anything else is treated as a phone. Both are
  -- normalised by THE SAME function 090 uses, so "the same human" means the
  -- same thing at the front door as it does everywhere else in the schema.
  v_kind := case when coalesce(p_identifier,'') like '%@%' then 'email' else 'phone' end;
  v_norm := wholesale_v2.v2_normalise_channel(v_kind, p_identifier);

  -- Throttled on the normalised identifier, reusing the same table and the same
  -- limits as v2_buyer_login. A new front door with no rate limit would be a
  -- worse door than the one it stands beside.
  v_key := 'mkt|' || coalesce(v_norm, lower(coalesce(p_identifier,'')));
  select * into v_row from wholesale_v2.v2_login_throttle where key = v_key for update;

  if v_row.key is not null and v_row.locked_until is not null and v_row.locked_until > now() then
    return query select false, 'Too many attempts. Try again in a few minutes.',
                        null::uuid, null::text, null::uuid, null::text, null::timestamptz;
    return;
  end if;

  if v_row.key is not null and v_row.window_start < now() - WINDOW_LEN then
    update wholesale_v2.v2_login_throttle
       set fails = 0, window_start = now(), locked_until = null
     where key = v_key;
    v_row.fails := 0;
  end if;

  if v_norm is not null then
    select ch.person_id into v_person
      from wholesale_v2.v2_person_channels ch
     where ch.kind = v_kind and ch.normalised = v_norm
     limit 1;
  end if;

  if v_person is not null then
    select cr.password_hash into v_hash
      from wholesale_v2.v2_person_credentials cr where cr.person_id = v_person;
  end if;

  -- ==== THE ENUMERATION RULE =============================================
  -- ONE branch for every failure. No-such-number, no-credential-yet and
  -- wrong-password are indistinguishable from outside: same message, same
  -- shape, same throttle increment. The identifiers here are phone numbers out
  -- of wholesalers' client lists, and a login that answers "is this shop on
  -- OGGI?" is a directory of their customers with extra steps.
  if v_person is null or v_hash is null
     or v_hash <> extensions.crypt(coalesce(p_password,''), v_hash) then
    insert into wholesale_v2.v2_login_throttle(key, fails, window_start)
    values (v_key, 1, now())
    on conflict (key) do update
      set fails = wholesale_v2.v2_login_throttle.fails + 1,
          locked_until = case when wholesale_v2.v2_login_throttle.fails + 1 >= MAX_FAILS
                              then now() + LOCK_LEN else null end;
    return query select false, 'That phone or email and password do not match.',
                        null::uuid, null::text, null::uuid, null::text, null::timestamptz;
    return;
  end if;

  delete from wholesale_v2.v2_login_throttle where key = v_key;

  select pe.display_name into v_name from wholesale_v2.v2_people pe where pe.id = v_person;

  -- The secret goes back to the caller once and is never stored. What is stored
  -- is its SHA-256, so a database dump is not a set of live sessions.
  v_secret := encode(extensions.gen_random_bytes(32), 'hex');
  v_exp    := now() + SESSION_LEN;

  insert into wholesale_v2.v2_buyer_sessions (person_id, token_hash, expires_at)
  values (v_person, encode(extensions.digest(v_secret, 'sha256'), 'hex'), v_exp)
  returning id into v_sid;

  return query select true, null::text, v_sid, v_secret, v_person, v_name, v_exp;
end;
$function$;

-- wholesale_v2.v2_marketplace_search(uuid,text,integer,integer)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_marketplace_search(p_account_id uuid DEFAULT NULL::uuid, p_query text DEFAULT NULL::text, p_limit integer DEFAULT 40, p_offset integer DEFAULT 0)
 RETURNS TABLE(product_id uuid, product_name text, category text, wid text, wholesaler_name text, wholesaler_logo text, image_url text, price_from numeric, currency text, access text, is_promoted boolean, slot text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_person uuid;
  v_mine   text[] := '{}';
  v_q      text;
  v_like   text;
begin
  if p_limit is null or p_limit < 1 then p_limit := 40; end if;
  if p_limit > 100 then p_limit := 100; end if;
  if p_offset is null or p_offset < 0 then p_offset := 0; end if;

  v_q := btrim(coalesce(p_query, ''));
  -- An empty query returns NO ROWS rather than the whole marketplace. The feed
  -- is what answers "show me everything"; a search box that silently becomes a
  -- browse when you clear it makes the two indistinguishable on screen.
  if v_q = '' then return; end if;

  -- LIKE metacharacters are escaped rather than passed through. A buyer typing
  -- "50% cotton" means the three characters, not "match anything"; unescaped,
  -- a lone % returned the entire marketplace and a lone _ matched every
  -- one-character difference. Nothing crosses a privacy boundary either way --
  -- the scope is the public feed's scope -- but a search box whose results do
  -- not correspond to what was typed is a search box nobody trusts twice.
  v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');

  -- Signed out is a legitimate state here, exactly as in the feed.
  if p_account_id is not null then
    select a.person_id into v_person
      from wholesale_v2.v2_portal_accounts a where a.id = p_account_id;
    select coalesce(array_agg(distinct x), '{}') into v_mine
      from (select m.wid as x
              from wholesale_v2.v2_person_memberships m
             where v_person is not null and m.person_id = v_person and m.active
            union
            select a.wid from wholesale_v2.v2_portal_accounts a where a.id = p_account_id) s;
  end if;

  return query
  with eligible as (
    select distinct p.id, p.name, p.category, p.wid, p.source_ref
      from wholesale_v2.v2_products p
      join public.wholesalers w on w.wid = p.wid
     -- MOD-03: the publicness rule now lives on the PRODUCT. Scope is
     -- unchanged -- 116 backfilled this flag from the catalog join it replaces
     -- and the two sets were compared in both directions.
     where p.is_public
       and w.active
       and coalesce(p.archived, false) = false
       and (
            upper(btrim(coalesce(p.source_ref, ''))) = upper(v_q)
         or p.name     ilike '%' || v_like || '%'
         or p.category ilike '%' || v_like || '%'
         or coalesce(p.source_ref, '') ilike '%' || v_like || '%'
       )
  ),
  shaped as (
    select
      e.id as product_id, e.name as product_name, e.category, e.wid,
      coalesce(nullif(btrim(w.name), ''), w.brand, e.wid) as wholesaler_name,
      w.logo as wholesaler_logo,
      (select coalesce(v.image_url, v.images->>0)
         from wholesale_v2.v2_product_variants v
        where v.product_id = e.id
          and coalesce(v.image_url, v.images->>0) is not null
        limit 1) as image_url,
      (select min(v.price) from wholesale_v2.v2_product_variants v
        where v.product_id = e.id and v.price is not null) as price_from,
      coalesce(w.currency, '$') as currency,
      case when e.wid = any(v_mine) then 'member' else 'none' end as access,
      exists (select 1 from wholesale_v2.v2_oggi_promoted op
               where op.product_id = e.id and op.active) as is_promoted,
      case
        when upper(btrim(coalesce(e.source_ref, ''))) = upper(v_q) then 0
        when e.name ilike v_like || '%'                            then 1
        when e.name ilike '%' || v_like || '%'                     then 2
        else 3
      end as band
      from eligible e
      join public.wholesalers w on w.wid = e.wid
  )
  select s.product_id, s.product_name, s.category, s.wid, s.wholesaler_name,
         s.wholesaler_logo, s.image_url, s.price_from, s.currency,
         s.access, s.is_promoted, 'organic'::text as slot
    from shaped s
   order by s.band, s.wholesaler_name, s.product_name, s.product_id
   limit p_limit offset p_offset;
end;
$function$;

-- wholesale_v2.v2_membership_carries_answers()   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_membership_carries_answers()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  r record;
begin
  if not new.active or new.client_id is null or new.person_id is null then return new; end if;
  select sr.buyer_kind, sr.sells into r
    from wholesale_v2.v2_signup_requests sr
   where sr.person_id = new.person_id and sr.wid = new.wid
   order by sr.created_at desc limit 1;
  if r is null then return new; end if;
  update wholesale_v2.v2_clients c
     set buyer_kind = coalesce(c.buyer_kind, r.buyer_kind),
         sells = case when (c.sells is null or cardinality(c.sells) = 0)
                       and nullif(btrim(coalesce(r.sells, '')), '') is not null
                      then array[btrim(r.sells)] else c.sells end
   where c.id = new.client_id;
  return new;
end;
$function$;

-- wholesale_v2.v2_money_received_for_order(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_money_received_for_order(p_staff_id uuid, p_order_id uuid)
 RETURNS TABLE(id uuid, amount numeric, currency text, method text, received_on date, reference text, note text, recorded_at timestamp with time zone, recorded_by text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text;
begin
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, 'finance');
  if v_wid is null then return; end if;
  return query
  select r.id, r.amount, r.currency, r.method, r.received_on, r.reference, r.note,
         r.recorded_at,
         coalesce(s.actor_label, s.username, 'the wholesaler')
    from wholesale_v2.v2_money_received r
    left join wholesale_v2.v2_staff_accounts s on s.id = r.recorded_by_staff
   where r.order_id = p_order_id and r.wid = v_wid
   order by r.received_on desc, r.recorded_at desc;
end;
$function$;

-- wholesale_v2.v2_movement_ledger(uuid,uuid,uuid,text[],timestamp with time zone,integer,integer,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_movement_ledger(p_product_id uuid DEFAULT NULL::uuid, p_variant_id uuid DEFAULT NULL::uuid, p_location_id uuid DEFAULT NULL::uuid, p_types text[] DEFAULT NULL::text[], p_since timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0, p_wid text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, created_at timestamp with time zone, movement_type text, qty_delta integer, product_id uuid, product_name text, variant_id uuid, sku text, color text, size text, location_id uuid, location_name text, actor_id uuid, actor_label text, reference_type text, reference_id uuid, note text, total_count bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text;
  v_limit int;
begin
  v_wid := case
             when wholesale_v2.v2_is_owner() and p_wid is not null then p_wid
             else wholesale_v2.v2_my_wid()
           end;
  if v_wid is null then
    return;
  end if;

  -- Hard cap. A caller asking for a million rows is a bug or an attack,
  -- and either way the answer is the same.
  v_limit := least(greatest(coalesce(p_limit, 100), 1), 500);

  return query
  with scoped as (
    select m.id, m.created_at, m.movement_type, m.qty_delta,
           p.id as product_id, p.name as product_name,
           v.id as variant_id, v.sku,
           nullif(v.extra_attrs->>'color','') as color,
           nullif(v.extra_attrs->>'size','')  as size,
           m.location_id, l.name as location_name,
           m.actor_id, up.actor_label,
           m.reference_type, m.reference_id, m.note
      from v2_inventory_movements m
      join v2_product_variants v on v.id = m.variant_id
      join v2_products p         on p.id = v.product_id
      left join v2_locations l   on l.id = m.location_id
      left join v2_user_profiles up on up.id = m.actor_id
     where p.wid = v_wid
       and (p_product_id  is null or p.id = p_product_id)
       and (p_variant_id  is null or v.id = p_variant_id)
       and (p_location_id is null or m.location_id = p_location_id)
       and (p_types       is null or m.movement_type = any(p_types))
       and (p_since       is null or m.created_at >= p_since)
  )
  select s.*, count(*) over () as total_count
    from scoped s
   -- id breaks ties so paging is stable when several movements share a
   -- timestamp, which a multi-line receipt always does. Without it, page 2
   -- can repeat or skip a row that page 1 already showed.
   order by s.created_at desc, s.id desc
   limit v_limit offset greatest(coalesce(p_offset,0), 0);
end;
$function$;

-- wholesale_v2.v2_my_access_requests(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_access_requests(p_account_id text)
 RETURNS TABLE(request_id uuid, wid text, wholesaler_name text, brand text, status text, requested_at timestamp with time zone, decided_at timestamp with time zone, reason_code text, reason_text text, sla_hours integer, hours_waiting integer, overdue boolean, attempt integer, superseded boolean, reapply_state text, can_reapply boolean, reapply_at timestamp with time zone, reapply_note_required boolean, reapply_advice text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_acc uuid; v_person uuid;
begin
  begin v_acc := p_account_id::uuid; exception when others then return; end;
  if not wholesale_v2.v2_account_can_act(v_acc) then return; end if;

  select a.person_id into v_person
    from wholesale_v2.v2_portal_accounts a where a.id = v_acc;
  if v_person is null then return; end if;

  return query
  with mine as (
    select r.*,
           row_number() over (partition by r.wid order by r.created_at desc, r.attempt desc, r.id desc) as rn
      from wholesale_v2.v2_signup_requests r
     where r.person_id = v_person)
  select m.id, m.wid,
         coalesce(nullif(btrim(w.name),''), w.brand, m.wid),
         w.brand,
         m.status,
         m.created_at,
         m.decided_at,
         m.reason_code,
         m.reason_text,
         w.access_sla_hours,
         greatest(0, floor(extract(epoch from (now() - m.created_at)) / 3600)::integer),
         (m.status = 'pending'
          and now() > m.created_at + make_interval(hours => w.access_sla_hours)),
         m.attempt,
         (m.rn > 1),
         s.state,
         coalesce(s.can_reapply, false),
         case when s.state = 'wait' then s.next_at end,
         coalesce(s.needs_note, false),
         s.advice
    from mine m
    join wholesale_v2.v2_wholesalers w on w.wid = m.wid
    left join lateral wholesale_v2.v2_access_reapply_standing(v_person, m.wid, m.buyer_name) s
      on m.rn = 1
   order by m.created_at desc, m.attempt desc;
end $function$;

-- wholesale_v2.v2_my_best_seller_ids()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_best_seller_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select p.id from wholesale_v2.v2_products p
   where p.wid = wholesale_v2.v2_my_wid() and p.best_seller and not p.archived;
$function$;

-- wholesale_v2.v2_my_client_tiers()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_client_tiers()
 RETURNS TABLE(client_id uuid, price_tier smallint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text := wholesale_v2.v2_my_wid();
begin
  if v_wid is null then return; end if;
  return query select c.id, c.price_tier from wholesale_v2.v2_clients c where c.wid = v_wid;
end;
$function$;

-- wholesale_v2.v2_my_desk_link()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_desk_link()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); lk wholesale_v2.v2_desk_links;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then return jsonb_build_object('linked', false); end if;
  lk := wholesale_v2._desk_link(w);
  if lk.wid is null then return jsonb_build_object('linked', false); end if;
  return jsonb_build_object('linked', true,
    'company', (select name from desk.companies where id = lk.company),
    'brand', (select name from desk.brands where id = lk.brand),
    'desk_name', (select name from desk.users where id = lk.desk_user and disabled_at is null));
end $function$;

-- wholesale_v2.v2_my_generation_charges(integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_generation_charges(p_limit integer DEFAULT 100)
 RETURNS TABLE(created_at timestamp with time zone, code text, images integer, price numeric, currency text, desk_job bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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
$function$;

-- wholesale_v2.v2_my_photo_requests()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_photo_requests()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid();
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'created_at', a.created_at, 'status', a.status, 'source', a.source, 'desk_job', a.desk_job,
      'items', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', i.id, 'n', i.n, 'code', i.code, 'status', i.status, 'details', i.details,
          'photos', (select coalesce(jsonb_agg('https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/v2-product-img/' || substr(x, 5)), '[]'::jsonb)
                       from jsonb_array_elements_text(i.photo_paths) x where x like 'pub:%'),
          'images', (select coalesce(jsonb_agg(jsonb_build_object(
              'run', r.id, 'slot', r.slot, 'url', r.pub_path, 'file_status', f.status, 'version', f.version,
              'published', exists (select 1 from aistudio.auto_publish q where q.job_file_id = f.id and q.status = 'done'),
              'change_open', exists (select 1 from desk.file_notes fn where fn.file_id = f.id and fn.kind = 'changes' and fn.status = 'open'),
              'notes', (select count(*) from desk.file_notes fn join desk.job_files g on g.id = fn.file_id
                         where coalesce(g.first_id, g.id) = coalesce(f.first_id, f.id)))
              order by r.id), '[]'::jsonb)
            from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
            where r.auto_item = i.id and r.pub_path is not null and f.status not in ('replaced', 'removed')),
          'making', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.status in ('queued', 'running')))
          order by i.n), '[]'::jsonb) from aistudio.auto_items i where i.auto_job = a.id))
      order by a.id desc)
    from aistudio.auto_jobs a
   where a.created_at > now() - interval '120 days'
     and (   (a.wid = w and a.source = 'wholesale')
          or (a.source = 'desk' and exists (select 1 from aistudio.auto_settings s where s.client = a.client and s.wid = w)))), '[]'::jsonb);
end $function$;

-- wholesale_v2.v2_my_plan()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_plan()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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
$function$;

-- wholesale_v2.v2_my_role()   rights: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_role()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$ select role from v2_user_profiles where id = auth.uid(); $function$;

-- wholesale_v2.v2_my_share_links()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_share_links()
 RETURNS TABLE(id uuid, token text, kind text, state text, invitee_name text, invitee_phone text, discount_pct numeric, max_uses integer, uses_count integer, requests_count bigint, catalog_name text, note text, expires_at timestamp with time zone, revoked_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then return; end if;   -- no rows, not an error

  return query
  select l.id, l.token, l.kind,
         -- ONE state per link, computed once here rather than four times in
         -- the browser. The order matters: a revoked link that has also
         -- expired reads 'revoked', because that is the thing the wholesaler
         -- did and the thing they will look for.
         case
           when l.revoked_at is not null then 'revoked'
           when l.expires_at < now()     then 'expired'
           when l.kind = 'one_time' and l.uses_count >= 1 then 'used'
           when l.kind = 'capped'   and l.uses_count >= l.max_uses then 'full'
           else 'active'
         end as state,
         l.invitee_name, l.invitee_phone, l.discount_pct, l.max_uses, l.uses_count,
         -- The other half of note (d) in migration 128: uses_count counts
         -- GRANTS, so the people who came through and were sent to the
         -- approval queue are counted here instead. Without this column the
         -- list would say "0 of 5 used" for a link forty people had opened.
         (select count(*) from wholesale_v2.v2_signup_requests sr
           where sr.share_link_id = l.id) as requests_count,
         c.name as catalog_name,
         l.note, l.expires_at, l.revoked_at, l.created_at
    from wholesale_v2.v2_share_links l
    left join wholesale_v2.v2_catalogs c on c.id = l.catalog_id
   where l.wid = v_wid
     and not l.is_store_link   -- 142: the store's own link lives in Settings
   order by l.created_at desc;
end;
$function$;

-- wholesale_v2.v2_my_storefronts()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_storefronts()
 RETURNS TABLE(id uuid, slug text, name text, tagline text, brand_id uuid, brand_name text, is_main boolean, active boolean, sort_order integer, hero_url text, hero_media_type text, hero_cta text, hero_product_id uuid, show_before_approval boolean, custom_domain text, catalog_ids uuid[], product_count integer, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid text;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then return; end if;
  perform wholesale_v2.v2_ensure_main_storefront(v_wid);
  return query
    select s.id, s.slug, s.name, s.tagline, s.brand_id, b.name, s.is_main, s.active, s.sort_order,
           s.hero_url, s.hero_media_type, s.hero_cta, s.hero_product_id, s.show_before_approval,
           s.custom_domain,
           coalesce((select array_agg(sc.catalog_id order by sc.sort_order)
                       from wholesale_v2.v2_storefront_catalogs sc where sc.storefront_id = s.id),
                    '{}'::uuid[]),
           (select count(*)::integer from wholesale_v2.v2__storefront_products(s.id)),
           s.updated_at
      from wholesale_v2.v2_storefronts s
      left join wholesale_v2.v2_wholesaler_brands b on b.id = s.brand_id
     where s.wid = v_wid
     order by s.is_main desc, s.active desc, s.sort_order, s.name;
end;
$function$;

-- wholesale_v2.v2_my_tiers()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_tiers()
 RETURNS TABLE(tier smallint, name_en text, name_ar text, discount_pct numeric, customers bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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
$function$;

-- wholesale_v2.v2_my_variant_costs()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_variant_costs()
 RETURNS TABLE(variant_id uuid, product_id uuid, sku text, cost numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
  select v.id, v.product_id, v.sku, v.cost
    from v2_product_variants v
    join v2_products p on p.id = v.product_id
   where v2_is_owner() or p.wid = v2_my_wid();
$function$;

-- wholesale_v2.v2_my_wid()   rights: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_my_wid()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$ select wid from v2_user_profiles where id = auth.uid(); $function$;

-- wholesale_v2.v2_name_words(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_name_words(p_name text)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_stop text[]; v_out text[];
begin
  select string_to_array(coalesce(text_value,''), ',') into v_stop
    from wholesale_v2.v2_ranking_config where key = 'similar_stop_words';
  v_stop := coalesce(v_stop, '{}');

  select array_agg(distinct w) into v_out
    from unnest(string_to_array(wholesale_v2.v2_search_normalise(coalesce(p_name,'')), ' ')) as w
   -- length > 1 is not a tuning knob, it is the difference between a catalogue
   -- and keyboard mash. See the header.
   where length(w) > 1 and not (w = any(v_stop));

  return coalesce(v_out, '{}');
end;
$function$;

-- wholesale_v2.v2_normalise_attribute(text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_normalise_attribute(p_kind text, p_raw text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_key text; v_canon text;
begin
  v_key := wholesale_v2.v2_search_normalise(coalesce(p_raw, ''));
  if v_key = '' then return null; end if;

  select a.canonical into v_canon
    from wholesale_v2.v2_attribute_aliases a
   where a.kind = p_kind and a.alias_key = v_key;

  -- No entry means NO ANSWER. Not the raw value, not a guess. A facet that
  -- silently contains every typo is a facet nobody can filter by.
  return v_canon;
end;
$function$;

-- wholesale_v2.v2_normalise_channel(text,text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_normalise_channel(p_kind text, p_value text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v text;
begin
  v := btrim(coalesce(p_value, ''));
  if v = '' then return null; end if;

  if p_kind = 'email' then
    v := lower(v);
    -- Must look like an address. A string without '@' and a dot after it is a
    -- typo or a placeholder, and turning it into a join key would merge every
    -- person who shares the typo.
    if v !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      return null;
    end if;
    return v;
  end if;

  if p_kind = 'phone' then
    v := regexp_replace(v, '[^0-9]', '', 'g');
    if v = '' then return null; end if;

    -- International prefix typed as 00.
    if left(v, 2) = '00' then v := substr(v, 3); end if;

    if left(v, 3) = '961' then
      -- Already Lebanese international. Leave it.
      null;
    elsif left(v, 1) = '0' then
      -- Unambiguously local: 03 456 789 -> 961 3 456 789
      v := '961' || regexp_replace(v, '^0+', '');
    elsif length(v) <= 8 then
      -- Short enough that it cannot be a foreign number in this market.
      v := '961' || v;
    else
      -- Already international and NOT Lebanese. Left exactly as typed.
      -- Re-interpreting this is how a US number and a Lebanese number become
      -- the same person.
      null;
    end if;

    -- Below this length it is not a phone number, it is a fragment, and a
    -- fragment shared by many records is a merge waiting to happen.
    if length(v) < 7 then return null; end if;
    return v;
  end if;

  return null;
end;
$function$;

-- wholesale_v2.v2_offer_for_product(uuid,date)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_offer_for_product(p_product_id uuid, p_on date DEFAULT ((now() AT TIME ZONE 'Asia/Beirut'::text))::date)
 RETURNS TABLE(pct numeric, combine boolean, catalog_id uuid, catalog_name text, ends_on date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select coalesce(cp.offer_pct, c.offer_pct) as pct,
         c.offer_combine, c.id, c.name, c.ends_on
    from wholesale_v2.v2_catalog_products cp
    join wholesale_v2.v2_catalogs c on c.id = cp.catalog_id
   where cp.product_id = p_product_id
     and c.kind = 'offer'
     and c.active
     and (c.starts_on is null or c.starts_on <= p_on)
     and (c.ends_on   is null or c.ends_on   >= p_on)
     and coalesce(cp.offer_pct, c.offer_pct) > 0
   order by coalesce(cp.offer_pct, c.offer_pct) desc, c.offer_combine desc,
            c.ends_on asc nulls last, c.id
   limit 1
$function$;

-- wholesale_v2.v2_offers_for(uuid[],uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_offers_for(p_product_ids uuid[], p_account_id uuid DEFAULT NULL::uuid, p_token text DEFAULT NULL::text)
 RETURNS TABLE(product_id uuid, pct numeric, combine boolean, catalog_name text, ends_on date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text;
begin
  if p_product_ids is null or array_length(p_product_ids, 1) is null then
    return;
  end if;
  if p_account_id is not null then
    select a.wid into v_wid from wholesale_v2.v2_portal_accounts a
     where a.id = p_account_id and a.role in ('buyer','sales') and a.active;
  end if;
  if v_wid is null and p_token is not null then
    select r.wid into v_wid
      from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) r
     where r.status = 'ok';
  end if;
  if v_wid is null then
    v_wid := wholesale_v2.v2_my_wid();
  end if;
  if v_wid is null then
    return;
  end if;
  return query
  select p.id, o.pct, o.combine, o.catalog_name, o.ends_on
    from wholesale_v2.v2_products p
    cross join lateral wholesale_v2.v2_offer_for_product(p.id) o
   where p.id = any(p_product_ids)
     and p.wid = v_wid;
end;
$function$;

-- wholesale_v2.v2_open_my_desk()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_open_my_desk()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); lk wholesale_v2.v2_desk_links; c text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  lk := wholesale_v2._desk_link(w);
  if lk.wid is null then raise exception 'no_desk'; end if;
  if not exists (select 1 from desk.users where id = lk.desk_user and disabled_at is null) then raise exception 'desk_login_off'; end if;
  if (select count(*) from v2_account_handoffs where wid = w and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too_many';
  end if;
  c := encode(gen_random_bytes(24), 'hex');
  insert into v2_account_handoffs (code, direction, wid, desk_user, expires_at)
  values (c, 'to_desk', w, lk.desk_user, now() + interval '2 minutes');
  return jsonb_build_object('ok', true, 'url', 'https://hadis-desk.oggi-teamz.workers.dev/client#handoff=' || c);
end $function$;

-- wholesale_v2.v2_order_by_token(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_order_by_token(p_token text)
 RETURNS TABLE(status text, order_id uuid, order_status text, buyer_label text, subtotal numeric, currency text, buyer_order_note text, created_at timestamp with time zone, wholesaler_name text, items jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_ord   wholesale_v2.v2_orders%rowtype;
  v_wname text;
  v_curr  text;
begin
  select * into v_ord
    from wholesale_v2.v2_orders o
   where o.order_token = p_token;

  if v_ord.id is null then
    return query select 'not_found'::text, null::uuid, null::text, null::text,
                        null::numeric, null::text, null::text, null::timestamptz,
                        null::text, null::jsonb;
    return;
  end if;

  select w.name, coalesce(w.currency, '$')
    into v_wname, v_curr
    from wholesale_v2.v2_wholesalers w
   where w.wid = v_ord.wid;

  return query
  select
    'ok'::text,
    v_ord.id,
    v_ord.status,
    v_ord.buyer_label,
    v_ord.subtotal,
    v_curr,
    v_ord.notes,
    v_ord.created_at,
    v_wname,
    coalesce(
      (
        select jsonb_agg(
                 jsonb_build_object(
                   'qty',         i.qty,
                   'unitPrice',   i.unit_price,
                   'lineTotal',   i.line_total,
                   'sku',         pv.sku,
                   'productName', coalesce(p.name, 'Product'),
                   'color',       pv.extra_attrs->>'color',
                   'colorHex',    pv.extra_attrs->>'colorHex',
                   'size',        pv.extra_attrs->>'size',
                   'imageUrl',    coalesce(pv.image_url, pv.images->>0),
                   'packId',      i.pack_id,
                   'packQty',     i.pack_qty,
                   'buyerNote',   i.buyer_note
                 )
                 order by coalesce(p.name, 'Product'), pv.extra_attrs->>'color', pv.extra_attrs->>'size'
               )
          from wholesale_v2.v2_order_items i
          join wholesale_v2.v2_product_variants pv on pv.id = i.variant_id
          left join wholesale_v2.v2_products p on p.id = pv.product_id
         where i.order_id = v_ord.id
      ),
      '[]'::jsonb
    );
end;
$function$;

-- wholesale_v2.v2_order_sheet(uuid,uuid,uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_order_sheet(p_order_id uuid DEFAULT NULL::uuid, p_account_id uuid DEFAULT NULL::uuid, p_staff_id uuid DEFAULT NULL::uuid, p_token text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare o v2_orders%rowtype; a v2_portal_accounts%rowtype; v_ok boolean := false; v_money boolean := true; w record; c v2_clients%rowtype; v_items jsonb;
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

-- wholesale_v2.v2_orders_buyer_whatsapp()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_orders_buyer_whatsapp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  s     v2_wa_settings;
  c     v2_clients;
  store text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  select * into s from v2_wa_settings where wid = new.wid;
  if not found or not s.buyer_messages then return new; end if;
  if not exists (select 1 from v2_integration_settings
                  where wid = new.wid and integration_type = 'whatsapp' and enabled) then
    return new;
  end if;
  if new.client_id is null then return new; end if;
  select * into c from v2_clients where id = new.client_id;
  if not found or length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) < 7 then
    insert into v2_integration_events (wid, integration_type, event_type, direction, status, detail)
      values (new.wid, 'whatsapp', 'buyer_order_status', 'outbound', 'skipped', 'this customer has no phone number saved');
    return new;
  end if;
  select name into store from v2_wholesalers where wid = new.wid;
  perform v2_dispatch_integration_event(new.wid, 'whatsapp', 'buyer_order_status', jsonb_build_object(
    'order_id',      new.id,
    'ref',           upper(left(new.id::text, 8)),
    -- Chat 7's "Change this order" cancels the old order with this note: the buyer
    -- changed it themselves, so they are told "changed", never "cancelled".
    'status',        case when new.status = 'cancelled'
                           and coalesce(new.fulfil_note, '') like '%Changed by the buyer on%'
                           and coalesce(old.fulfil_note, '') not like '%Changed by the buyer on%'
                          then 'changed' else new.status end,
    'to',            c.phone,
    'lang',          case when lower(coalesce(c.language, '')) = 'en' then 'en' else 'ar' end,
    'store',         coalesce(store, ''),
    'token',         new.order_token,
    'template',      coalesce(s.order_template, ''),
    'template_lang', coalesce(s.order_template_lang, 'ar')
  ));
  return new;
exception when others then
  -- An order is never refused because a WhatsApp message could not be queued.
  return new;
end $function$;

-- wholesale_v2.v2_orders_integration_trigger()   rights: {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_orders_integration_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_payload jsonb;
begin
  v_payload := jsonb_build_object(
    'order_id', new.id, 'status', new.status, 'buyer_label', new.buyer_label,
    'subtotal', new.subtotal, 'created_at', new.created_at
  );

  if tg_op = 'INSERT' then
    perform v2_dispatch_integration_event(new.wid, 'zapier', 'order_created', v_payload);
    perform v2_dispatch_integration_event(new.wid, 'whatsapp', 'order_created', v_payload);
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'confirmed' then
      perform v2_dispatch_integration_event(new.wid, 'quickbooks', 'invoice_sync', v_payload);
      perform v2_dispatch_integration_event(new.wid, 'xero', 'invoice_sync', v_payload);
    elsif new.status = 'shipped' then
      perform v2_dispatch_integration_event(new.wid, 'zapier', 'order_shipped', v_payload);
      perform v2_dispatch_integration_event(new.wid, 'whatsapp', 'order_shipped', v_payload);
    end if;
  end if;

  return new;
end;
$function$;

-- wholesale_v2.v2_overdue_access_requests()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_overdue_access_requests()
 RETURNS TABLE(request_id uuid, wid text, wholesaler_name text, buyer_name text, requested_at timestamp with time zone, sla_hours integer, hours_waiting integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select r.id, r.wid,
         coalesce(nullif(btrim(w.name),''), w.brand, r.wid),
         r.buyer_name,
         r.created_at,
         w.access_sla_hours,
         greatest(0, floor(extract(epoch from (now() - r.created_at)) / 3600)::integer)
    from wholesale_v2.v2_signup_requests r
    join wholesale_v2.v2_wholesalers w on w.wid = r.wid
   where wholesale_v2.v2_is_owner()
     and r.status = 'pending'
     and now() > r.created_at + make_interval(hours => w.access_sla_hours)
   order by r.created_at;
$function$;

-- wholesale_v2.v2_override_actor_can_act(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_override_actor_can_act(p_account_id uuid, p_wid text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select coalesce(
    p_wid is not null
    and (
      coalesce(wholesale_v2.v2_is_owner(), false)
      or coalesce(wholesale_v2.v2_my_wid() = p_wid, false)
      or exists (
        select 1 from wholesale_v2.v2_portal_accounts a
        where a.id = p_account_id and a.role = 'sales' and a.active and a.wid = p_wid
      )
    ),
  false);
$function$;

-- wholesale_v2.v2_owner_billing_list()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_owner_billing_list()
 RETURNS TABLE(wid text, brand text, paid_until date, subscription_status text, price_amount numeric, price_currency text, billing_period text, cancelled_at timestamp with time zone, cancel_reason text, is_paid_up boolean, days_remaining integer, status_label text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  perform wholesale_v2.v2_require_owner();
  return query
    select b.wid, b.brand, b.paid_until, b.subscription_status,
           b.price_amount, b.price_currency, b.billing_period,
           b.cancelled_at, b.cancel_reason,
           b.is_paid_up, b.days_remaining, b.status_label
    from wholesale_v2.v2_wholesaler_billing b
    order by b.brand;
end;
$function$;

-- wholesale_v2.v2_owner_client_list(text,timestamp with time zone,timestamp with time zone)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_owner_client_list(p_wid text, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(client_id uuid, shop_name text, phone text, discount_pct numeric, active boolean, created_at timestamp with time zone, order_count bigint, revenue numeric, last_order_at timestamp with time zone, units bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  perform wholesale_v2.v2_require_owner_or_own(p_wid);
  return query
  select c.id, c.shop_name, c.phone, c.discount_pct, c.active, c.created_at,
    count(distinct o.id)::bigint, coalesce(sum(o.subtotal), 0)::numeric,
    max(o.created_at),
    coalesce((select sum(oi.qty) from wholesale_v2.v2_order_items oi
       join wholesale_v2.v2_orders o2 on o2.id = oi.order_id
       where o2.client_id = c.id and o2.status is distinct from 'cancelled'
         and (p_from is null or o2.created_at >= p_from)
         and (p_to is null or o2.created_at < p_to)), 0)::bigint
  from wholesale_v2.v2_clients c
  left join wholesale_v2.v2_orders o on o.client_id = c.id
        and o.status is distinct from 'cancelled'
        and (p_from is null or o.created_at >= p_from)
        and (p_to is null or o.created_at < p_to)
  where c.wid = p_wid
  group by c.id, c.shop_name, c.phone, c.discount_pct, c.active, c.created_at
  order by coalesce(sum(o.subtotal), 0) desc, c.shop_name;
end;
$function$;

-- wholesale_v2.v2_owner_plans_overview()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_owner_plans_overview()
 RETURNS TABLE(wid text, brand text, plan_code text, month_items bigint, month_quoted numeric, all_items bigint, all_quoted numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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
$function$;

-- wholesale_v2.v2_owner_product_series(text,uuid[],timestamp with time zone,timestamp with time zone,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_owner_product_series(p_wid text, p_product_ids uuid[] DEFAULT NULL::uuid[], p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_bucket text DEFAULT 'week'::text)
 RETURNS TABLE(bucket_start timestamp with time zone, product_id uuid, product_name text, units bigint, revenue numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_bucket text;
begin
  perform wholesale_v2.v2_require_owner_or_own(p_wid);
  v_bucket := case lower(coalesce(p_bucket, 'week'))
                when 'hour' then 'hour' when 'day' then 'day'
                when 'week' then 'week' when 'month' then 'month'
                else 'week' end;
  return query
  select date_trunc(v_bucket, o.created_at), pr.id, pr.name,
    sum(oi.qty)::bigint, sum(oi.line_total)::numeric
  from wholesale_v2.v2_order_items oi
  join wholesale_v2.v2_orders o on o.id = oi.order_id
  join wholesale_v2.v2_product_variants v on v.id = oi.variant_id
  join wholesale_v2.v2_products pr on pr.id = v.product_id
  where o.wid = p_wid and o.status is distinct from 'cancelled'
    and (p_from is null or o.created_at >= p_from)
    and (p_to is null or o.created_at < p_to)
    and (p_product_ids is null or pr.id = any(p_product_ids))
  group by 1, pr.id, pr.name
  order by 1, sum(oi.line_total) desc;
end;
$function$;

-- wholesale_v2.v2_owner_sales_series(text,timestamp with time zone,timestamp with time zone,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_owner_sales_series(p_wid text, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_bucket text DEFAULT 'day'::text)
 RETURNS TABLE(bucket_start timestamp with time zone, order_count bigint, revenue numeric, units bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_bucket text; v_from timestamptz; v_to timestamptz;
begin
  perform wholesale_v2.v2_require_owner_or_own(p_wid);
  v_bucket := case lower(coalesce(p_bucket, 'day'))
                when 'hour' then 'hour' when 'day' then 'day'
                when 'week' then 'week' when 'month' then 'month'
                else 'day' end;
  select coalesce(p_from, min(o.created_at)), coalesce(p_to, now())
    into v_from, v_to
  from wholesale_v2.v2_orders o
  where o.wid = p_wid and o.status is distinct from 'cancelled';
  if v_from is null then return; end if;
  return query
  with buckets as (
    select generate_series(date_trunc(v_bucket, v_from),
             date_trunc(v_bucket, v_to), ('1 ' || v_bucket)::interval) as b
  ),
  agg as (
    select date_trunc(v_bucket, o.created_at) as b, count(*)::bigint as n,
           sum(o.subtotal)::numeric as rev, coalesce(sum(oi.q), 0)::bigint as u
    from wholesale_v2.v2_orders o
    left join lateral (select sum(qty) as q from wholesale_v2.v2_order_items
                       where order_id = o.id) oi on true
    where o.wid = p_wid and o.status is distinct from 'cancelled'
      and o.created_at >= v_from
      and o.created_at < v_to + ('1 ' || v_bucket)::interval
    group by 1
  )
  select b.b, coalesce(agg.n, 0)::bigint, coalesce(agg.rev, 0)::numeric,
         coalesce(agg.u, 0)::bigint
  from buckets b left join agg on agg.b = b.b order by b.b;
end;
$function$;

-- wholesale_v2.v2_owner_submit_order(uuid,uuid,jsonb,uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_owner_submit_order(p_client_id uuid, p_location_id uuid, p_lines jsonb, p_catalog_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text)
 RETURNS wholesale_v2.v2_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
declare v_wid text := v2_my_wid(); v_by text;
begin
  if auth.uid() is null or v_wid is null then raise exception 'please sign in again'; end if;
  select p.actor_label into v_by from v2_user_profiles p where p.id = auth.uid();
  return _submit_for_client(v_wid, p_client_id, p_location_id, p_lines, p_catalog_id, p_notes, v_by, null, true, 100);
end $function$;

-- wholesale_v2.v2_owner_top_clients(text,timestamp with time zone,timestamp with time zone,integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_owner_top_clients(p_wid text, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 10)
 RETURNS TABLE(client_id uuid, shop_name text, phone text, order_count bigint, revenue numeric, avg_order numeric, last_order_at timestamp with time zone, pct_of_revenue numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_total numeric;
begin
  perform wholesale_v2.v2_require_owner_or_own(p_wid);
  select coalesce(sum(o.subtotal), 0) into v_total
  from wholesale_v2.v2_orders o
  where o.wid = p_wid and o.status is distinct from 'cancelled'
    and (p_from is null or o.created_at >= p_from)
    and (p_to is null or o.created_at < p_to);
  return query
  select c.id, c.shop_name, c.phone, count(o.id)::bigint,
    coalesce(sum(o.subtotal), 0)::numeric, coalesce(avg(o.subtotal), 0)::numeric,
    max(o.created_at),
    case when v_total = 0 then 0
         else round(coalesce(sum(o.subtotal), 0) / v_total * 100, 1) end
  from wholesale_v2.v2_clients c
  left join wholesale_v2.v2_orders o on o.client_id = c.id
        and o.status is distinct from 'cancelled'
        and (p_from is null or o.created_at >= p_from)
        and (p_to is null or o.created_at < p_to)
  where c.wid = p_wid
  group by c.id, c.shop_name, c.phone
  order by coalesce(sum(o.subtotal), 0) desc, count(o.id) desc
  limit greatest(p_limit, 1);
end;
$function$;

-- wholesale_v2.v2_owner_top_products(text,timestamp with time zone,timestamp with time zone,integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_owner_top_products(p_wid text, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_limit integer DEFAULT 10)
 RETURNS TABLE(product_id uuid, product_name text, units bigint, revenue numeric, order_count bigint, pct_of_revenue numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_total numeric;
begin
  perform wholesale_v2.v2_require_owner_or_own(p_wid);
  select coalesce(sum(o.subtotal), 0) into v_total
  from wholesale_v2.v2_orders o
  where o.wid = p_wid and o.status is distinct from 'cancelled'
    and (p_from is null or o.created_at >= p_from)
    and (p_to is null or o.created_at < p_to);
  return query
  select pr.id, pr.name, sum(oi.qty)::bigint, sum(oi.line_total)::numeric,
    count(distinct o.id)::bigint,
    case when v_total = 0 then 0 else round(sum(oi.line_total) / v_total * 100, 1) end
  from wholesale_v2.v2_order_items oi
  join wholesale_v2.v2_orders o on o.id = oi.order_id
  join wholesale_v2.v2_product_variants v on v.id = oi.variant_id
  join wholesale_v2.v2_products pr on pr.id = v.product_id
  where o.wid = p_wid and o.status is distinct from 'cancelled'
    and (p_from is null or o.created_at >= p_from)
    and (p_to is null or o.created_at < p_to)
  group by pr.id, pr.name
  order by sum(oi.line_total) desc, sum(oi.qty) desc
  limit greatest(p_limit, 1);
end;
$function$;

-- wholesale_v2.v2_owner_wholesaler_summary(text,timestamp with time zone,timestamp with time zone)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_owner_wholesaler_summary(p_wid text, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(orders_count bigint, revenue numeric, avg_order_value numeric, median_order_value numeric, units_sold bigint, cancelled_count bigint, cancellation_rate numeric, clients_total bigint, clients_ordered bigint, clients_never bigint, clients_new bigint, products_total bigint, products_sold bigint, first_order_at timestamp with time zone, last_order_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  perform wholesale_v2.v2_require_owner_or_own(p_wid);
  return query
  with win as (
    select o.* from wholesale_v2.v2_orders o
    where o.wid = p_wid
      and (p_from is null or o.created_at >= p_from)
      and (p_to is null or o.created_at < p_to)
  ),
  live as (select * from win where status is distinct from 'cancelled'),
  items as (
    select oi.qty, oi.line_total from wholesale_v2.v2_order_items oi
    join live l on l.id = oi.order_id
  )
  select
    (select count(*) from live)::bigint,
    coalesce((select sum(subtotal) from live), 0)::numeric,
    coalesce((select avg(subtotal) from live), 0)::numeric,
    coalesce((select percentile_cont(0.5) within group (order by subtotal) from live), 0)::numeric,
    coalesce((select sum(qty) from items), 0)::bigint,
    (select count(*) from win where status = 'cancelled')::bigint,
    case when (select count(*) from win) = 0 then 0
         else round((select count(*) from win where status = 'cancelled')::numeric
                    / (select count(*) from win)::numeric * 100, 1) end,
    (select count(*) from wholesale_v2.v2_clients c where c.wid = p_wid)::bigint,
    (select count(distinct client_id) from live where client_id is not null)::bigint,
    (select count(*) from wholesale_v2.v2_clients c where c.wid = p_wid
       and not exists (select 1 from live l where l.client_id = c.id))::bigint,
    (select count(*) from wholesale_v2.v2_clients c where c.wid = p_wid
       and (p_from is null or c.created_at >= p_from)
       and (p_to is null or c.created_at < p_to))::bigint,
    (select count(*) from wholesale_v2.v2_products p
       where p.wid = p_wid and coalesce(p.archived, false) = false)::bigint,
    (select count(distinct pr.id) from wholesale_v2.v2_order_items oi
       join live l on l.id = oi.order_id
       join wholesale_v2.v2_product_variants v on v.id = oi.variant_id
       join wholesale_v2.v2_products pr on pr.id = v.product_id)::bigint,
    (select min(created_at) from live),
    (select max(created_at) from live);
end;
$function$;

-- wholesale_v2.v2_pending_access_requests()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_pending_access_requests()
 RETURNS TABLE(id uuid, wid text, buyer_name text, location text, volume text, sells text, status text, created_at timestamp with time zone, attempt integer, phone text, prior_count integer, prior_id uuid, prior_reason_code text, prior_reason_text text, prior_decided_at timestamp with time zone, prior_note text, prior_by text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_owner boolean; v_wid text;
begin
  v_owner := wholesale_v2.v2_is_owner();
  v_wid   := nullif(wholesale_v2.v2_my_wid(), '');
  if not v_owner and v_wid is null then return; end if;

  return query
  select r.id, r.wid, r.buyer_name, r.location, r.volume, r.sells, r.status,
         r.created_at, r.attempt, r.phone,
         (select count(*)::integer from wholesale_v2.v2_signup_requests o
           where o.wid = r.wid and o.id <> r.id
             and case when r.person_id is not null then o.person_id = r.person_id
                      when r.phone_key is not null then o.phone_key = r.phone_key
                      else wholesale_v2.v2_shop_key(o.buyer_name)
                           = wholesale_v2.v2_shop_key(r.buyer_name) end),
         p.id, p.reason_code, p.reason_text, p.decided_at, p.sells, p.reviewed_by
    from wholesale_v2.v2_signup_requests r
    left join wholesale_v2.v2_signup_requests p on p.id = r.supersedes
   where r.status = 'pending'
     and (v_owner or r.wid = v_wid)
   order by r.created_at desc, r.attempt desc;
end $function$;

-- wholesale_v2.v2_person_for_signup(text,text,text,text)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_person_for_signup(p_phone text, p_name text, p_password text, p_wid text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare v_key text := v2_normalise_channel('phone', p_phone); v_person uuid; v_hash text;
begin
  if v_key is not null then
    select ch.person_id into v_person from v2_person_channels ch where ch.kind = 'phone' and ch.normalised = v_key;
  end if;
  if v_person is not null then
    select c.password_hash into v_hash from v2_person_credentials c where c.person_id = v_person;
    if exists (select 1 from v2_person_memberships m where m.person_id = v_person and m.wid = p_wid and m.active)
       or exists (select 1 from v2_signup_requests r where r.person_id = v_person and r.wid = p_wid and r.status = 'pending')
       or (v_hash is not null and v_hash is distinct from crypt(p_password, v_hash))
       or (v_hash is null and exists (select 1 from v2_person_memberships m where m.person_id = v_person and m.active)) then
      v_person := v2_ensure_person(null, p_name, null);
    end if;
  else
    v_person := v2_ensure_person(p_phone, p_name, null);
  end if;
  perform v2_ensure_person_credential(v_person, p_password);
  return v_person;
end $function$;

-- wholesale_v2.v2_photo_decide(bigint,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_photo_decide(p_run bigint, p_act text, p_note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); fid bigint; out jsonb;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if p_act not in ('approve', 'change') then raise exception 'bad_act'; end if;
  fid := wholesale_v2._photo_file(w, p_run);
  if fid is null then raise exception 'not_found'; end if;
  if p_act = 'change' and coalesce(btrim(p_note), '') = '' then raise exception 'say_what_to_change'; end if;
  out := wholesale_v2._photo_act(w, fid, case when p_act = 'approve' then 'approve' else 'changes' end,
                                 case when p_act = 'approve' then '' else p_note end, null, null);
  return jsonb_build_object('ok', true, 'result', out);
end $function$;

-- wholesale_v2.v2_photo_note(bigint,text,text,text,text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_photo_note(p_run bigint, p_kind text, p_text text DEFAULT ''::text, p_b64 text DEFAULT NULL::text, p_mime text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); fid bigint;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if p_kind not in ('changes', 'note') then raise exception 'bad_kind'; end if;
  if p_mime is not null and p_mime !~ '^audio/[a-z0-9.+-]+(;.*)?$' then raise exception 'bad_mime'; end if;
  fid := wholesale_v2._photo_file(w, p_run);
  if fid is null then raise exception 'not_found'; end if;
  if coalesce(btrim(p_text), '') = '' and coalesce(p_b64, '') = '' then raise exception 'empty'; end if;
  return jsonb_build_object('ok', true, 'result',
    wholesale_v2._photo_act(w, fid, p_kind, coalesce(p_text, ''), nullif(p_b64, ''), split_part(coalesce(p_mime, ''), ';', 1)));
end $function$;

-- wholesale_v2.v2_photo_request(jsonb,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_photo_request(p_items jsonb, p_note text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions', 'pg_temp'
AS $function$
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
end $function$;

-- wholesale_v2.v2_photo_thread(bigint)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_photo_thread(p_run bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); fid bigint; root bigint;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  fid := wholesale_v2._photo_file(w, p_run);
  if fid is null then raise exception 'not_found'; end if;
  select coalesce(first_id, id) into root from desk.job_files where id = fid;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', n.id, 'at', n.created_at, 'by', n.by_name, 'side', n.side, 'kind', n.kind, 'text', n.text,
      'voice', n.voice, 'transcript', (select m.transcript from desk.media m where m.id = n.voice),
      'status', n.status, 'version', g.version) order by n.id)
      from desk.file_notes n join desk.job_files g on g.id = n.file_id
     where coalesce(g.first_id, g.id) = root), '[]'::jsonb);
end $function$;

-- wholesale_v2.v2_photo_voice(bigint,bigint)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_photo_voice(p_run bigint, p_media bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'pg_temp'
AS $function$
declare w text := wholesale_v2.v2_my_wid(); fid bigint; m desk.media;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  fid := wholesale_v2._photo_file(w, p_run);
  if fid is null then raise exception 'not_found'; end if;
  select md.* into m from desk.media md
   where md.id = p_media and md.kind = 'voice'
     and exists (select 1 from desk.file_notes n join desk.job_files g on g.id = n.file_id
                  where n.voice = md.id
                    and coalesce(g.first_id, g.id) = (select coalesce(first_id, id) from desk.job_files where id = fid));
  if m.id is null then raise exception 'not_found'; end if;
  return jsonb_build_object('mime', m.mime, 'b64', encode(m.data, 'base64'));
end $function$;

-- wholesale_v2.v2_plans_list()   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_plans_list()
 RETURNS TABLE(code text, name_en text, name_ar text, blurb_en text, blurb_ar text, monthly_price numeric, currency text, unlocks text[], sort_order integer, active boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select p.code, p.name_en, p.name_ar, p.blurb_en, p.blurb_ar, p.monthly_price, p.currency, p.unlocks, p.sort_order, p.active
    from wholesale_v2.v2_plans p
   where p.active or wholesale_v2.v2_is_owner()
   order by p.sort_order, p.code;
$function$;

-- wholesale_v2.v2_popular_now(uuid,text,integer)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_popular_now(p_account_id uuid, p_category_key text DEFAULT NULL::text, p_limit integer DEFAULT 12)
 RETURNS TABLE(product_id uuid, product_name text, wid text, wholesaler_name text, image_url text, price_from numeric, currency text, buyer_count bigint, category_key text, narrowed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_person   uuid;
  v_wids     text[];
  v_clients  uuid[];
  v_min      int;
  v_days     int;
  v_max      int;
  v_narrow   boolean := false;
  v_hits     int := 0;
begin
  -- Same front door as RC-01: a banned or inactive account gets nothing, and
  -- gets it by returning no rows rather than by raising, so a shelf that must
  -- not appear simply does not appear.
  if p_account_id is null or not wholesale_v2.v2_account_can_act(p_account_id) then
    return;
  end if;

  select a.person_id into v_person
    from wholesale_v2.v2_portal_accounts a where a.id = p_account_id;

  -- ACTIVE memberships, recomputed every call. A store revoked an hour ago
  -- must fall out of this immediately, not at the end of a session.
  select array_agg(distinct m.wid), array_agg(distinct m.client_id)
    into v_wids, v_clients
    from wholesale_v2.v2_person_memberships m
   where v_person is not null and m.person_id = v_person and m.active
     and m.client_id is not null;

  -- An account predating the person layer still sees its own store (090).
  if v_wids is null then
    select array[a.wid], array[a.client_id] into v_wids, v_clients
      from wholesale_v2.v2_portal_accounts a
     where a.id = p_account_id and a.client_id is not null;
  end if;

  if v_wids is null then return; end if;
  -- v_clients may legitimately be null for a scope with no client rows; the
  -- exclusions below are written to survive that rather than to assume it.

  select int_value into v_min  from wholesale_v2.v2_ranking_config where key='popular_min_buyers';
  select int_value into v_days from wholesale_v2.v2_ranking_config where key='popular_window_days';
  select int_value into v_max  from wholesale_v2.v2_ranking_config where key='popular_max_rows';
  v_min  := coalesce(v_min, 3);
  v_days := coalesce(v_days, 90);
  v_max  := coalesce(v_max, 12);

  if p_limit is null or p_limit < 1 then p_limit := v_max; end if;
  if p_limit > v_max then p_limit := v_max; end if;

  -- Does the NARROW question have an answer? Asked first and separately,
  -- because the alternative -- one query that quietly widens on empty -- cannot
  -- tell the caller which question it ended up answering, and a rail headed
  -- "Popular in Tops" showing trousers is a small lie told confidently.
  if p_category_key is not null then
    select count(*) into v_hits from (
      select 1
        from wholesale_v2.v2_orders o
        join wholesale_v2.v2_order_items i on i.order_id = o.id
        join wholesale_v2.v2_product_variants v on v.id = i.variant_id
        join wholesale_v2.v2_products p on p.id = v.product_id
        join public.wholesalers w on w.wid = p.wid
       where p.wid = any(v_wids) and o.wid = any(v_wids)
         and p.category_key = p_category_key
         and o.status <> 'cancelled'
         and o.created_at > now() - make_interval(days => v_days)
         and coalesce(p.archived,false) = false and w.active
         -- The probe carries the SAME exclusions as the query it is predicting.
         -- A probe with a looser WHERE clause is not a probe, it is a different
         -- question that happens to run first: it would report narrowed=true on
         -- a category whose only qualifying products are ones the caller
         -- already buys, and the rail would then head itself "Popular in Tops"
         -- over an empty list, or over the widened one.
         and (v_clients is null or not exists (
               select 1 from wholesale_v2.v2_orders mo
               join wholesale_v2.v2_order_items mi on mi.order_id = mo.id
               join wholesale_v2.v2_product_variants mv on mv.id = mi.variant_id
              where mv.product_id = p.id
                and mo.client_id = any(v_clients)
                and mo.status <> 'cancelled'
                and mo.created_at > now() - make_interval(days => v_days)))
       group by p.id
      having count(distinct o.client_id) >= v_min
    ) q;
    v_narrow := v_hits > 0;
  end if;

  return query
  select
    p.id,
    p.name,
    p.wid,
    coalesce(nullif(btrim(w.name), ''), w.brand, p.wid),
    (select coalesce(v2.image_url, v2.images->>0)
       from wholesale_v2.v2_product_variants v2
      where v2.product_id = p.id and coalesce(v2.image_url, v2.images->>0) is not null
      limit 1),
    (select min(v3.price) from wholesale_v2.v2_product_variants v3
      where v3.product_id = p.id and v3.price is not null),
    coalesce(w.currency, '$'),
    count(distinct o.client_id)::bigint,
    p.category_key,
    v_narrow
  from wholesale_v2.v2_orders o
  join wholesale_v2.v2_order_items i on i.order_id = o.id
  join wholesale_v2.v2_product_variants v on v.id = i.variant_id
  join wholesale_v2.v2_products p on p.id = v.product_id
  join public.wholesalers w on w.wid = p.wid
  where p.wid = any(v_wids)
    and o.wid = any(v_wids)
    and (not v_narrow or p.category_key = p_category_key)
    -- A cancelled order is evidence in the other direction.
    and o.status <> 'cancelled'
    and o.created_at > now() - make_interval(days => v_days)
    and coalesce(p.archived, false) = false
    and w.active
    -- NOT WHAT THEY ALREADY BUY. Anything the caller ordered inside the window
    -- is already on the reorder shelf directly above this one, and two shelves
    -- showing the same product is one wasted shelf. It is also what stops this
    -- being a mirror: the caller's own orders can never contribute to a shown
    -- product's buyer count, because a product they ordered is not shown.
    --
    -- THERE WAS A SECOND FILTER HERE and it has been deleted. It excluded the
    -- caller's own ORDER ROWS from the count, alongside this one, and it read
    -- like careful defence in depth. Red proof R5 removed it and produced ZERO
    -- failures -- which under the standing rule proves nothing, so it was worth
    -- asking why. The answer: every row it removed belonged to a product this
    -- filter had already excluded, so it could never fire. A dead filter in a
    -- position that looks like protection is worse than no filter, because the
    -- next reader counts it as one of two guarantees when there is only ever
    -- one. One filter, load-bearing, and a red proof that fails when it goes.
    and (v_clients is null or not exists (
          select 1 from wholesale_v2.v2_orders mo
          join wholesale_v2.v2_order_items mi on mi.order_id = mo.id
          join wholesale_v2.v2_product_variants mv on mv.id = mi.variant_id
         where mv.product_id = p.id
           and mo.client_id = any(v_clients)
           and mo.status <> 'cancelled'
           and mo.created_at > now() - make_interval(days => v_days)))
  group by p.id, p.name, p.wid, w.name, w.brand, w.currency, p.category_key
  -- DISTINCT BUYERS LEADS. Units and recency break ties and never lead: a
  -- large order is one shop's decision however large it is.
  having count(distinct o.client_id) >= v_min
  order by count(distinct o.client_id) desc,
           sum(i.qty) desc,
           max(o.created_at) desc,
           p.name
  limit p_limit;
end;
$function$;

-- wholesale_v2.v2_product_normalise_tg()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_product_normalise_tg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  new.category_key := wholesale_v2.v2_normalise_attribute('category', new.category);
  return new;
end;
$function$;

-- wholesale_v2.v2_product_storefronts(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_product_storefronts(p_product uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, name text, slug text, is_main boolean, active boolean, whole boolean, shown boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  select s.id, s.name, s.slug, s.is_main, s.active, w.whole,
         case when p_product is null then s.is_main or w.whole else w.whole or exists (select 1 from v2_storefront_catalogs sc join v2_catalog_products cp on cp.catalog_id = sc.catalog_id where sc.storefront_id = s.id and cp.product_id = p_product) end
    from v2_storefronts s cross join lateral (select not exists (select 1 from v2_storefront_catalogs sc where sc.storefront_id = s.id) as whole) w
   where s.wid = v2_my_wid() order by s.is_main desc, s.active desc, s.sort_order, s.name;
$function$;

-- wholesale_v2.v2_products_needing_setup(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_products_needing_setup(p_wid text DEFAULT NULL::text)
 RETURNS TABLE(product_id uuid, name text, selling_model text, variant_count integer, pack_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
  select p.id, p.name, p.selling_model,
         (select count(*)::int from wholesale_v2.v2_product_variants v
           where v.product_id = p.id and not v.archived),
         (select count(*)::int from wholesale_v2.v2_pack_definitions d
           where d.product_id = p.id and not d.archived)
    from wholesale_v2.v2_products p
   where p.wid = coalesce(p_wid, wholesale_v2.v2_my_wid())
     and not p.archived
     -- 'series' is deliberately absent: the trigger above guarantees it has a
     -- pack, so listing it would be reporting a problem that cannot exist.
     and p.selling_model in ('ratio', 'prepack')
     and not exists (select 1 from wholesale_v2.v2_pack_definitions d
                      where d.product_id = p.id and not d.archived)
   order by p.name;
$function$;

-- wholesale_v2.v2_public_default_location(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_public_default_location(p_wid text)
 RETURNS TABLE(id uuid, name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select l.id, l.name from wholesale_v2.v2_locations l
  where l.wid = p_wid and l.is_default and not l.archived limit 1;
$function$;

-- wholesale_v2.v2_public_wholesaler(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_public_wholesaler(p_wid text)
 RETURNS TABLE(wid text, brand text, name text, currency text, active boolean, low_moq_threshold integer, trust_message text, return_policy text, payment_terms text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select w.wid, w.brand, w.name, w.currency, w.active,
         w.low_moq_threshold, w.trust_message, w.return_policy, w.payment_terms
  from wholesale_v2.v2_wholesalers w
  where w.wid = p_wid
  limit 1;
$function$;

-- wholesale_v2.v2_ranking_config_as_of(timestamp with time zone)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ranking_config_as_of(p_when timestamp with time zone)
 RETURNS TABLE(key text, int_value integer, text_value text, note text, as_of_event timestamp with time zone, still_true boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select q.h_key, q.h_int, q.h_text, q.h_note, q.h_when,
         not exists (
           select 1 from wholesale_v2.v2_ranking_config_history later
            where later.key = q.h_key and later.changed_at > q.h_when
              and later.id > q.h_id)
    from (
      select distinct on (h.key)
             h.key as h_key, h.id as h_id,
             case when h.op = 'delete' then null else h.new_int  end as h_int,
             case when h.op = 'delete' then null else h.new_text end as h_text,
             case when h.op = 'delete' then null else h.new_note end as h_note,
             h.changed_at as h_when,
             h.op as h_op
        from wholesale_v2.v2_ranking_config_history h
       where h.changed_at <= p_when
       order by h.key, h.changed_at desc, h.id desc
    ) q
   where wholesale_v2.v2_is_owner()
     and q.h_op <> 'delete'
   order by q.h_key;
$function$;

-- wholesale_v2.v2_ranking_config_list()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ranking_config_list()
 RETURNS TABLE(key text, int_value integer, text_value text, note text, updated_at timestamp with time zone, last_reason text, last_actor text, last_source text, change_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select c.key, c.int_value, c.text_value, c.note, c.updated_at,
         last.reason,
         coalesce(last.actor_label, last.actor_role),
         last.actor_source,
         (select count(*)::integer from wholesale_v2.v2_ranking_config_history h2
           where h2.key = c.key and h2.op <> 'baseline')
    from wholesale_v2.v2_ranking_config c
    left join lateral (
      select h.reason, h.actor_label, h.actor_role, h.actor_source
        from wholesale_v2.v2_ranking_config_history h
       where h.key = c.key order by h.id desc limit 1
    ) last on true
   where wholesale_v2.v2_is_owner()
   order by c.key;
$function$;

-- wholesale_v2.v2_ranking_config_record()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ranking_config_record()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_uid    uuid   := wholesale_v2.v2_rch_actor_uid();
  v_label  text;
  v_op     text;
begin
  if tg_op = 'UPDATE'
     and new.int_value is not distinct from old.int_value
     and new.text_value is not distinct from old.text_value
     and new.note is not distinct from old.note then
    return null;
  end if;

  v_op := lower(tg_op);

  if v_uid is not null then
    select p.actor_label into v_label
      from wholesale_v2.v2_user_profiles p where p.id = v_uid;
  end if;

  insert into wholesale_v2.v2_ranking_config_history
    (key, op, old_int, new_int, old_text, new_text, old_note, new_note,
     reason, actor_id, actor_role, actor_label, actor_source)
  values (
    coalesce(new.key, old.key),
    v_op,
    case when tg_op in ('UPDATE','DELETE') then old.int_value  end,
    case when tg_op in ('UPDATE','INSERT') then new.int_value  end,
    case when tg_op in ('UPDATE','DELETE') then old.text_value end,
    case when tg_op in ('UPDATE','INSERT') then new.text_value end,
    case when tg_op in ('UPDATE','DELETE') then old.note       end,
    case when tg_op in ('UPDATE','INSERT') then new.note       end,
    wholesale_v2.v2_rch_reason(),
    v_uid,
    current_user::text,
    v_label,
    case when v_uid is not null then 'app' else 'database' end);

  return null;
end $function$;

-- wholesale_v2.v2_ranking_config_set(text,integer,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ranking_config_set(p_key text, p_int integer, p_text text, p_reason text)
 RETURNS TABLE(ok boolean, message text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_cur wholesale_v2.v2_ranking_config%rowtype;
begin
  if not wholesale_v2.v2_is_owner() then
    return query select false, 'Only the owner can change a ranking number'; return;
  end if;

  if coalesce(length(trim(p_reason)), 0) < 5 then
    return query select false,
      'Say why this is changing — it goes into the permanent record, and an entry with no reason is one nobody can explain later.';
    return;
  end if;

  select * into v_cur from wholesale_v2.v2_ranking_config c where c.key = p_key;
  if not found then
    return query select false, format(
      'There is no ranking setting called "%s". Nothing was changed.', p_key);
    return;
  end if;

  if v_cur.int_value is not null and p_int is null then
    return query select false, format('"%s" is a number and a number is required.', p_key); return;
  end if;
  if v_cur.text_value is not null and coalesce(trim(p_text),'') = '' then
    return query select false, format('"%s" is a list of words and cannot be emptied.', p_key); return;
  end if;
  if v_cur.int_value is not null and p_int < 0 then
    return query select false, 'A ranking number cannot be negative.'; return;
  end if;

  if v_cur.int_value is not distinct from p_int
     and v_cur.text_value is not distinct from coalesce(p_text, v_cur.text_value) then
    return query select true, 'That is already the value — nothing was recorded.'; return;
  end if;

  perform set_config('wholesale_v2.change_reason', trim(p_reason), true);

  update wholesale_v2.v2_ranking_config c
     set int_value  = case when c.int_value  is not null then p_int else c.int_value end,
         text_value = case when c.text_value is not null then coalesce(p_text, c.text_value) else c.text_value end,
         updated_at = now()
   where c.key = p_key;

  return query select true, format('"%s" updated and recorded.', p_key);
end $function$;

-- wholesale_v2.v2_ranking_history_list(text,integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ranking_history_list(p_key text DEFAULT NULL::text, p_limit integer DEFAULT 200)
 RETURNS TABLE(id bigint, key text, op text, old_value text, new_value text, reason text, actor text, actor_source text, changed_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select h.id, h.key, h.op,
         coalesce(h.old_int::text, h.old_text),
         coalesce(h.new_int::text, h.new_text),
         h.reason,
         coalesce(h.actor_label, h.actor_role),
         h.actor_source,
         h.changed_at
    from wholesale_v2.v2_ranking_config_history h
   where wholesale_v2.v2_is_owner()
     and (p_key is null or h.key = p_key)
   order by h.id desc
   limit greatest(1, least(coalesce(p_limit, 200), 1000));
$function$;

-- wholesale_v2.v2_ranking_history_verify()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ranking_history_verify()
 RETURNS TABLE(bad_id bigint, bad_key text, problem text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare r record; v_expected_prev text := wholesale_v2.v2_rch_genesis(); v_hash text;
begin
  for r in
    select * from wholesale_v2.v2_ranking_config_history order by id
  loop
    if r.prev_hash is distinct from v_expected_prev then
      bad_id := r.id; bad_key := r.key;
      problem := format('link broken: this row points at %s but the row before it hashes to %s',
                        left(r.prev_hash,12), left(v_expected_prev,12));
      return next;
    end if;

    v_hash := md5(wholesale_v2.v2_rch_canonical(
        r.id, r.key, r.op, r.old_int, r.new_int, r.old_text, r.new_text,
        r.old_note, r.new_note, r.reason, r.actor_id, r.actor_role,
        r.actor_source, r.changed_at, r.prev_hash));

    if v_hash is distinct from r.row_hash then
      bad_id := r.id; bad_key := r.key;
      problem := format('content altered: the row recomputes to %s but stores %s',
                        left(v_hash,12), left(r.row_hash,12));
      return next;
    end if;

    v_expected_prev := r.row_hash;
  end loop;
end $function$;

-- wholesale_v2.v2_ranking_model_hash(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ranking_model_hash(p_fn text)
 RETURNS TABLE(src_hash text, src_len integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select md5(string_agg(d, chr(31) order by d)), sum(length(d))::integer
    from (select pg_get_functiondef(p.oid) as d
            from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
           where ns.nspname = 'wholesale_v2' and p.proname = p_fn) q;
$function$;

-- wholesale_v2.v2_ranking_model_record(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ranking_model_record(p_reason text DEFAULT NULL::text)
 RETURNS TABLE(fn_name text, action text, src_hash text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare r record; v_hash text; v_len integer; v_last text;
begin
  for r in select m.fn_name as fname from wholesale_v2.v2_ranking_model m order by m.fn_name
  loop
    select h.src_hash, h.src_len into v_hash, v_len
      from wholesale_v2.v2_ranking_model_hash(r.fname) h;

    if v_hash is null then
      fn_name := r.fname; action := 'MISSING — listed in v2_ranking_model but not installed';
      src_hash := null; return next; continue;
    end if;

    select s.src_hash into v_last
      from wholesale_v2.v2_ranking_model_snapshot s
     where s.fn_name = r.fname order by s.id desc limit 1;

    if v_last is not distinct from v_hash then
      fn_name := r.fname; action := 'unchanged'; src_hash := v_hash; return next;
    else
      insert into wholesale_v2.v2_ranking_model_snapshot (fn_name, src_hash, src_len, reason, actor_role)
      values (r.fname, v_hash, v_len, p_reason, current_user::text);
      fn_name := r.fname;
      action := case when v_last is null then 'first snapshot' else 'CHANGED — recorded' end;
      src_hash := v_hash; return next;
    end if;
  end loop;
end $function$;

-- wholesale_v2.v2_ranking_parameters_published()   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ranking_parameters_published()
 RETURNS TABLE(key text, int_value integer, text_value text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select c.key, c.int_value, c.text_value
    from wholesale_v2.v2_ranking_config c
   order by c.key;
$function$;

-- wholesale_v2.v2_rate_limit_check(text,integer,integer)   rights: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_rate_limit_check(p_key text, p_max integer, p_window_seconds integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_hits integer;
begin
  insert into wholesale_v2.v2_rate_limit_hits (key, hits, window_start)
  values (p_key, 1, now())
  on conflict (key) do update
    set hits = case
                 when wholesale_v2.v2_rate_limit_hits.window_start
                        < now() - make_interval(secs => p_window_seconds)
                 then 1
                 else least(wholesale_v2.v2_rate_limit_hits.hits + 1, p_max + 1)
               end,
        window_start = case
                 when wholesale_v2.v2_rate_limit_hits.window_start
                        < now() - make_interval(secs => p_window_seconds)
                 then now()
                 else wholesale_v2.v2_rate_limit_hits.window_start
               end
  returning hits into v_hits;

  -- <= rather than <, because v_hits now INCLUDES this call. The old code
  -- compared the count BEFORE incrementing, so p_max calls were allowed; this
  -- allows p_max calls too. Getting that boundary wrong by one would either
  -- lock people out a call early or let one extra through, and neither would
  -- show up in any test that does not count exactly.
  return v_hits <= p_max;
end;
$function$;

-- wholesale_v2.v2_ratio_usage(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_ratio_usage(p_ratio_id uuid)
 RETURNS TABLE(product_id uuid, product_name text, colors integer, pieces_per_pack integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select p.id, p.name,
         count(distinct d.color)::int,
         coalesce(max(x.total), 0)::int
    from wholesale_v2.v2_pack_definitions d
    join wholesale_v2.v2_products p on p.id = d.product_id
    left join lateral (
      select sum(c.qty_per_pack) as total
        from wholesale_v2.v2_pack_components c where c.pack_id = d.id
    ) x on true
   where d.ratio_id = p_ratio_id and not d.archived
     and (wholesale_v2.v2_is_owner() or p.wid = wholesale_v2.v2_my_wid())
   group by p.id, p.name
   order by p.name;
$function$;

-- wholesale_v2.v2_rch_actor_uid()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_rch_actor_uid()
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v text;
begin
  v := nullif(current_setting('request.jwt.claims', true), '');
  if v is null then return null; end if;
  return (v::jsonb ->> 'sub')::uuid;
exception when others then
  return null;
end $function$;

-- wholesale_v2.v2_rch_canonical(bigint,text,text,integer,integer,text,text,text,text,text,uuid,text,text,timestamp with time zone,text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_rch_canonical(p_id bigint, p_key text, p_op text, p_old_int integer, p_new_int integer, p_old_text text, p_new_text text, p_old_note text, p_new_note text, p_reason text, p_actor_id uuid, p_actor_role text, p_actor_source text, p_changed_at timestamp with time zone, p_prev_hash text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select concat_ws(chr(31),
    p_id::text,
    coalesce(p_key,          chr(30)||'NULL'),
    coalesce(p_op,           chr(30)||'NULL'),
    coalesce(p_old_int::text,chr(30)||'NULL'),
    coalesce(p_new_int::text,chr(30)||'NULL'),
    coalesce(p_old_text,     chr(30)||'NULL'),
    coalesce(p_new_text,     chr(30)||'NULL'),
    coalesce(p_old_note,     chr(30)||'NULL'),
    coalesce(p_new_note,     chr(30)||'NULL'),
    coalesce(p_reason,       chr(30)||'NULL'),
    coalesce(p_actor_id::text, chr(30)||'NULL'),
    coalesce(p_actor_role,   chr(30)||'NULL'),
    coalesce(p_actor_source, chr(30)||'NULL'),
    to_char(p_changed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
    coalesce(p_prev_hash,    chr(30)||'NULL'))
$function$;

-- wholesale_v2.v2_rch_chain()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_rch_chain()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_prev text;
begin
  perform pg_advisory_xact_lock(hashtext('wholesale_v2.v2_ranking_config_history'));

  select h.row_hash into v_prev
    from wholesale_v2.v2_ranking_config_history h
   order by h.id desc limit 1;

  new.prev_hash := coalesce(v_prev, wholesale_v2.v2_rch_genesis());
  new.row_hash  := md5(wholesale_v2.v2_rch_canonical(
      new.id, new.key, new.op, new.old_int, new.new_int,
      new.old_text, new.new_text, new.old_note, new.new_note,
      new.reason, new.actor_id, new.actor_role, new.actor_source,
      new.changed_at, new.prev_hash));
  return new;
end $function$;

-- wholesale_v2.v2_rch_genesis()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_rch_genesis()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$ select md5('wholesale_v2.v2_ranking_config_history/genesis/2026-08-30') $function$;

-- wholesale_v2.v2_rch_no_rewrite()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_rch_no_rewrite()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  raise exception
    'v2_ranking_config_history is append-only: % is not permitted. This table exists to be evidence; a row that can be changed after the fact is not evidence. If a row is wrong, append a correcting row.',
    tg_op;
end $function$;

-- wholesale_v2.v2_rch_reason()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_rch_reason()
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  return nullif(current_setting('wholesale_v2.change_reason', true), '');
exception when others then
  return null;
end $function$;

-- wholesale_v2.v2_receive_product(uuid,jsonb,integer,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_receive_product(p_location_id uuid, p_lines jsonb, p_billed_pieces integer, p_note text DEFAULT NULL::text)
 RETURNS TABLE(variant_id uuid, qty integer, on_hand integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid       text;
  v_total     integer;
  v_lines     integer;
  v_bad       integer;
  v_note      text;
begin
  ------------------------------------------------------------------ the door
  if p_location_id is null then
    raise exception 'receive: no warehouse was named';
  end if;

  select l.wid into v_wid
    from wholesale_v2.v2_locations l
   where l.id = p_location_id and not l.archived;

  if v_wid is null then
    raise exception 'receive: that warehouse does not exist';
  end if;

  -- THE TENANT BOUNDARY. Deliberately the first thing after resolving the
  -- warehouse, and deliberately its own statement rather than folded into a
  -- later join: a boundary hidden inside a where-clause is a boundary someone
  -- optimises away.
  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() is not distinct from v_wid) then
    raise exception 'receive: that warehouse is not yours';
  end if;

  --------------------------------------------------------------- the shape
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'receive: no lines were sent';
  end if;

  -- Column names deliberately NOT variant_id / qty: those are the names of
  -- this function's OUT parameters, and PL/pgSQL resolves a bare identifier to
  -- the variable, not the column. Postgres calls that "column reference is
  -- ambiguous" and it is an error, not a silent wrong answer -- but only
  -- because the shapes happened to clash. Prefixed names remove the question.
  -- Migration 077's lesson, applied here: an "on commit drop" temp table is
  -- still standing on a SECOND call inside one transaction, which is what
  -- makes a function untestable. Created once and emptied thereafter --
  -- `create ... if not exists` would do the same job while printing a NOTICE
  -- on every call after the first, and a function that shouts on the happy
  -- path teaches people to stop reading its output.
  if to_regclass('pg_temp.tmp_receive_lines') is null then
    create temporary table tmp_receive_lines
      (line_variant uuid, line_qty integer) on commit drop;
  else
    delete from tmp_receive_lines;
  end if;

  insert into tmp_receive_lines (line_variant, line_qty)
  select (l->>'variant_id')::uuid, (l->>'qty')::integer
    from jsonb_array_elements(p_lines) l;

  select count(*) into v_lines from tmp_receive_lines;
  if v_lines <> jsonb_array_length(p_lines) then
    raise exception 'receive: a line was malformed';
  end if;

  if exists (select 1 from tmp_receive_lines t where t.line_variant is null or t.line_qty is null or t.line_qty <= 0) then
    raise exception 'receive: every line needs a variant and a whole quantity of 1 or more';
  end if;

  -- One row per variant. Two lines for the same SKU would pass the total check
  -- while meaning something nobody can read back off the grid.
  if exists (select 1 from tmp_receive_lines t group by t.line_variant having count(*) > 1) then
    raise exception 'receive: the same size appears twice';
  end if;

  ------------------------------------------------------- every line is yours
  select count(*) into v_bad
    from tmp_receive_lines t
    left join wholesale_v2.v2_product_variants pv on pv.id = t.line_variant
    left join wholesale_v2.v2_products p on p.id = pv.product_id
   where p.wid is distinct from v_wid;

  if v_bad > 0 then
    raise exception 'receive: % line(s) name a product that is not in this warehouse''s store', v_bad;
  end if;

  ------------------------------------------------------------ THE COUNT CHECK
  -- CNT-03. Blocked, not warned. The message names BOTH numbers and the
  -- difference, because "counts do not match" sends somebody back to a grid of
  -- sixteen boxes with no idea which way to look.
  if p_billed_pieces is null or p_billed_pieces <= 0 then
    raise exception 'receive: say how many pieces the invoice was for';
  end if;

  select coalesce(sum(t.line_qty), 0) into v_total from tmp_receive_lines t;

  if v_total <> p_billed_pieces then
    raise exception 'receive: the breakdown comes to % pieces and the invoice says % — % %',
      v_total, p_billed_pieces,
      abs(v_total - p_billed_pieces),
      case when v_total > p_billed_pieces then 'too many' else 'still to enter' end;
  end if;

  --------------------------------------------------------------- the receipt
  v_note := coalesce(nullif(btrim(p_note), ''),
                     format('Whole-product receipt, %s pieces against an invoice of %s',
                            v_total, p_billed_pieces));

  -- One statement per line, one transaction for all of them. reference_type
  -- names the SCREEN, so the movement ledger can tell a counted delivery from
  -- a one-off correction without guessing from the note.
  -- LATERAL, not `(v2_receive_stock(...)).qty_on_hand` in the select list.
  -- Postgres evaluates a composite-returning call once PER REFERENCED FIELD
  -- when it is written that way, so the day somebody adds a second column to
  -- this result the function would be called twice per line and every delivery
  -- would be received twice. The bug would show up as stock that is exactly
  -- double, days later, with nothing in the ledger looking wrong -- seventeen
  -- movements, seventeen correct notes. A join calls it once, by construction.
  return query
  select t.line_variant, t.line_qty, r.qty_on_hand
    from tmp_receive_lines t
    cross join lateral wholesale_v2.v2_receive_stock(
      t.line_variant, p_location_id, t.line_qty,
      'product_receive', null, null, v_note) r
   order by t.line_variant;
end;
$function$;

-- wholesale_v2.v2_receive_stock(uuid,uuid,integer,text,uuid,uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_receive_stock(p_variant_id uuid, p_location_id uuid, p_qty integer, p_reference_type text DEFAULT 'manual'::text, p_reference_id uuid DEFAULT NULL::uuid, p_actor_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS wholesale_v2.v2_inventory_balances
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_row v2_inventory_balances;
begin
  if p_qty <= 0 then raise exception 'qty must be positive'; end if;
  update v2_products p set catalog_only = false from v2_product_variants v where v.id = p_variant_id and p.id = v.product_id and p.catalog_only;      -- 173: entering stock starts counting it

  insert into v2_inventory_balances (variant_id, location_id, qty_on_hand)
    values (p_variant_id, p_location_id, p_qty)
    on conflict (variant_id, location_id)
    do update set qty_on_hand = v2_inventory_balances.qty_on_hand + excluded.qty_on_hand,
                  updated_at = now()
    returning * into v_row;

  insert into v2_inventory_movements
    (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id, actor_id, note)
    -- 070: fall back to the session's user. Unspoofable, and it makes every
    -- future movement attributable without touching a single call site.
    values (p_variant_id, p_location_id, 'receive', p_qty, p_reference_type, p_reference_id,
            coalesce(p_actor_id, auth.uid()), p_note);

  return v_row;
end; $function$;

-- wholesale_v2.v2_recent_price_batches(text,integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_recent_price_batches(p_wid text DEFAULT NULL::text, p_limit integer DEFAULT 10)
 RETURNS TABLE(batch_id uuid, changed_at timestamp with time zone, pct_delta numeric, reason text, variant_count integer, reverted boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_wid text := coalesce(p_wid, wholesale_v2.v2_my_wid());
begin
  if v_wid is null or not wholesale_v2.v2_can_manage_prices(v_wid) then
    raise exception 'not allowed to read price history for this wholesaler';
  end if;

  return query
  select pc.batch_id,
         max(pc.changed_at)                      as changed_at,
         max(pc.pct_delta)                       as pct_delta,
         max(pc.reason)                          as reason,
         count(*)::int                           as variant_count,
         bool_and(pc.reverted_at is not null)    as reverted
    from wholesale_v2.v2_price_changes pc
   where pc.wid = v_wid
   group by pc.batch_id
   order by max(pc.changed_at) desc
   limit greatest(coalesce(p_limit, 10), 1);
end;
$function$;

-- wholesale_v2.v2_record_money_received(uuid,uuid,numeric,text,date,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_record_money_received(p_staff_id uuid, p_order_id uuid, p_amount numeric, p_method text DEFAULT 'bank'::text, p_received_on date DEFAULT NULL::date, p_reference text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text, receipt_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_order_wid text; v_id uuid; v_cur text;
begin
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, 'finance');
  if v_wid is null then
    return query select false, 'Not authorized', null::uuid; return;
  end if;

  select o.wid into v_order_wid from wholesale_v2.v2_orders o where o.id = p_order_id;
  if v_order_wid is null or v_order_wid <> v_wid then
    return query select false, 'Not authorized', null::uuid; return;
  end if;

  if p_amount is null or p_amount <= 0 then
    return query select false, 'An amount above zero is required', null::uuid; return;
  end if;
  if p_method not in ('cash','bank','cheque','card_offline','other') then
    return query select false, 'Unknown method', null::uuid; return;
  end if;
  if coalesce(p_received_on, current_date) > current_date then
    return query select false, 'That date is in the future', null::uuid; return;
  end if;

  select coalesce(w.currency,'$') into v_cur
    from wholesale_v2.v2_wholesalers w where w.wid = v_wid;

  insert into wholesale_v2.v2_money_received
    (order_id, wid, amount, currency, method, received_on, reference, note, recorded_by_staff)
  values (p_order_id, v_wid, p_amount, coalesce(v_cur,'$'), p_method,
          coalesce(p_received_on, current_date),
          nullif(trim(coalesce(p_reference,'')),''),
          nullif(trim(coalesce(p_note,'')),''),
          p_staff_id)
  returning id into v_id;

  return query select true, 'Recorded', v_id;
end;
$function$;

-- wholesale_v2.v2_redeem_buyer_invite(text,text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_redeem_buyer_invite(p_token text, p_shop_name text, p_username text, p_password text)
 RETURNS TABLE(ok boolean, msg text, wid text, client_id uuid, account_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_inv     wholesale_v2.v2_buyer_invites%rowtype;
  v_client  uuid;
  v_account uuid;
  v_user    text;
  v_shop    text;
  v_person  uuid;
begin
  -- Locked for update: two people opening the same forwarded link at the same
  -- moment must not both get an account. Single-use has to mean single-use
  -- under concurrency, or it is only single-use when nobody is racing.
  select * into v_inv from wholesale_v2.v2_buyer_invites i
   where i.token = p_token for update;

  if v_inv.id is null                then return query select false, 'This invitation link is not valid.', null::text, null::uuid, null::uuid; return; end if;
  if v_inv.revoked_at is not null    then return query select false, 'This invitation was withdrawn.', null::text, null::uuid, null::uuid; return; end if;
  if v_inv.redeemed_at is not null   then return query select false, 'This invitation has already been used.', null::text, null::uuid, null::uuid; return; end if;
  if v_inv.expires_at < now()        then return query select false, 'This invitation has expired. Ask for a new one.', null::text, null::uuid, null::uuid; return; end if;

  v_shop := coalesce(nullif(btrim(p_shop_name), ''), v_inv.shop_name);
  if coalesce(btrim(v_shop), '') = '' then
    return query select false, 'Please give your shop name.', null::text, null::uuid, null::uuid; return;
  end if;

  v_user := lower(btrim(coalesce(p_username, '')));
  if length(v_user) < 3 then
    return query select false, 'Choose a username of at least 3 characters.', null::text, null::uuid, null::uuid; return;
  end if;
  if coalesce(length(p_password), 0) < 6 then
    return query select false, 'Choose a password of at least 6 characters.', null::text, null::uuid, null::uuid; return;
  end if;
  if exists (select 1 from wholesale_v2.v2_portal_accounts a
              where a.wid = v_inv.wid and lower(a.username) = v_user and a.role = 'buyer') then
    return query select false, 'That username is taken for this store. Try another.', null::text, null::uuid, null::uuid; return;
  end if;

  -- ⭐ ADDED BY 126. Before the client and the login, so that if identity
  -- cannot be established the whole redemption rolls back rather than leaving
  -- another orphan account behind.
  v_person := wholesale_v2.v2_person_for_signup(v_inv.phone, v_shop, p_password, v_inv.wid);   -- 186

  -- THE SHOP NAME CLASH, which this function had no answer for.
  -- v2_clients carries unique (wid, shop_name) since 006. There was no
  -- exception handler, so redeeming with a name the wholesaler already has
  -- raised a raw Postgres unique violation and js/views/public-order.js:323
  -- showed the buyer "duplicate key value violates unique constraint". It is a
  -- sentence now, in the same shape as every other refusal here.
  if exists (select 1 from wholesale_v2.v2_clients c
              where c.wid = v_inv.wid and c.shop_name = v_shop) then
    return query select false,
      'That shop name is already on file with this store. Add something to tell them apart, or ask them which name to use.',
      null::text, null::uuid, null::uuid; return;
  end if;

  -- The client and the login, in ONE transaction. A client who cannot sign in
  -- is not a client (060's header, and the 17 Aug SQUARE incident).
  insert into wholesale_v2.v2_clients (wid, shop_name, phone, buyer_kind)
  values (v_inv.wid, v_shop, v_inv.phone, 'trader')
  returning id into v_client;

  insert into wholesale_v2.v2_portal_accounts (wid, client_id, role, username, password_hash, actor_label, active, person_id)
  values (v_inv.wid, v_client, 'buyer', v_user,
          extensions.crypt(p_password, extensions.gen_salt('bf')), v_shop, true, v_person)
  returning id into v_account;

  -- ⭐ ADDED BY 126. The membership is what makes the store appear in their
  -- switcher and the directory read 'member' -- migration 107 exists entirely
  -- because approval used to skip this row and grant nothing.
  --
  -- UPDATE-then-INSERT rather than the `on conflict (person_id, wid, role)`
  -- that 107 uses, and NOT out of preference. This function RETURNS a column
  -- called `wid`, so inside it `wid` is a PL/pgSQL variable, and an ON CONFLICT
  -- inference clause cannot be table-qualified -- Postgres answers "column
  -- reference wid is ambiguous" and refuses. Exactly the trap migration 121 hit
  -- with variant_id, in a different clause. 107's version is fine because its
  -- OUT columns are (ok, msg, username, temp_password, client_id, account_id).
  --
  -- The two statements are atomic here for a reason that is already load-
  -- bearing: the invite row was taken FOR UPDATE at the top of this function,
  -- so two people racing the same link are serialised before they reach this.
  update wholesale_v2.v2_person_memberships m
     set active = true, client_id = v_client, account_id = v_account, revoked_at = null
   where m.person_id = v_person and m.wid = v_inv.wid and m.role = 'buyer';
  if not found then
    insert into wholesale_v2.v2_person_memberships (person_id, wid, client_id, account_id, role, active)
    values (v_person, v_inv.wid, v_client, v_account, 'buyer', true);
  end if;

  -- ⭐ ADDED BY 126. One password, both doors. Never overwrites an existing one.
  perform wholesale_v2.v2_ensure_person_credential(v_person, p_password);

  update wholesale_v2.v2_buyer_invites
     set redeemed_at = now(), redeemed_client_id = v_client, redeemed_account_id = v_account
   where id = v_inv.id;

  return query select true, 'ok'::text, v_inv.wid, v_client, v_account;
end;
$function$;

-- wholesale_v2.v2_redeem_invite(text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_redeem_invite(p_code text, p_actor_label text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text, role text, wid text, wholesaler_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_invite v2_invites%rowtype;
  v_rl_ok boolean;
begin
  if auth.uid() is null then
    return query select false, 'You must be signed in to redeem an invite', null::text, null::text, null::text;
    return;
  end if;

  v_rl_ok := v2_rate_limit_check('redeem_invite|' || auth.uid()::text, 20, 900);
  if not v_rl_ok then
    return query select false, 'Too many attempts -- wait a few minutes and try again', null::text, null::text, null::text;
    return;
  end if;

  if exists (select 1 from v2_user_profiles where id = auth.uid()) then
    return query select false, 'This account already has a role', null::text, null::text, null::text;
    return;
  end if;

  select * into v_invite from v2_invites where code = p_code for update;
  if v_invite.id is null then
    return query select false, 'Invalid invite code', null::text, null::text, null::text;
    return;
  end if;
  if v_invite.used_by is not null then
    return query select false, 'This invite has already been used', null::text, null::text, null::text;
    return;
  end if;
  if v_invite.expires_at < now() then
    return query select false, 'This invite has expired', null::text, null::text, null::text;
    return;
  end if;

  insert into v2_user_profiles (id, role, wid, wholesaler_name, actor_label)
  values (auth.uid(), v_invite.role, v_invite.wid, v_invite.wholesaler_name,
          coalesce(nullif(trim(p_actor_label), ''), v_invite.role));

  update v2_invites set used_by = auth.uid(), used_at = now() where id = v_invite.id;

  return query select true, '', v_invite.role, v_invite.wid, v_invite.wholesaler_name;
end;
$function$;

-- wholesale_v2.v2_redeem_share_link(text,text,text,text,text,text,jsonb)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_redeem_share_link(p_token text, p_phone text, p_name text, p_shop_name text, p_username text, p_password text, p_answers jsonb DEFAULT NULL::jsonb)
 RETURNS TABLE(ok boolean, msg text, outcome text, wid text, wholesaler_name text, client_id uuid, account_id uuid, session_id uuid, session_token text, person_id uuid, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_link    wholesale_v2.v2_share_links%rowtype;
  v_wname   text;
  v_phone   text;   -- normalised key of what the REDEEMER typed
  v_shop    text;
  v_user    text;
  v_person  uuid;
  v_client  uuid;
  v_account uuid;
  v_grant   boolean;
  v_why     text;   -- why access was not granted, in the wholesaler's words
  v_secret  text;
  v_sid     uuid;
  v_exp     timestamptz;
  v_msg     text;
  v_outcome text;
  v_existing uuid;  -- an existing membership for this person and store
  v_sells   text;   -- 142: LINK-10's first two answers
  v_kind    text;
  SESSION_LEN constant interval := interval '30 days';
  -- p_answers was kept in the signature from the start (the lesson of
  -- migration 113: a defaulted argument added LATER makes a second overload).
  -- Since 142 two answers are read: what they sell and trader/customer.
begin
  v_sells := nullif(btrim(coalesce(p_answers ->> 'sells', '')), '');
  v_kind  := lower(btrim(coalesce(p_answers ->> 'buyer_kind', '')));
  if v_kind not in ('trader', 'customer') then v_kind := 'trader'; end if;   -- 186: nobody is asked any more
  ------------------------------------------------------------------ the door
  if not wholesale_v2.v2_rate_limit_check('link|' || coalesce(p_token, ''), 20, 600) then
    return query select false, 'Too many attempts. Try again in a few minutes.',
      null::text, null::text, null::text, null::uuid, null::uuid,
      null::uuid, null::text, null::uuid, null::timestamptz;
    return;
  end if;

  -- FOR UPDATE, and this is the line the cap depends on. Two people finishing
  -- the fifth and sixth sign-ups at the same instant are serialised here or
  -- they both read uses_count = 4 and both get in.
  select * into v_link from wholesale_v2.v2_share_links l
   where l.token = p_token for update;

  -- ONE message for three states. See note (c) in the header.
  if v_link.id is null
     or v_link.revoked_at is not null
     or v_link.expires_at < now() then
    return query select false,
      'This link is no longer active. Ask whoever sent it to you for a new one.',
      null::text, null::text, null::text, null::uuid, null::uuid,
      null::uuid, null::text, null::uuid, null::timestamptz;
    return;
  end if;

  select w.name into v_wname from wholesale_v2.v2_wholesalers w where w.wid = v_link.wid;

  --------------------------------------------------------- everything checked
  -- ...before anything is written. See the header, step 2.
  v_phone := wholesale_v2.v2_normalise_channel('phone', p_phone);
  if v_phone is null then
    return query select false, 'Please give a phone number we can reach you on.',
      null::text, null::text, null::text, null::uuid, null::uuid,
      null::uuid, null::text, null::uuid, null::timestamptz;
    return;
  end if;

  v_shop := nullif(btrim(coalesce(p_shop_name, '')), '');
  if v_shop is null then
    return query select false, 'Please give your shop name.',
      null::text, null::text, null::text, null::uuid, null::uuid,
      null::uuid, null::text, null::uuid, null::timestamptz;
    return;
  end if;

  v_user := lower(btrim(coalesce(p_username, '')));
  if length(v_user) < 3 then
    return query select false, 'Choose a username of at least 3 characters.',
      null::text, null::text, null::text, null::uuid, null::uuid,
      null::uuid, null::text, null::uuid, null::timestamptz;
    return;
  end if;
  if coalesce(length(p_password), 0) < 6 then
    return query select false, 'Choose a password of at least 6 characters.',
      null::text, null::text, null::text, null::uuid, null::uuid,
      null::uuid, null::text, null::uuid, null::timestamptz;
    return;
  end if;

  -- ⭐ 186. ALREADY A CUSTOMER means: this phone, this shop name AND this password. It used to mean the phone alone,
  -- which signed anybody who knew a shop's number into that shop's account.
  select a.id, a.client_id, a.person_id into v_account, v_existing, v_person
    from wholesale_v2.v2_portal_accounts a
    join wholesale_v2.v2_clients c on c.id = a.client_id
    left join wholesale_v2.v2_person_credentials cr on cr.person_id = a.person_id
   where a.wid = v_link.wid and a.role = 'buyer' and a.active
     and wholesale_v2.v2_normalise_channel('phone', c.phone) = v_phone and lower(btrim(c.shop_name)) = lower(v_shop)
     and (a.password_hash = extensions.crypt(p_password, a.password_hash)
          or (cr.password_hash is not null and cr.password_hash = extensions.crypt(p_password, cr.password_hash)))
   limit 1;
  if v_account is not null then
    return query select true, format('You already shop with %s — you are signed in.', coalesce(v_wname, 'this store')),
      'already'::text, v_link.wid, v_wname, v_existing, v_account, null::uuid, null::text, v_person, null::timestamptz;
    return;
  end if;

  -- Note (b): a taken username is a field to correct, so it refuses and they
  -- retry. Checked before any write, so retrying is clean.
  if exists (select 1 from wholesale_v2.v2_portal_accounts a
              where a.wid = v_link.wid and lower(a.username) = v_user and a.role = 'buyer') then
    return query select false, 'That username is taken for this store. Try another.',
      null::text, null::text, null::text, null::uuid, null::uuid,
      null::uuid, null::text, null::uuid, null::timestamptz;
    return;
  end if;

  ------------------------------------------------------------- LINK-03/04/07
  -- THE FOUR KINDS, decided here and nowhere else. Not on the screen: migration
  -- 121's lesson is that a disabled button is a UI state, not a rule.
  v_grant := true;
  v_why   := null;

  if v_link.kind = 'approval' then
    v_grant := false;
    v_why   := case when v_link.is_store_link
                    then 'they check every new shop before letting it in'
                    else 'this link asks the wholesaler to approve each shop' end;

  elsif v_link.kind = 'one_time' then
    if v_link.uses_count >= 1 then
      v_grant := false;
      v_why   := 'this link had already been used';
    elsif v_phone is distinct from v_link.invitee_phone_key then
      -- LINK-04. The wholesaler wrote a number down first; the redeemer must
      -- produce the same one. A mismatch is NOT a refusal -- it might be the
      -- right person on a second SIM, and it might be the wrong person holding
      -- a forwarded link. Both numbers go to the wholesaler, who can tell.
      v_grant := false;
      v_why   := format('this link was sent to %s and they signed up with %s',
                        coalesce(v_link.invitee_phone, '(no number)'), btrim(p_phone));
    end if;

  elsif v_link.kind = 'capped' then
    if v_link.uses_count >= v_link.max_uses then
      v_grant := false;
      v_why   := format('this link was set to let %s shop(s) in automatically and that is used up',
                        v_link.max_uses);
    end if;
  end if;
  -- 'unlimited' falls through with v_grant = true, which is what it means.

  ------------------------------------------------------------------- LINK-00
  -- The person, before anything store-shaped. If identity cannot be
  -- established the whole redemption fails rather than leaving another orphan
  -- account behind -- which is the defect migration 126 exists to close.
  v_person := wholesale_v2.v2_person_for_signup(p_phone, coalesce(nullif(btrim(p_name),''), v_shop), p_password, v_link.wid);   -- 186

  ------------------------------------------------------------ note (a): clash
  -- Only consulted when access would otherwise be granted. A clash pushes to
  -- the request path rather than to a wall.
  if v_grant
     and exists (select 1 from wholesale_v2.v2_clients c
                  where c.wid = v_link.wid and lower(btrim(c.shop_name)) = lower(v_shop)) then
    v_grant := false;
    v_why   := format('a shop called %L is already on their books -- they need to say whether that is you', v_shop);
  end if;

  ----------------------------------------------------------------- the session
  -- Minted for EVERY successful redemption, granted or not. This is the half of
  -- Hadi's sentence that had never been built: "either way, they get access and
  -- they are logged in." The recipe is migration 096's, byte for byte: a 32-byte
  -- secret returned once, only its SHA-256 stored, so a database dump is not a
  -- set of live sessions.
  v_secret := encode(extensions.gen_random_bytes(32), 'hex');
  v_exp    := now() + SESSION_LEN;
  insert into wholesale_v2.v2_buyer_sessions (person_id, token_hash, expires_at)
  values (v_person, encode(extensions.digest(v_secret, 'sha256'), 'hex'), v_exp)
  returning id into v_sid;

  ------------------------------------------------------------------- LINK-08
  if not v_grant then
    -- The overflow lands somewhere real: an access request in the wholesaler's
    -- EXISTING queue, carrying the person (so approval takes the good branch of
    -- v2_approve_signup_request -- the one that writes a membership, which
    -- migration 107 exists to guarantee), the phone they typed, and the link.
    insert into wholesale_v2.v2_signup_requests
      (wid, buyer_name, location, volume, sells, status, phone, person_id, share_link_id, buyer_kind, username)
    values (v_link.wid, v_shop, null, null, v_sells, 'pending', btrim(p_phone), v_person, v_link.id, v_kind, v_user);

    return query select true,
      format('You are signed up to OGGI and signed in. %s has been asked to give you access to their store — %s.',
             coalesce(v_wname, 'The store'), v_why),
      'requested'::text, v_link.wid, v_wname, null::uuid, null::uuid,
      v_sid, v_secret, v_person, v_exp;
    return;
  end if;

  ------------------------------------------------------------------- LINK-06
  -- The client, the login and the membership, in ONE transaction. A client who
  -- cannot sign in is not a client (060's header, and the 17 Aug SQUARE
  -- incident).
  --
  -- discount_pct comes off the link and is written ONCE. After this line the
  -- link's copy is never read for pricing again, which is what keeps migration
  -- 122 true: the door a buyer came through does not decide what they pay,
  -- because after redemption there is one rate on the customer's own record and
  -- every door reads that. Only one_time links may carry a rate at all (D-5,
  -- enforced by v2_share_links_discount_only_on_one_time).
  insert into wholesale_v2.v2_clients (wid, shop_name, phone, owner_name, discount_pct, sells, buyer_kind)
  values (v_link.wid, v_shop, btrim(p_phone), nullif(btrim(p_name), ''),
          coalesce(v_link.discount_pct, 0),
          case when v_sells is not null then array[v_sells] else '{}'::text[] end, v_kind)
  returning id into v_client;

  insert into wholesale_v2.v2_portal_accounts
    (wid, client_id, role, username, password_hash, actor_label, active, person_id)
  values (v_link.wid, v_client, 'buyer', v_user,
          extensions.crypt(p_password, extensions.gen_salt('bf')), v_shop, true, v_person)
  returning id into v_account;

  -- UPDATE-then-INSERT rather than `on conflict (person_id, wid, role)`, for
  -- the reason migration 126 wrote down: this function RETURNS a column called
  -- `wid`, so inside it `wid` is a PL/pgSQL variable and an ON CONFLICT
  -- inference clause -- which cannot be table-qualified -- is ambiguous.
  -- Postgres refuses to create the function at all. Same trap as 121's
  -- variant_id, one clause over. The two statements are atomic here because the
  -- link row was taken FOR UPDATE at the top.
  update wholesale_v2.v2_person_memberships m
     set active = true, client_id = v_client, account_id = v_account, revoked_at = null
   where m.person_id = v_person and m.wid = v_link.wid and m.role = 'buyer';
  if not found then
    insert into wholesale_v2.v2_person_memberships (person_id, wid, client_id, account_id, role, active)
    values (v_person, v_link.wid, v_client, v_account, 'buyer', true);
  end if;

  -- LAST, and only on a grant. Note (d) in the header.
  update wholesale_v2.v2_share_links set uses_count = uses_count + 1 where id = v_link.id;

  return query select true,
    format('You are in. %s is in your stores, and you are signed up to OGGI.',
           coalesce(v_wname, 'The store')),
    'joined'::text, v_link.wid, v_wname, v_client, v_account,
    v_sid, v_secret, v_person, v_exp;
end;
$function$;

-- wholesale_v2.v2_release_expired_holds_for(uuid,uuid)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_release_expired_holds_for(p_variant_id uuid, p_location_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_count integer := 0; v_r record;
begin
  for v_r in
    select id from v2_stock_reservations
     where status = 'active'
       and expires_at < now()
       and variant_id = p_variant_id
       and location_id = p_location_id
     for update skip locked
  loop
    perform v2_release_reservation(v_r.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end; $function$;

-- wholesale_v2.v2_release_expired_reservations()   rights: {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_release_expired_reservations()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_count integer := 0; v_r record;
begin
  for v_r in select id from v2_stock_reservations where status = 'active' and expires_at < now() loop
    perform v2_release_reservation(v_r.id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end; $function$;

-- wholesale_v2.v2_release_reservation(bigint)   rights: {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_release_reservation(p_reservation_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_res v2_stock_reservations;
begin
  select * into v_res from v2_stock_reservations where id = p_reservation_id and status = 'active';
  if v_res is null then return; end if;
  if v_res.untracked then update v2_stock_reservations set status = 'released' where id = p_reservation_id; return; end if;      -- 173

  update v2_inventory_balances
    set qty_reserved = qty_reserved - v_res.qty, updated_at = now()
    where variant_id = v_res.variant_id and location_id = v_res.location_id;

  update v2_stock_reservations set status = 'released' where id = p_reservation_id;

  insert into v2_inventory_movements
    (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id)
    values (v_res.variant_id, v_res.location_id, 'release', v_res.qty, 'cart', v_res.cart_id);
end; $function$;

-- wholesale_v2.v2_remove_client_override(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_remove_client_override(p_account_id uuid, p_id uuid)
 RETURNS TABLE(ok boolean, error text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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

-- wholesale_v2.v2_rename_location(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_rename_location(p_location_id uuid, p_name text)
 RETURNS TABLE(ok boolean, error text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_name text;
begin
  select l.wid into v_wid from wholesale_v2.v2_locations l where l.id = p_location_id;
  if v_wid is null then return query select false, 'That location does not exist.'; return; end if;
  perform wholesale_v2.v2_require_owner_or_own(v_wid);
  v_name := trim(coalesce(p_name, ''));
  if v_name = '' then return query select false, 'A location needs a name.'; return; end if;
  if exists (select 1 from wholesale_v2.v2_locations l
             where l.wid = v_wid and l.id <> p_location_id and not l.archived
               and lower(l.name) = lower(v_name)) then
    return query select false, format('You already have a location called "%s".', v_name); return;
  end if;
  update wholesale_v2.v2_locations set name = v_name where id = p_location_id;
  return query select true, ''::text;
end; $function$;

-- wholesale_v2.v2_require_owner()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_require_owner()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if not wholesale_v2.v2_is_owner() then
    raise exception 'Only the platform owner can read cross-wholesaler analytics'
      using errcode = '42501';
  end if;
end;
$function$;

-- wholesale_v2.v2_require_owner_or_own(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_require_owner_or_own(p_wid text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if wholesale_v2.v2_is_owner() then
    return;
  end if;
  -- v2_my_wid() reads v2_user_profiles by auth.uid(). Derived from the token,
  -- never from anything the caller sends. The NULL check is NOT redundant:
  -- buyers/sales run as anon with auth.uid() NULL, so v2_my_wid() is NULL,
  -- `NULL = p_wid` is NULL, `not NULL` is NULL, and an IF on NULL takes the
  -- else branch -- which would have let them straight through.
  if wholesale_v2.v2_my_wid() is null or wholesale_v2.v2_my_wid() is distinct from p_wid then
    raise exception 'That belongs to a different wholesaler. You can only see and change your own.'
      using errcode = '42501';
  end if;
end;
$function$;

-- wholesale_v2.v2_reserve_stock(uuid,uuid,integer,uuid,uuid,integer)   rights: {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_reserve_stock(p_variant_id uuid, p_location_id uuid, p_qty integer, p_cart_id uuid, p_buyer_id uuid DEFAULT NULL::uuid, p_ttl_minutes integer DEFAULT 15)
 RETURNS wholesale_v2.v2_stock_reservations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare v_bal v2_inventory_balances; v_res v2_stock_reservations;
begin
  if p_qty <= 0 then raise exception 'qty must be positive'; end if;

  if exists (select 1 from v2_product_variants v join v2_products p on p.id = v.product_id where v.id = p_variant_id and p.catalog_only) then      -- 173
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

  if v_bal is null then
    return null;  -- genuinely not enough available stock
  end if;

  insert into v2_stock_reservations
    (variant_id, location_id, qty, cart_id, buyer_id, expires_at)
    values (p_variant_id, p_location_id, p_qty, p_cart_id, p_buyer_id,
            now() + (p_ttl_minutes || ' minutes')::interval)
    returning * into v_res;

  insert into v2_inventory_movements
    (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id)
    values (p_variant_id, p_location_id, 'reserve', 0, 'cart', p_cart_id);

  return v_res;
end; $function$;

-- wholesale_v2.v2_reset_client_password(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_reset_client_password(p_client_id uuid)
 RETURNS TABLE(ok boolean, msg text, username text, temp_password text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_client wholesale_v2.v2_clients%rowtype; v_acct wholesale_v2.v2_portal_accounts%rowtype; v_pass text;
begin
  select * into v_client from wholesale_v2.v2_clients c where c.id = p_client_id;
  if v_client.id is null then return query select false, 'No such client.', null::text, null::text; return; end if;
  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() = v_client.wid) then
    return query select false, 'Not your client.', null::text, null::text; return; end if;

  select a.* into v_acct from wholesale_v2.v2_portal_accounts a
   where a.client_id = p_client_id and a.wid = v_client.wid and a.role = 'buyer' limit 1;
  if v_acct.id is null then return query select false, 'This client has no login yet.', null::text, null::text; return; end if;

  v_pass := encode(extensions.gen_random_bytes(9), 'base64');
  v_pass := replace(replace(replace(v_pass, '/', '2'), '+', '9'), '=', '');

  update wholesale_v2.v2_portal_accounts a
     set password_hash = extensions.crypt(v_pass, extensions.gen_salt('bf')),
         must_change_password = true, updated_at = now()
   where a.id = v_acct.id;

  delete from wholesale_v2.v2_login_throttle t
   where t.key = 'buyer|' || lower(v_client.wid) || '|' || lower(v_acct.username);

  insert into wholesale_v2.v2_audit_log (actor_label, action, target_type, target_id, details)
  values (coalesce(wholesale_v2.v2_my_wid(),'owner'), 'client_password_reset', 'client', p_client_id::text,
          jsonb_build_object('username', v_acct.username));

  return query select true, 'New password generated.', v_acct.username, v_pass;
end;
$function$;

-- wholesale_v2.v2_resolve_barcode(text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_resolve_barcode(p_wid text, p_code text)
 RETURNS TABLE(tier text, variant_id uuid, product_id uuid, product_name text, sku text, color text, size text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_code text;
begin
  v_code := trim(coalesce(p_code, ''));
  if v_code = '' then return; end if;

  if wholesale_v2.v2_override_actor_can_act(null, p_wid) is not true then
    return;
  end if;

  -- 1. exact variant, by barcode then by SKU
  return query
    select 'variant'::text, v.id, p.id, p.name, v.sku,
           v.extra_attrs->>'color', v.extra_attrs->>'size'
    from wholesale_v2.v2_product_variants v
    join wholesale_v2.v2_products p on p.id = v.product_id
    where p.wid = p_wid and (v.barcode = v_code or v.sku = v_code);
  if found then return; end if;

  -- 2. a colourway
  return query
    select 'colour'::text, v.id, p.id, p.name, v.sku,
           v.extra_attrs->>'color', v.extra_attrs->>'size'
    from wholesale_v2.v2_product_colour_barcodes cb
    join wholesale_v2.v2_products p on p.id = cb.product_id
    join wholesale_v2.v2_product_variants v
      on v.product_id = p.id
     and lower(coalesce(v.extra_attrs->>'color','')) = lower(cb.color)
    where p.wid = p_wid and cb.barcode = v_code;
  if found then return; end if;

  -- 3. a whole product
  return query
    select 'product'::text, v.id, p.id, p.name, v.sku,
           v.extra_attrs->>'color', v.extra_attrs->>'size'
    from wholesale_v2.v2_products p
    join wholesale_v2.v2_product_variants v on v.product_id = p.id
    where p.wid = p_wid and p.barcode = v_code;
end;
$function$;

-- wholesale_v2.v2_revert_price_batch(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_revert_price_batch(p_batch_id uuid)
 RETURNS TABLE(restored integer, skipped integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_wid       text;
  v_restored  int;
  v_total     int;
begin
  select pc.wid into v_wid
    from wholesale_v2.v2_price_changes pc
   where pc.batch_id = p_batch_id
   limit 1;

  if v_wid is null then
    raise exception 'no such price change batch';
  end if;
  if not wholesale_v2.v2_can_manage_prices(v_wid) then
    raise exception 'not allowed to revert price changes for this wholesaler';
  end if;

  select count(*) into v_total
    from wholesale_v2.v2_price_changes
   where batch_id = p_batch_id and reverted_at is null;

  -- The condition that makes this safe: v.price = pc.new_price. A variant
  -- edited by hand since the batch ran no longer matches, so it is left
  -- exactly as the wholesaler last set it.
  with restorable as (
    select pc.id as change_id, pc.variant_id, pc.old_price
      from wholesale_v2.v2_price_changes pc
      join wholesale_v2.v2_product_variants v on v.id = pc.variant_id
     where pc.batch_id = p_batch_id
       and pc.reverted_at is null
       and v.price = pc.new_price
  ), upd as (
    update wholesale_v2.v2_product_variants v
       set price = r.old_price, updated_at = now()
      from restorable r
     where v.id = r.variant_id
    returning v.id
  ), mark as (
    update wholesale_v2.v2_price_changes pc
       set reverted_at = now()
      from restorable r
     where pc.id = r.change_id
    returning pc.id
  )
  select count(*) into v_restored from mark;

  return query select v_restored, (v_total - v_restored);
end;
$function$;

-- wholesale_v2.v2_revoke_buyer_invite(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_revoke_buyer_invite(p_invite_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_owner text;
begin
  select i.wid into v_owner from wholesale_v2.v2_buyer_invites i where i.id = p_invite_id;
  if v_owner is null then raise exception 'invite not found'; end if;
  v_wid := wholesale_v2.v2_my_wid();
  if not (wholesale_v2.v2_is_owner() or v_wid = v_owner) then
    raise exception 'not your invitation';
  end if;
  update wholesale_v2.v2_buyer_invites
     set revoked_at = now(), revoked_by = coalesce(auth.jwt() ->> 'email', 'wholesaler')
   where id = p_invite_id and redeemed_at is null;
  return found;
end;
$function$;

-- wholesale_v2.v2_revoke_share_link(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_revoke_share_link(p_id uuid)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text;
  v_row wholesale_v2.v2_share_links%rowtype;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then
    return query select false, 'Only a wholesaler can withdraw a link.'; return;
  end if;

  select * into v_row from wholesale_v2.v2_share_links l
   where l.id = p_id and l.wid = v_wid for update;

  -- "Not yours" and "does not exist" are one answer. Otherwise a wholesaler
  -- could walk uuids to find out which ones belong to somebody.
  if v_row.id is null then
    return query select false, 'That link is not one of yours.'; return;
  end if;
  if v_row.revoked_at is not null then
    return query select true, 'That link was already withdrawn.'; return;
  end if;

  -- REVOKED, NEVER DELETED. The audit pattern migration 104 established, for
  -- the same reason: a link that was sent and withdrawn is a thing that
  -- happened, and the requests that came through it still point at it.
  update wholesale_v2.v2_share_links
     set revoked_at = now(), revoked_by = auth.uid()
   where id = p_id;

  return query select true, 'Withdrawn. Anyone opening it now is told it is no longer active.';
end;
$function$;

-- wholesale_v2.v2_rms_no_rewrite()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_rms_no_rewrite()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$ begin
  raise exception 'v2_ranking_model_snapshot is append-only: % is not permitted.', tg_op;
end $function$;

-- wholesale_v2.v2_role_links(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_role_links(p_renew text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare v_wid text := v2_my_wid(); o wholesale_v2.v2_access_links; s wholesale_v2.v2_access_links; b wholesale_v2.v2_share_links;
begin
  if v_wid is null then return jsonb_build_object('ok', false, 'error', 'Only the store owner can see these links.'); end if;
  if p_renew is not null and p_renew not in ('owner','sales') then return jsonb_build_object('ok', false, 'error', 'Unknown link.'); end if;
  o := _access_link(v_wid, 'owner', coalesce(p_renew = 'owner', false));
  s := _access_link(v_wid, 'sales', coalesce(p_renew = 'sales', false));
  b := v2_ensure_store_link(v_wid);
  return jsonb_build_object('ok', true,
    'store', (select w.name from v2_wholesalers w where w.wid = v_wid),
    'access_mode', (select w.access_mode from v2_wholesalers w where w.wid = v_wid),
    'owner', jsonb_build_object('token', o.token, 'left', o.max_uses - o.uses, 'expires_at', o.expires_at),
    'sales', jsonb_build_object('token', s.token, 'left', s.max_uses - s.uses, 'expires_at', s.expires_at),
    'buyer', jsonb_build_object('token', b.token));
end $function$;

-- wholesale_v2.v2_rotate_order_token(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_rotate_order_token(p_order_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text;
  v_new text;
begin
  select o.wid into v_wid from wholesale_v2.v2_orders o where o.id = p_order_id;
  if v_wid is null then
    raise exception 'order not found';
  end if;
  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() = v_wid) then
    raise exception 'not your order';
  end if;

  v_new := encode(extensions.gen_random_bytes(12), 'hex');
  update wholesale_v2.v2_orders set order_token = v_new, updated_at = now()
   where id = p_order_id;
  return v_new;
end;
$function$;

-- wholesale_v2.v2_route_order_to_desks()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_route_order_to_desks()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  r record;
  v_when text := case when TG_OP = 'INSERT' then 'on_new' else 'on_confirmed' end;
begin
  begin
    for r in
      select desk from wholesale_v2.v2_order_desk_routing
       where wid = NEW.wid and auto_send_on = v_when
    loop
      insert into wholesale_v2.v2_order_desk_assignments (order_id, wid, desk, auto)
      values (NEW.id, NEW.wid, r.desk, true)
      on conflict (order_id, desk) do nothing;
    end loop;
  exception when others then
    begin
      insert into wholesale_v2.v2_order_routing_failures (order_id, wid, desk, sqlstate, message)
      values (NEW.id, NEW.wid, null, SQLSTATE, SQLERRM);
    exception when others then
      null;
    end;
  end;
  return NEW;
end;
$function$;

-- wholesale_v2.v2_sales_act_as(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_act_as(p_account_id uuid, p_client_id uuid)
 RETURNS TABLE(ok boolean, msg text, account_id uuid, wid text, wholesaler_name text, actor_label text, client_id uuid, shop_name text, discount_pct numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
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
    select true, null::text, a.id, a.wid, w.name, a.actor_label, v_c.id, v_c.shop_name, wholesale_v2.v2_client_customer_pct(v_c.id)
    from v2_portal_accounts a join v2_wholesalers w on w.wid = a.wid
    where a.id = v_acc;
end;
$function$;

-- wholesale_v2.v2_sales_clients(uuid)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_clients(p_account_id uuid)
 RETURNS TABLE(id uuid, wid text, shop_name text, owner_name text, phone text, phone2 text, email text, city text, area text, address text, country text, business_type text, instagram text, photo_url text, note text, discount_pct numeric, access_tier smallint, status text, active boolean, created_at timestamp with time zone, updated_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
declare v_wid text := wholesale_v2.v2_sales_wid(p_account_id);
begin
  if v_wid is null then return; end if;
  return query
  select c.id, c.wid, c.shop_name, c.owner_name, c.phone, c.phone2,
         c.email, c.city, c.area, c.address, c.country,
         c.business_type, c.instagram, c.photo_url, c.note,
         c.discount_pct, c.access_tier, c.status::text, c.active,
         c.created_at, c.updated_at
  from v2_clients c
  where c.wid = v_wid and c.status in ('active', 'banned', 'pending');
end;
$function$;

-- wholesale_v2.v2_sales_create_client(uuid,text,text,text,text[],numeric,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_create_client(p_account_id uuid, p_shop_name text, p_owner_name text, p_phone text, p_sells text[], p_discount_pct numeric DEFAULT 0, p_buyer_kind text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text, client_id uuid, account_id uuid, username text, temp_password text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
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

-- wholesale_v2.v2_sales_discount_refusal(uuid,numeric)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_discount_refusal(p_account_id uuid, p_pct numeric)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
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
$function$;

-- wholesale_v2.v2_sales_log_visit(uuid,uuid,text,text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_log_visit(p_account_id uuid, p_client_id uuid, p_rep_label text, p_note text)
 RETURNS TABLE(ok boolean, msg text, id bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
declare
  v_wid text := wholesale_v2.v2_sales_wid(p_account_id);
  v_id  bigint;
begin
  if v_wid is null then
    return query select false, 'This login is no longer active.'::text, null::bigint; return;
  end if;
  if not exists (select 1 from v2_clients c where c.id = p_client_id and c.wid = v_wid) then
    return query select false, 'That shop is not on your list.'::text, null::bigint; return;
  end if;
  insert into v2_visit_log (wid, client_id, rep_label, note)
  values (v_wid, p_client_id, nullif(trim(coalesce(p_rep_label, '')), ''), nullif(trim(coalesce(p_note, '')), ''))
  returning v2_visit_log.id into v_id;
  return query select true, null::text, v_id;
end;
$function$;

-- wholesale_v2.v2_sales_login(text,text)   rights: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_login(p_user text, p_pass text)
 RETURNS TABLE(ok boolean, account_id uuid, wid text, wholesaler_name text, actor_label text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
declare
  v_key text := 'sales|' || lower(coalesce(p_user,''));
  v_row v2_login_throttle%rowtype;
  v_hit boolean := false;
  MAX_FAILS constant integer := 10;
  WINDOW_LEN constant interval := interval '15 minutes';
  LOCK_LEN constant interval := interval '15 minutes';
begin
  select * into v_row from v2_login_throttle where key = v_key for update;

  if v_row.key is not null and v_row.locked_until is not null and v_row.locked_until > now() then
    return query select false, null::uuid, null::text, null::text, null::text;
    return;
  end if;

  if v_row.key is not null and v_row.window_start < now() - WINDOW_LEN then
    update v2_login_throttle set fails = 0, window_start = now(), locked_until = null where key = v_key;
    v_row.fails := 0;
  end if;

  select true into v_hit
  from v2_portal_accounts a
  join v2_wholesalers w on w.wid = a.wid
  where lower(a.username) = lower(p_user) and a.role = 'sales'
    and a.active = true and w.active = true
    and a.password_hash = crypt(p_pass, a.password_hash)
  limit 1;

  if coalesce(v_hit, false) then
    delete from v2_login_throttle where key = v_key;
    return query
    select true, a.id, a.wid, w.name, a.actor_label
    from v2_portal_accounts a
    join v2_wholesalers w on w.wid = a.wid
    where lower(a.username) = lower(p_user) and a.role = 'sales'
      and a.active = true and w.active = true
      and a.password_hash = crypt(p_pass, a.password_hash);
    return;
  end if;

  insert into v2_login_throttle(key, fails, window_start) values (v_key, 1, now())
  on conflict (key) do update
    set fails = v2_login_throttle.fails + 1,
        locked_until = case when v2_login_throttle.fails + 1 >= MAX_FAILS then now() + LOCK_LEN else null end;

  return query select false, null::uuid, null::text, null::text, null::text;
end;
$function$;

-- wholesale_v2.v2_sales_orders(uuid,integer)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_orders(p_account_id uuid, p_limit integer DEFAULT 400)
 RETURNS TABLE(id uuid, wid text, client_id uuid, buyer_label text, catalog_id uuid, status text, subtotal numeric, notes text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
declare v_wid text := wholesale_v2.v2_sales_wid(p_account_id);
begin
  if v_wid is null then return; end if;
  return query
  select o.id, o.wid, o.client_id, o.buyer_label, o.catalog_id,
         o.status::text, o.subtotal, o.notes, o.created_at
  from v2_orders o where o.wid = v_wid
  order by o.created_at desc
  limit greatest(1, least(coalesce(p_limit, 400), 1000));
end;
$function$;

-- wholesale_v2.v2_sales_price_list(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_price_list(p_account_id uuid, p_client_id uuid)
 RETURNS TABLE(variant_id uuid, product_id uuid, product_name text, sku text, color text, size text, list_price numeric, image_url text, images jsonb, override_id uuid, override_price numeric, override_note text, override_by text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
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
$function$;

-- wholesale_v2.v2_sales_rights(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_rights(p_account_id uuid)
 RETURNS TABLE(ok boolean, wid text, wholesaler_name text, actor_label text, allow_price_changes boolean, max_discount_pct numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
  select true, a.wid, w.name, a.actor_label, a.allow_price_changes, a.max_discount_pct
  from v2_portal_accounts a
  join v2_wholesalers w on w.wid = a.wid
  where a.id = p_account_id
    and a.wid = wholesale_v2.v2_sales_wid(p_account_id);
$function$;

-- wholesale_v2.v2_sales_set_client_discount(uuid,uuid,numeric)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_set_client_discount(p_account_id uuid, p_client_id uuid, p_discount_pct numeric)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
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
$function$;

-- wholesale_v2.v2_sales_submit_order(uuid,uuid,uuid,jsonb,uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_submit_order(p_account_id uuid, p_client_id uuid, p_location_id uuid, p_lines jsonb, p_catalog_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text)
 RETURNS wholesale_v2.v2_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
declare v_rights record;
begin
  select * into v_rights from v2_sales_rights(p_account_id);
  if v_rights.wid is null then raise exception 'your salesperson login is no longer active -- please sign in again'; end if;
  return _submit_for_client(v_rights.wid, p_client_id, p_location_id, p_lines, p_catalog_id, p_notes, v_rights.actor_label, p_account_id,
    v_rights.allow_price_changes, v_rights.max_discount_pct);
end $function$;

-- wholesale_v2.v2_sales_visits(uuid,integer)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_visits(p_account_id uuid, p_limit integer DEFAULT 100)
 RETURNS TABLE(id bigint, wid text, client_id uuid, shop_name text, rep_label text, note text, visited_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
declare v_wid text := wholesale_v2.v2_sales_wid(p_account_id);
begin
  if v_wid is null then return; end if;
  return query
  select v.id, v.wid, v.client_id, c.shop_name, v.rep_label, v.note, v.visited_at
  from v2_visit_log v
  left join v2_clients c on c.id = v.client_id
  where v.wid = v_wid
  order by v.visited_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$function$;

-- wholesale_v2.v2_sales_wid(uuid)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sales_wid(p_account_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions'
AS $function$
  select a.wid from v2_portal_accounts a
  join v2_wholesalers w on w.wid = a.wid
  where a.id = p_account_id and a.role = 'sales'
    and a.active = true and w.active = true;
$function$;

-- wholesale_v2.v2_save_generation_pricing(jsonb)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_save_generation_pricing(p jsonb)
 RETURNS TABLE(ok boolean, error text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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
$function$;

-- wholesale_v2.v2_save_plan(jsonb)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_save_plan(p jsonb)
 RETURNS TABLE(ok boolean, error text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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
$function$;

-- wholesale_v2.v2_save_seat_price(text,numeric)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_save_seat_price(p_code text, p_price numeric)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if not coalesce(wholesale_v2.v2_is_owner(), false) then return query select false, 'Only OGGI sets seat prices.'; return; end if;
  if p_price is null or p_price < 0 or p_price > 10000 then return query select false, 'Enter a price.'; return; end if;
  update wholesale_v2.v2_seat_prices set monthly_price = round(p_price, 2), updated_at = now() where code = p_code;
  if not found then return query select false, 'No such seat.'; return; end if;
  return query select true, 'Saved.';
end;
$function$;

-- wholesale_v2.v2_save_storefront(uuid,text,text,text,uuid,uuid[],boolean,text,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_save_storefront(p_id uuid, p_name text, p_slug text, p_tagline text, p_brand_id uuid, p_catalog_ids uuid[], p_show_before_approval boolean, p_custom_domain text, p_active boolean)
 RETURNS TABLE(ok boolean, msg text, storefront_id uuid, slug text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid    text;
  v_row    wholesale_v2.v2_storefronts%rowtype;
  v_slug   text;
  v_domain text;
  v_name   text := btrim(coalesce(p_name, ''));
  i        integer;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then
    return query select false, 'Only the wholesaler can change storefronts.', null::uuid, null::text; return;
  end if;
  if char_length(v_name) = 0 or char_length(v_name) > 80 then
    return query select false, 'Give the storefront a name (up to 80 letters).', null::uuid, null::text; return;
  end if;

  if p_id is not null then
    select * into v_row from wholesale_v2.v2_storefronts s where s.id = p_id and s.wid = v_wid for update;
    if v_row.id is null then
      return query select false, 'That storefront is not yours.', null::uuid, null::text; return;
    end if;
  end if;

  if p_brand_id is not null and not exists (
       select 1 from wholesale_v2.v2_wholesaler_brands b where b.id = p_brand_id and b.wid = v_wid) then
    return query select false, 'That brand is not one of yours.', null::uuid, null::text; return;
  end if;

  if p_catalog_ids is not null and exists (
       select 1 from unnest(p_catalog_ids) x(cid)
        where not exists (select 1 from wholesale_v2.v2_catalogs c where c.id = x.cid and c.wid = v_wid)) then
    return query select false, 'One of those catalogues is not yours.', null::uuid, null::text; return;
  end if;

  if nullif(btrim(coalesce(p_slug, '')), '') is not null then
    v_slug := wholesale_v2.v2_storefront_slugify(p_slug);
    if v_slug is null or v_slug !~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$' then
      return query select false, 'Use letters, numbers and dashes for the link.', null::uuid, null::text; return;
    end if;
    if exists (select 1 from wholesale_v2.v2_storefronts s where s.slug = v_slug and s.id is distinct from p_id) then
      return query select false, 'That link is taken. Try another one.', null::uuid, null::text; return;
    end if;
  elsif v_row.id is not null then
    v_slug := v_row.slug;
  else
    v_slug := wholesale_v2.v2_storefront_free_slug(v_wid || '-' || v_name);
  end if;

  v_domain := nullif(regexp_replace(lower(btrim(coalesce(p_custom_domain, ''))), '^(https?://)?(www\.)?|/.*$', '', 'g'), '');
  if v_domain is not null then
    if v_domain !~ '^[a-z0-9]([a-z0-9.-]{0,250}[a-z0-9])?\.[a-z]{2,}$' then
      return query select false, 'That does not look like a web address (example: shop.mybrand.com).', null::uuid, null::text; return;
    end if;
    if exists (select 1 from wholesale_v2.v2_storefronts s where s.custom_domain = v_domain and s.id is distinct from p_id) then
      return query select false, 'That web address is already used by another storefront.', null::uuid, null::text; return;
    end if;
  end if;

  -- 174: every storefront can be switched off, the main one too.

  if v_row.id is null then
    insert into wholesale_v2.v2_storefronts
      (wid, slug, name, tagline, brand_id, show_before_approval, custom_domain, active, sort_order)
    values
      (v_wid, v_slug, v_name, nullif(btrim(coalesce(p_tagline, '')), ''), p_brand_id,
       coalesce(p_show_before_approval,
                (select w.show_before_approval from wholesale_v2.v2_wholesalers w where w.wid = v_wid), false),
       v_domain, coalesce(p_active, true),
       (select coalesce(max(s.sort_order), 100) + 10 from wholesale_v2.v2_storefronts s where s.wid = v_wid))
    returning * into v_row;
  else
    update wholesale_v2.v2_storefronts s
       set name = v_name,
           slug = v_slug,
           tagline = case when p_tagline is null then s.tagline else nullif(btrim(p_tagline), '') end,
           brand_id = p_brand_id,
           show_before_approval = coalesce(p_show_before_approval, s.show_before_approval),
           custom_domain = case when p_custom_domain is null then s.custom_domain else v_domain end,
           active = coalesce(p_active, s.active),
           updated_at = now()
     where s.id = v_row.id
    returning * into v_row;
  end if;

  if p_catalog_ids is not null then
    delete from wholesale_v2.v2_storefront_catalogs sc where sc.storefront_id = v_row.id;
    for i in 1 .. coalesce(array_length(p_catalog_ids, 1), 0) loop
      insert into wholesale_v2.v2_storefront_catalogs (storefront_id, catalog_id, sort_order)
      values (v_row.id, p_catalog_ids[i], i)
      on conflict do nothing;
    end loop;
  end if;

  if v_row.is_main then
    update wholesale_v2.v2_wholesalers w
       set show_before_approval = v_row.show_before_approval, updated_at = now()
     where w.wid = v_wid and w.show_before_approval is distinct from v_row.show_before_approval;
  end if;

  return query select true, 'Saved.', v_row.id, v_row.slug;
end;
$function$;

-- wholesale_v2.v2_save_tier(smallint,numeric)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_save_tier(p_tier smallint, p_pct numeric)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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
$function$;

-- wholesale_v2.v2_scan_pick_item(uuid,text)   rights: {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_scan_pick_item(p_order_id uuid, p_code text)
 RETURNS wholesale_v2.v2_order_pick_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_variant_id uuid;
  v_pick v2_order_pick_items;
begin
  select id into v_variant_id from v2_product_variants where barcode = p_code limit 1;
  if v_variant_id is null then
    select id into v_variant_id from v2_product_variants where sku = p_code limit 1;
  end if;

  if v_variant_id is null then
    raise exception 'No SKU or barcode matches "%"', p_code;
  end if;

  select * into v_pick from v2_order_pick_items
    where order_id = p_order_id and variant_id = v_variant_id and picked_qty < expected_qty
    order by updated_at
    limit 1
    for update;

  if v_pick is null then
    if exists (select 1 from v2_order_pick_items where order_id = p_order_id and variant_id = v_variant_id) then
      raise exception 'Already fully picked for this SKU on this order';
    end if;
    raise exception 'This SKU is not part of this order';
  end if;

  update v2_order_pick_items
    set picked_qty = picked_qty + 1, picked_at = now(), updated_at = now()
    where id = v_pick.id
    returning * into v_pick;

  return v_pick;
end;
$function$;

-- wholesale_v2.v2_search_normalise(text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_search_normalise(p_text text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v text;
begin
  v := lower(btrim(coalesce(p_text, '')));
  if v = '' then return ''; end if;

  -- ORDER MATTERS, AND THIS ORDER IS THE FIX FOR A REAL BUG.
  -- Arabic-Indic digits are folded FIRST, before anything is stripped.
  -- The first version of this function stripped diacritics first, using the
  -- range [U+0610-U+0670]. That range SPANS U+0660-U+0669 -- the Arabic-Indic
  -- digits -- so a query of ٣ was deleted entirely before it could ever be
  -- converted to 3. Production's own self-assertion caught it and refused the
  -- migration; the local replay had passed it. Folding the digits first makes
  -- the result correct no matter how the class below is interpreted.
  v := translate(v, '٠١٢٣٤٥٦٧٨٩', '0123456789');

  -- Diacritics (tashkeel), ENUMERATED rather than given as a range. A range
  -- is a compact way to write a set whose membership you have not checked,
  -- and the bug above is exactly what that costs. These are the marks that
  -- actually appear in product names; every one is listed.
  v := regexp_replace(v, '[ًٌٍَُِّْٰٕٓٔ]', '', 'g');
  -- Tatweel, the decorative stretch character. Never semantic.
  v := replace(v, 'ـ', '');
  -- The four alefs are one letter to a person typing quickly.
  v := regexp_replace(v, '[آأإٱ]', 'ا', 'g');
  -- Teh marbuta and heh are interchanged constantly in informal typing.
  v := replace(v, 'ة', 'ه');
  -- Alef maqsura -> yeh, same reason.
  v := replace(v, 'ى', 'ي');

  -- Punctuation and separators become spaces: "t-shirt" must find "t shirt".
  v := regexp_replace(v, '[^[:alnum:]؀-ۿ]+', ' ', 'g');
  v := btrim(regexp_replace(v, '\s+', ' ', 'g'));
  return v;
end;
$function$;

-- wholesale_v2.v2_search_products(uuid,text,integer,integer)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_search_products(p_account_id uuid, p_q text, p_limit integer DEFAULT 30, p_offset integer DEFAULT 0)
 RETURNS TABLE(product_id uuid, product_name text, category text, wid text, wholesaler_name text, image_url text, price_from numeric, currency text, is_promoted boolean, slot text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_person uuid;
  v_wids   text[];
  v_norm   text;
  v_found  int;
  v_event  uuid := gen_random_uuid();
  PROMO_CAP constant int := 3;
  LOG_CAP   constant int := 20;   -- a buyer does not see row 47
begin
  if p_account_id is null or not wholesale_v2.v2_account_can_act(p_account_id) then
    return;
  end if;

  v_norm := wholesale_v2.v2_search_normalise(p_q);
  if length(v_norm) < 2 then
    return;
  end if;

  select a.person_id into v_person
    from wholesale_v2.v2_portal_accounts a where a.id = p_account_id;

  select array_agg(distinct x) into v_wids from (
    select m.wid as x
      from wholesale_v2.v2_person_memberships m
     where v_person is not null and m.person_id = v_person and m.active
    union
    select a.wid from wholesale_v2.v2_portal_accounts a where a.id = p_account_id
  ) s;

  if v_wids is null or array_length(v_wids, 1) is null then
    return;
  end if;

  if p_limit is null or p_limit < 1 then p_limit := 30; end if;
  if p_limit > 100 then p_limit := 100; end if;
  if p_offset is null or p_offset < 0 then p_offset := 0; end if;

  create temporary table if not exists tmp_search_hits (
    product_id uuid, product_name text, category text, wid text,
    wholesaler_name text, image_url text, price_from numeric, currency text,
    rank int
  ) on commit drop;
  -- THE FIX. Was `delete from tmp_search_hits;`, which safeupdate refuses.
  truncate tmp_search_hits;

  insert into tmp_search_hits
  select
    p.id, p.name, p.category, p.wid,
    coalesce(nullif(btrim(w.name), ''), w.brand, p.wid),
    (select coalesce(v.image_url, v.images->>0)
       from wholesale_v2.v2_product_variants v
      where v.product_id = p.id and coalesce(v.image_url, v.images->>0) is not null
      limit 1),
    (select min(v.price) from wholesale_v2.v2_product_variants v
      where v.product_id = p.id and v.price is not null),
    coalesce(w.currency, '$'),
    case
      when wholesale_v2.v2_search_normalise(p.name) like '%' || v_norm || '%' then 0
      when wholesale_v2.v2_search_normalise(coalesce(p.category,'')) like '%' || v_norm || '%' then 1
      else 2
    end
  from wholesale_v2.v2_products p
  join public.wholesalers w on w.wid = p.wid
  where p.wid = any(v_wids)
    and coalesce(p.archived, false) = false
    and w.active
    and (
         wholesale_v2.v2_search_normalise(p.name) like '%' || v_norm || '%'
      or wholesale_v2.v2_search_normalise(coalesce(p.category, '')) like '%' || v_norm || '%'
      or exists (
           select 1 from wholesale_v2.v2_product_variants v
            where v.product_id = p.id
              and wholesale_v2.v2_search_normalise(coalesce(v.sku, '')) like '%' || v_norm || '%'
         )
    );

  select count(*) into v_found from tmp_search_hits;

  if v_found = 0 then
    insert into wholesale_v2.v2_search_misses (person_id, q_raw, q_normalised, wids)
    values (v_person, left(coalesce(p_q, ''), 200), v_norm, v_wids);
    return;
  end if;

  insert into wholesale_v2.v2_search_impressions (event_id, q_normalised, wid, product_id, position, slot)
  select v_event, v_norm, q.wid, q.product_id, q.pos, 'promoted'
    from (select t.wid, t.product_id,
                 row_number() over (order by t.rank, t.product_name) as pos
            from tmp_search_hits t
            join wholesale_v2.v2_oggi_promoted op
              on op.product_id = t.product_id and op.active) q
   where q.pos <= PROMO_CAP;

  insert into wholesale_v2.v2_search_impressions (event_id, q_normalised, wid, product_id, position, slot)
  select v_event, v_norm, q.wid, q.product_id, q.pos, 'organic'
    from (select t.wid, t.product_id,
                 row_number() over (order by t.rank, t.product_name, t.wholesaler_name) as pos
            from tmp_search_hits t) q
   where q.pos <= LOG_CAP;

  return query
  select t.product_id, t.product_name, t.category, t.wid, t.wholesaler_name,
         t.image_url, t.price_from, t.currency,
         true as is_promoted, 'promoted'::text as slot
    from tmp_search_hits t
    join wholesale_v2.v2_oggi_promoted op
      on op.product_id = t.product_id and op.active
   order by t.rank, t.product_name
   limit PROMO_CAP;

  return query
  select t.product_id, t.product_name, t.category, t.wid, t.wholesaler_name,
         t.image_url, t.price_from, t.currency,
         exists (select 1 from wholesale_v2.v2_oggi_promoted op2
                  where op2.product_id = t.product_id and op2.active) as is_promoted,
         'organic'::text as slot
    from tmp_search_hits t
   order by t.rank, t.product_name, t.wholesaler_name
   limit p_limit offset p_offset;
end;
$function$;

-- wholesale_v2.v2_search_visibility_mirror(integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_search_visibility_mirror(p_days integer DEFAULT 30)
 RETURNS TABLE(impressions bigint, searches bigint, avg_position numeric, outranked_by_paid bigint, outranked_pct numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text;
  v_since timestamptz;
begin
  -- Resolved inside, never taken from the caller. A wid argument here would
  -- let one wholesaler read another's visibility, which is the single worst
  -- thing this table could be made to do.
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then return; end if;

  if p_days is null or p_days < 1 then p_days := 30; end if;
  if p_days > 365 then p_days := 365; end if;
  v_since := now() - make_interval(days => p_days);

  return query
  with mine as (
    select i.event_id, i.position
      from wholesale_v2.v2_search_impressions i
     where i.wid = v_wid and i.slot = 'organic' and i.created_at >= v_since
  ),
  beaten as (
    -- An event where a PAID placement belonging to SOMEONE ELSE was shown
    -- alongside one of my products. If the promoted product is mine, I was
    -- not outranked -- I was the one being promoted.
    select distinct m.event_id
      from mine m
      join wholesale_v2.v2_search_impressions p
        on p.event_id = m.event_id and p.slot = 'promoted' and p.wid <> v_wid
  )
  select
    (select count(*) from mine)::bigint,
    (select count(distinct m.event_id) from mine m)::bigint,
    (select round(avg(m.position), 2) from mine m),
    (select count(*) from beaten)::bigint,
    case when (select count(distinct m.event_id) from mine m) = 0 then 0
         else round(100.0 * (select count(*) from beaten)
                    / (select count(distinct m.event_id) from mine m), 1)
    end;
end;
$function$;

-- wholesale_v2.v2_search_visibility_queries(integer,integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_search_visibility_queries(p_days integer DEFAULT 30, p_limit integer DEFAULT 20)
 RETURNS TABLE(q_normalised text, impressions bigint, best_position integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_since timestamptz;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then return; end if;
  if p_days is null or p_days < 1 then p_days := 30; end if;
  if p_days > 365 then p_days := 365; end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then p_limit := 20; end if;
  v_since := now() - make_interval(days => p_days);

  return query
  select i.q_normalised, count(*)::bigint, min(i.position)::integer
    from wholesale_v2.v2_search_impressions i
   where i.wid = v_wid and i.slot = 'organic' and i.created_at >= v_since
   group by i.q_normalised
   order by count(*) desc, i.q_normalised
   limit p_limit;
end;
$function$;

-- wholesale_v2.v2_seats(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_seats(p_wid text DEFAULT NULL::text)
 RETURNS TABLE(code text, name_en text, name_ar text, monthly_price numeric, qty integer, line_total numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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
$function$;

-- wholesale_v2.v2_series_pack_trg()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_series_pack_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
begin
  if tg_table_name = 'v2_products' then
    perform wholesale_v2.v2_sync_series_pack(new.id);
  else
    perform wholesale_v2.v2_sync_series_pack(coalesce(new.product_id, old.product_id));
  end if;
  return null;
end;
$function$;

-- wholesale_v2.v2_session_account(uuid,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_session_account(p_session_id uuid, p_token text, p_wid text)
 RETURNS TABLE(ok boolean, account_id uuid, client_id uuid, wholesaler_name text, currency text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare v_person uuid;
begin
  v_person := wholesale_v2.v2_session_person(p_session_id, p_token);
  if v_person is null then
    return query select false, null::uuid, null::uuid, null::text, null::text; return;
  end if;

  -- THE MEMBERSHIP IS RE-CHECKED HERE, not trusted from login. A buyer who was
  -- revoked an hour after signing in cannot keep entering that store for the
  -- remaining 30 days of their session.
  return query
  select true, m.account_id, m.client_id,
         coalesce(nullif(btrim(w.name), ''), w.brand, m.wid),
         coalesce(w.currency, '$')
    from wholesale_v2.v2_person_memberships m
    join public.wholesalers w on w.wid = m.wid
   where m.person_id = v_person and m.wid = p_wid and m.active and w.active
   limit 1;

  if not found then
    return query select false, null::uuid, null::uuid, null::text, null::text;
  end if;
end;
$function$;

-- wholesale_v2.v2_session_logout(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_session_logout(p_session_id uuid, p_token text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare n int;
begin
  -- Revoked, never deleted. Same rule as AC-09 and AC-13: the fact that a
  -- session existed and was ended is worth more than a tidy table.
  update wholesale_v2.v2_buyer_sessions s
     set revoked_at = now()
   where s.id = p_session_id
     and s.revoked_at is null
     and s.token_hash = encode(extensions.digest(coalesce(p_token,''), 'sha256'), 'hex');
  get diagnostics n = row_count;
  return n > 0;
end;
$function$;

-- wholesale_v2.v2_session_person(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_session_person(p_session_id uuid, p_token text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare v_person uuid;
begin
  if p_session_id is null or coalesce(p_token,'') = '' then return null; end if;

  update wholesale_v2.v2_buyer_sessions s
     set last_seen_at = now()
   where s.id = p_session_id
     and s.revoked_at is null
     and s.expires_at > now()
     -- Compared as a hash. The stored value is not the secret, so an attacker
     -- with the table still does not have a usable token.
     and s.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
  returning s.person_id into v_person;

  return v_person;
end;
$function$;

-- wholesale_v2.v2_session_stores(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_session_stores(p_session_id uuid, p_token text)
 RETURNS TABLE(wid text, wholesaler_name text, brand text, logo text, currency text, account_id uuid, client_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare v_person uuid;
begin
  v_person := wholesale_v2.v2_session_person(p_session_id, p_token);
  if v_person is null then return; end if;   -- no session: nothing, never an error

  return query
  select m.wid,
         coalesce(nullif(btrim(w.name), ''), w.brand, m.wid),
         w.brand, w.logo, coalesce(w.currency, '$'),
         m.account_id, m.client_id
    from wholesale_v2.v2_person_memberships m
    join public.wholesalers w on w.wid = m.wid
   where m.person_id = v_person and m.active and w.active
   order by coalesce(nullif(btrim(w.name), ''), w.brand, m.wid);
end;
$function$;

-- wholesale_v2.v2_session_waiting(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_session_waiting(p_session_id uuid, p_token text)
 RETURNS TABLE(wid text, wholesaler_name text, status text, requested_at timestamp with time zone, sla_hours integer, hours_waiting integer, reason_text text, store_token text, show_before_approval boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_person uuid;
begin
  v_person := wholesale_v2.v2_session_person(p_session_id, p_token);
  if v_person is null then return; end if;
  return query
    select distinct on (r.wid)
           r.wid, w.name, r.status, r.created_at, w.access_sla_hours,
           (extract(epoch from now() - r.created_at) / 3600)::integer,
           case when r.status in ('rejected', 'declined') then r.reason_text end,
           (select l.token from wholesale_v2.v2_share_links l
             where l.wid = r.wid and l.is_store_link and l.revoked_at is null),
           w.show_before_approval
      from wholesale_v2.v2_signup_requests r
      join wholesale_v2.v2_wholesalers w on w.wid = r.wid
     where r.person_id = v_person
       and not exists (select 1 from wholesale_v2.v2_person_memberships m
                        where m.person_id = v_person and m.wid = r.wid and m.active)
     order by r.wid, r.created_at desc;
end;
$function$;

-- wholesale_v2.v2_set_best_seller(uuid,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_best_seller(p_product_id uuid, p_on boolean)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text := wholesale_v2.v2_my_wid();
begin
  if v_wid is null or p_product_id is null
     or not exists (select 1 from wholesale_v2.v2_products p where p.id = p_product_id and p.wid = v_wid) then
    return query select false, 'That item is not yours.'; return;
  end if;
  update wholesale_v2.v2_products set best_seller = coalesce(p_on, false), updated_at = now() where id = p_product_id;
  return query select true, case when coalesce(p_on, false) then 'Ticked as a best seller.' else 'No longer a best seller.' end;
end;
$function$;

-- wholesale_v2.v2_set_client_buyer_kind(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_client_buyer_kind(p_client_id uuid, p_buyer_kind text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null and not wholesale_v2.v2_is_owner() then return false; end if;
  if p_buyer_kind is not null and p_buyer_kind not in ('trader', 'customer') then return false; end if;
  update wholesale_v2.v2_clients c set buyer_kind = p_buyer_kind, updated_at = now()
   where c.id = p_client_id and (c.wid = v_wid or wholesale_v2.v2_is_owner());
  return found;
end;
$function$;

-- wholesale_v2.v2_set_client_override(uuid,uuid,uuid,numeric,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_client_override(p_account_id uuid, p_client_id uuid, p_variant_id uuid, p_price numeric, p_note text, p_created_by text)
 RETURNS TABLE(ok boolean, error text, id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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

-- wholesale_v2.v2_set_client_tier(uuid,smallint)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_client_tier(p_client_id uuid, p_tier smallint)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text := wholesale_v2.v2_my_wid();
begin
  if v_wid is null or not exists (select 1 from wholesale_v2.v2_clients c where c.id = p_client_id and c.wid = v_wid) then
    return query select false, 'That customer is not yours.'; return;
  end if;
  if p_tier is not null and p_tier not between 1 and 5 then return query select false, 'Pick a tier.'; return; end if;
  update wholesale_v2.v2_clients set price_tier = p_tier where id = p_client_id;
  return query select true, 'Saved.';
end;
$function$;

-- wholesale_v2.v2_set_default_location(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_default_location(p_location_id uuid)
 RETURNS TABLE(ok boolean, error text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_archived boolean;
begin
  select l.wid, l.archived into v_wid, v_archived
    from wholesale_v2.v2_locations l where l.id = p_location_id;
  if v_wid is null then return query select false, 'That location does not exist.'; return; end if;
  perform wholesale_v2.v2_require_owner_or_own(v_wid);
  if v_archived then
    return query select false, 'That location is archived. Restore it before making it the default.'; return;
  end if;
  update wholesale_v2.v2_locations set is_default = false
    where wid = v_wid and is_default and id <> p_location_id;
  update wholesale_v2.v2_locations set is_default = true where id = p_location_id;
  return query select true, ''::text;
end; $function$;

-- wholesale_v2.v2_set_desk_routing(text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_desk_routing(p_wid text, p_desk text, p_auto_send_on text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() = p_wid) then
    return query select false, 'Not authorized'; return;
  end if;
  if p_desk not in ('warehouse','finance') then
    return query select false, 'A desk is either warehouse or finance'; return;
  end if;
  if p_auto_send_on not in ('never','on_new','on_confirmed') then
    return query select false, 'Send automatically never, on_new or on_confirmed'; return;
  end if;
  insert into wholesale_v2.v2_order_desk_routing (wid, desk, auto_send_on, updated_by)
  values (p_wid, p_desk, p_auto_send_on, auth.uid())
  on conflict (wid, desk) do update
     set auto_send_on = excluded.auto_send_on, updated_at = now(), updated_by = auth.uid();
  return query select true, 'Saved';
end;
$function$;

-- wholesale_v2.v2_set_fulfil_note(uuid,text,bigint)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_fulfil_note(p_order_id uuid, p_note text, p_item_id bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid  text;
  v_ok   boolean;
  v_rows int;
begin
  select o.wid into v_wid from v2_orders o where o.id = p_order_id;
  if v_wid is null then
    raise exception 'that order does not exist';
  end if;

  -- The tenant check, INSIDE the function. This is the Batch S pattern: a
  -- SECURITY DEFINER function runs as its owner, so a grant cannot protect it
  -- and RLS on the table underneath is not consulted. The only thing standing
  -- between a caller and another wholesaler's order is this line.
  v_ok := v2_is_owner() or (v2_my_wid() is not null and v2_my_wid() = v_wid);
  if not v_ok then
    raise exception 'you may only write a fulfilment note on your own orders';
  end if;

  if p_item_id is null then
    update v2_orders
       set fulfil_note = nullif(btrim(p_note), ''), updated_at = now()
     where id = p_order_id;
  else
    -- Scoped by order_id AS WELL AS item id, so an item id belonging to a
    -- different order cannot be written through an order this caller does own.
    update v2_order_items
       set fulfil_note = nullif(btrim(p_note), '')
     where id = p_item_id and order_id = p_order_id;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'that line is not part of that order';
    end if;
  end if;
end;
$function$;

-- wholesale_v2.v2_set_integration_secret(text,text,text,text)   rights: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_integration_secret(p_wid text, p_integration_type text, p_secret_name text, p_secret_value text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'vault'
AS $function$
declare
  v_existing_id uuid;
  v_vault_name text := 'v2_integration/' || p_wid || '/' || p_integration_type || '/' || p_secret_name || '/' || gen_random_uuid()::text;
begin
  insert into v2_integration_settings (wid, integration_type)
    values (p_wid, p_integration_type)
    on conflict (wid, integration_type) do nothing;

  update v2_integration_settings
    set config = config || '{"secret_refs":{}}'::jsonb
    where wid = p_wid and integration_type = p_integration_type and not (config ? 'secret_refs');

  select (config->'secret_refs'->>p_secret_name)::uuid into v_existing_id
    from v2_integration_settings where wid = p_wid and integration_type = p_integration_type;

  if v_existing_id is not null then
    perform vault.update_secret(v_existing_id, p_secret_value);
  else
    v_existing_id := vault.create_secret(p_secret_value, v_vault_name, 'OGGI v2 integration secret');
    update v2_integration_settings
      set config = jsonb_set(config, array['secret_refs', p_secret_name], to_jsonb(v_existing_id::text), true),
          updated_at = now()
      where wid = p_wid and integration_type = p_integration_type;
  end if;
end;
$function$;

-- wholesale_v2.v2_set_login(uuid,text,text,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_login(p_account_id uuid, p_username text DEFAULT NULL::text, p_password text DEFAULT NULL::text, p_make boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare a wholesale_v2.v2_portal_accounts; usr text := nullif(lower(btrim(coalesce(p_username, ''))), ''); pw text := nullif(p_password, '');
begin
  a := _my_account(p_account_id);
  if a.id is null then return jsonb_build_object('ok', false, 'error', 'That account is not in your store.'); end if;
  if usr is not null and usr <> lower(a.username) then
    if length(usr) < 3 or usr ~ '\s' then return jsonb_build_object('ok', false, 'error', 'A username needs at least 3 characters and no spaces.'); end if;
    if exists (select 1 from v2_portal_accounts x where x.id <> a.id and lower(x.username) = usr and x.role = a.role and (a.role = 'sales' or x.wid = a.wid)) then
      return jsonb_build_object('ok', false, 'error', 'That username is taken. Try another.'); end if;
    update v2_portal_accounts set username = usr, updated_at = now() where id = a.id;
    a.username := usr;
  end if;
  if pw is null and p_make then   -- easy to read out loud: no 0/o, 1/l
    select string_agg(substr('abcdefghjkmnpqrstuvwxyz23456789', 1 + get_byte(gen_random_bytes(1), 0) % 31, 1), '') into pw from generate_series(1, 9);
  end if;
  if pw is not null then
    if length(pw) < 6 or octet_length(pw) > 72 then return jsonb_build_object('ok', false, 'error', 'A password needs at least 6 characters.'); end if;
    update v2_portal_accounts set password_hash = crypt(pw, gen_salt('bf')), must_change_password = false, updated_at = now() where id = a.id;
    delete from v2_login_throttle t where t.key in ('sales|' || lower(a.username), 'buyer|' || lower(a.wid) || '|' || lower(a.username), 'door|' || lower(a.username),
      'door|' || coalesce((select v2_normalise_channel('phone', c.phone) from v2_clients c where c.id = a.client_id), '-'));
    insert into v2_audit_log (actor_label, action, target_type, target_id, details)
    values (coalesce(v2_my_wid(), 'owner'), 'login_password_set', 'portal_account', a.id::text, jsonb_build_object('username', a.username));
  end if;
  return jsonb_build_object('ok', true, 'username', a.username, 'password', pw);
end $function$;

-- wholesale_v2.v2_set_main_storefront(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_main_storefront(p_id uuid)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid text;
  v_row wholesale_v2.v2_storefronts%rowtype;
begin
  v_wid := wholesale_v2.v2_my_wid();
  select * into v_row from wholesale_v2.v2_storefronts s where s.id = p_id and s.wid = v_wid;
  if v_wid is null or v_row.id is null then
    return query select false, 'That storefront is not yours.'; return;
  end if;
  if not v_row.active then
    return query select false, 'Show this storefront first, then make it main.'; return;
  end if;
  update wholesale_v2.v2_storefronts s set is_main = false, updated_at = now()
   where s.wid = v_wid and s.is_main and s.id <> p_id;
  update wholesale_v2.v2_storefronts s set is_main = true, updated_at = now() where s.id = p_id;
  update wholesale_v2.v2_wholesalers w
     set show_before_approval = v_row.show_before_approval, updated_at = now()
   where w.wid = v_wid and w.show_before_approval is distinct from v_row.show_before_approval;
  return query select true, 'This is now your main storefront.';
end;
$function$;

-- wholesale_v2.v2_set_marketplace_password(text,text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_marketplace_password(p_wid text, p_username text, p_old_pass text, p_new_pass text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare v_acct wholesale_v2.v2_portal_accounts%rowtype;
begin
  if length(coalesce(p_new_pass,'')) < 8 then
    return query select false, 'Choose a password of at least 8 characters.'; return;
  end if;

  select a.* into v_acct
    from wholesale_v2.v2_portal_accounts a
   where a.wid = p_wid and lower(a.username) = lower(p_username)
     and a.role = 'buyer' and a.active
     and a.password_hash = extensions.crypt(coalesce(p_old_pass,''), a.password_hash)
   limit 1;

  if v_acct.id is null or v_acct.person_id is null then
    return query select false, 'Those sign-in details do not match.'; return;
  end if;

  insert into wholesale_v2.v2_person_credentials (person_id, password_hash, adopted_from)
  values (v_acct.person_id, extensions.crypt(p_new_pass, extensions.gen_salt('bf')), v_acct.id)
  on conflict (person_id) do update
    set password_hash = excluded.password_hash,
        adopted_from  = excluded.adopted_from,
        updated_at    = now();

  return query select true, null::text;
end;
$function$;

-- wholesale_v2.v2_set_product_storefronts(uuid,uuid[])   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_product_storefronts(p_product uuid, p_ids uuid[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := v2_my_wid(); s record; lst uuid; want boolean; whole boolean;
begin
  if w is null or not exists (select 1 from v2_products where id = p_product and wid = w) then return false; end if;
  for s in select id from v2_storefronts where wid = w loop
    want := s.id = any(coalesce(p_ids, '{}'));
    whole := not exists (select 1 from v2_storefront_catalogs where storefront_id = s.id);
    if whole and not want then            -- "everything" minus this one: from now on it is a picked list
      lst := v2__storefront_list(s.id);
      delete from v2_catalog_products where catalog_id = lst;
      insert into v2_catalog_products (catalog_id, product_id, sort_order, highlighted)
      select lst, p.id, row_number() over (order by d.highlighted desc nulls last, d.sort_order nulls last, p.created_at desc), coalesce(d.highlighted, false)
        from v2_products p left join (select cp.* from v2_catalog_products cp join v2_catalogs c on c.id = cp.catalog_id and c.wid = w and c.is_default) d on d.product_id = p.id
       where p.wid = w and not p.archived and p.id <> p_product;
    elsif not whole then
      select catalog_id into lst from v2_storefront_catalogs where storefront_id = s.id order by sort_order limit 1;
      if want then insert into v2_catalog_products (catalog_id, product_id, sort_order) values (lst, p_product, 0) on conflict do nothing;
      else delete from v2_catalog_products where catalog_id = lst and product_id = p_product; end if;
    end if;
  end loop;
  return true;
end $function$;

-- wholesale_v2.v2_set_sales_rights(uuid,boolean,numeric)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_sales_rights(p_account_id uuid, p_allow boolean, p_max_discount_pct numeric)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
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
$function$;

-- wholesale_v2.v2_set_seats(text,text,integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_seats(p_wid text, p_code text, p_qty integer)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if not coalesce(wholesale_v2.v2_is_owner(), false) then return query select false, 'Only OGGI sets seats.'; return; end if;
  if not exists (select 1 from wholesale_v2.v2_wholesalers w where w.wid = p_wid) then return query select false, 'No such store.'; return; end if;
  if not exists (select 1 from wholesale_v2.v2_seat_prices s where s.code = p_code) then return query select false, 'No such seat.'; return; end if;
  if p_qty is null or p_qty < 0 or p_qty > 500 then return query select false, 'Between 0 and 500 seats.'; return; end if;
  insert into wholesale_v2.v2_wholesaler_seats (wid, code, qty, updated_by) values (p_wid, p_code, p_qty, auth.uid())
  on conflict (wid, code) do update set qty = excluded.qty, updated_at = now(), updated_by = auth.uid();
  return query select true, 'Saved.';
end;
$function$;

-- wholesale_v2.v2_set_staff_active(uuid,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_staff_active(p_staff_id uuid, p_active boolean)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text;
begin
  select wid into v_wid from wholesale_v2.v2_staff_accounts where id = p_staff_id;
  if v_wid is null then return query select false, 'No such account'; return; end if;
  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() = v_wid) then
    return query select false, 'Not authorized'; return;
  end if;
  update wholesale_v2.v2_staff_accounts
     set active = p_active, updated_at = now()
   where id = p_staff_id;
  return query select true, case when p_active then 'Reinstated' else 'Suspended' end;
end;
$function$;

-- wholesale_v2.v2_set_store_access(text,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_store_access(p_access_mode text, p_show_before_approval boolean)
 RETURNS TABLE(ok boolean, msg text, access_mode text, show_before_approval boolean, token text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid  text;
  v_link wholesale_v2.v2_share_links%rowtype;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then
    return query select false, 'Only the wholesaler can change who may sign up.', null::text, null::boolean, null::text;
    return;
  end if;
  if p_access_mode is not null and p_access_mode not in ('open', 'closed') then
    return query select false, 'The store is either open or closed.', null::text, null::boolean, null::text;
    return;
  end if;

  update wholesale_v2.v2_wholesalers w
     set access_mode = coalesce(p_access_mode, w.access_mode),
         show_before_approval = coalesce(p_show_before_approval, w.show_before_approval),
         updated_at = now()
   where w.wid = v_wid;

  v_link := wholesale_v2.v2_ensure_store_link(v_wid);

  return query
    select true,
           case when w.access_mode = 'open'
                then 'Open: anyone with your store link can sign up and order straight away.'
                else 'Closed: new shops sign up, then wait until you approve them.' end,
           w.access_mode, w.show_before_approval, v_link.token
      from wholesale_v2.v2_wholesalers w where w.wid = v_wid;
end;
$function$;

-- wholesale_v2.v2_set_storefront_active(uuid,boolean)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_storefront_active(p_id uuid, p_active boolean)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := v2_my_wid(); s v2_storefronts%rowtype;
begin
  select * into s from v2_storefronts where id = p_id and wid = w;
  if w is null or s.id is null then return query select false, 'That storefront is not yours.'; return; end if;
  update v2_storefronts set active = p_active, updated_at = now() where id = p_id;
  return query select true, case when p_active then 'On. Its link works now.' else 'Off. Nobody can open it until you switch it on again.' end;
end $function$;

-- wholesale_v2.v2_set_storefront_button(uuid,text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_storefront_button(p_id uuid, p_text text, p_to text, p_key text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare v_wid text := v2_my_wid(); v_key text := nullif(left(btrim(coalesce(p_key, '')), 80), '');
begin
  if v_wid is null or not exists (select 1 from v2_storefronts s where s.id = p_id and s.wid = v_wid) then
    return query select false, 'That storefront is not yours.'; return;
  end if;
  if coalesce(p_to, '') not in ('collection', 'category', 'product', 'offer', 'signup') then
    return query select false, 'Choose what the button opens.'; return;
  end if;
  if p_to = 'category' and v_key is null then return query select false, 'Choose the category it opens.'; return; end if;
  if p_to = 'product' and not exists (select 1 from v2_products p where p.id::text = v_key and p.wid = v_wid) then
    return query select false, 'Choose the product it opens.'; return;
  end if;
  update v2_storefronts s
     set hero_cta = nullif(left(btrim(coalesce(p_text, '')), 40), ''),
         layout = coalesce(s.layout, '{}'::jsonb) || jsonb_build_object('cta', jsonb_strip_nulls(jsonb_build_object(
                    'to', p_to, 'key', case when p_to = 'category' then lower(v_key) when p_to = 'product' then v_key end))),
         updated_at = now()
   where s.id = p_id;
  return query select true, 'Saved.';
end $function$;

-- wholesale_v2.v2_set_storefront_hero(uuid,text,text,text,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_storefront_hero(p_id uuid, p_url text, p_media_type text, p_cta text, p_product_id uuid)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid text;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null or not exists (select 1 from wholesale_v2.v2_storefronts s where s.id = p_id and s.wid = v_wid) then
    return query select false, 'That storefront is not yours.'; return;
  end if;
  if p_media_type is not null and p_media_type not in ('image', 'video') then
    return query select false, 'The hero is a picture or a video.'; return;
  end if;
  if p_url is not null and p_url !~ '^https://' then
    return query select false, 'Upload the hero from this screen.'; return;
  end if;
  if p_product_id is not null and not exists (
       select 1 from wholesale_v2.v2_products p where p.id = p_product_id and p.wid = v_wid) then
    return query select false, 'That product is not one of yours.'; return;
  end if;
  update wholesale_v2.v2_storefronts s
     set hero_url = nullif(btrim(coalesce(p_url, '')), ''),
         hero_media_type = coalesce(p_media_type, s.hero_media_type),
         hero_cta = nullif(btrim(coalesce(p_cta, '')), ''),
         hero_product_id = p_product_id,
         updated_at = now()
   where s.id = p_id;
  return query select true, 'Saved.';
end;
$function$;

-- wholesale_v2.v2_set_storefront_layout(uuid,jsonb)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_storefront_layout(p_id uuid, p_layout jsonb)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid    text;
  v_slides jsonb := '[]'::jsonb;
  v_cats   jsonb := '{}'::jsonb;
  v_secs   jsonb := '{}'::jsonb;
  e        jsonb;
  k        text;
  v_pid    uuid;
  v_cover  text;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null or not exists (select 1 from wholesale_v2.v2_storefronts s where s.id = p_id and s.wid = v_wid) then
    return query select false, 'That storefront is not yours.'; return;
  end if;
  if p_layout is null or jsonb_typeof(p_layout) <> 'object' then
    return query select false, 'Nothing to save.'; return;
  end if;

  -- slides: only this wholesaler's products, at most 6, text trimmed
  if jsonb_typeof(p_layout -> 'slides') = 'array' then
    for e in select * from jsonb_array_elements(p_layout -> 'slides') loop
      exit when jsonb_array_length(v_slides) >= 6;
      begin v_pid := (e ->> 'p')::uuid; exception when others then v_pid := null; end;
      continue when v_pid is null;
      if not exists (select 1 from wholesale_v2.v2_products p where p.id = v_pid and p.wid = v_wid) then
        return query select false, 'A banner product is not one of yours.'; return;
      end if;
      v_slides := v_slides || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'p', v_pid,
        'title', nullif(left(btrim(coalesce(e ->> 'title', '')), 60), ''),
        'sub', nullif(left(btrim(coalesce(e ->> 'sub', '')), 90), ''))));
    end loop;
  end if;

  -- categories: label, cover (https only), rank, hidden
  if jsonb_typeof(p_layout -> 'cats') = 'object' then
    for k, e in select * from jsonb_each(p_layout -> 'cats') loop
      continue when jsonb_typeof(e) <> 'object' or char_length(btrim(k)) = 0 or char_length(k) > 80;
      v_cover := nullif(btrim(coalesce(e ->> 'cover', '')), '');
      if v_cover is not null and v_cover !~ '^https://' then
        return query select false, 'Upload the category picture from this screen.'; return;
      end if;
      v_cats := v_cats || jsonb_build_object(lower(btrim(k)), jsonb_strip_nulls(jsonb_build_object(
        'label', nullif(left(btrim(coalesce(e ->> 'label', '')), 40), ''),
        'cover', v_cover,
        'rank', case when (e ->> 'rank') ~ '^\d{1,3}$' then (e ->> 'rank')::int end,
        'hidden', case when (e ->> 'hidden') = 'true' then true end)));
    end loop;
  end if;

  -- sections: the five known switches, plus offer_banner (154: the big offer banner, OFF unless switched on)
  if jsonb_typeof(p_layout -> 'sections') = 'object' then
    foreach k in array array['offer', 'fresh', 'collection', 'howto', 'others', 'offer_banner'] loop
      if (p_layout -> 'sections' ->> k) in ('true', 'false') then
        v_secs := v_secs || jsonb_build_object(k, (p_layout -> 'sections' ->> k)::boolean);
      end if;
    end loop;
  end if;

  update wholesale_v2.v2_storefronts s
     set layout = jsonb_build_object('v', 1, 'slides', v_slides, 'cats', v_cats, 'sections', v_secs,
                                     'media', coalesce((p_layout ->> 'media') <> 'false', true))
                  || case when s.layout ? 'cta' then jsonb_build_object('cta', s.layout -> 'cta') else '{}'::jsonb end,
         updated_at = now()
   where s.id = p_id;
  return query select true, 'Saved.';
end;
$function$;

-- wholesale_v2.v2_set_storefront_products(uuid,boolean,uuid[],uuid[])   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_storefront_products(p_id uuid, p_whole boolean, p_products uuid[] DEFAULT '{}'::uuid[], p_pinned uuid[] DEFAULT '{}'::uuid[])
 RETURNS TABLE(ok boolean, msg text, product_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := v2_my_wid(); lst uuid; ids uuid[];
begin
  if w is null or not exists (select 1 from v2_storefronts where id = p_id and wid = w) then return query select false, 'That storefront is not yours.', 0; return; end if;
  if p_whole then
    delete from v2_storefront_catalogs where storefront_id = p_id;
    select id into lst from v2_catalogs where wid = w and is_default limit 1;
  else
    select coalesce(array_agg(p.id order by array_position(p_products, p.id)), '{}') into ids from v2_products p where p.wid = w and p.id = any(p_products);
    if cardinality(ids) = 0 then return query select false, 'Pick at least one product, or choose "Everything in my store".', 0; return; end if;
    lst := v2__storefront_list(p_id);
    delete from v2_catalog_products where catalog_id = lst and product_id <> all(ids);
    insert into v2_catalog_products (catalog_id, product_id, sort_order) select lst, x.id, x.o::int from unnest(ids) with ordinality x(id, o)
      on conflict (catalog_id, product_id) do update set sort_order = excluded.sort_order;
  end if;
  update v2_catalog_products set highlighted = (product_id = any(coalesce(p_pinned, '{}'))) where catalog_id = lst and highlighted is distinct from (product_id = any(coalesce(p_pinned, '{}')));
  update v2_storefronts set updated_at = now() where id = p_id;
  return query select true, 'Saved.', (select count(*)::int from v2__storefront_products(p_id));
end $function$;

-- wholesale_v2.v2_set_wholesaler_brands(text,text[])   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_wholesaler_brands(p_wid text, p_brands text[])
 RETURNS TABLE(ok boolean, error text, primary_brand text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_name text; v_i int := 0; v_primary text;
begin
  if not wholesale_v2.v2_is_owner() then
    return query select false, 'Only the owner can change brands', null::text; return;
  end if;
  if p_brands is null or array_length(p_brands,1) is null then
    return query select false, 'At least one brand is required', null::text; return;
  end if;
  if not exists (select 1 from wholesale_v2.v2_wholesalers w where w.wid = p_wid) then
    return query select false, format('No wholesaler with id "%s"', p_wid), null::text; return;
  end if;

  delete from wholesale_v2.v2_wholesaler_brands where wid = p_wid;

  foreach v_name in array p_brands loop
    if coalesce(trim(v_name),'') = '' then continue; end if;
    insert into wholesale_v2.v2_wholesaler_brands (wid, name, is_primary, sort_order)
    values (p_wid, trim(v_name), v_i = 0, v_i)
    on conflict do nothing;
    if v_i = 0 then v_primary := trim(v_name); end if;
    v_i := v_i + 1;
  end loop;

  if v_primary is null then
    return query select false, 'At least one brand is required', null::text; return;
  end if;

  -- Keep the legacy column in step -- this is what buyers still read.
  update wholesale_v2.v2_wholesalers set brand = v_primary, updated_at = now() where wid = p_wid;
  update public.wholesalers          set brand = v_primary                       where wid = p_wid;

  return query select true, ''::text, v_primary;
end; $function$;

-- wholesale_v2.v2_set_wholesaler_plan(text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_wholesaler_plan(p_wid text, p_plan text)
 RETURNS TABLE(ok boolean, error text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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
$function$;

-- wholesale_v2.v2_set_wholesaler_price(text,numeric,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_set_wholesaler_price(p_wid text, p_amount numeric, p_currency text DEFAULT '$'::text, p_period text DEFAULT 'monthly'::text)
 RETURNS TABLE(ok boolean, error text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_label text;
begin
  if not wholesale_v2.v2_is_owner() then
    return query select false, 'Only the owner can set a price'; return;
  end if;
  if p_amount is null or p_amount < 0 then
    return query select false, 'Price cannot be negative'; return;
  end if;
  if p_period not in ('monthly','biannual','yearly') then
    return query select false, 'Billing period must be monthly, biannual or yearly'; return;
  end if;
  if not exists (select 1 from wholesale_v2.v2_wholesalers w where w.wid = p_wid) then
    return query select false, format('No wholesaler with id "%s"', p_wid); return;
  end if;

  select actor_label into v_label from wholesale_v2.v2_user_profiles where id = auth.uid();

  update wholesale_v2.v2_wholesalers
     set price_amount = p_amount, price_currency = coalesce(p_currency,'$'),
         billing_period = p_period, updated_at = now()
   where wid = p_wid;

  insert into wholesale_v2.v2_subscription_events
    (wid, action, amount, currency, note, actor_label, actor_id)
  values (p_wid, 'price_change', p_amount, coalesce(p_currency,'$'),
          'Price set to ' || p_amount || ' ' || p_period, coalesce(v_label,'Owner'), auth.uid());

  return query select true, ''::text;
end; $function$;

-- wholesale_v2.v2_share_link_peek(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_share_link_peek(p_token text)
 RETURNS TABLE(status text, wid text, wholesaler_name text, kind text, hint text, msg text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_link wholesale_v2.v2_share_links%rowtype;
  v_name text;
  v_hint text;
begin
  select * into v_link from wholesale_v2.v2_share_links l where l.token = p_token;

  -- Not found, withdrawn and expired are ONE answer, with no store in it. The
  -- same answer v2_redeem_share_link gives, on purpose: two functions that
  -- disagree about which tokens are real make an oracle out of two halves.
  if v_link.id is null
     or v_link.revoked_at is not null
     or v_link.expires_at < now() then
    return query select 'unavailable'::text, null::text, null::text, null::text, null::text,
      'This link is no longer active. Ask whoever sent it to you for a new one.';
    return;
  end if;

  select w.name into v_name from wholesale_v2.v2_wholesalers w where w.wid = v_link.wid;

  -- The hint is what the screen needs to be honest BEFORE the form is filled
  -- in. It is derived from the same branches v2_redeem_share_link uses, and
  -- the gate asserts the two agree -- a screen that promises immediate access
  -- and a redemption that files an approval request is worse than a screen
  -- that promised nothing.
  if v_link.kind = 'approval' then
    v_hint := 'needs_approval';
  elsif v_link.kind = 'one_time' then
    v_hint := case when v_link.uses_count >= 1 then 'needs_approval' else 'phone_must_match' end;
  elsif v_link.kind = 'capped' then
    v_hint := case when v_link.uses_count >= v_link.max_uses then 'needs_approval' else 'immediate' end;
  else
    v_hint := 'immediate';
  end if;

  return query select 'ok'::text, v_link.wid, v_name, v_link.kind, v_hint,
    case v_hint
      when 'immediate' then
        format('%s invited you. Finish signing up and their store is yours to shop.', coalesce(v_name, 'A wholesaler'))
      when 'phone_must_match' then
        format('%s sent this to one number. Sign up with that number and you are straight in; with any other, they will be asked to approve you.', coalesce(v_name, 'A wholesaler'))
      else
        format('You will join OGGI now, and %s will be asked to give you access to their store.', coalesce(v_name, 'the wholesaler'))
    end;
end;
$function$;

-- wholesale_v2.v2_share_links_touch()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_share_links_touch()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

-- wholesale_v2.v2_shop_key(text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_shop_key(p_name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select nullif(regexp_replace(
           regexp_replace(lower(btrim(coalesce(p_name,''))), '[^a-z0-9 ]+', '', 'g'),
           '\s+', ' ', 'g'), '');
$function$;

-- wholesale_v2.v2_sign_in(text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sign_in(p_id text, p_password text, p_wid text DEFAULT NULL::text)
 RETURNS TABLE(status text, role text, account_id uuid, client_id uuid, wid text, wholesaler_name text, shop_name text, discount_pct numeric, actor_label text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
#variable_conflict use_column
declare
  v_id text := lower(btrim(coalesce(p_id, '')));
  v_phone text := case when v_id ~ '^[0-9+ ()./-]{6,}$' then v2_normalise_channel('phone', v_id) end;
  v_key text := 'door|' || coalesce(v_phone, v_id);
  v_row v2_login_throttle%rowtype; a record; v_hits integer := 0;
begin
  if v_id = '' or coalesce(p_password, '') = '' or length(v_id) > 120 or octet_length(p_password) > 200 then return; end if;
  select * into v_row from v2_login_throttle t where t.key = v_key for update;
  if v_row.locked_until is not null and v_row.locked_until > now() then
    return query select 'locked'::text, null::text, null::uuid, null::uuid, null::text, null::text, null::text, null::numeric, null::text; return;
  end if;
  if v_row.key is not null and v_row.window_start < now() - interval '15 minutes' then
    update v2_login_throttle t set fails = 0, window_start = now(), locked_until = null where t.key = v_key;
  end if;

  for a in
    with who as materialized (   -- names first, passwords second: each password check is slow on purpose
      select pa.id, pa.role, pa.wid, pa.client_id, pa.actor_label, pa.active, pa.password_hash, w.name as wname, c.shop_name,
             cr.password_hash as person_hash
        from v2_portal_accounts pa
        join v2_wholesalers w on w.wid = pa.wid and w.active
        left join v2_clients c on c.id = pa.client_id
        left join v2_person_credentials cr on cr.person_id = pa.person_id
       where pa.username <> '__store_preview'
         and (p_wid is null or pa.wid = p_wid)
         and (lower(pa.username) = v_id
              or (v_phone is not null and v2_normalise_channel('phone', c.phone) = v_phone)
              or (position('@' in v_id) > 0 and lower(btrim(c.email)) = v_id)
              or pa.person_id in (select ch.person_id from v2_person_channels ch      -- 189
                                   where (ch.kind = 'phone' and ch.normalised = v_phone) or (ch.kind = 'email' and ch.normalised = v_id)))
       limit 200)
    select * from who
     where password_hash = crypt(p_password, password_hash)
        or (person_hash is not null and person_hash = crypt(p_password, person_hash))
     order by who.role desc, who.wname, who.shop_name
  loop
    v_hits := v_hits + 1;
    if a.client_id is not null and v2_is_client_banned(a.wid, a.client_id) then
      return query select 'banned'::text, a.role, null::uuid, null::uuid, a.wid, a.wname, a.shop_name, null::numeric, null::text;
    elsif not a.active then
      return query select 'off'::text, a.role, null::uuid, null::uuid, a.wid, a.wname, a.shop_name, null::numeric, null::text;
    else
      return query select 'ok'::text, a.role, a.id, a.client_id, a.wid, a.wname, a.shop_name,
        case when a.client_id is null then 0::numeric else v2_client_customer_pct(a.client_id) end, a.actor_label;
    end if;
  end loop;

  if v_hits = 0 then
    for a in
      with asked as materialized (
        select r.wid, w.name as wname, r.buyer_name, r.created_at, cr.password_hash
          from v2_signup_requests r
          join v2_wholesalers w on w.wid = r.wid
          join v2_person_credentials cr on cr.person_id = r.person_id
         where r.status = 'pending' and (p_wid is null or r.wid = p_wid)
           and (lower(r.username) = v_id or (v_phone is not null and v2_normalise_channel('phone', r.phone) = v_phone))
         limit 50)
      select * from asked where password_hash = crypt(p_password, password_hash) order by asked.created_at desc limit 5
    loop
      v_hits := v_hits + 1;
      return query select 'waiting'::text, 'buyer'::text, null::uuid, null::uuid, a.wid, a.wname, a.buyer_name, null::numeric, null::text;
    end loop;
  end if;

  if v_hits > 0 then delete from v2_login_throttle t where t.key = v_key; return; end if;
  insert into v2_login_throttle(key, fails, window_start) values (v_key, 1, now())
  on conflict (key) do update set fails = v2_login_throttle.fails + 1,
    locked_until = case when v2_login_throttle.fails + 1 >= 10 then now() + interval '15 minutes' end;
end $function$;

-- wholesale_v2.v2_similar_products(uuid,uuid,integer)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_similar_products(p_account_id uuid, p_product_id uuid, p_limit integer DEFAULT 12)
 RETURNS TABLE(product_id uuid, product_name text, wid text, wholesaler_name text, image_url text, price_from numeric, currency text, shared_words integer, same_category boolean, cross_store boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_person  uuid;
  v_wids    text[];
  v_words   text[];
  v_cat     text;
  v_price   numeric;
  v_awid    text;
  v_min     int;
  v_max     int;
  v_cap     int;
  v_band    int;
begin
  if p_account_id is null or p_product_id is null
     or not wholesale_v2.v2_account_can_act(p_account_id) then
    return;
  end if;

  select a.person_id into v_person
    from wholesale_v2.v2_portal_accounts a where a.id = p_account_id;

  -- ACTIVE memberships, recomputed every call. Same rule as RC-01 and RC-02:
  -- a store revoked an hour ago must fall out of this immediately.
  select array_agg(distinct m.wid) into v_wids
    from wholesale_v2.v2_person_memberships m
   where v_person is not null and m.person_id = v_person and m.active;

  if v_wids is null then
    select array[a.wid] into v_wids
      from wholesale_v2.v2_portal_accounts a where a.id = p_account_id;
  end if;
  if v_wids is null then return; end if;

  -- THE ANCHOR MUST ITSELF BE IN SCOPE. Without this check a buyer could pass
  -- any product id and learn what the marketplace considers similar to it --
  -- a small read across a wall the rest of the schema keeps closed.
  select p.wid, p.category_key,
         wholesale_v2.v2_name_words(p.name),
         (select min(v.price) from wholesale_v2.v2_product_variants v
           where v.product_id = p.id and v.price is not null)
    into v_awid, v_cat, v_words, v_price
    from wholesale_v2.v2_products p
    join public.wholesalers w on w.wid = p.wid
   where p.id = p_product_id
     and p.wid = any(v_wids)
     and coalesce(p.archived,false) = false
     and w.active;

  if v_awid is null then return; end if;
  if v_words is null or cardinality(v_words) = 0 then return; end if;

  select int_value into v_min  from wholesale_v2.v2_ranking_config where key='similar_min_overlap';
  select int_value into v_max  from wholesale_v2.v2_ranking_config where key='similar_max_rows';
  select int_value into v_cap  from wholesale_v2.v2_ranking_config where key='similar_per_store_cap';
  select int_value into v_band from wholesale_v2.v2_ranking_config where key='similar_price_band_pct';
  v_min  := greatest(coalesce(v_min, 1), 1);
  v_max  := coalesce(v_max, 12);
  v_cap  := greatest(coalesce(v_cap, 3), 1);
  v_band := greatest(coalesce(v_band, 200), 1);

  if p_limit is null or p_limit < 1 then p_limit := v_max; end if;
  if p_limit > v_max then p_limit := v_max; end if;

  return query
  with scored as (
    select
      p.id            as pid,
      p.name          as pname,
      -- NOT `wid`: RETURNS TABLE declares an OUT parameter called wid, which is
      -- a VARIABLE inside this body, and `partition by wid` below would be
      -- ambiguous between the two. Postgres says so and refuses to run. Every
      -- CTE column is renamed for the same reason.
      p.wid           as store,
      coalesce(nullif(btrim(w.name), ''), w.brand, p.wid) as wname,
      (select coalesce(v2.image_url, v2.images->>0)
         from wholesale_v2.v2_product_variants v2
        where v2.product_id = p.id and coalesce(v2.image_url, v2.images->>0) is not null
        limit 1) as img,
      (select min(v3.price) from wholesale_v2.v2_product_variants v3
        where v3.product_id = p.id and v3.price is not null) as pfrom,
      coalesce(w.currency, '$') as cur,
      cardinality(array(
        select unnest(wholesale_v2.v2_name_words(p.name))
        intersect
        select unnest(v_words)
      )) as overlap,
      (v_cat is not null and p.category_key is not null and p.category_key = v_cat) as same_cat,
      (p.wid <> v_awid) as cross_st,
      -- Colour overlap: the LAST tiebreak and never a qualifier, because eight
      -- live products carry all four families and it would otherwise match
      -- everything to everything. See the header.
      (select count(*) from (
         select distinct cv.colour_family from wholesale_v2.v2_product_variants cv
          where cv.product_id = p.id and cv.colour_family is not null
         intersect
         select distinct av.colour_family from wholesale_v2.v2_product_variants av
          where av.product_id = p_product_id and av.colour_family is not null
       ) c) as colour_overlap
    from wholesale_v2.v2_products p
    join public.wholesalers w on w.wid = p.wid
   where p.id <> p_product_id                   -- never itself
     and p.wid = any(v_wids)                    -- only stores they can enter
     and coalesce(p.archived,false) = false
     and w.active
  ),
  qualified as (
    select *,
      -- Price PROXIMITY, for ordering only. A cheaper equivalent is exactly
      -- what a wholesale buyer is looking for, so price never disqualifies.
      case
        when pfrom is null or v_price is null or v_price = 0 then 1
        else abs(pfrom - v_price) / nullif(v_price, 0)
      end as price_gap
      from scored where overlap >= v_min
  ),
  ranked as (
    select *,
      row_number() over (
        partition by store
        order by overlap desc, same_cat desc, price_gap asc, colour_overlap desc, pname
      ) as rn_in_store
      from qualified
  )
  select pid, pname, store, wname, img, pfrom, cur, overlap::integer, same_cat, cross_st
    from ranked
   -- NO SINGLE STORE FILLS THE RAIL. Cross-store comparison is the reason the
   -- marketplace exists; a shelf of one supplier's catalogue is the store page
   -- the buyer is already on.
   where rn_in_store <= v_cap
   order by overlap desc, same_cat desc, price_gap asc, colour_overlap desc, pname
   limit p_limit;
end;
$function$;

-- wholesale_v2.v2_size_ratio_guard()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_size_ratio_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare v_sum integer;
begin
  if array_position(new.weights, null) is not null then
    raise exception 'A ratio cannot have an empty weight. Use 0 to mean "none of this size".';
  end if;
  select coalesce(sum(w), 0) into v_sum from unnest(new.weights) w;
  if v_sum < 1 then
    raise exception 'A ratio must add up to at least one piece; this one adds up to %.', v_sum;
  end if;
  new.updated_at := now();
  return new;
end;
$function$;

-- wholesale_v2.v2_size_shape(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_size_shape(p_raw text)
 RETURNS TABLE(system text, rank numeric)
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare v text; n numeric;
begin
  v := lower(btrim(coalesce(p_raw, '')));
  if v = '' then return query select null::text, null::numeric; return; end if;

  -- One size is its own system. Ranking it against 38 or against L would
  -- assert an order that does not exist.
  if v in ('one size','onesize','one','os','free size','freesize','uni','unisize') then
    return query select 'one'::text, 0::numeric; return;
  end if;

  -- Pure numeric: EU/waist sizing. The number IS the rank.
  if v ~ '^[0-9]+([.,][0-9]+)?$' then
    return query select 'numeric'::text, replace(v, ',', '.')::numeric; return;
  end if;

  -- Letter sizing, including the xN forms wholesalers actually type.
  -- Spaced evenly so a new size can be inserted between two without renumbering.
  n := case v
    when 'xxxs' then 10 when '3xs' then 10
    when 'xxs'  then 20 when '2xs' then 20
    when 'xs'   then 30
    when 's'    then 40 when 'small' then 40
    when 'm'    then 50 when 'medium' then 50
    when 'l'    then 60 when 'large' then 60
    when 'xl'   then 70 when 'x large' then 70 when 'xlarge' then 70
    when 'xxl'  then 80 when '2xl' then 80 when 'xx large' then 80
    when 'xxxl' then 90 when '3xl' then 90
    when 'xxxxl' then 100 when '4xl' then 100
    else null end;

  if n is not null then return query select 'letter'::text, n; return; end if;

  -- Anything else: recognised as a size we do not understand. NOT forced into
  -- a system, because a wrong system sorts wrongly and silently.
  return query select null::text, null::numeric;
end;
$function$;

-- wholesale_v2.v2_staff_login(text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_staff_login(p_wid text, p_username text, p_password text)
 RETURNS TABLE(ok boolean, staff_id uuid, wid text, desk text, wholesaler_name text, actor_label text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_key text := 'staff|' || lower(coalesce(p_wid,'')) || '|' || lower(coalesce(p_username,''));
  v_row wholesale_v2.v2_login_throttle%rowtype;
  v_hit boolean := false;
  MAX_FAILS  constant integer  := 10;
  WINDOW_LEN constant interval := interval '15 minutes';
  LOCK_LEN   constant interval := interval '15 minutes';
begin
  select * into v_row from wholesale_v2.v2_login_throttle where key = v_key for update;

  if v_row.key is not null and v_row.locked_until is not null and v_row.locked_until > now() then
    return query select false, null::uuid, null::text, null::text, null::text, null::text;
    return;
  end if;

  if v_row.key is not null and v_row.window_start < now() - WINDOW_LEN then
    update wholesale_v2.v2_login_throttle
       set fails = 0, window_start = now(), locked_until = null
     where key = v_key;
  end if;

  select true into v_hit
    from wholesale_v2.v2_staff_accounts s
    join wholesale_v2.v2_wholesalers w on w.wid = s.wid
   where s.wid = p_wid
     and lower(s.username) = lower(coalesce(p_username,''))
     and s.active
     and coalesce(w.active, true)
     and s.password_hash = extensions.crypt(coalesce(p_password,''), s.password_hash)
   limit 1;

  if coalesce(v_hit, false) then
    delete from wholesale_v2.v2_login_throttle where key = v_key;
    return query
      select true, s.id, s.wid, s.desk, w.name, s.actor_label
        from wholesale_v2.v2_staff_accounts s
        join wholesale_v2.v2_wholesalers w on w.wid = s.wid
       where s.wid = p_wid
         and lower(s.username) = lower(coalesce(p_username,''))
         and s.active
         and coalesce(w.active, true)
         and s.password_hash = extensions.crypt(coalesce(p_password,''), s.password_hash);
    return;
  end if;

  insert into wholesale_v2.v2_login_throttle (key, fails, window_start)
  values (v_key, 1, now())
  on conflict (key) do update
     set fails = wholesale_v2.v2_login_throttle.fails + 1,
         locked_until = case when wholesale_v2.v2_login_throttle.fails + 1 >= MAX_FAILS
                             then now() + LOCK_LEN else null end;

  return query select false, null::uuid, null::text, null::text, null::text, null::text;
end;
$function$;

-- wholesale_v2.v2_staff_session(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_staff_session(p_staff_id uuid)
 RETURNS TABLE(ok boolean, staff_id uuid, wid text, desk text, wholesaler_name text, actor_label text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select true, s.id, s.wid, s.desk, w.name, s.actor_label
    from wholesale_v2.v2_staff_accounts s
    join wholesale_v2.v2_wholesalers w on w.wid = s.wid
   where s.id = p_staff_id
     and s.active
     and coalesce(w.active, true)
   limit 1;
$function$;

-- wholesale_v2.v2_staff_wid(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_staff_wid(p_staff_id uuid, p_desk text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select s.wid
    from wholesale_v2.v2_staff_accounts s
    join wholesale_v2.v2_wholesalers w on w.wid = s.wid
   where s.id = p_staff_id
     and s.desk = p_desk
     and s.active
     and coalesce(w.active, true)
   limit 1;
$function$;

-- wholesale_v2.v2_start_order_pick(uuid)   rights: {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_start_order_pick(p_order_id uuid)
 RETURNS SETOF wholesale_v2.v2_order_pick_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
begin
  insert into v2_order_pick_items (order_id, order_item_id, variant_id, expected_qty)
  select oi.order_id, oi.id, oi.variant_id, oi.qty
  from v2_order_items oi
  where oi.order_id = p_order_id
  on conflict (order_item_id) do nothing;

  return query select * from v2_order_pick_items where order_id = p_order_id order by updated_at;
end;
$function$;

-- wholesale_v2.v2_store_access()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_access()
 RETURNS TABLE(access_mode text, show_before_approval boolean, token text, joined_count integer, waiting_count bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid  text;
  v_link wholesale_v2.v2_share_links%rowtype;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then return; end if;
  v_link := wholesale_v2.v2_ensure_store_link(v_wid);
  return query
    select w.access_mode, w.show_before_approval, v_link.token, v_link.uses_count,
           (select count(*) from wholesale_v2.v2_signup_requests r
             where r.wid = v_wid and r.status = 'pending')
      from wholesale_v2.v2_wholesalers w where w.wid = v_wid;
end;
$function$;

-- wholesale_v2.v2_store_closed(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_closed(p_wid text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  select v2_has_module(p_wid, 'website') and exists (select 1 from v2_storefronts where wid = p_wid)
     and not exists (select 1 from v2_storefronts where wid = p_wid and active);
$function$;

-- wholesale_v2.v2_store_discount_pct(text,uuid)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_discount_pct(p_wid text, p_client_id uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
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

-- wholesale_v2.v2_store_link_cancel(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_link_cancel(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
begin
  if not wholesale_v2.v2_is_owner() then raise exception 'not_owner'; end if;
  update wholesale_v2.v2_store_links set cancelled_at = now() where id = p_id and used_at is null and cancelled_at is null;
  return found;
end $function$;

-- wholesale_v2.v2_store_link_facts(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_link_facts(p_token text)
 RETURNS TABLE(is_store_link boolean, wholesaler_name text, access_mode text, show_before_approval boolean, sla_hours integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select true, w.name, w.access_mode, w.show_before_approval, w.access_sla_hours
    from wholesale_v2.v2_share_links l
    join wholesale_v2.v2_wholesalers w on w.wid = l.wid
   where l.token = p_token and l.is_store_link and l.revoked_at is null
  union all
  select false, null, null, null, null
   where not exists (select 1 from wholesale_v2.v2_share_links l
                      where l.token = p_token and l.is_store_link and l.revoked_at is null);
$function$;

-- wholesale_v2.v2_store_link_join(text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_link_join(p_code text, p_username text, p_password text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare l wholesale_v2.v2_store_links; r record; th text := encode(extensions.digest(coalesce(p_code, ''), 'sha256'), 'hex');
  usr text := lower(btrim(coalesce(p_username, '')));
begin
  if not wholesale_v2.v2_rate_limit_check('store_link|' || left(th, 32), 20, 900) then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  if usr !~ '^[a-z0-9][a-z0-9-]{2,29}$' then return jsonb_build_object('ok', false, 'error', 'username'); end if;
  if length(coalesce(p_password, '')) < 8 or octet_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'length'); end if;
  select * into l from wholesale_v2.v2_store_links where token_hash = th for update;
  if l.id is null or l.used_at is not null or l.cancelled_at is not null or l.expires_at <= now() then return jsonb_build_object('ok', false, 'error', 'dead'); end if;
  if exists (select 1 from wholesale_v2.v2_wholesalers w where w.wid = usr) or exists (select 1 from public.wholesalers w where w.wid = usr)
     or exists (select 1 from auth.users u where lower(u.email) = usr || '@oggiwholesale.app') then
    return jsonb_build_object('ok', false, 'error', 'taken');
  end if;
  select * into r from wholesale_v2._create_wholesaler(usr, l.brand, p_password);
  if not coalesce(r.ok, false) then return jsonb_build_object('ok', false, 'error', 'other', 'msg', r.error); end if;
  update wholesale_v2.v2_wholesalers w set created_by = l.created_by, owner_notes = 'Joined by link' where w.wid = usr;
  insert into aistudio.caps (company, monthly_items, set_by) values ('wh:' || usr, l.monthly_items, 'Join link (Desk #901)') on conflict (company) do nothing;
  update wholesale_v2.v2_store_links set used_at = now(), used_wid = usr where id = l.id;
  return jsonb_build_object('ok', true, 'login', r.login_email);
end $function$;

-- wholesale_v2.v2_store_link_make(text,integer)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_link_make(p_brand text, p_monthly_items integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
declare c text := encode(extensions.gen_random_bytes(20), 'hex'); b text := left(btrim(coalesce(p_brand, '')), 60); e timestamptz := now() + interval '7 days';
begin
  if not wholesale_v2.v2_is_owner() then raise exception 'not_owner'; end if;
  if b = '' then return jsonb_build_object('ok', false, 'error', 'brand'); end if;
  insert into wholesale_v2.v2_store_links (token_hash, brand, monthly_items, expires_at, created_by)
  values (encode(extensions.digest(c, 'sha256'), 'hex'), b, least(greatest(coalesce(p_monthly_items, 20), 0), 500), e, auth.uid());
  return jsonb_build_object('ok', true, 'code', c, 'expires_at', e);
end $function$;

-- wholesale_v2.v2_store_link_peek(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_link_peek(p_code text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
  select coalesce((select jsonb_build_object('ok', true, 'brand', l.brand) from wholesale_v2.v2_store_links l
     where l.token_hash = encode(extensions.digest(coalesce(p_code, ''), 'sha256'), 'hex')
       and l.used_at is null and l.cancelled_at is null and l.expires_at > now()), jsonb_build_object('ok', false))
$function$;

-- wholesale_v2.v2_store_links_list()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_links_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
begin
  if not wholesale_v2.v2_is_owner() then raise exception 'not_owner'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'brand', l.brand, 'items', l.monthly_items, 'wid', l.used_wid, 'expires_at', l.expires_at,
      'state', case when l.used_at is not null then 'joined' when l.cancelled_at is not null then 'cancelled' when l.expires_at <= now() then 'expired' else 'waiting' end)
      order by l.created_at desc) from (select * from wholesale_v2.v2_store_links order by created_at desc limit 20) l), '[]'::jsonb);
end $function$;

-- wholesale_v2.v2_store_owners()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_owners()
 RETURNS TABLE(id uuid, name text, username text, last_in timestamp with time zone, me boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  select p.id, p.actor_label, replace(u.email, '@oggiwholesale.app', ''), u.last_sign_in_at, p.id = auth.uid()
    from wholesale_v2.v2_user_profiles p join auth.users u on u.id = p.id
   where p.role = 'wholesaler' and p.wid = wholesale_v2.v2_my_wid() order by p.created_at;
$function$;

-- wholesale_v2.v2_store_preview(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_preview(p_token text)
 RETURNS TABLE(product_id uuid, name text, category text, image_url text, colours integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select p.id, p.name, p.category,
         (select coalesce(nullif(v.image_url, ''), v.images -> 0 ->> 'url')
            from wholesale_v2.v2_product_variants v
           where v.product_id = p.id
             and (coalesce(v.image_url, '') <> '' or jsonb_array_length(coalesce(v.images, '[]'::jsonb)) > 0)
           order by v.image_url is null, v.id
           limit 1),
         (select count(distinct coalesce(v.extra_attrs ->> 'color', v.extra_attrs ->> 'colour', ''))::integer
            from wholesale_v2.v2_product_variants v where v.product_id = p.id)
    from wholesale_v2.v2_share_links l
    join wholesale_v2.v2_wholesalers w on w.wid = l.wid and w.show_before_approval
    join wholesale_v2.v2_products p on p.wid = l.wid and not coalesce(p.archived, false)
   where l.token = p_token and l.is_store_link and l.revoked_at is null
   order by p.created_at desc
   limit 300;
$function$;

-- wholesale_v2.v2_store_preview_session()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_preview_session()
 RETURNS TABLE(ok boolean, account_id uuid, client_id uuid, wid text, wholesaler_name text, shop_name text, discount_pct numeric, actor_label text, main_slug text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
#variable_conflict use_column
declare v_wid text := v2_my_wid(); v_id uuid;
begin
  if auth.uid() is null or v_wid is null then
    return query select false, null::uuid, null::uuid, null::text, null::text, null::text, null::numeric, null::text, null::text; return;
  end if;
  select a.id into v_id from v2_portal_accounts a where a.wid = v_wid and a.role = 'buyer' and a.username = '__store_preview';
  if v_id is null then
    insert into v2_portal_accounts (wid, role, username, password_hash, actor_label)
    values (v_wid, 'buyer', '__store_preview', crypt(gen_random_uuid()::text || gen_random_uuid()::text, gen_salt('bf')), 'Store preview')
    on conflict do nothing;
    select a.id into v_id from v2_portal_accounts a where a.wid = v_wid and a.role = 'buyer' and a.username = '__store_preview';
  end if;
  return query
    select true, v_id, null::uuid, w.wid, w.name, null::text, 0::numeric, 'Store preview'::text,
           (select s.slug from v2_storefronts s where s.wid = w.wid and s.active order by s.is_main desc, s.sort_order limit 1)
      from v2_wholesalers w where w.wid = v_wid;
end $function$;

-- wholesale_v2.v2_store_readiness(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_readiness(p_wid text DEFAULT NULL::text)
 RETURNS TABLE(products integer, with_photo integer, with_category integer, categories integer, colours integer, colours_with_photo integer, colours_with_cutout integer, colour_products_unordered integer, pack_products integer, pack_products_without_packs integer, storefronts integer, storefronts_with_hero integer, storefronts_with_slides integer, category_covers integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid text;
begin
  v_wid := coalesce(nullif(btrim(coalesce(p_wid, '')), ''), wholesale_v2.v2_my_wid());
  if v_wid is null then return; end if;
  if v_wid is distinct from wholesale_v2.v2_my_wid() and not wholesale_v2.v2_is_owner() then return; end if;
  return query
  with prod as (
    select p.* from wholesale_v2.v2_products p where p.wid = v_wid and not coalesce(p.archived, false)
  ), var as (
    select v.*, lower(btrim(coalesce(v.extra_attrs ->> 'color', ''))) as ckey
      from wholesale_v2.v2_product_variants v join prod on prod.id = v.product_id
     where not coalesce(v.archived, false)
  ), col as (
    select product_id, ckey,
           bool_or(coalesce(image_url, '') <> '' or jsonb_array_length(coalesce(images, '[]'::jsonb)) > 0) as has_photo,
           bool_or(coalesce(extra_attrs ->> 'cutoutUrl', '') <> '') as has_cut,
           bool_or(extra_attrs ? 'colorRank') as has_rank
      from var where ckey <> '' group by product_id, ckey
  ), sf as (
    select s.* from wholesale_v2.v2_storefronts s where s.wid = v_wid and s.active
  )
  select
    (select count(*)::int from prod),
    (select count(*)::int from prod where exists (select 1 from var where var.product_id = prod.id
        and (coalesce(var.image_url, '') <> '' or jsonb_array_length(coalesce(var.images, '[]'::jsonb)) > 0))),
    (select count(*)::int from prod where btrim(coalesce(prod.category, '')) <> ''),
    (select count(distinct lower(btrim(prod.category)))::int from prod where btrim(coalesce(prod.category, '')) <> ''),
    (select count(*)::int from col),
    (select count(*)::int from col where has_photo),
    (select count(*)::int from col where has_cut),
    (select count(*)::int from (select product_id from col group by product_id
        having count(*) > 1 and not bool_and(has_rank)) x),
    (select count(*)::int from prod where prod.selling_model in ('ratio', 'prepack')),
    (select count(*)::int from prod where prod.selling_model in ('ratio', 'prepack')
        and not exists (select 1 from wholesale_v2.v2_pack_definitions k where k.product_id = prod.id and not coalesce(k.archived, false))),
    (select count(*)::int from sf),
    (select count(*)::int from sf where coalesce(sf.hero_url, '') <> ''),
    (select count(*)::int from sf where jsonb_array_length(coalesce(sf.layout -> 'slides', '[]'::jsonb)) > 0),
    (select count(*)::int from sf, jsonb_each(coalesce(sf.layout -> 'cats', '{}'::jsonb)) c
        where coalesce(c.value ->> 'cover', '') <> '');
end;
$function$;

-- wholesale_v2.v2_store_signup_link(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_store_signup_link(p_wid text)
 RETURNS TABLE(token text, wholesaler_name text, access_mode text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_wid  text;
  v_link wholesale_v2.v2_share_links%rowtype;
begin
  select w.wid into v_wid from wholesale_v2.v2_wholesalers w
   where lower(w.wid) = lower(btrim(coalesce(p_wid, ''))) and coalesce(w.active, true);
  if v_wid is null then return; end if;   -- nothing, not an error
  v_link := wholesale_v2.v2_ensure_store_link(v_wid);
  return query select v_link.token, w.name, w.access_mode
                 from wholesale_v2.v2_wholesalers w where w.wid = v_wid;
end;
$function$;

-- wholesale_v2.v2_storefront_by_host(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_by_host(p_host text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select s.slug
    from wholesale_v2.v2_storefronts s
    join wholesale_v2.v2_wholesalers w on w.wid = s.wid and coalesce(w.active, true)
   where s.active
     and s.custom_domain is not null
     and s.custom_domain in (lower(btrim(coalesce(p_host, ''))),
                             regexp_replace(lower(btrim(coalesce(p_host, ''))), '^www\.', ''))
   limit 1;
$function$;

-- wholesale_v2.v2_storefront_catalog_same_store()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_catalog_same_store()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  if not exists (select 1 from wholesale_v2.v2_storefronts s
                   join wholesale_v2.v2_catalogs c on c.wid = s.wid
                  where s.id = new.storefront_id and c.id = new.catalog_id) then
    raise exception 'A storefront can only show catalogues from its own store';
  end if;
  return new;
end;
$function$;

-- wholesale_v2.v2_storefront_facts(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_facts(p_slug text)
 RETURNS TABLE(id uuid, wid text, slug text, name text, tagline text, wholesaler_name text, brand_name text, is_main boolean, hero_url text, hero_media_type text, hero_cta text, hero_product_id uuid, show_before_approval boolean, access_mode text, store_token text, currency text, sibling_count integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public', 'extensions'
AS $function$
declare
  v_id   uuid;
  v_wid  text;
  v_link wholesale_v2.v2_share_links%rowtype;
begin
  v_id := wholesale_v2.v2__storefront_by_slug(p_slug);
  if v_id is null then return; end if;
  select s.wid into v_wid from wholesale_v2.v2_storefronts s where s.id = v_id;
  v_link := wholesale_v2.v2_ensure_store_link(v_wid);
  return query
    select s.id, s.wid, s.slug, s.name, s.tagline, w.name, b.name, s.is_main,
           s.hero_url, s.hero_media_type, s.hero_cta, s.hero_product_id,
           s.show_before_approval, w.access_mode, v_link.token, coalesce(w.currency, '$'),
           (select count(*)::integer from wholesale_v2.v2_storefronts o
             where o.wid = s.wid and o.active and o.id <> s.id)
      from wholesale_v2.v2_storefronts s
      join wholesale_v2.v2_wholesalers w on w.wid = s.wid
      left join wholesale_v2.v2_wholesaler_brands b on b.id = s.brand_id
     where s.id = v_id;
end;
$function$;

-- wholesale_v2.v2_storefront_for_signup(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_for_signup(p_token text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  select v2_home_storefront(l.wid) from v2_share_links l
   where l.token = p_token and length(coalesce(p_token,'')) >= 8 and l.is_store_link and l.revoked_at is null limit 1;
$function$;

-- wholesale_v2.v2_storefront_for_token(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_for_token(p_token text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  select coalesce((select s.slug from v2_storefronts s where s.id = c.storefront_id and s.active), v2_home_storefront(c.wid))
    from v2_catalogs c where c.share_token = p_token and length(coalesce(p_token, '')) >= 8 limit 1;
$function$;

-- wholesale_v2.v2_storefront_free_slug(text,uuid)   rights: {postgres=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_free_slug(p_wanted text, p_except uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_base text := coalesce(wholesale_v2.v2_storefront_slugify(p_wanted), 'store');
  v_try  text := v_base;
  n      integer := 1;
begin
  v_base := btrim(left(v_base, 54), '-');
  v_try := v_base;
  while exists (select 1 from wholesale_v2.v2_storefronts s
                 where s.slug = v_try and s.id is distinct from p_except) loop
    n := n + 1;
    v_try := v_base || '-' || n;
  end loop;
  return v_try;
end;
$function$;

-- wholesale_v2.v2_storefront_goods(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_goods(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
  with goods as (
    select p.*, sp.sort_key
      from v2_storefronts s
      cross join lateral v2__storefront_products(s.id) sp
      join v2_products p on p.id = sp.product_id
     where s.id = v2__storefront_by_slug(p_slug) and s.show_before_approval
     order by sp.sort_key, p.created_at desc
     limit 300
  ),
  vars as (
    select v.product_id, v.id, v.image_url, v.images,
           nullif(btrim(coalesce(v.extra_attrs ->> 'color', v.extra_attrs ->> 'colour', '')), '') as colour,
           nullif(btrim(v.extra_attrs ->> 'colorHex'), '') as hex,
           nullif(btrim(v.extra_attrs ->> 'size'), '') as size,
           case when (v.extra_attrs ->> 'colorRank') ~ '^\d{1,4}$' then (v.extra_attrs ->> 'colorRank')::int end as rnk,
           nullif(v.extra_attrs ->> 'cutoutUrl', '') as cutout,
           nullif(v.extra_attrs ->> 'heroImage', '') as hero
      from v2_product_variants v join goods g on g.id = v.product_id
     where not coalesce(v.archived, false)
  ),
  pics as (   -- every picture of every colour, once, in its own order
    select product_id, colour, u, min(o) as o from (
      select product_id, colour, image_url as u, 0::bigint as o from vars where coalesce(image_url, '') <> ''
      union all
      select vars.product_id, vars.colour, x.u, x.o from vars,
             lateral jsonb_array_elements_text(case when jsonb_typeof(vars.images) = 'array' then vars.images else '[]'::jsonb end) with ordinality as x(u, o)
    ) a where colour is not null and coalesce(u, '') <> '' group by 1, 2, 3
  ),
  cols as (
    select product_id, colour, min(hex) as hex, min(rnk) as rnk, min(cutout) as cutout, min(id::text) as firstid
      from vars where colour is not null group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', g.id, 'name', g.name, 'category', g.category, 'description', g.description, 'material', g.material,
           'created_at', g.created_at, 'selling_model', g.selling_model, 'hide_closeups', g.hide_closeups,
           'gallery', coalesce(g.gallery, '[]'::jsonb),
           'hero', (select min(v.hero) from vars v where v.product_id = g.id),
           'image', (select coalesce(nullif(v.image_url, ''), v.images ->> 0) from vars v
                      where v.product_id = g.id and (coalesce(v.image_url, '') <> '' or jsonb_array_length(case when jsonb_typeof(v.images) = 'array' then v.images else '[]'::jsonb end) > 0)
                      order by v.rnk nulls last, v.id limit 1),
           'sizes', (select coalesce(jsonb_agg(distinct v.size), '[]'::jsonb) from vars v where v.product_id = g.id and v.size is not null),
           'colours', (select coalesce(jsonb_agg(jsonb_build_object('name', c.colour, 'hex', c.hex, 'cutout', c.cutout,
                          'images', (select coalesce(jsonb_agg(k.u order by k.o, k.u), '[]'::jsonb) from pics k where k.product_id = g.id and k.colour = c.colour))
                          order by c.rnk nulls last, c.firstid), '[]'::jsonb) from cols c where c.product_id = g.id)
         ) order by g.sort_key, g.created_at desc), '[]'::jsonb)
    from goods g;
$function$;

-- wholesale_v2.v2_storefront_layout(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_layout(p_slug text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select coalesce((select s.layout from wholesale_v2.v2_storefronts s
                    where s.id = wholesale_v2.v2__storefront_by_slug(p_slug)), '{}'::jsonb);
$function$;

-- wholesale_v2.v2_storefront_picks(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_picks(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$
declare w text := v2_my_wid(); lst uuid; whole boolean;
begin
  if w is null or not exists (select 1 from v2_storefronts where id = p_id and wid = w) then return null; end if;
  whole := not exists (select 1 from v2_storefront_catalogs where storefront_id = p_id);
  lst := case when whole then (select id from v2_catalogs where wid = w and is_default limit 1) else (select catalog_id from v2_storefront_catalogs where storefront_id = p_id order by sort_order limit 1) end;
  return jsonb_build_object('whole', whole,
    'products', (select coalesce(jsonb_agg(cp.product_id order by cp.highlighted desc, cp.sort_order, cp.added_at), '[]'::jsonb) from v2_catalog_products cp join v2_products p on p.id = cp.product_id and not p.archived where cp.catalog_id = lst),
    'pinned', (select coalesce(jsonb_agg(cp.product_id order by cp.sort_order), '[]'::jsonb) from v2_catalog_products cp where cp.catalog_id = lst and cp.highlighted));
end $function$;

-- wholesale_v2.v2_storefront_preview(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_preview(p_slug text)
 RETURNS TABLE(product_id uuid, name text, category text, image_url text, colours integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select p.id, p.name, p.category,
         (select coalesce(nullif(v.extra_attrs ->> 'heroImage', ''), nullif(v.image_url, ''), v.images ->> 0)      -- 173
            from wholesale_v2.v2_product_variants v
           where v.product_id = p.id
             and (coalesce(v.image_url, '') <> '' or jsonb_array_length(coalesce(v.images, '[]'::jsonb)) > 0)
           order by v.image_url is null, v.id
           limit 1),
         (select count(distinct coalesce(v.extra_attrs ->> 'color', v.extra_attrs ->> 'colour', ''))::integer
            from wholesale_v2.v2_product_variants v where v.product_id = p.id)
    from wholesale_v2.v2_storefronts s
    cross join lateral wholesale_v2.v2__storefront_products(s.id) sp
    join wholesale_v2.v2_products p on p.id = sp.product_id
   where s.id = wholesale_v2.v2__storefront_by_slug(p_slug)
     and s.show_before_approval
   order by sp.sort_key, p.created_at desc
   limit 300;
$function$;

-- wholesale_v2.v2_storefront_product_ids(text,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_product_ids(p_slug text, p_account_id uuid)
 RETURNS TABLE(product_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_id  uuid;
  v_wid text;
  v_any boolean;
begin
  if p_account_id is null then return; end if;
  v_id := wholesale_v2.v2__storefront_by_slug(p_slug);
  if v_id is null then return; end if;
  select s.wid into v_wid from wholesale_v2.v2_storefronts s where s.id = v_id;
  select exists (select 1 from wholesale_v2.v2_storefront_catalogs sc where sc.storefront_id = v_id) into v_any;

  return query
    select distinct r.product_id
      from wholesale_v2.v2_buyer_catalogs(p_account_id) bc
      join wholesale_v2.v2_catalogs c on c.id = bc.id and c.wid = v_wid
      cross join lateral wholesale_v2.v2__catalog_rows(bc.id) r
     where not v_any
        or bc.id in (select sc.catalog_id from wholesale_v2.v2_storefront_catalogs sc
                      where sc.storefront_id = v_id);
end;
$function$;

-- wholesale_v2.v2_storefront_siblings(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_siblings(p_slug text)
 RETURNS TABLE(slug text, name text, hero_url text, hero_media_type text, is_main boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select o.slug, o.name, o.hero_url, o.hero_media_type, o.is_main
    from wholesale_v2.v2_storefronts s
    join wholesale_v2.v2_storefronts o on o.wid = s.wid and o.active and o.id <> s.id
   where s.id = wholesale_v2.v2__storefront_by_slug(p_slug)
   order by o.is_main desc, o.sort_order, o.name;
$function$;

-- wholesale_v2.v2_storefront_slugify(text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_storefront_slugify(p_text text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select nullif(left(btrim(regexp_replace(lower(coalesce(p_text, '')), '[^a-z0-9]+', '-', 'g'), '-'), 60), '');
$function$;

-- wholesale_v2.v2_submit_order(text,text,uuid,jsonb,uuid,uuid,uuid,text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_submit_order(p_wid text, p_buyer_label text, p_location_id uuid, p_lines jsonb, p_client_id uuid DEFAULT NULL::uuid, p_account_id uuid DEFAULT NULL::uuid, p_catalog_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text)
 RETURNS wholesale_v2.v2_orders
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_order wholesale_v2.v2_orders;
  v_line record;
  v_product record;
  v_wholesaler record;
  v_subtotal numeric(12,2) := 0;
  v_line_total numeric(12,2);
  v_unit_price numeric(12,2);
  v_is_reorder boolean;
  v_effective_moq int;
  v_total_qty int := 0;
  v_line_count int;
  v_account wholesale_v2.v2_portal_accounts%rowtype;
  v_pack_line record;
  v_pack wholesale_v2.v2_pack_definitions%rowtype;
  v_mismatch int;
begin
  if p_account_id is not null then
    select * into v_account from v2_portal_accounts
    where id = p_account_id and role = 'buyer' and active = true;
    if v_account.id is null then
      raise exception 'invalid or inactive buyer session -- please log in again';
    end if;
    p_wid := v_account.wid;
    p_client_id := v_account.client_id;
    p_buyer_label := v_account.actor_label;
    if v_account.username = '__store_preview' then      -- 176: View as buyer
      raise exception 'This is your own preview of the store, so the order was not sent.';
    end if;
  -- 143 (S1): no account and no store session = no client. A signed-out
  -- caller naming a client uuid would otherwise be priced as, and file the
  -- order under, a client that is not them.
  elsif not (coalesce(wholesale_v2.v2_is_owner(), false)
             or coalesce(wholesale_v2.v2_my_wid() = p_wid, false)) then
    p_client_id := null;
  end if;

  -- MIGRATION 055. The catalog decides the discount, so a buyer who could name
  -- any catalog id could name the one with the deepest discount and pay it.
  -- The claim is checked against what this account is actually allowed to see,
  -- by the same function that decides what it is shown.
  if p_catalog_id is not null and p_account_id is not null then
    if not exists (
      select 1 from v2_buyer_catalogs(p_account_id) bc where bc.id = p_catalog_id
    ) then
      raise exception 'that catalog is not available to your account';
    end if;
  end if;

  if jsonb_array_length(p_lines) = 0 then
    raise exception 'cannot submit an empty order';
  end if;

  -- Migration 077: this table is "on commit drop", so a second call inside
  -- one transaction would find it still standing. Clearing it first is what
  -- makes the order path callable twice -- and therefore testable at all.
  drop table if exists pg_temp.tmp_order_lines;
  create temporary table tmp_order_lines on commit drop as
  select
    (l->>'variant_id')::uuid as variant_id,
    (l->>'qty')::integer as qty,
    (l->>'reservation_id')::bigint as reservation_id,
    (l->>'pack_id')::uuid as pack_id,
    (l->>'pack_line_id')::uuid as pack_line_id,
    nullif(l->>'pack_qty', '')::integer as pack_qty,
    -- Migration 086: the buyer's per-line note. Rides inside p_lines so
    -- the signature does not change for it. btrim+nullif so that a line
    -- carrying "" or "   " stores NULL rather than a note that renders as
    -- an empty box on the warehouse sheet.
    nullif(btrim(l->>'note'), '') as buyer_note,
    (select vn.path from v2_voice_notes vn where vn.path = l->>'voice' and vn.wid = p_wid) as buyer_voice,      -- 187
    pv.product_id as product_id,
    pv.moq_qty as variant_moq_qty,
    pv.sku as sku
  from jsonb_array_elements(p_lines) l
  join v2_product_variants pv on pv.id = (l->>'variant_id')::uuid;

  select jsonb_array_length(p_lines) into v_line_count;
  if (select count(*) from tmp_order_lines) <> v_line_count then
    raise exception 'one or more order lines reference an unknown product variant';
  end if;

  if exists (
    select 1 from tmp_order_lines
    where (pack_id is null) <> (pack_line_id is null)
  ) then
    raise exception 'malformed pack line: pack_id and pack_line_id must both be supplied';
  end if;

  for v_pack_line in
    select
      pack_line_id,
      (array_agg(pack_id))[1]    as pack_id,
      count(distinct pack_id)    as distinct_pack_ids,
      min(pack_qty)              as pack_qty,
      count(distinct pack_qty)   as distinct_pack_qtys,
      count(*)                   as line_count,
      count(distinct variant_id) as distinct_variants
    from tmp_order_lines
    where pack_line_id is not null
    group by pack_line_id
  loop
    if v_pack_line.distinct_pack_ids <> 1 or v_pack_line.distinct_pack_qtys <> 1 then
      raise exception 'invalid pack line: all lines in one pack must share the same pack and pack quantity';
    end if;

    if v_pack_line.pack_qty is null or v_pack_line.pack_qty < 1 then
      raise exception 'invalid pack line: pack quantity must be 1 or more';
    end if;

    if v_pack_line.line_count <> v_pack_line.distinct_variants then
      raise exception 'invalid pack line: a variant may appear only once per pack line';
    end if;

    select * into v_pack
    from v2_pack_definitions
    where id = v_pack_line.pack_id and wid = p_wid and not archived;

    if not found then
      raise exception 'invalid pack line: pack % does not exist for this wholesaler (or is archived)', v_pack_line.pack_id;
    end if;

    select count(*) into v_mismatch from (
      (
        select variant_id, qty
          from tmp_order_lines
         where pack_line_id = v_pack_line.pack_line_id
        except
        select pc.variant_id, (pc.qty_per_pack * v_pack_line.pack_qty)::int
          from v2_pack_components pc
         where pc.pack_id = v_pack_line.pack_id
      )
      union all
      (
        select pc.variant_id, (pc.qty_per_pack * v_pack_line.pack_qty)::int
          from v2_pack_components pc
         where pc.pack_id = v_pack_line.pack_id
        except
        select variant_id, qty
          from tmp_order_lines
         where pack_line_id = v_pack_line.pack_line_id
      )
    ) diff;

    if v_mismatch > 0 then
      raise exception 'invalid pack line: submitted quantities do not match the composition of pack "%"', v_pack.name;
    end if;
  end loop;

  for v_product in
    select tol.product_id,
           bool_and(tol.pack_line_id is not null) as all_lines_are_pack_lines
      from tmp_order_lines tol
     group by tol.product_id
  loop
    perform v2_enforce_selling_model(
      v_product.product_id,
      v_product.all_lines_are_pack_lines,
      (select name from v2_products where id = v_product.product_id));
  end loop;

  -- Migration 086: notes = the BUYER's order-level note (see the column comment).
  insert into v2_orders (wid, buyer_label, client_id, location_id, status, subtotal, catalog_id, notes, notes_voice)
  values (p_wid, p_buyer_label, p_client_id, p_location_id, 'new', 0, p_catalog_id, nullif(btrim(p_notes), ''),
          (select vn.path from jsonb_array_elements(p_lines) l join v2_voice_notes vn on vn.path = l->>'order_voice' and vn.wid = p_wid limit 1))      -- 187
  returning * into v_order;

  for v_line in
    select tol.*, agg.agg_qty
    from tmp_order_lines tol
    join (select product_id, sum(qty) as agg_qty from tmp_order_lines group by product_id) agg
      on agg.product_id = tol.product_id
  loop
    perform v2_confirm_reservation(v_line.reservation_id, v_order.id, null);

    v_unit_price := v2_effective_unit_price(v_line.product_id, v_line.variant_id, p_client_id, v_line.agg_qty, p_catalog_id);
    if v_unit_price is null then      -- 188
      if current_setting('wholesale.floor_sale', true) = 'on' and exists (select 1 from jsonb_array_elements(p_lines) l where (l->>'variant_id')::uuid = v_line.variant_id and nullif(l->>'sale_price', '') is not null) then
        v_unit_price := 0;      -- the price agreed on the floor is written by _submit_for_client
      else
        raise exception '"%" has no price yet. %', (select name from v2_products where id = v_line.product_id),
          case when current_setting('wholesale.floor_sale', true) = 'on' then 'Put a price on it, or remove it, then send the order again.' else 'Remove it from the cart, or ask the store for its price.' end;
      end if;
    end if;
    v_line_total := v_line.qty * v_unit_price;
    v_subtotal := v_subtotal + v_line_total;

    insert into v2_order_items (order_id, variant_id, qty, unit_price, line_total, pack_id, pack_line_id, pack_qty, buyer_note, buyer_voice)
    values (v_order.id, v_line.variant_id, v_line.qty, v_unit_price, v_line_total, v_line.pack_id, v_line.pack_line_id, v_line.pack_qty, v_line.buyer_note, v_line.buyer_voice);
  end loop;

  update v2_orders set subtotal = v_subtotal, updated_at = now()
  where id = v_order.id
  returning * into v_order;

  return v_order;
end;
$function$;

-- wholesale_v2.v2_submit_signup_request(text,text,text,text,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_submit_signup_request(p_wid text, p_buyer_name text, p_location text, p_volume text, p_sells text, p_phone text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_rl_ok boolean;
  v_st    record;
  v_name  text;
  v_note  text;
  v_ph    text;
begin
  if p_wid is null or not exists (select 1 from v2_wholesalers where wid = p_wid and active = true) then
    return query select false, 'Unknown or inactive wholesaler';
    return;
  end if;
  if p_buyer_name is null or trim(p_buyer_name) = '' then
    return query select false, 'A shop/buyer name is required';
    return;
  end if;

  v_ph := wholesale_v2.v2_normalise_channel('phone', p_phone);
  if v_ph is null then
    return query select false,
      'A phone number is required. It is the only way they can send you your login — nothing is emailed.';
    return;
  end if;

  v_name := trim(p_buyer_name);
  v_note := nullif(btrim(coalesce(p_sells,'')), '');

  select * into v_st
    from wholesale_v2.v2_access_reapply_standing(null, p_wid, v_name, p_phone);

  if v_st.state = 'pending' then
    return query select false, 'You have already asked this wholesaler. They have your request.'; return;
  end if;

  if v_st.state = 'approved' then
    return query select false, 'This shop was approved already. Sign in, or ask the wholesaler to check your login.'; return;
  end if;

  if v_st.state = 'blocked' then
    return query select false, coalesce(v_st.advice,
      'Applying again will not help here — contact the store directly.'); return;
  end if;

  if v_st.state = 'exhausted' then
    return query select false,
      'This shop has asked ' || v_st.attempts_used ||
      ' times and been turned down. Another request will not be read differently — talk to them directly instead.'; return;
  end if;

  if v_st.state = 'wait' then
    return query select false,
      'This shop can ask again on ' || to_char(v_st.next_at, 'FMDD Mon YYYY') || '. ' ||
      coalesce(v_st.advice, 'Nothing is lost — the wholesaler can still see the earlier request.'); return;
  end if;

  if v_st.needs_note and (v_note is null or length(v_note) < 10) then
    return query select false,
      'Say a line or two about what you sell before asking again. ' ||
      coalesce(v_st.advice, 'The same request sent twice gets the same answer.'); return;
  end if;

  if v_st.needs_note and v_note is not null and v_st.last_note is not null
     and lower(regexp_replace(v_note, '\s+', ' ', 'g'))
       = lower(regexp_replace(v_st.last_note, '\s+', ' ', 'g')) then
    return query select false,
      'That is word for word what was sent last time, and it was turned down. Tell them something they did not have.'; return;
  end if;

  v_rl_ok := v2_rate_limit_check('signup_request|' || p_wid, 30, 3600);
  if not v_rl_ok then
    return query select false, 'Too many requests for this wholesaler right now -- please try again later';
    return;
  end if;

  insert into v2_signup_requests
    (wid, buyer_name, location, volume, sells, status, supersedes, attempt, phone)
  values (p_wid, v_name, p_location, p_volume, p_sells, 'pending',
          v_st.latest_id, greatest(1, coalesce(v_st.next_attempt, 1)), btrim(p_phone));

  return query select true, '';
end;
$function$;

-- wholesale_v2.v2_sync_client_active()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sync_client_active()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if tg_op = 'INSERT' then
    new.active := (new.status = 'active');
    return new;
  end if;

  if new.status is distinct from old.status then
    new.active := (new.status = 'active');
  elsif new.active is distinct from old.active then
    new.status := case when new.active then 'active'::wholesale_v2.v2_client_status
                       else 'archived'::wholesale_v2.v2_client_status end;
  end if;
  return new;
end;
$function$;

-- wholesale_v2.v2_sync_series_pack(uuid)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_sync_series_pack(p_product_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_pack uuid;
  v_wid  text;
  v_name text;
begin
  select wid, name into v_wid, v_name
    from wholesale_v2.v2_products
   where id = p_product_id and selling_model = 'series' and not archived;

  -- Not a series (any more). Archive a generated pack if one is left behind,
  -- but never touch a pack a human built -- source tells them apart, which is
  -- exactly why 029 added the column.
  if v_wid is null then
    update wholesale_v2.v2_pack_definitions
       set archived = true
     where product_id = p_product_id and source = 'series' and not archived;
    return;
  end if;

  select id into v_pack
    from wholesale_v2.v2_pack_definitions
   where product_id = p_product_id and source = 'series' and not archived
   limit 1;

  if v_pack is null then
    insert into wholesale_v2.v2_pack_definitions (product_id, wid, name, color, source)
    values (p_product_id, v_wid, v_name || ' — Full series', null, 'series')
    returning id into v_pack;
  end if;

  -- Every live variant, one unit each -- 029's definition, kept true as
  -- variants are added or archived rather than frozen at creation time.
  insert into wholesale_v2.v2_pack_components (pack_id, variant_id, qty_per_pack)
  select v_pack, v.id, 1
    from wholesale_v2.v2_product_variants v
   where v.product_id = p_product_id and not v.archived
     and not exists (select 1 from wholesale_v2.v2_pack_components c
                      where c.pack_id = v_pack and c.variant_id = v.id);

  delete from wholesale_v2.v2_pack_components c
   using wholesale_v2.v2_product_variants v
   where c.pack_id = v_pack and v.id = c.variant_id and v.archived;
end;
$function$;

-- wholesale_v2.v2_team_sales_rights()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_team_sales_rights()
 RETURNS TABLE(id uuid, username text, actor_label text, active boolean, allow_price_changes boolean, max_discount_pct numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
  select a.id, a.username, a.actor_label, a.active, a.allow_price_changes, a.max_discount_pct
  from v2_portal_accounts a
  where a.role = 'sales' and a.wid = wholesale_v2.v2_my_wid()
  order by a.actor_label;
$function$;

-- wholesale_v2.v2_tier_default_name(smallint,text)   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_tier_default_name(p_tier smallint, p_lang text DEFAULT 'en'::text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_lang when 'ar' then (array['برونزي','فضي','ذهبي','بلاتيني','ماسي'])[p_tier]
                     else (array['Bronze','Silver','Gold','Platinum','Diamond'])[p_tier] end;
$function$;

-- wholesale_v2.v2_token_discount_pct(text,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_token_discount_pct(p_token text, p_account_id uuid DEFAULT NULL::uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid    text;
  v_client uuid;
begin
  -- Unchanged: resolve through v2_catalog_by_token so the link's own rules --
  -- public or login-required, active, not a made-up token -- still decide
  -- whether this call answers at all.
  -- r.wid, not r.wholesaler_wid: v2_catalog_by_token returns the store's id as
  -- `wid` and the store's NAME as `wholesaler_name`. The first draft of this
  -- migration guessed `wholesaler_wid`, applied without complaint (PL/pgSQL
  -- does not resolve a column reference until the statement runs) and only
  -- failed the first time a real token was priced. checks/check_one_price_per_buyer.sql
  -- assertion 7 is what caught it -- the DO block at the foot of this file did
  -- not, because it prices through the two SHELF functions and never the token.
  select r.wid into v_wid
    from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) r
   where r.status = 'ok';
  if v_wid is null then
    return 0;
  end if;

  if p_account_id is not null then
    select a.client_id into v_client from wholesale_v2.v2_portal_accounts a
     where a.id = p_account_id and a.role in ('buyer','sales') and a.active;
  end if;

  return wholesale_v2.v2_store_discount_pct(v_wid, v_client);
end;
$function$;

-- wholesale_v2.v2_transfer_stock(uuid,uuid,uuid,integer,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_transfer_stock(p_variant_id uuid, p_from_location uuid, p_to_location uuid, p_qty integer, p_note text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, error text, from_on_hand integer, to_on_hand integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_wid text; v_from_wid text; v_to_wid text;
  v_on_hand int; v_reserved int; v_avail int;
  v_from_row wholesale_v2.v2_inventory_balances;
  v_to_row   wholesale_v2.v2_inventory_balances;
begin
  if p_qty is null or p_qty <= 0 then
    return query select false, 'Enter how many units to move.', null::int, null::int; return;
  end if;
  if p_from_location = p_to_location then
    return query select false, 'Pick two different locations.', null::int, null::int; return;
  end if;

  select p.wid into v_wid
    from wholesale_v2.v2_product_variants v
    join wholesale_v2.v2_products p on p.id = v.product_id
   where v.id = p_variant_id;
  if v_wid is null then
    return query select false, 'That product variant does not exist, or belongs to a different wholesaler.', null::int, null::int; return;
  end if;

  perform wholesale_v2.v2_require_owner_or_own(v_wid);

  select l.wid into v_from_wid from wholesale_v2.v2_locations l where l.id = p_from_location and not l.archived;
  select l.wid into v_to_wid   from wholesale_v2.v2_locations l where l.id = p_to_location   and not l.archived;
  if v_from_wid is null or v_to_wid is null then
    return query select false, 'One of those locations does not exist, or is archived.', null::int, null::int; return;
  end if;
  if v_from_wid is distinct from v_wid or v_to_wid is distinct from v_wid then
    return query select false, 'Those locations belong to a different wholesaler.', null::int, null::int; return;
  end if;

  -- (064) Release dead holds BEFORE reading the counter, or a closed tab can
  -- veto a warehouse transfer indefinitely.
  perform wholesale_v2.v2_release_expired_holds_for(p_variant_id, p_from_location);

  select b.qty_on_hand, b.qty_reserved into v_on_hand, v_reserved
    from wholesale_v2.v2_inventory_balances b
   where b.variant_id = p_variant_id and b.location_id = p_from_location
   for update;

  if v_on_hand is null then
    return query select false, 'There is no stock of that variant at the source location.', null::int, null::int; return;
  end if;

  v_avail := v_on_hand - coalesce(v_reserved, 0);
  if v_avail < p_qty then
    return query select false, format(
      'Only %s available to move (%s on hand, %s reserved for open carts).',
      v_avail, v_on_hand, coalesce(v_reserved, 0)), null::int, null::int;
    return;
  end if;

  v_from_row := wholesale_v2.v2_decrement_stock(
    p_variant_id, p_from_location, p_qty, 'transfer_out', 'transfer', null, auth.uid(),
    coalesce(p_note, 'Transfer out'));
  if v_from_row is null then
    raise exception 'Transfer failed while removing stock from the source location';
  end if;

  insert into wholesale_v2.v2_inventory_balances (variant_id, location_id, qty_on_hand, qty_reserved, updated_at)
  values (p_variant_id, p_to_location, p_qty, 0, now())
  on conflict (variant_id, location_id)
    do update set qty_on_hand = v2_inventory_balances.qty_on_hand + excluded.qty_on_hand,
                  updated_at = now()
  returning * into v_to_row;

  insert into wholesale_v2.v2_inventory_movements
    (variant_id, location_id, movement_type, qty_delta, reference_type, reference_id, actor_id, note)
  values (p_variant_id, p_to_location, 'transfer_in', p_qty, 'transfer', null, auth.uid(),
          coalesce(p_note, 'Transfer in'));

  return query select true, ''::text, v_from_row.qty_on_hand, v_to_row.qty_on_hand;
end; $function$;

-- wholesale_v2.v2_unban_client(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_unban_client(p_client_id uuid, p_note text DEFAULT NULL::text)
 RETURNS TABLE(ok boolean, msg text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  v_client wholesale_v2.v2_clients%rowtype;
  v_actor  text;
begin
  select * into v_client from wholesale_v2.v2_clients where id = p_client_id;
  if v_client.id is null then
    return query select false, 'No such client.'; return;
  end if;

  if not (wholesale_v2.v2_is_owner() or wholesale_v2.v2_my_wid() = v_client.wid) then
    return query select false, 'Not your client.'; return;
  end if;

  if not wholesale_v2.v2_is_client_banned(v_client.wid, p_client_id) then
    return query select false, 'This client is not banned.'; return;
  end if;

  v_actor := coalesce(wholesale_v2.v2_my_wid(), 'owner');

  update wholesale_v2.v2_client_bans
     set reversed_at = now(), reversed_by = v_actor,
         reversal_note = nullif(btrim(coalesce(p_note,'')), '')
   where wid = v_client.wid and client_id = p_client_id and reversed_at is null;

  update wholesale_v2.v2_clients set status = 'active', updated_at = now() where id = p_client_id;

  update wholesale_v2.v2_portal_accounts
     set active = true, updated_at = now()
   where client_id = p_client_id and wid = v_client.wid;

  insert into wholesale_v2.v2_audit_log (actor_label, action, target_type, target_id, details)
  values (v_actor, 'client_unbanned', 'client', p_client_id::text,
          jsonb_build_object('note', p_note, 'wid', v_client.wid));

  return query select true, 'Client unbanned.';
end;
$function$;

-- wholesale_v2.v2_undo_pick_item(uuid,text)   rights: {=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_undo_pick_item(p_order_id uuid, p_code text)
 RETURNS wholesale_v2.v2_order_pick_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2'
AS $function$
declare
  v_variant_id uuid;
  v_pick v2_order_pick_items;
begin
  select id into v_variant_id from v2_product_variants where barcode = p_code limit 1;
  if v_variant_id is null then
    select id into v_variant_id from v2_product_variants where sku = p_code limit 1;
  end if;

  if v_variant_id is null then
    raise exception 'No SKU or barcode matches "%"', p_code;
  end if;

  select * into v_pick from v2_order_pick_items
    where order_id = p_order_id and variant_id = v_variant_id and picked_qty > 0
    order by updated_at desc
    limit 1
    for update;

  if v_pick is null then
    raise exception 'Nothing picked yet for this SKU on this order';
  end if;

  update v2_order_pick_items
    set picked_qty = picked_qty - 1, updated_at = now()
    where id = v_pick.id
    returning * into v_pick;

  return v_pick;
end;
$function$;

-- wholesale_v2.v2_variant_normalise_tg()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_variant_normalise_tg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare s record;
begin
  new.colour_family := wholesale_v2.v2_normalise_attribute('colour', new.extra_attrs->>'color');
  select * into s from wholesale_v2.v2_size_shape(new.extra_attrs->>'size');
  new.size_system := s.system;
  new.size_rank   := s.rank;
  return new;
end;
$function$;

-- wholesale_v2.v2_voice_open(text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_voice_open(p_path text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'pg_temp'
AS $function$ select exists (select 1 from wholesale_v2.v2_voice_notes v where v.path = p_path and v.created_at > now() - interval '20 minutes') $function$;

-- wholesale_v2.v2_voice_ticket(uuid,text)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_voice_ticket(p_account_id uuid DEFAULT NULL::uuid, p_ext text DEFAULT 'webm'::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'extensions', 'pg_temp'
AS $function$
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

-- wholesale_v2.v2_wa_audience(text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_wa_audience(p_kind text DEFAULT 'all'::text)
 RETURNS TABLE(id uuid, shop_name text, owner_name text, phone text, buyer_kind text, language text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select c.id, c.shop_name, c.owner_name, c.phone, c.buyer_kind, lower(coalesce(c.language, ''))
  from v2_clients c
  where c.wid = v2_wa_owner_wid()
    and c.status::text = 'active'
    and coalesce(c.active, true)
    and length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) >= 7
    and (coalesce(p_kind, 'all') = 'all'
         or (p_kind = 'trader'   and c.buyer_kind = 'trader')
         or (p_kind = 'customer' and coalesce(c.buyer_kind, '') <> 'trader'))
  order by c.shop_name;
$function$;

-- wholesale_v2.v2_wa_log_share(integer,integer,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_wa_log_share(p_items integer, p_photos integer, p_how text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare w text := v2_wa_owner_wid(); out_id bigint;
begin
  insert into v2_integration_events (wid, integration_type, event_type, direction, status, detail)
    values (w, 'whatsapp', 'share_photos', 'outbound', 'success',
            format('%s product(s), %s photo(s) handed to WhatsApp as %s', greatest(p_items, 0), greatest(p_photos, 0), left(coalesce(p_how, ''), 40)))
    returning id into out_id;
  return out_id;
end $function$;

-- wholesale_v2.v2_wa_my_settings()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_wa_my_settings()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  w text := v2_wa_owner_wid();
  s v2_wa_settings;
  i v2_integration_settings;
begin
  select * into s from v2_wa_settings where wid = w;
  select * into i from v2_integration_settings where wid = w and integration_type = 'whatsapp';
  return jsonb_build_object(
    'buyer_messages',          coalesce(s.buyer_messages, false),
    'order_template',          coalesce(s.order_template, ''),
    'order_template_lang',     coalesce(s.order_template_lang, 'ar'),
    'broadcast_template',      coalesce(s.broadcast_template, ''),
    'broadcast_template_lang', coalesce(s.broadcast_template_lang, 'ar'),
    'broadcast_has_image',     coalesce(s.broadcast_has_image, true),
    'broadcast_name_param',    coalesce(s.broadcast_name_param, false),
    'cost_marketing',          coalesce(s.cost_marketing, 0.0392),
    'cost_utility',            coalesce(s.cost_utility, 0.0091),
    'enabled',                 coalesce(i.enabled, false),
    'phone_number_id',         coalesce(i.config->>'phone_number_id', ''),
    'notify_phone',            coalesce(i.config->>'notify_phone', ''),
    'has_token',               coalesce(v2_has_integration_secret(w, 'whatsapp', 'access_token'), false),
    'store_name',              (select name from v2_wholesalers where wid = w)
  );
end $function$;

-- wholesale_v2.v2_wa_owner_wid()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_wa_owner_wid()
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare w text;
begin
  if coalesce(v2_my_role(), '') <> 'wholesaler' then
    raise exception 'only the store owner can do this' using errcode = '42501';
  end if;
  w := v2_my_wid();
  if w is null then raise exception 'no store on this login' using errcode = '42501'; end if;
  return w;
end $function$;

-- wholesale_v2.v2_wa_preset_delete(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_wa_preset_delete(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare w text := v2_wa_owner_wid();
begin
  delete from v2_wa_presets where id = p_id and wid = w;
  return found;
end $function$;

-- wholesale_v2.v2_wa_preset_save(uuid,text,text)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_wa_preset_save(p_id uuid, p_title text, p_body text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare w text := v2_wa_owner_wid(); out_id uuid;
begin
  if coalesce(trim(p_body), '') = '' then raise exception 'the message is empty'; end if;
  if length(p_body) > 4000 then raise exception 'the message is too long (WhatsApp allows 4,096 characters)'; end if;
  if p_id is null then
    if (select count(*) from v2_wa_presets where wid = w) >= 50 then raise exception 'you already have 50 saved messages'; end if;
    insert into v2_wa_presets (wid, title, body)
      values (w, left(coalesce(nullif(trim(p_title), ''), left(trim(p_body), 40)), 80), p_body)
      returning id into out_id;
  else
    update v2_wa_presets set title = left(coalesce(nullif(trim(p_title), ''), title), 80), body = p_body
      where id = p_id and wid = w returning id into out_id;
    if out_id is null then raise exception 'that saved message is not yours' using errcode = '42501'; end if;
  end if;
  return out_id;
end $function$;

-- wholesale_v2.v2_wa_presets_list()   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_wa_presets_list()
 RETURNS TABLE(id uuid, title text, body text, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
  select p.id, p.title, p.body, p.created_at
  from v2_wa_presets p
  where p.wid = v2_wa_owner_wid()
  order by p.created_at desc;
$function$;

-- wholesale_v2.v2_wa_save_settings(jsonb)   rights: {postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_wa_save_settings(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare
  w text := v2_wa_owner_wid();
  cfg jsonb := '{}'::jsonb;
begin
  insert into v2_wa_settings (wid) values (w) on conflict (wid) do nothing;
  update v2_wa_settings set
    buyer_messages          = coalesce((p->>'buyer_messages')::boolean, buyer_messages),
    order_template          = case when p ? 'order_template' then nullif(trim(p->>'order_template'), '') else order_template end,
    order_template_lang     = coalesce(nullif(trim(p->>'order_template_lang'), ''), order_template_lang),
    broadcast_template      = case when p ? 'broadcast_template' then nullif(trim(p->>'broadcast_template'), '') else broadcast_template end,
    broadcast_template_lang = coalesce(nullif(trim(p->>'broadcast_template_lang'), ''), broadcast_template_lang),
    broadcast_has_image     = coalesce((p->>'broadcast_has_image')::boolean, broadcast_has_image),
    broadcast_name_param    = coalesce((p->>'broadcast_name_param')::boolean, broadcast_name_param),
    cost_marketing          = coalesce(least(greatest((p->>'cost_marketing')::numeric, 0), 5), cost_marketing),
    cost_utility            = coalesce(least(greatest((p->>'cost_utility')::numeric, 0), 5), cost_utility),
    updated_at              = now()
  where wid = w;

  if p ? 'phone_number_id' then cfg := cfg || jsonb_build_object('phone_number_id', regexp_replace(coalesce(p->>'phone_number_id', ''), '\D', '', 'g')); end if;
  if p ? 'notify_phone'    then cfg := cfg || jsonb_build_object('notify_phone',    regexp_replace(coalesce(p->>'notify_phone', ''),    '\D', '', 'g')); end if;
  if cfg <> '{}'::jsonb or p ? 'enabled' then
    insert into v2_integration_settings (wid, integration_type, enabled, config)
      values (w, 'whatsapp', coalesce((p->>'enabled')::boolean, false), cfg)
    on conflict (wid, integration_type) do update set
      config     = coalesce(v2_integration_settings.config, '{}'::jsonb) || excluded.config,
      enabled    = coalesce((p->>'enabled')::boolean, v2_integration_settings.enabled),
      updated_at = now();
  end if;
  return v2_wa_my_settings();
end $function$;

-- wholesale_v2.v2_warehouse_order(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_warehouse_order(p_staff_id uuid, p_order_id uuid)
 RETURNS TABLE(order_item_id bigint, variant_id uuid, product_name text, sku text, colour text, colour_hex text, size text, qty integer, picked_qty integer, pack_id uuid, pack_qty integer, buyer_note text, fulfil_note text, image_url text, qty_on_hand integer, barcode text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text; v_loc uuid;
begin
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, 'warehouse');
  if v_wid is null then return; end if;

  select o.location_id into v_loc
    from wholesale_v2.v2_orders o
    join wholesale_v2.v2_order_desk_assignments a
      on a.order_id = o.id and a.desk = 'warehouse'
   where o.id = p_order_id and o.wid = v_wid and a.wid = v_wid
     and a.state in ('sent','accepted','done');
  if not found then return; end if;

  return query
  select
    i.id,
    i.variant_id,
    coalesce(p.name, 'Product'),
    v.sku,
    nullif(v.extra_attrs->>'color',''),
    nullif(v.extra_attrs->>'colorHex',''),
    nullif(v.extra_attrs->>'size',''),
    i.qty,
    coalesce(pk.picked_qty, 0),
    i.pack_id,
    i.pack_qty,
    i.buyer_note,
    i.fulfil_note,
    coalesce(v.image_url, (case when jsonb_typeof(to_jsonb(v.images)) = 'array'
                                then (to_jsonb(v.images)->>0) else null end)),
    coalesce(b.qty_on_hand, 0),
    v.barcode
  from wholesale_v2.v2_order_items i
  join wholesale_v2.v2_product_variants v on v.id = i.variant_id
  left join wholesale_v2.v2_products p on p.id = v.product_id
  left join wholesale_v2.v2_order_pick_items pk
         on pk.order_id = i.order_id and pk.order_item_id = i.id
  left join wholesale_v2.v2_inventory_balances b
         on b.variant_id = i.variant_id and b.location_id = v_loc
  where i.order_id = p_order_id
  order by coalesce(p.name,''), nullif(v.extra_attrs->>'color',''), i.id;
end;
$function$;

-- wholesale_v2.v2_warehouse_order_head(uuid,uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_warehouse_order_head(p_staff_id uuid, p_order_id uuid)
 RETURNS TABLE(order_id uuid, reference text, buyer_label text, placed_at timestamp with time zone, state text, order_note text, fulfil_note text, location_name text, return_reason text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text;
begin
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, 'warehouse');
  if v_wid is null then return; end if;
  return query
  select o.id, upper(substr(o.id::text,1,8)), o.buyer_label, o.created_at,
         a.state, o.notes, o.fulfil_note, l.name, a.return_reason
    from wholesale_v2.v2_orders o
    join wholesale_v2.v2_order_desk_assignments a
      on a.order_id = o.id and a.desk='warehouse' and a.wid = v_wid
    left join wholesale_v2.v2_locations l on l.id = o.location_id
   where o.id = p_order_id and o.wid = v_wid;
end;
$function$;

-- wholesale_v2.v2_warehouse_queue(uuid)   rights: {postgres=X/postgres,authenticated=X/postgres,anon=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_warehouse_queue(p_staff_id uuid)
 RETURNS TABLE(order_id uuid, reference text, buyer_label text, placed_at timestamp with time zone, state text, sent_at timestamp with time zone, line_count integer, unit_count integer, picked_count integer, has_fulfil_note boolean, has_buyer_note boolean, location_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
declare v_wid text;
begin
  v_wid := wholesale_v2.v2_staff_wid(p_staff_id, 'warehouse');
  if v_wid is null then return; end if;

  return query
  select
    o.id,
    upper(substr(o.id::text, 1, 8)),
    o.buyer_label,
    o.created_at,
    a.state,
    a.sent_at,
    (select count(*)::integer from wholesale_v2.v2_order_items i where i.order_id = o.id),
    (select coalesce(sum(i.qty),0)::integer from wholesale_v2.v2_order_items i where i.order_id = o.id),
    (select coalesce(sum(p.picked_qty),0)::integer from wholesale_v2.v2_order_pick_items p where p.order_id = o.id),
    coalesce(trim(o.fulfil_note),'') <> ''
      or exists (select 1 from wholesale_v2.v2_order_items i
                  where i.order_id = o.id and coalesce(trim(i.fulfil_note),'') <> ''),
    coalesce(trim(o.notes),'') <> ''
      or exists (select 1 from wholesale_v2.v2_order_items i
                  where i.order_id = o.id and coalesce(trim(i.buyer_note),'') <> ''),
    l.name
  from wholesale_v2.v2_order_desk_assignments a
  join wholesale_v2.v2_orders o on o.id = a.order_id
  left join wholesale_v2.v2_locations l on l.id = o.location_id
  where a.wid = v_wid
    and a.desk = 'warehouse'
    and a.state in ('sent','accepted')
  order by a.sent_at asc;
end;
$function$;

-- wholesale_v2.v2_wholesaler_default_catalog()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_wholesaler_default_catalog()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  insert into wholesale_v2.v2_catalogs (wid, name, description, is_default, active)
  values (new.wid, 'Main Catalog',
          'Everything you sell. Created automatically so nothing was left unfiled.',
          true, true)
  on conflict do nothing;
  return new;
end;
$function$;

-- wholesale_v2.v2_wholesaler_gets_main_storefront()   rights: {=X/postgres,postgres=X/postgres,authenticated=X/postgres}
CREATE OR REPLACE FUNCTION wholesale_v2.v2_wholesaler_gets_main_storefront()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'wholesale_v2', 'public'
AS $function$
begin
  perform wholesale_v2.v2_ensure_main_storefront(new.wid);
  return new;
end;
$function$;

