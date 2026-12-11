-- =============================================================================
-- 142 — STORE ACCESS & CUSTOMER ACCOUNTS            Chat 2 of 10, Desk #778, 12 Dec 2026
-- =============================================================================
-- From Hadi's walkthrough voice notes of 10 Dec 2026 (Recording 162, 0:58–5:20),
-- brief section A. What already worked is NOT rebuilt: invitations (089, 109),
-- share links (127–129), the approval queue (104–108). This adds the gaps the
-- Chat 1 census found:
--
--   A1  A store is CLOSED (invite + approval) or OPEN (anyone signs up).
--       One switch, v2_wholesalers.access_mode, default 'closed'. A plain
--       sign-up goes through the STORE'S OWN SIGN-UP LINK: one permanent row in
--       v2_share_links (is_store_link) whose kind follows the switch —
--       'approval' when closed, 'unlimited' when open. Reusing the link row
--       means a store sign-up gets everything v2_redeem_share_link already does
--       (a person, a session, the approval queue, the clash rule, the audit)
--       instead of a second copy of it that would drift.
--   A3  A buyer can change their username and password later
--       (v2_buyer_account_update), and must_change_password — written since 060
--       and never read — is finally returned (v2_buyer_account) so the app can act on it.
--   A4  TRADER vs REGULAR CUSTOMER: v2_clients.buyer_kind and
--       v2_signup_requests.buyer_kind. Asked on every way in. A label and a
--       filter for now; prices per kind come later.
--   A5  "Show products before approval": v2_wholesalers.show_before_approval,
--       default false. When on, v2_store_preview shows the products and photos
--       — NEVER a price — to someone holding the store link. Chat 6 moves the
--       switch onto each storefront.
--   A7  Bulk invitations up to 1,000 (was 200).
--   LINK-10 finally reads p_answers: 'sells' and 'buyer_kind' are kept.
-- =============================================================================

------------------------------------------------------------------- columns
alter table wholesale_v2.v2_wholesalers
  add column if not exists access_mode text not null default 'closed',
  add column if not exists show_before_approval boolean not null default false;

do $$ begin
  alter table wholesale_v2.v2_wholesalers
    add constraint v2_wholesalers_access_mode check (access_mode in ('closed', 'open'));
exception when duplicate_object then null; end $$;

alter table wholesale_v2.v2_clients add column if not exists buyer_kind text;
do $$ begin
  alter table wholesale_v2.v2_clients
    add constraint v2_clients_buyer_kind check (buyer_kind is null or buyer_kind in ('trader', 'customer'));
exception when duplicate_object then null; end $$;

alter table wholesale_v2.v2_signup_requests add column if not exists buyer_kind text;
do $$ begin
  alter table wholesale_v2.v2_signup_requests
    add constraint v2_signup_requests_buyer_kind check (buyer_kind is null or buyer_kind in ('trader', 'customer'));
exception when duplicate_object then null; end $$;

comment on column wholesale_v2.v2_clients.buyer_kind is
  'A4 (12 Dec 2026): trader = a shop buying wholesale; customer = a regular customer. '
  'NULL = not asked yet (everyone before 142). A label and a filter; no price rule reads it yet.';

---------------------------------------------------------- the store's own link
alter table wholesale_v2.v2_share_links
  add column if not exists is_store_link boolean not null default false;

-- One live store link per wholesaler.
create unique index if not exists v2_share_links_one_store_link
  on wholesale_v2.v2_share_links (wid) where is_store_link and revoked_at is null;

-- A store link is a door, not an invitation: no person, no rate, no catalogue,
-- and only the two kinds the open/closed switch can produce.
do $$ begin
  alter table wholesale_v2.v2_share_links
    add constraint v2_share_links_store_link_shape check (
      not is_store_link
      or (kind in ('approval', 'unlimited') and invitee_phone is null
          and discount_pct is null and catalog_id is null and max_uses is null));
exception when duplicate_object then null; end $$;

-- The 180-day window stays for every link a wholesaler makes by hand. The store
-- link never expires (expires_at = 'infinity'): a sign-up page that stops
-- working on day 181 is a shop turned away for no reason anyone chose.
alter table wholesale_v2.v2_share_links drop constraint if exists v2_share_links_expiry_window;
alter table wholesale_v2.v2_share_links add constraint v2_share_links_expiry_window
  check ( is_store_link
       or (expires_at > created_at and expires_at <= created_at + interval '180 days') );

-- Internal. Returns the live store link for a wholesaler, creating it if there
-- is none, and keeping its kind in step with access_mode. Not granted to anyone.
create or replace function wholesale_v2.v2_ensure_store_link(p_wid text)
returns wholesale_v2.v2_share_links
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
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
$fn$;
revoke all on function wholesale_v2.v2_ensure_store_link(text) from public, anon, authenticated;

---------------------------------------------------- the wholesaler's settings
create or replace function wholesale_v2.v2_store_access()
returns table (access_mode text, show_before_approval boolean, token text,
               joined_count integer, waiting_count bigint)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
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
$fn$;
revoke all on function wholesale_v2.v2_store_access() from public, anon;
grant execute on function wholesale_v2.v2_store_access() to authenticated;

create or replace function wholesale_v2.v2_set_store_access(p_access_mode text, p_show_before_approval boolean)
returns table (ok boolean, msg text, access_mode text, show_before_approval boolean, token text)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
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
$fn$;
revoke all on function wholesale_v2.v2_set_store_access(text, boolean) from public, anon;
grant execute on function wholesale_v2.v2_set_store_access(text, boolean) to authenticated;

-------------------------------------------------------- the stranger's side
-- The store's sign-up link from its wholesaler code (the code buyers already
-- type on the sign-in screen). Public by design: it is the store's front door.
create or replace function wholesale_v2.v2_store_signup_link(p_wid text)
returns table (token text, wholesaler_name text, access_mode text)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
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
$fn$;
revoke all on function wholesale_v2.v2_store_signup_link(text) from public;
grant execute on function wholesale_v2.v2_store_signup_link(text) to anon, authenticated;

-- What the join screen needs to know about a link it was opened with.
-- Only says anything for a STORE link; any other token gets is_store_link=false.
create or replace function wholesale_v2.v2_store_link_facts(p_token text)
returns table (is_store_link boolean, wholesaler_name text, access_mode text,
               show_before_approval boolean, sla_hours integer)
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select true, w.name, w.access_mode, w.show_before_approval, w.access_sla_hours
    from wholesale_v2.v2_share_links l
    join wholesale_v2.v2_wholesalers w on w.wid = l.wid
   where l.token = p_token and l.is_store_link and l.revoked_at is null
  union all
  select false, null, null, null, null
   where not exists (select 1 from wholesale_v2.v2_share_links l
                      where l.token = p_token and l.is_store_link and l.revoked_at is null);
$fn$;
revoke all on function wholesale_v2.v2_store_link_facts(text) from public;
grant execute on function wholesale_v2.v2_store_link_facts(text) to anon, authenticated;

-- A5. The goods before approval: names, photos, categories and colours.
-- NO PRICE COLUMN EXISTS IN THIS RESULT, so no screen can leak one.
-- Returns nothing unless the wholesaler switched it on.
create or replace function wholesale_v2.v2_store_preview(p_token text)
returns table (product_id uuid, name text, category text, image_url text, colours integer)
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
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
$fn$;
revoke all on function wholesale_v2.v2_store_preview(text) from public;
grant execute on function wholesale_v2.v2_store_preview(text) to anon, authenticated;

-- The "waiting for approval" screen for someone signed in by phone who has no
-- store yet. Scope comes from the session, never from an argument.
create or replace function wholesale_v2.v2_session_waiting(p_session_id uuid, p_token text)
returns table (wid text, wholesaler_name text, status text, requested_at timestamptz,
               sla_hours integer, hours_waiting integer, reason_text text, store_token text,
               show_before_approval boolean)
language plpgsql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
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
$fn$;
revoke all on function wholesale_v2.v2_session_waiting(uuid, text) from public;
grant execute on function wholesale_v2.v2_session_waiting(uuid, text) to anon, authenticated;

----------------------------------------------------------- A3 + A4: my account
-- Read. The account id is the bearer here exactly as in every v2_buyer_* read
-- (080–084): the app already holds it after sign-in.
create or replace function wholesale_v2.v2_buyer_account(p_account_id uuid)
returns table (username text, shop_name text, owner_name text, phone text,
               buyer_kind text, sells text[], wholesaler_name text,
               must_change_password boolean)
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select a.username, c.shop_name, c.owner_name, c.phone, c.buyer_kind, c.sells, w.name,
         coalesce(a.must_change_password, false)
    from wholesale_v2.v2_portal_accounts a
    join wholesale_v2.v2_clients c on c.id = a.client_id
    join wholesale_v2.v2_wholesalers w on w.wid = a.wid
   where a.id = p_account_id and a.role = 'buyer' and a.active;
$fn$;
revoke all on function wholesale_v2.v2_buyer_account(uuid) from public;
grant execute on function wholesale_v2.v2_buyer_account(uuid) to anon, authenticated;

-- Write. Every change needs the CURRENT password — holding an account id is
-- enough to read, never enough to take the account over.
create or replace function wholesale_v2.v2_buyer_account_update(
  p_account_id       uuid,
  p_current_password text,
  p_new_username     text,
  p_new_password     text,
  p_buyer_kind       text
)
returns table (ok boolean, msg text, username text)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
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
$fn$;
revoke all on function wholesale_v2.v2_buyer_account_update(uuid, text, text, text, text) from public;
grant execute on function wholesale_v2.v2_buyer_account_update(uuid, text, text, text, text) to anon, authenticated;

-- The wholesaler marks a client trader / customer from the Clients screen.
create or replace function wholesale_v2.v2_set_client_buyer_kind(p_client_id uuid, p_buyer_kind text)
returns boolean
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public
as $fn$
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
$fn$;
revoke all on function wholesale_v2.v2_set_client_buyer_kind(uuid, text) from public, anon;
grant execute on function wholesale_v2.v2_set_client_buyer_kind(uuid, text) to authenticated;

--------------------------------------- the answers survive approval (A4, LINK-10)
-- A request carries trader/customer and what they sell. When approval creates
-- the client and the membership (v2_approve_signup_request, untouched), this
-- copies the answers onto the new client — never over something already set.
create or replace function wholesale_v2.v2_membership_carries_answers()
returns trigger
language plpgsql
security definer
set search_path = wholesale_v2, public
as $fn$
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
$fn$;
revoke all on function wholesale_v2.v2_membership_carries_answers() from public, anon, authenticated;

drop trigger if exists v2_membership_carries_answers on wholesale_v2.v2_person_memberships;
create trigger v2_membership_carries_answers
  after insert or update of active, client_id on wholesale_v2.v2_person_memberships
  for each row execute function wholesale_v2.v2_membership_carries_answers();


------------------------------------------------- LINK-10: the answers are read
-- Edited IN PLACE from 128 (byte-identical to production before this file).
-- Four changes, nothing else: read p_answers, a store link's own reason, and
-- 'sells' + 'buyer_kind' written onto the request and onto the new client.
-- Same signature, so the existing grants stand.
create or replace function wholesale_v2.v2_redeem_share_link(
  p_token     text,
  p_phone     text,
  p_name      text,
  p_shop_name text,
  p_username  text,
  p_password  text,
  p_answers   jsonb default null   -- LINK-10, read since 142: 'sells', 'buyer_kind'.
)
returns table (
  ok              boolean,
  msg             text,
  outcome         text,        -- 'joined' | 'requested' | 'already' | null
  wid             text,
  wholesaler_name text,
  client_id       uuid,
  account_id      uuid,
  session_id      uuid,
  session_token   text,
  person_id       uuid,
  expires_at      timestamptz
)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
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
  if v_kind not in ('trader', 'customer') then v_kind := null; end if;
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
  v_person := wholesale_v2.v2_ensure_person(p_phone, coalesce(nullif(btrim(p_name),''), v_shop), null);
  perform wholesale_v2.v2_ensure_person_credential(v_person, p_password);

  -- ALREADY A MEMBER. A forwarded unlimited link redeemed twice by the same
  -- human must not mint a second client, a second login and a second row in
  -- the wholesaler's list. They are simply signed in and told so.
  select m.client_id into v_existing
    from wholesale_v2.v2_person_memberships m
   where m.person_id = v_person and m.wid = v_link.wid and m.role = 'buyer' and m.active;

  ------------------------------------------------------------ note (a): clash
  -- Only consulted when access would otherwise be granted. A clash pushes to
  -- the request path rather than to a wall.
  if v_grant and v_existing is null
     and exists (select 1 from wholesale_v2.v2_clients c
                  where c.wid = v_link.wid and c.shop_name = v_shop) then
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

  ------------------------------------------------------------------ already in
  if v_existing is not null then
    select a.id into v_account from wholesale_v2.v2_portal_accounts a
     where a.person_id = v_person and a.wid = v_link.wid and a.role = 'buyer' and a.active
     limit 1;
    return query select true,
      format('You already shop with %s — you are signed in.', coalesce(v_wname, 'this store')),
      'already'::text, v_link.wid, v_wname, v_existing, v_account,
      v_sid, v_secret, v_person, v_exp;
    return;
  end if;

  ------------------------------------------------------------------- LINK-08
  if not v_grant then
    -- The overflow lands somewhere real: an access request in the wholesaler's
    -- EXISTING queue, carrying the person (so approval takes the good branch of
    -- v2_approve_signup_request -- the one that writes a membership, which
    -- migration 107 exists to guarantee), the phone they typed, and the link.
    insert into wholesale_v2.v2_signup_requests
      (wid, buyer_name, location, volume, sells, status, phone, person_id, share_link_id, buyer_kind)
    values (v_link.wid, v_shop, null, null, v_sells, 'pending', btrim(p_phone), v_person, v_link.id, v_kind);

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
$fn$;

-------------------------------------------------- the store link is not a "link"
-- Edited in place from 129: the store's own sign-up link is shown in Settings,
-- not in the list of links the wholesaler made by hand.
create or replace function wholesale_v2.v2_my_share_links()
returns table (
  id             uuid,
  token          text,
  kind           text,
  state          text,
  invitee_name   text,
  invitee_phone  text,
  discount_pct   numeric,
  max_uses       integer,
  uses_count     integer,
  requests_count bigint,
  catalog_name   text,
  note           text,
  expires_at     timestamptz,
  revoked_at     timestamptz,
  created_at     timestamptz
)
language plpgsql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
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
$fn$;

------------------------------------------------------------ A7: up to 1,000
-- Edited in place from 109: only MAX_ROWS changes.
create or replace function wholesale_v2.v2_issue_buyer_invites_bulk(
  p_rows jsonb, p_days integer default 30)
returns table (
  row_index   integer,
  ok          boolean,
  outcome     text,
  shop_name   text,
  phone       text,
  invite_id   uuid,
  token       text,
  expires_at  timestamptz,
  msg         text)
language plpgsql
security definer
set search_path = wholesale_v2, public
as $fn$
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
end $fn$;

-- Every wholesaler gets their store link now, so the very first visit to the
-- sign-up page never has to create one.
do $$ declare r record; begin
  for r in select wid from wholesale_v2.v2_wholesalers loop
    perform wholesale_v2.v2_ensure_store_link(r.wid);
  end loop;
end $$;
