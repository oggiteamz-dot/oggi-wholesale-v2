-- =============================================================================
-- 186 — ONE DOOR, A LINK FOR EACH ROLE, SIGN-IN DETAILS THE OWNER CAN SEND AGAIN
-- Desk #963, 18 Dec 2026, from the Dec 18 meeting (asked about ten times).
-- =============================================================================
-- WHAT WAS WRONG, from the logs of that meeting:
--   * the buyer sign-in asked for a PHONE; the invitation and "Add a client" both
--     hand out a USERNAME. "zahed1" and "zahed2" were typed there, refused twice each.
--   * the open store link answered "you already shop here" to anybody who typed a
--     known phone number, and signed them in as that shop WITHOUT its password.
--   * one phone number could hold one account per store, so a second shop of the same
--     owner was never made.
--   * a salesperson had no link at all, and nobody's details could be sent again.
-- WHAT IS HERE:
--   v2_sign_in            username, phone or email + password, buyers and salespeople
--   v2_access_links       role links (owner, salesperson) and personal sign-in links
--   v2_person_for_signup  a phone number is not proof of who you are
-- =============================================================================

create table if not exists wholesale_v2.v2_access_links (
  id uuid primary key default gen_random_uuid(),
  wid text not null references wholesale_v2.v2_wholesalers(wid) on delete cascade,
  kind text not null check (kind in ('role','account')),
  role text not null check (role in ('owner','sales','buyer')),
  account_id uuid references wholesale_v2.v2_portal_accounts(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(16), 'hex'),
  sets_password boolean not null default false,
  max_uses integer not null default 1,
  uses integer not null default 0,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  check ((kind = 'account') = (account_id is not null))
);
create index if not exists v2_access_links_wid_idx on wholesale_v2.v2_access_links (wid, kind, role) where revoked_at is null;
create index if not exists v2_access_links_account_idx on wholesale_v2.v2_access_links (account_id) where revoked_at is null;
alter table wholesale_v2.v2_access_links enable row level security;
revoke all on wholesale_v2.v2_access_links from public, anon, authenticated;
comment on table wholesale_v2.v2_access_links is 'Desk #963: links that let a person in. Only the functions of migration 186 read or write it.';

alter table wholesale_v2.v2_signup_requests add column if not exists username text;
create index if not exists v2_clients_phone_key_idx on wholesale_v2.v2_clients (wholesale_v2.v2_normalise_channel('phone', phone)) where phone is not null;
create index if not exists v2_portal_accounts_username_idx on wholesale_v2.v2_portal_accounts (lower(username));

-- --------------------------------------------------------------------- one door
create or replace function wholesale_v2.v2_sign_in(p_id text, p_password text, p_wid text default null)
returns table(status text, role text, account_id uuid, client_id uuid, wid text, wholesaler_name text, shop_name text, discount_pct numeric, actor_label text)
language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
#variable_conflict use_column
declare
  v_id text := lower(btrim(coalesce(p_id, '')));
  v_phone text := case when v_id ~ '^[0-9+ ()./-]{6,}$' then v2_normalise_channel('phone', v_id) end;
  v_key text := 'door|' || coalesce(v_phone, v_id);
  v_row wholesale_v2.v2_login_throttle%rowtype; a record; v_hits integer := 0;
begin
  if v_id = '' or coalesce(p_password, '') = '' or length(v_id) > 120 or octet_length(p_password) > 200 then return; end if;
  select * into v_row from v2_login_throttle t where t.key = v_key for update;
  if v_row.locked_until is not null and v_row.locked_until > now() then
    return query select 'locked'::text, null::text, null::uuid, null::uuid, null::text, null::text, null::text, null::numeric, null::text; return;
  end if;
  if v_row.key is not null and v_row.window_start < now() - interval '15 minutes' then
    update v2_login_throttle t set fails = 0, window_start = now(), locked_until = null where t.key = v_key;
  end if;

  -- Every account this name or number could mean. Capped: each one costs a password check.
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
              or (position('@' in v_id) > 0 and lower(btrim(c.email)) = v_id))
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
    -- Signed up, not let in yet: say so instead of "wrong password".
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

-- ------------------------------------------- who is this, when all we have is a phone
-- A phone number typed on a page proves nothing. The person already known by it is used only when the password
-- proves it and they are not in this store yet. Everybody else becomes their own person, and still signs in with
-- the phone, because v2_sign_in reads the number on the shop's own record.
create or replace function wholesale_v2.v2_person_for_signup(p_phone text, p_name text, p_password text, p_wid text)
returns uuid language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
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
revoke all on function wholesale_v2.v2_person_for_signup(text,text,text,text) from public, anon, authenticated;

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
  values (v_wid, 'buyer', v_user, extensions.crypt(v_pass, extensions.gen_salt('bf')), v_client_id, btrim(p_owner_name), true)
  returning id into v_account_id;

  insert into wholesale_v2.v2_audit_log (actor_label, action, target_type, target_id, details)
  values (v_wid, 'client_created', 'client', v_client_id::text,
          jsonb_build_object('shop_name', btrim(p_shop_name), 'username', v_user, 'password_generated', v_generated));

  return query select true, 'Client created.', v_client_id, v_account_id, v_user,
                      case when v_generated then v_pass else null end;
end;
$function$

;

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
$function$

;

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
$function$

;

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
$function$

;


-- ------------------------------------------------------------------ the role links
create or replace function wholesale_v2._access_link(p_wid text, p_role text, p_new boolean default false)
returns wholesale_v2.v2_access_links language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
declare l wholesale_v2.v2_access_links;
begin
  perform pg_advisory_xact_lock(hashtext('access|' || p_wid || '|' || p_role));
  if p_new then
    update v2_access_links set revoked_at = now() where wid = p_wid and kind = 'role' and role = p_role and revoked_at is null;
  end if;
  select * into l from v2_access_links where wid = p_wid and kind = 'role' and role = p_role
     and revoked_at is null and uses < max_uses and expires_at > now() order by created_at desc limit 1;
  if l.id is null then
    -- An owner sees everything, so that link works once, for 7 days. A salesperson link is for the team: 10 people, 30 days.
    insert into v2_access_links (wid, kind, role, max_uses, expires_at, created_by)
    values (p_wid, 'role', p_role, case p_role when 'owner' then 1 else 10 end,
            now() + case p_role when 'owner' then interval '7 days' else interval '30 days' end, auth.uid())
    returning * into l;
  end if;
  return l;
end $function$;
revoke all on function wholesale_v2._access_link(text,text,boolean) from public, anon, authenticated;

create or replace function wholesale_v2.v2_role_links(p_renew text default null)
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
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

-- ------------------------------------------------------- what a link says before it is used
create or replace function wholesale_v2.v2_access_link_facts(p_token text)
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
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

-- ------------------------------------------- joining as an owner or a salesperson of ONE store
create or replace function wholesale_v2.v2_access_link_join(p_token text, p_name text, p_username text, p_password text)
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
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

-- ------------------------------------------------------- one person's own sign-in link
create or replace function wholesale_v2._my_account(p_account_id uuid, p_client_id uuid default null)
returns wholesale_v2.v2_portal_accounts language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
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
revoke all on function wholesale_v2._my_account(uuid,uuid) from public, anon, authenticated;

-- The sign-in details of one salesperson or customer, as often as the owner wants.
--   p_choose   make a NEW link that lets them choose a new password (older links of theirs stop working)
create or replace function wholesale_v2.v2_login_details(p_account_id uuid default null, p_client_id uuid default null, p_choose boolean default false)
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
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

-- Change the username, set a typed password, or make one. The password comes back once, to be sent.
create or replace function wholesale_v2.v2_set_login(p_account_id uuid, p_username text default null, p_password text default null, p_make boolean default false)
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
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

-- They opened a "choose your password" link.
create or replace function wholesale_v2.v2_access_link_password(p_token text, p_password text)
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp'
as $function$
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

-- Owners of this store, so "who can get in" is one list.
create or replace function wholesale_v2.v2_store_owners()
returns table(id uuid, name text, username text, last_in timestamptz, me boolean)
language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp'
as $function$
  select p.id, p.actor_label, replace(u.email, '@oggiwholesale.app', ''), u.last_sign_in_at, p.id = auth.uid()
    from wholesale_v2.v2_user_profiles p join auth.users u on u.id = p.id
   where p.role = 'wholesaler' and p.wid = wholesale_v2.v2_my_wid() order by p.created_at;
$function$;

do $$
declare f text;
begin
  foreach f in array array['v2_sign_in(text,text,text)','v2_access_link_facts(text)','v2_access_link_join(text,text,text,text)','v2_access_link_password(text,text)'] loop
    execute format('revoke all on function wholesale_v2.%s from public', f);
    execute format('grant execute on function wholesale_v2.%s to anon, authenticated', f);
  end loop;
  foreach f in array array['v2_role_links(text)','v2_login_details(uuid,uuid,boolean)','v2_set_login(uuid,text,text,boolean)','v2_store_owners()'] loop
    execute format('revoke all on function wholesale_v2.%s from public, anon', f);
    execute format('grant execute on function wholesale_v2.%s to authenticated', f);
  end loop;
end $$;

-- Nobody is asked "trader or regular customer" any more; a wholesale store's buyers are traders.
update wholesale_v2.v2_clients set buyer_kind = 'trader' where buyer_kind is null;
notify pgrst, 'reload schema';
