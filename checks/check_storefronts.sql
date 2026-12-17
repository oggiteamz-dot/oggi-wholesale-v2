-- =============================================================================
-- check_storefronts.sql — Chat 6 (Desk #778), migration 146 + 146b, 12 Dec 2026
-- =============================================================================
-- THE QUESTIONS, in Hadi's words from the 10 Dec walkthrough:
--   "One wholesaler can run several storefronts: Khalil has Square and other
--    brands — one site per brand, or one women-only and one men-only."
--   "The main domain opens the main storefront; every storefront also has its
--    own link."   "The home page hero takes any image or a video."
-- And the brief's test for Chat 6: "two storefronts for one wholesaler show
-- different products".
--
-- Plus the rules this migration promises and must keep:
--   * a storefront only ever NARROWS what a buyer may see (case 5);
--   * before approval, photos and names only — never a price (case 6);
--   * the main storefront and Chat 2's Settings switch are one switch (case 9).
--
-- Usage:  psql -v ON_ERROR_STOP=1 -f checks/check_storefronts.sql <db>
-- Rolls itself back. A pass raises ROLLBACK_WITH_REPORT (GATE-EVIDENCE.md §7.1).
-- =============================================================================
\set ON_ERROR_STOP on
begin;
set local search_path = wholesale_v2, public;

do $$
declare
  rep text := ''; fails int := 0; n int; ok2 boolean;
  w    text := '__gate_sf__';
  w2   text := '__gate_sf_2__';
  prof uuid := '66666666-aaaa-4aaa-8aaa-666666666666';
  cA uuid := '66666666-0000-4000-8000-0000000000a1';
  cB uuid := '66666666-0000-4000-8000-0000000000b1';
  cX uuid := '66666666-0000-4000-8000-0000000000c1';   -- the OTHER store's catalogue
  p1 uuid := '66666666-0000-4000-8000-000000000001';   -- women only
  p2 uuid := '66666666-0000-4000-8000-000000000002';   -- men only
  p3 uuid := '66666666-0000-4000-8000-000000000003';   -- in no picked catalogue
  pX uuid := '66666666-0000-4000-8000-0000000000f1';   -- the other store's product
  acc  uuid := '66666666-0000-4000-8000-0000000000d1'; -- an approved buyer of w
  accX uuid := '66666666-0000-4000-8000-0000000000d2'; -- a buyer of the other store
  h1 boolean; h2 boolean; h3 boolean; h4 boolean; h5 boolean;
  r record; s_women uuid; s_men uuid; slug_w text; slug_m text; main_id uuid;
begin
  rep := rep || E'\n 0  ok   SENTINEL — this gate ran. If this line is absent the run is void.';

  -- ---------------------------------------------------------------- 1 -------
  -- Every wholesaler on the database has exactly one main storefront, and a
  -- wholesaler created from now on gets one automatically, named by its code.
  select count(*) into n from wholesale_v2.v2_wholesalers w0
   where (select count(*) from wholesale_v2.v2_storefronts s where s.wid = w0.wid and s.is_main) <> 1;
  if n = 0 then rep := rep || E'\n 1  ok   every wholesaler has exactly one main storefront (back-fill)';
  else fails := fails+1; rep := rep || format(E'\n 1  FAIL %s wholesaler(s) without exactly one main storefront', n); end if;

  insert into public.wholesalers (wid, name, active) values (w,'Gate Square',true), (w2,'Other Co',true);
  insert into wholesale_v2.v2_wholesalers (wid, name) values (w,'Gate Square'), (w2,'Other Co');
  select id into main_id from wholesale_v2.v2_storefronts where wid = w and is_main;
  if main_id is not null and (select slug from wholesale_v2.v2_storefronts where id = main_id) = 'gate-sf' then
    rep := rep || E'\n 1b ok   a new wholesaler gets its main storefront at once, its link made from the store code';
  else fails := fails+1; rep := rep || format(E'\n 1b FAIL new wholesaler main storefront: %s',
        (select slug from wholesale_v2.v2_storefronts where id = main_id)); end if;

  -- ---------------------------------------------------------------- 2 -------
  -- Grants: the shop window is public; changing it is the wholesaler's alone;
  -- the inside helpers are nobody's; the tables are nobody's.
  if     has_function_privilege('anon', 'wholesale_v2.v2_storefront_facts(text)', 'execute')
     and has_function_privilege('anon', 'wholesale_v2.v2_storefront_preview(text)', 'execute')
     and has_function_privilege('anon', 'wholesale_v2.v2_storefront_product_ids(text, uuid)', 'execute')
     and has_function_privilege('anon', 'wholesale_v2.v2_storefront_by_host(text)', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_save_storefront(uuid, text, text, text, uuid, uuid[], boolean, text, boolean)', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_set_storefront_hero(uuid, text, text, text, uuid)', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_set_main_storefront(uuid)', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_my_storefronts()', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_ensure_main_storefront(text)', 'execute')
     and not has_function_privilege('authenticated', 'wholesale_v2.v2_ensure_main_storefront(text)', 'execute')
     and not has_function_privilege('authenticated', 'wholesale_v2.v2__storefront_products(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'wholesale_v2.v2__storefront_by_slug(text)', 'execute')
     and not has_table_privilege('anon', 'wholesale_v2.v2_storefronts', 'select')
     and not has_table_privilege('authenticated', 'wholesale_v2.v2_storefronts', 'select')
     and not has_table_privilege('anon', 'wholesale_v2.v2_storefront_catalogs', 'select') then
    rep := rep || E'\n 2  ok   the shop window is public, changing it is the wholesaler''s, the helpers and tables are nobody''s';
  else fails := fails+1; rep := rep || E'\n 2  FAIL a storefront grant is too wide or too narrow'; end if;

  -- With no wholesaler identity, nothing can be saved.
  select * into r from wholesale_v2.v2_save_storefront(null, 'Sneaky', null, null, null, null, null, null, null);
  if not coalesce(r.ok, false) then rep := rep || E'\n 2b ok   a caller with no wholesaler identity cannot make a storefront';
  else fails := fails+1; rep := rep || E'\n 2b FAIL a storefront was made with no wholesaler identity'; end if;

  -- fixtures: two catalogues + three products for w, one of each for w2, two buyers
  insert into wholesale_v2.v2_catalogs (id, wid, name, is_default, active) values
    (cA, w, 'Women', false, true), (cB, w, 'Men', false, true), (cX, w2, 'Theirs', false, true);
  insert into wholesale_v2.v2_products (id, wid, name, selling_model, category) values
    (p1, w, 'Linen Dress', 'open', 'Dresses'), (p2, w, 'Cargo Pant', 'open', 'Trousers'),
    (p3, w, 'Spare Belt', 'open', 'Belts'),    (pX, w2, 'Their Shirt', 'open', 'Shirts');
  insert into wholesale_v2.v2_catalog_products (catalog_id, product_id) values
    (cA, p1), (cB, p2), (cX, pX);
  insert into wholesale_v2.v2_clients (id, wid, shop_name) values
    ('66666666-0000-4000-8000-0000000000e1', w, 'Gate Shop'), ('66666666-0000-4000-8000-0000000000e2', w2, 'Other Shop');
  insert into wholesale_v2.v2_portal_accounts (id, wid, role, username, password_hash, client_id, actor_label, active) values
    (acc,  w,  'buyer', '__gate_sf_b1', 'x', '66666666-0000-4000-8000-0000000000e1', 'Gate Shop', true),
    (accX, w2, 'buyer', '__gate_sf_b2', 'x', '66666666-0000-4000-8000-0000000000e2', 'Other Shop', true);

  insert into auth.users (id, email) values (prof, 'gate-storefronts@example.invalid');
  insert into wholesale_v2.v2_user_profiles (id, role, wid, actor_label) values (prof, 'wholesaler', w, 'Gate Square');
  perform set_config('request.jwt.claims', json_build_object('sub', prof::text, 'role','authenticated')::text, true);

  -- ---------------------------------------------------------------- 3 -------
  -- Two storefronts, one per catalogue. Links are made from the names.
  select * into r from wholesale_v2.v2_save_storefront(null, 'Square Women', null, 'Linen for summer', null, array[cA], null, null, null);
  s_women := r.storefront_id; slug_w := r.slug;
  select * into r from wholesale_v2.v2_save_storefront(null, 'Square Men', 'gate-sf-men', null, null, array[cB], null, null, null);
  s_men := r.storefront_id; slug_m := r.slug;
  if s_women is not null and s_men is not null and slug_w = 'gate-sf-square-women' and slug_m = 'gate-sf-men'
     and (select count(*) from wholesale_v2.v2_my_storefronts()) = 3 then
    rep := rep || E'\n 3  ok   a wholesaler makes two more storefronts; each gets its own link (made from the name, or chosen)';
  else fails := fails+1; rep := rep || format(E'\n 3  FAIL storefronts made: %s / %s', slug_w, slug_m); end if;

  -- ---------------------------------------------------------------- 4 -------
  -- THE BRIEF'S TEST: two storefronts for one wholesaler show different products.
  if (select array_agg(product_id) from wholesale_v2.v2_storefront_product_ids(slug_w, acc)) = array[p1]
     and (select array_agg(product_id) from wholesale_v2.v2_storefront_product_ids(slug_m, acc)) = array[p2] then
    rep := rep || E'\n 4  ok   TWO STOREFRONTS, DIFFERENT PRODUCTS: Women shows the dress only, Men shows the cargo only';
  else fails := fails+1; rep := rep || E'\n 4  FAIL the two storefronts did not show their own products'; end if;

  -- The main storefront, with nothing picked, is the whole store (as before 146).
  select count(*) into n from wholesale_v2.v2_storefront_product_ids(w, acc);
  if n = (select count(distinct r2.product_id) from wholesale_v2.v2_buyer_store_read(acc) r2) and n >= 2 then
    rep := rep || E'\n 4b ok   the main storefront (nothing picked) shows exactly what #/buyer shows — nothing changed for anyone';
  else fails := fails+1; rep := rep || format(E'\n 4b FAIL main storefront showed %s products', n); end if;

  -- ---------------------------------------------------------------- 5 -------
  -- A STOREFRONT ONLY EVER NARROWS. Another store's buyer, a signed-out
  -- visitor and a made-up account all get nothing through it.
  if not exists (select 1 from wholesale_v2.v2_storefront_product_ids(slug_w, accX))
     and not exists (select 1 from wholesale_v2.v2_storefront_product_ids(slug_w, null))
     and not exists (select 1 from wholesale_v2.v2_storefront_product_ids(slug_w, gen_random_uuid())) then
    rep := rep || E'\n 5  ok   another store''s buyer, a signed-out visitor and a made-up account get no products through it';
  else fails := fails+1; rep := rep || E'\n 5  FAIL a storefront handed products to someone who is not that store''s buyer'; end if;

  -- ---------------------------------------------------------------- 6 -------
  -- Before approval: nothing unless THIS storefront allows it; then names and
  -- photos only — the result has no price column at all.
  ok2 := not exists (select 1 from wholesale_v2.v2_storefront_preview(slug_w));
  perform wholesale_v2.v2_save_storefront(s_women, 'Square Women', null, null, null, null, true, null, null);
  if ok2
     and (select array_agg(product_id) from wholesale_v2.v2_storefront_preview(slug_w)) = array[p1]
     and not exists (select 1 from wholesale_v2.v2_storefront_preview(slug_m))
     and pg_get_function_result('wholesale_v2.v2_storefront_preview(text)'::regprocedure) !~* 'price|cost' then
    rep := rep || E'\n 6  ok   products before approval: off by default, per storefront, and never a price (no such column)';
  else fails := fails+1; rep := rep || E'\n 6  FAIL the before-approval preview leaked or ignored its switch'; end if;

  -- ---------------------------------------------------------------- 7 -------
  -- Only your own catalogues; the database refuses another store's even
  -- when the function is bypassed.
  select * into r from wholesale_v2.v2_save_storefront(s_men, 'Square Men', null, null, null, array[cX], null, null, null);
  begin
    insert into wholesale_v2.v2_storefront_catalogs (storefront_id, catalog_id) values (s_men, cX);
    ok2 := false;
  exception when others then ok2 := true; end;
  if not r.ok and ok2 then rep := rep || E'\n 7  ok   another store''s catalogue is refused by the save and by the table itself';
  else fails := fails+1; rep := rep || E'\n 7  FAIL a storefront took another store''s catalogue'; end if;

  -- ---------------------------------------------------------------- 8 -------
  -- Links: unique, and letters/numbers/dashes.
  select * into r from wholesale_v2.v2_save_storefront(s_men, 'Square Men', slug_w, null, null, null, null, null, null);
  if not r.ok then rep := rep || E'\n 8  ok   a link already taken is refused';
  else fails := fails+1; rep := rep || E'\n 8  FAIL two storefronts got the same link'; end if;
  select * into r from wholesale_v2.v2_save_storefront(s_men, 'Square Men', '  Hommes Été!! ', null, null, null, null, null, null);
  if r.ok and r.slug = 'hommes-t' then
    rep := rep || E'\n 8b ok   a typed link is cleaned to letters, numbers and dashes';
  else fails := fails+1; rep := rep || format(E'\n 8b FAIL cleaned link was %s', r.slug); end if;
  slug_m := r.slug;

  -- ---------------------------------------------------------------- 9 -------
  -- 174 (Desk #937): the main storefront CAN be switched off; "make main" moves the flag; the main
  -- storefront and Chat 2's Settings switch stay one switch, both ways.
  select * into r from wholesale_v2.v2_save_storefront(main_id, 'Gate Square', null, null, null, null, null, null, false);
  ok2 := r.ok and not (select active from wholesale_v2.v2_storefronts where id = main_id);
  update wholesale_v2.v2_storefronts set active = true where id = main_id;
  perform wholesale_v2.v2_set_main_storefront(s_women);
  if ok2 and (select is_main from wholesale_v2.v2_storefronts where id = s_women)
     and not (select is_main from wholesale_v2.v2_storefronts where id = main_id)
     and (select show_before_approval from wholesale_v2.v2_wholesalers where wid = w) = true then
    rep := rep || E'\n 9  ok   the main one can be switched off too; "make main" moves the flag and carries its switch to Settings';
  else fails := fails+1; rep := rep || E'\n 9  FAIL main storefront rules broke'; end if;

  perform wholesale_v2.v2_set_store_access(null, false);
  if (select show_before_approval from wholesale_v2.v2_storefronts where id = s_women) = false then
    rep := rep || E'\n 9b ok   switching it off on Settings (Chat 2) switches it off on the main storefront';
  else fails := fails+1; rep := rep || E'\n 9b FAIL Settings and the main storefront disagree'; end if;

  if (select slug from wholesale_v2.v2_storefront_facts(w)) = slug_w then
    rep := rep || E'\n 9c ok   the store code now opens the new main storefront';
  else fails := fails+1; rep := rep || E'\n 9c FAIL the store code did not follow the main storefront'; end if;

  -- --------------------------------------------------------------- 10 -------
  -- B2: the wholesaler's own web address opens its storefront.
  select * into r from wholesale_v2.v2_save_storefront(s_women, 'Square Women', null, null, null, null, null, 'https://www.Gate-SF.example.com/anything', null);
  if r.ok and (select custom_domain from wholesale_v2.v2_storefronts where id = s_women) = 'gate-sf.example.com'
     and wholesale_v2.v2_storefront_by_host('www.gate-sf.example.com') = slug_w
     and wholesale_v2.v2_storefront_by_host('gate-sf.example.com') = slug_w
     and wholesale_v2.v2_storefront_by_host('nobody.example.com') is null then
    rep := rep || E'\n10  ok   a typed web address is cleaned, and that address (with or without www) opens the storefront';
  else fails := fails+1; rep := rep || E'\n10  FAIL custom domain lookup'; end if;

  -- --------------------------------------------------------------- 11 -------
  -- B3: the hero is any picture or a video, uploaded here; never another
  -- store's product as its button target.
  h1 := (select ok from wholesale_v2.v2_set_storefront_hero(s_men, 'https://x.supabase.co/a.mp4', 'video', 'Shop men', p2));
  h2 := (select hero_media_type from wholesale_v2.v2_storefronts where id = s_men) = 'video';
  h3 := not (select ok from wholesale_v2.v2_set_storefront_hero(s_men, 'http://insecure/a.jpg', 'image', null, null));
  h4 := not (select ok from wholesale_v2.v2_set_storefront_hero(s_men, 'https://x/a.jpg', 'gif', null, null));
  h5 := not (select ok from wholesale_v2.v2_set_storefront_hero(s_men, 'https://x/a.jpg', 'image', null, pX));
  if h1 and h2 and h3 and h4 and h5 then
    rep := rep || E'\n11  ok   the hero takes a picture or a video; an insecure link, an unknown type or another store''s product is refused';
  else fails := fails+1; rep := rep || format(E'\n11  FAIL hero rules (video %s, kept %s, http %s, gif %s, theirs %s)', h1, h2, h3, h4, h5); end if;

  -- --------------------------------------------------------------- 12 -------
  -- A hidden storefront keeps everything but its link stops working.
  perform wholesale_v2.v2_save_storefront(s_men, 'Square Men', null, null, null, null, null, null, false);
  if not exists (select 1 from wholesale_v2.v2_storefront_facts(slug_m))
     and not exists (select 1 from wholesale_v2.v2_storefront_product_ids(slug_m, acc))
     and (select count(*) from wholesale_v2.v2_storefront_catalogs where storefront_id = s_men) = 1 then
    rep := rep || E'\n12  ok   a hidden storefront''s link stops working, and it keeps its catalogues for when it comes back';
  else fails := fails+1; rep := rep || E'\n12  FAIL hiding a storefront'; end if;

  -- And another wholesaler cannot touch it.
  update wholesale_v2.v2_user_profiles set wid = w2 where id = prof;
  if not (select ok from wholesale_v2.v2_save_storefront(s_women, 'Taken', null, null, null, null, null, null, null))
     and not (select ok from wholesale_v2.v2_set_storefront_hero(s_women, null, 'image', null, null))
     and not (select ok from wholesale_v2.v2_set_main_storefront(s_women)) then
    rep := rep || E'\n12b ok   another wholesaler cannot rename, re-picture or promote someone else''s storefront';
  else fails := fails+1; rep := rep || E'\n12b FAIL a wholesaler changed another store''s storefront'; end if;

  perform set_config('request.jwt.claims', '{}', true);

  if fails > 0 then
    raise exception E'check_storefronts: % FAILURE(S)%', fails, rep;
  end if;
  raise exception E'ROLLBACK_WITH_REPORT%\n\n --- check_storefronts: ALL ASSERTIONS HELD (0 rows written) ---', rep;
end $$;

rollback;
