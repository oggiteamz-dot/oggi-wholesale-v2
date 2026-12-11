-- =============================================================================
-- check_store_access.sql — Chat 2 (Desk #778), migration 142, 12 Dec 2026
-- =============================================================================
-- THE QUESTIONS, in Hadi's words from the 10 Dec walkthrough (Recording 162):
--   "A store can be closed — invite and approval only — or open, anyone can
--    sign up."  "A buyer sees the goods only after the wholesaler approves
--    them, unless the wholesaler chooses to let everyone see."  "Trader or
--    regular customer."  "The customer can change username and password later."
--
-- Usage:  psql -v ON_ERROR_STOP=1 -f checks/check_store_access.sql <db>
-- Rolls itself back. A pass raises ROLLBACK_WITH_REPORT (GATE-EVIDENCE.md §7.1).
--
-- RED PROOF (12 Dec 2026, scratch replay of all migrations to 139 + 142).
-- Each was applied to a passing database, the gate was run, then 142 re-applied:
--   * trigger v2_membership_carries_answers dropped          -> 6 fails
--   * v2_store_preview made to ignore show_before_approval   -> 7 fails
--   * current-password check in v2_buyer_account_update off -> 9 fails
--   * v2_ensure_store_link made to always say 'unlimited'    -> 2, 5, 5b, 5c fail
--   * v2_session_waiting left STABLE (live API refused it, 25006) -> 5e fails (142a)
-- =============================================================================
\set ON_ERROR_STOP on
begin;
set local search_path = wholesale_v2, public;

do $$
declare
  rep text := ''; fails int := 0; n int;
  w    text := '__gate_access__';
  w2   text := '__gate_access_2__';
  prof uuid := '88888888-aaaa-4aaa-8aaa-888888888888';
  r record; v_tok text; v_tok2 text; v_req uuid; v_acc uuid; v_prod uuid;
begin
  rep := rep || E'\n 0  ok   SENTINEL — this gate ran. If this line is absent the run is void.';

  insert into public.wholesalers (wid, name, active) values (w,'Access Co',true), (w2,'Other Co',true);
  insert into wholesale_v2.v2_wholesalers (wid, name) values (w,'Access Co'), (w2,'Other Co');
  insert into auth.users (id, email) values (prof,'gate-access@example.invalid');
  insert into wholesale_v2.v2_user_profiles (id, role, wid, actor_label)
    values (prof, 'wholesaler', w, 'Access Co');

  -- ---------------------------------------------------------------- 1 -------
  -- With no wholesaler identity, nobody can open a store.
  select * into r from wholesale_v2.v2_set_store_access('open', true);
  if not coalesce(r.ok,false) then rep := rep || E'\n 1  ok   a caller with no wholesaler identity cannot open a store';
  else fails := fails+1; rep := rep || E'\n 1  FAIL a store was opened with no wholesaler identity'; end if;

  if not has_function_privilege('anon', 'wholesale_v2.v2_set_store_access(text, boolean)', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_ensure_store_link(text)', 'execute')
     and not has_function_privilege('authenticated', 'wholesale_v2.v2_ensure_store_link(text)', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_set_client_buyer_kind(uuid, text)', 'execute') then
    rep := rep || E'\n 1b ok   anon may not change store access or mark clients; nobody may call the internal link maker';
  else fails := fails+1; rep := rep || E'\n 1b FAIL a grant is too wide on the store-access functions'; end if;

  perform set_config('request.jwt.claims',
    json_build_object('sub', prof::text, 'role','authenticated')::text, true);

  -- ---------------------------------------------------------------- 2 -------
  -- CLOSED BY DEFAULT, and the store's link follows the switch.
  select * into r from wholesale_v2.v2_store_access();
  v_tok := r.token;
  if r.access_mode = 'closed' and r.show_before_approval = false and v_tok ~ '^[0-9a-f]{24}$'
     and (select kind from wholesale_v2.v2_share_links where token = v_tok) = 'approval'
     and (select expires_at from wholesale_v2.v2_share_links where token = v_tok) = 'infinity' then
    rep := rep || E'\n 2  ok   a store starts CLOSED, its sign-up link asks for approval, and the link never expires';
  else fails := fails+1; rep := rep || format(E'\n 2  FAIL default store access was %s / %s / kind %s',
         r.access_mode, r.show_before_approval, (select kind from wholesale_v2.v2_share_links where token = v_tok)); end if;

  select * into r from wholesale_v2.v2_set_store_access('open', null);
  if r.ok and r.token = v_tok and (select kind from wholesale_v2.v2_share_links where token = v_tok) = 'unlimited' then
    rep := rep || E'\n 2b ok   opening the store flips the SAME link to "anyone gets in" — the link people already have keeps working';
  else fails := fails+1; rep := rep || E'\n 2b FAIL opening the store did not flip its link'; end if;

  select count(*) into n from wholesale_v2.v2_my_share_links() m where m.token = v_tok;
  if n = 0 then rep := rep || E'\n 2c ok   the store link is not listed among the links the wholesaler made by hand';
  else fails := fails+1; rep := rep || E'\n 2c FAIL the store link shows up in the hand-made links list'; end if;

  begin
    update wholesale_v2.v2_share_links set discount_pct = 10 where token = v_tok;
    fails := fails+1; rep := rep || E'\n 2d FAIL a store link accepted a discount (anyone can forward it)';
  exception when check_violation then
    rep := rep || E'\n 2d ok   a store link can never carry a discount, a person or a catalogue';
  end;

  -- ---------------------------------------------------------------- 3 -------
  -- OPEN: a stranger signs up and is IN, and their answers are kept.
  select * into r from wholesale_v2.v2_redeem_share_link(v_tok, '03 900 111', 'Rami', 'Rami Shop',
         'ramishop', 'secret11', '{"sells":"Menswear","buyer_kind":"trader"}'::jsonb);
  v_acc := r.account_id;
  if r.ok and r.outcome = 'joined' then rep := rep || E'\n 3  ok   OPEN store: anyone with the link signs up and is let in at once';
  else fails := fails+1; rep := rep || format(E'\n 3  FAIL open-store sign-up returned ok=%s outcome=%L msg=%L', r.ok, r.outcome, r.msg); end if;

  -- ---------------------------------------------------------------- 4 -------
  select c.buyer_kind, c.sells into r from wholesale_v2.v2_clients c
    join wholesale_v2.v2_portal_accounts a on a.client_id = c.id where a.id = v_acc;
  if r.buyer_kind = 'trader' and r.sells = array['Menswear'] then
    rep := rep || E'\n 4  ok   trader/customer and "what do you sell" land on the new client (LINK-10 is read)';
  else fails := fails+1; rep := rep || format(E'\n 4  FAIL the client has kind=%L sells=%L', r.buyer_kind, r.sells); end if;

  -- ---------------------------------------------------------------- 5 -------
  -- CLOSED: the same door now ends in the approval queue, with the answers.
  perform wholesale_v2.v2_set_store_access('closed', null);
  select * into r from wholesale_v2.v2_redeem_share_link(v_tok, '03 900 222', 'Lina', 'Lina Store',
         'linastore', 'secret22', '{"sells":"Kidswear","buyer_kind":"customer"}'::jsonb);
  v_tok2 := r.session_token;
  if r.ok and r.outcome = 'requested' and r.account_id is null then
    rep := rep || E'\n 5  ok   CLOSED store: the sign-up becomes a request; no login to the store yet';
  else fails := fails+1; rep := rep || format(E'\n 5  FAIL closed-store sign-up returned outcome=%L account=%s', r.outcome, r.account_id); end if;

  select sr.id, sr.buyer_kind, sr.sells into r from wholesale_v2.v2_signup_requests sr
   where sr.wid = w and sr.buyer_name = 'Lina Store';
  v_req := r.id;
  if r.buyer_kind = 'customer' and r.sells = 'Kidswear' then
    rep := rep || E'\n 5b ok   the request carries regular customer and what they sell';
  else fails := fails+1; rep := rep || format(E'\n 5b FAIL the request has kind=%L sells=%L', r.buyer_kind, r.sells); end if;

  -- The waiting screen sees it, from the session alone.
  select count(*) into n from wholesale_v2.v2_session_waiting(
    (select s.id from wholesale_v2.v2_buyer_sessions s
      where s.token_hash = encode(extensions.digest(v_tok2, 'sha256'), 'hex')), v_tok2) q
   where q.wid = w and q.status = 'pending';
  if n = 1 then rep := rep || E'\n 5c ok   the "waiting for approval" screen finds the request from the session alone';
  else fails := fails+1; rep := rep || format(E'\n 5c FAIL the waiting screen found %s pending requests', n); end if;

  -- 142a: PostgREST runs a STABLE function read-only, and the session check
  -- inside writes last_seen_at — so this function MUST be volatile.
  if (select p.provolatile from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
       where ns.nspname = 'wholesale_v2' and p.proname = 'v2_session_waiting') = 'v' then
    rep := rep || E'\n 5e ok   the waiting-screen function is VOLATILE, so the live API can run it (it touches the session)';
  else fails := fails+1; rep := rep || E'\n 5e FAIL v2_session_waiting is not volatile — the live API refuses it (25006)'; end if;

  select count(*) into n from wholesale_v2.v2_session_waiting(gen_random_uuid(), 'nope');
  if n = 0 then rep := rep || E'\n 5d ok   ...and a made-up session sees nothing';
  else fails := fails+1; rep := rep || E'\n 5d FAIL a made-up session saw requests'; end if;

  -- ---------------------------------------------------------------- 6 -------
  -- APPROVAL (v2_approve_signup_request, untouched) — the answers follow.
  perform wholesale_v2.v2_approve_signup_request(v_req, 'linastore');
  select c.buyer_kind, c.sells into r from wholesale_v2.v2_clients c
    join wholesale_v2.v2_person_memberships m on m.client_id = c.id
   where m.wid = w and c.shop_name = 'Lina Store' and m.active;
  if r.buyer_kind = 'customer' and r.sells = array['Kidswear'] then
    rep := rep || E'\n 6  ok   approving the shop carries regular customer and what they sell onto the client';
  else fails := fails+1; rep := rep || format(E'\n 6  FAIL after approval the client has kind=%L sells=%L', r.buyer_kind, r.sells); end if;

  -- ---------------------------------------------------------------- 7 -------
  -- SHOW BEFORE APPROVAL: nothing until switched on, and never a price.
  insert into wholesale_v2.v2_products (wid, name, category) values (w, 'Linen shirt', 'Shirts') returning id into v_prod;
  insert into wholesale_v2.v2_product_variants (product_id, sku, price, extra_attrs, image_url)
  values (v_prod, 'LS-1', 9.5, '{"color":"Khaki","size":"M"}', 'https://example.invalid/ls.jpg');
  select count(*) into n from wholesale_v2.v2_store_preview(v_tok);
  if n = 0 then rep := rep || E'\n 7  ok   switched off (the default), a stranger sees no products at all';
  else fails := fails+1; rep := rep || format(E'\n 7  FAIL %s products were shown with the switch off', n); end if;

  perform wholesale_v2.v2_set_store_access(null, true);
  select * into r from wholesale_v2.v2_store_preview(v_tok) limit 1;
  if r.name = 'Linen shirt' and r.image_url = 'https://example.invalid/ls.jpg' then
    rep := rep || E'\n 7b ok   switched on, they see the product WITH its photo';
  else fails := fails+1; rep := rep || format(E'\n 7b FAIL preview returned %L / %L', r.name, r.image_url); end if;

  if pg_get_function_result('wholesale_v2.v2_store_preview(text)'::regprocedure) !~* '(price|cost|discount)' then
    rep := rep || E'\n 7c ⭐ok  the preview has NO price column at all — no screen can leak a price before approval';
  else fails := fails+1; rep := rep || E'\n 7c FAIL the preview result carries a price-like column'; end if;

  select count(*) into n from wholesale_v2.v2_store_link_facts(v_tok) f where f.is_store_link and f.show_before_approval;
  if n = 1 then rep := rep || E'\n 7d ok   the join screen can tell a store link and its settings apart';
  else fails := fails+1; rep := rep || E'\n 7d FAIL store link facts are wrong'; end if;

  -- ---------------------------------------------------------------- 8 -------
  select count(*) into n from wholesale_v2.v2_store_signup_link(upper(w)) q where q.token = v_tok;
  if n = 1 and not exists (select 1 from wholesale_v2.v2_store_signup_link('no-such-store-xyz')) then
    rep := rep || E'\n 8  ok   the sign-in screen finds a store''s sign-up link from its code (any case), and nothing for a made-up code';
  else fails := fails+1; rep := rep || E'\n 8  FAIL the store sign-up link lookup is wrong'; end if;

  -- ---------------------------------------------------------------- 9 -------
  -- MY ACCOUNT. The current password is required for every change.
  select * into r from wholesale_v2.v2_buyer_account_update(v_acc, 'wrong-pass', 'ramishop2', null, null);
  if not r.ok and (select username from wholesale_v2.v2_portal_accounts where id = v_acc) = 'ramishop' then
    rep := rep || E'\n 9  ⭐ok  a wrong current password changes nothing (holding an account id is not enough)';
  else fails := fails+1; rep := rep || E'\n 9  FAIL the account changed without the current password'; end if;

  -- Another buyer of the same store holds 'linastore'.
  select * into r from wholesale_v2.v2_buyer_account_update(v_acc, 'secret11', 'linastore', null, null);
  if not r.ok and r.msg ~* 'taken' then rep := rep || E'\n 9b ok   a username already used in this store is refused in words';
  else fails := fails+1; rep := rep || format(E'\n 9b FAIL a clashing username returned ok=%s msg=%L', r.ok, r.msg); end if;

  update wholesale_v2.v2_portal_accounts set must_change_password = true where id = v_acc;
  select * into r from wholesale_v2.v2_buyer_account_update(v_acc, 'secret11', 'Rami.New', 'newpass99', 'customer');
  if r.ok and r.username = 'rami.new' then rep := rep || E'\n 9c ok   username, password and trader/customer change in one save';
  else fails := fails+1; rep := rep || format(E'\n 9c FAIL the account update returned ok=%s msg=%L', r.ok, r.msg); end if;

  select count(*) into n from wholesale_v2.v2_buyer_login(w, 'rami.new', 'newpass99') q where q.ok;
  if n = 1 then rep := rep || E'\n 9d ok   ...the new username and password sign in to the store';
  else fails := fails+1; rep := rep || E'\n 9d FAIL the new credentials do not sign in'; end if;

  select count(*) into n from wholesale_v2.v2_person_credentials pc
    join wholesale_v2.v2_portal_accounts a on a.person_id = pc.person_id
   where a.id = v_acc and extensions.crypt('newpass99', pc.password_hash) = pc.password_hash;
  if n = 1 then rep := rep || E'\n 9e ok   ...and the phone sign-in password changed with it (the two never disagree)';
  else fails := fails+1; rep := rep || E'\n 9e FAIL the phone sign-in still has the old password'; end if;

  select * into r from wholesale_v2.v2_buyer_account(v_acc);
  if r.must_change_password = false and r.buyer_kind = 'customer' then
    rep := rep || E'\n 9f ok   choosing a new password clears "must change password"; the kind is now regular customer';
  else fails := fails+1; rep := rep || format(E'\n 9f FAIL must_change=%s kind=%L', r.must_change_password, r.buyer_kind); end if;

  select * into r from wholesale_v2.v2_buyer_account_update(v_acc, 'newpass99', null, null, 'boss');
  if not r.ok then rep := rep || E'\n 9g ok   a kind that is neither trader nor customer is refused';
  else fails := fails+1; rep := rep || E'\n 9g FAIL an unknown buyer kind was accepted'; end if;

  -- --------------------------------------------------------------- 10 -------
  -- The wholesaler marks a client — their own, never another store's.
  if wholesale_v2.v2_set_client_buyer_kind((select client_id from wholesale_v2.v2_portal_accounts where id = v_acc), 'trader') then
    rep := rep || E'\n10  ok   the wholesaler can mark their own client as a trader';
  else fails := fails+1; rep := rep || E'\n10  FAIL the wholesaler could not mark their own client'; end if;

  insert into wholesale_v2.v2_clients (wid, shop_name) values (w2, 'Not Yours') ;
  if not wholesale_v2.v2_set_client_buyer_kind((select id from wholesale_v2.v2_clients where wid = w2 and shop_name = 'Not Yours'), 'trader') then
    rep := rep || E'\n10b ok   ...and cannot touch another wholesaler''s client';
  else fails := fails+1; rep := rep || E'\n10b FAIL a wholesaler marked another store''s client'; end if;

  perform set_config('request.jwt.claims', '{}', true);

  if fails > 0 then
    raise exception E'check_store_access: % FAILURE(S)%', fails, rep;
  end if;
  raise exception E'ROLLBACK_WITH_REPORT%\n\n --- check_store_access: ALL ASSERTIONS HELD (0 rows written) ---', rep;
end $$;

rollback;
