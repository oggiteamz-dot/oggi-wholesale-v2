-- 164 — A link that lets a new wholesaler join by themselves (Desk #901, Dec 16 2026)
--
-- Hadi: "a way for me to send them a link for them to join and they set the username and password."
-- The owner makes a link (Wholesalers > Send a join link); the wholesaler opens /estalon/#/join/<code>, picks a username
-- and a password, and their store + Estalon account are made together, with one login.
--   * one use, 7 days, can be cancelled; only the SHA-256 of the code is stored
--   * it can only MAKE one new store. It never touches a login that already exists
--   * the store starts with the monthly Estalon item limit chosen on the link
--
-- v2_create_wholesaler keeps its owner-only door. Its body moves, unchanged, into _create_wholesaler (nobody can call that from
-- outside), so the owner's form and the link make a store in exactly the same way.

do $mig$
declare d text; chk text := $c$  if not wholesale_v2.v2_is_owner() then
    return query select false, 'Only the owner can create a wholesaler', null::text, null::text;
    return;
  end if;
$c$; hd text := 'FUNCTION wholesale_v2.v2_create_wholesaler(';
begin
  if to_regprocedure('wholesale_v2._create_wholesaler(text,text,text,text,text,text,text,text,text,text[],text)') is not null then return; end if;
  d := pg_get_functiondef('wholesale_v2.v2_create_wholesaler(text,text,text,text,text,text,text,text,text,text[],text)'::regprocedure);
  if (length(d) - length(replace(d, chk, ''))) <> length(chk) or (length(d) - length(replace(d, hd, ''))) <> length(hd) then
    raise exception '164: v2_create_wholesaler is not as expected';
  end if;
  execute replace(replace(d, chk, ''), hd, 'FUNCTION wholesale_v2._create_wholesaler(');
end $mig$;
revoke all on function wholesale_v2._create_wholesaler(text,text,text,text,text,text,text,text,text,text[],text) from public, anon, authenticated;

create or replace function wholesale_v2.v2_create_wholesaler(p_handle text, p_brand text, p_password text, p_name text default null, p_industry text default null,
  p_location text default null, p_phone text default null, p_email text default null, p_currency text default '$', p_categories text[] default '{}', p_notes text default null)
returns table(ok boolean, error text, wid text, login_email text)
language plpgsql security definer set search_path to 'wholesale_v2', 'public', 'extensions' as $f$
begin
  if not wholesale_v2.v2_is_owner() then
    return query select false, 'Only the owner can create a wholesaler', null::text, null::text;
    return;
  end if;
  return query select c.ok, c.error, c.wid, c.login_email
    from wholesale_v2._create_wholesaler(p_handle, p_brand, p_password, p_name, p_industry, p_location, p_phone, p_email, p_currency, p_categories, p_notes) c;
end $f$;

create table if not exists wholesale_v2.v2_store_links (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  brand text not null,
  monthly_items integer not null default 20 check (monthly_items between 0 and 500),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_wid text,
  cancelled_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table wholesale_v2.v2_store_links enable row level security;
revoke all on wholesale_v2.v2_store_links from public, anon, authenticated;

create or replace function wholesale_v2.v2_store_link_make(p_brand text, p_monthly_items integer default 20)
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp' as $f$
declare c text := encode(extensions.gen_random_bytes(20), 'hex'); b text := left(btrim(coalesce(p_brand, '')), 60); e timestamptz := now() + interval '7 days';
begin
  if not wholesale_v2.v2_is_owner() then raise exception 'not_owner'; end if;
  if b = '' then return jsonb_build_object('ok', false, 'error', 'brand'); end if;
  insert into wholesale_v2.v2_store_links (token_hash, brand, monthly_items, expires_at, created_by)
  values (encode(extensions.digest(c, 'sha256'), 'hex'), b, least(greatest(coalesce(p_monthly_items, 20), 0), 500), e, auth.uid());
  return jsonb_build_object('ok', true, 'code', c, 'expires_at', e);
end $f$;

create or replace function wholesale_v2.v2_store_links_list()
returns jsonb language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
begin
  if not wholesale_v2.v2_is_owner() then raise exception 'not_owner'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'brand', l.brand, 'items', l.monthly_items, 'wid', l.used_wid, 'expires_at', l.expires_at,
      'state', case when l.used_at is not null then 'joined' when l.cancelled_at is not null then 'cancelled' when l.expires_at <= now() then 'expired' else 'waiting' end)
      order by l.created_at desc) from (select * from wholesale_v2.v2_store_links order by created_at desc limit 20) l), '[]'::jsonb);
end $f$;

create or replace function wholesale_v2.v2_store_link_cancel(p_id uuid)
returns boolean language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
begin
  if not wholesale_v2.v2_is_owner() then raise exception 'not_owner'; end if;
  update wholesale_v2.v2_store_links set cancelled_at = now() where id = p_id and used_at is null and cancelled_at is null;
  return found;
end $f$;

create or replace function wholesale_v2.v2_store_link_peek(p_code text)
returns jsonb language sql stable security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp' as $f$
  select coalesce((select jsonb_build_object('ok', true, 'brand', l.brand) from wholesale_v2.v2_store_links l
     where l.token_hash = encode(extensions.digest(coalesce(p_code, ''), 'sha256'), 'hex')
       and l.used_at is null and l.cancelled_at is null and l.expires_at > now()), jsonb_build_object('ok', false))
$f$;

create or replace function wholesale_v2.v2_store_link_join(p_code text, p_username text, p_password text)
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp' as $f$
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
end $f$;

revoke all on function wholesale_v2.v2_store_link_make(text, integer), wholesale_v2.v2_store_links_list(), wholesale_v2.v2_store_link_cancel(uuid),
  wholesale_v2.v2_store_link_peek(text), wholesale_v2.v2_store_link_join(text, text, text) from public, anon;
grant execute on function wholesale_v2.v2_store_link_make(text, integer), wholesale_v2.v2_store_links_list(), wholesale_v2.v2_store_link_cancel(uuid) to authenticated;
grant execute on function wholesale_v2.v2_store_link_peek(text), wholesale_v2.v2_store_link_join(text, text, text) to anon, authenticated;
