-- =============================================================================
-- check_plans.sql — Chat 10 (Desk #778), migration 150, 12 Dec 2026
-- =============================================================================
-- THE QUESTIONS, in Hadi's words from voice note 163 (28:29–32:40):
--   "Three subscriptions: Desk only, website only, Desk + website."
--   "Desk only: pay per item, price depending on how many images the item gets."
--   "$4 per item for up to 6 images, $6 for 6–10, then about $1 per extra image."
-- And the brief's open point: prices live in a settings table, not in code.
--
-- Plus what the migration promises and must keep:
--   * every store that existed keeps everything it had (zero feature loss);
--   * a plan's lock is a SERVER refusal, not a hidden button;
--   * only the OGGI owner changes plans and prices; the money trail records it.
--
-- Usage:  psql -v ON_ERROR_STOP=1 -f checks/check_plans.sql <db>
-- Rolls itself back. A pass raises ROLLBACK_WITH_REPORT (GATE-EVIDENCE.md §7.1).
-- =============================================================================
\set ON_ERROR_STOP on
begin;
set local search_path = wholesale_v2, public;

do $$
declare
  rep text := ''; fails int := 0; n int; r record; j jsonb; ok2 boolean; msg text;
  w     text := '__gate_plans__';
  prof  uuid := '88888888-aaaa-4aaa-8aaa-888888888888';   -- the store's wholesaler
  own   uuid := '88888888-bbbb-4bbb-8bbb-888888888888';   -- an OGGI owner
  cat   uuid := '88888888-0000-4000-8000-0000000000c1';
  prod  uuid := '88888888-0000-4000-8000-000000000001';
  cli   uuid := '88888888-0000-4000-8000-0000000000e1';
  acc   uuid := '88888888-0000-4000-8000-0000000000d1';
  slug  text;
begin
  rep := rep || E'\n 0  ok   SENTINEL — this gate ran. If this line is absent the run is void.';

  -- ---------------------------------------------------------------- 1 -------
  select count(*) into n from wholesale_v2.v2_wholesalers where plan_code is null
     or not exists (select 1 from wholesale_v2.v2_plans p where p.code = plan_code);
  if n = 0 then rep := rep || E'\n 1  ok   every store has a real plan';
  else fails := fails + 1; rep := rep || format(E'\n 1  FAIL %s store(s) without a real plan', n); end if;

  -- ---------------------------------------------------------------- 2 -------
  select count(*) into n from wholesale_v2.v2_plans
   where (code, monthly_price, unlocks) in (('desk_only', 20, array['desk']), ('website_only', 50, array['website']),
                                            ('desk_website', 100, array['desk', 'website']));
  if n = 3 then rep := rep || E'\n 2  ok   three plans: Desk only $20, Website only $50, Desk + website $100, each unlocking what it says';
  else fails := fails + 1; rep := rep || format(E'\n 2  FAIL the three plans are not as seeded (%s of 3 match)', n); end if;

  -- ---------------------------------------------------------------- 3 -------
  if wholesale_v2.v2_generation_quote(1) = 4 and wholesale_v2.v2_generation_quote(6) = 4
     and wholesale_v2.v2_generation_quote(7) = 6 and wholesale_v2.v2_generation_quote(10) = 6
     and wholesale_v2.v2_generation_quote(11) = 7 and wholesale_v2.v2_generation_quote(12) = 8
     and wholesale_v2.v2_generation_quote(0) = 4 then
    rep := rep || E'\n 3  ok   per item: 1–6 images $4, 7–10 $6, then +$1 per image (11 → $7, 12 → $8)';
  else fails := fails + 1; rep := rep || format(E'\n 3  FAIL quotes 1/6/7/10/11/12 = %s/%s/%s/%s/%s/%s',
         wholesale_v2.v2_generation_quote(1), wholesale_v2.v2_generation_quote(6), wholesale_v2.v2_generation_quote(7),
         wholesale_v2.v2_generation_quote(10), wholesale_v2.v2_generation_quote(11), wholesale_v2.v2_generation_quote(12)); end if;

  -- ---------------------------------------------------------------- 4 -------
  if not has_table_privilege('anon', 'wholesale_v2.v2_plans', 'select')
     and not has_table_privilege('authenticated', 'wholesale_v2.v2_plans', 'update')
     and not has_table_privilege('authenticated', 'wholesale_v2.v2_generation_pricing', 'update')
     and not has_table_privilege('authenticated', 'wholesale_v2.v2_generation_charges', 'select')
     and not has_table_privilege('anon', 'wholesale_v2.v2_generation_charges', 'select')
     and not has_function_privilege('authenticated', 'wholesale_v2.v2_has_module(text, text)', 'execute')
     and not has_function_privilege('authenticated', 'wholesale_v2._record_generation_quote(text, bigint, bigint, integer, text, integer)', 'execute')
     and has_function_privilege('anon', 'wholesale_v2.v2_plans_list()', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_set_wholesaler_plan(text, text)', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_save_plan(jsonb)', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_my_plan()', 'execute') then
    rep := rep || E'\n 4  ok   the price list is public; the tables and the lock are nobody''s; writers are not anon''s';
  else fails := fails + 1; rep := rep || E'\n 4  FAIL a grant is too wide or too narrow on the 150 objects'; end if;

  -- fixtures: one store with a storefront, a catalogue, a product, a buyer; a wholesaler; an owner
  insert into public.wholesalers (wid, name, active) values (w, 'Plan Co', true);
  insert into wholesale_v2.v2_wholesalers (wid, name) values (w, 'Plan Co');
  insert into auth.users (id, email) values (prof, 'gate-plans@example.invalid'), (own, 'gate-plans-owner@example.invalid');
  insert into wholesale_v2.v2_user_profiles (id, role, wid, actor_label) values (prof, 'wholesaler', w, 'Plan Co'), (own, 'owner', null, 'Gate Owner');
  insert into wholesale_v2.v2_catalogs (id, wid, name, is_default, active) values (cat, w, 'Plans Cat', false, true);
  insert into wholesale_v2.v2_products (id, wid, name, selling_model, category) values (prod, w, 'Plan Shirt', 'open', 'Shirts');
  insert into wholesale_v2.v2_catalog_products (catalog_id, product_id) values (cat, prod);
  insert into wholesale_v2.v2_clients (id, wid, shop_name) values (cli, w, 'Plan Shop');
  insert into wholesale_v2.v2_portal_accounts (id, wid, role, username, password_hash, client_id, actor_label, active)
  values (acc, w, 'buyer', '__gate_plans_b1', 'x', cli, 'Plan Shop', true);
  select s.slug into slug from wholesale_v2.v2_storefronts s where s.wid = w and s.is_main;

  -- ---------------------------------------------------------------- 5 -------
  select plan_code into msg from wholesale_v2.v2_wholesalers where wid = w;
  if msg = 'desk_website' then rep := rep || E'\n 5  ok   a new store starts on Desk + website — a cheaper plan is a choice, never a surprise lockout';
  else fails := fails + 1; rep := rep || format(E'\n 5  FAIL a new store starts on %s', msg); end if;

  -- ---------------------------------------------------------------- 6 -------
  -- With the website: the shop window answers and the buyer sees the catalogue.
  if wholesale_v2.v2__storefront_by_slug(slug) is not null
     and exists (select 1 from wholesale_v2.v2_storefront_facts(slug))
     and exists (select 1 from wholesale_v2.v2_buyer_catalogs(acc) c where c.id = cat) then
    rep := rep || E'\n 6  ok   with the website: the storefront answers and the buyer sees the catalogue';
  else fails := fails + 1; rep := rep || E'\n 6  FAIL the website was not reachable on Desk + website'; end if;

  -- ---------------------------------------------------------------- 7 -------
  -- Desk only: the SERVER stops serving the shop window and the buyer's catalogue.
  update wholesale_v2.v2_wholesalers set plan_code = 'desk_only' where wid = w;
  if wholesale_v2.v2__storefront_by_slug(slug) is null
     and not exists (select 1 from wholesale_v2.v2_storefront_facts(slug))
     and not exists (select 1 from wholesale_v2.v2_storefront_preview(slug))
     and not exists (select 1 from wholesale_v2.v2_buyer_catalogs(acc)) then
    rep := rep || E'\n 7  ok   Desk only: no storefront and no catalogue for the buyer — refused by the database, not hidden';
  else fails := fails + 1; rep := rep || E'\n 7  FAIL a Desk-only store still serves its website'; end if;

  -- ---------------------------------------------------------------- 8 -------
  -- Website only: product photos by Estalon are refused with a reason the app can show.
  update wholesale_v2.v2_wholesalers set plan_code = 'website_only' where wid = w;
  perform set_config('request.jwt.claims', json_build_object('sub', prof::text, 'role', 'authenticated')::text, true);
  begin
    perform wholesale_v2.v2_photo_request(jsonb_build_array(jsonb_build_object('code', 'G1', 'photos', jsonb_build_array(w || '/_requests/a.jpg'))), '');
    fails := fails + 1; rep := rep || E'\n 8  FAIL a Website-only store sent a photo request';
  exception when others then
    if sqlerrm = 'plan_no_desk' then rep := rep || E'\n 8  ok   Website only: a photo request is refused with plan_no_desk';
    else fails := fails + 1; rep := rep || format(E'\n 8  FAIL refused for the wrong reason: %s', sqlerrm); end if;
  end;
  if exists (select 1 from wholesale_v2.v2_storefront_facts(slug)) then
    rep := rep || E'\n 8b ok   …while its website still works';
  else fails := fails + 1; rep := rep || E'\n 8b FAIL Website only lost its website'; end if;

  -- ---------------------------------------------------------------- 9 -------
  -- Desk: each item is quoted at the moment it is sent, by its number of images.
  update wholesale_v2.v2_wholesalers set plan_code = 'desk_website' where wid = w;
  j := wholesale_v2.v2_photo_request(jsonb_build_array(
         jsonb_build_object('code', 'G1', 'photos', jsonb_build_array(w || '/_requests/a.jpg'), 'styles', jsonb_build_array('hero', 'closeup', 'colours')),
         jsonb_build_object('code', 'G2', 'photos', jsonb_build_array(w || '/_requests/b.jpg'), 'styles', jsonb_build_array('hero'))), 'gate');
  select count(*), sum(price) into r from wholesale_v2.v2_generation_charges where wid = w;
  if (j ->> 'ok')::boolean and r.count = 2 and r.sum = 8 and (j ->> 'quoted')::numeric = 8 then
    rep := rep || E'\n 9  ok   two items sent → two quotes of $4 recorded, and the answer says $8';
  else fails := fails + 1; rep := rep || format(E'\n 9  FAIL quotes recorded %s for %s, answer %s', r.count, r.sum, j ->> 'quoted'); end if;

  j := wholesale_v2.v2_my_plan();
  if j ->> 'plan' = 'desk_website' and (j ->> 'month_items')::int = 2 and (j ->> 'month_quoted')::numeric = 8
     and (j ->> 'my_price')::numeric = 100 and not (j ->> 'negotiated')::boolean then
    rep := rep || E'\n 9b ok   My plan: Desk + website, $100 list, 2 items quoted $8 this month';
  else fails := fails + 1; rep := rep || format(E'\n 9b FAIL my plan read %s', j::text); end if;

  update wholesale_v2.v2_wholesalers set price_amount = 75 where wid = w;
  j := wholesale_v2.v2_my_plan();
  if (j ->> 'my_price')::numeric = 75 and (j ->> 'negotiated')::boolean and (j ->> 'list_price')::numeric = 100 then
    rep := rep || E'\n 9c ok   a negotiated price ($75) wins over the plan''s list price ($100)';
  else fails := fails + 1; rep := rep || format(E'\n 9c FAIL negotiated price read %s', j::text); end if;

  -- ---------------------------------------------------------------- 10 ------
  -- A wholesaler cannot change their own plan, a plan, or the per-item price.
  ok2 := true;
  begin perform wholesale_v2.v2_set_wholesaler_plan(w, 'desk_only'); ok2 := false; exception when others then null; end;
  begin perform wholesale_v2.v2_save_plan(jsonb_build_object('code', 'desk_website', 'monthly_price', 1)); ok2 := false; exception when others then null; end;
  begin perform wholesale_v2.v2_save_generation_pricing(jsonb_build_object('small_price', 0)); ok2 := false; exception when others then null; end;
  if ok2 and (select plan_code from wholesale_v2.v2_wholesalers where wid = w) = 'desk_website'
     and (select monthly_price from wholesale_v2.v2_plans where code = 'desk_website') = 100
     and wholesale_v2.v2_generation_quote(3) = 4 then
    rep := rep || E'\n 10 ok   a wholesaler cannot change their plan, a plan''s price or the per-item price';
  else fails := fails + 1; rep := rep || E'\n 10 FAIL a wholesaler changed a plan or a price'; end if;

  -- ---------------------------------------------------------------- 11 ------
  -- The OGGI owner can, and the money trail says so.
  perform set_config('request.jwt.claims', json_build_object('sub', own::text, 'role', 'authenticated')::text, true);
  select * into r from wholesale_v2.v2_set_wholesaler_plan(w, 'website_only');
  if r.ok and (select plan_code from wholesale_v2.v2_wholesalers where wid = w) = 'website_only'
     and exists (select 1 from wholesale_v2.v2_subscription_events e
                  where e.wid = w and e.action = 'plan_change' and e.note = 'Plan: desk_website → website_only') then
    rep := rep || E'\n 11 ok   the owner moves a store to Website only, and the money trail records "desk_website → website_only"';
  else fails := fails + 1; rep := rep || format(E'\n 11 FAIL owner plan change: %s / %s', r.ok, r.error); end if;

  select * into r from wholesale_v2.v2_set_wholesaler_plan(w, 'gold');
  if not r.ok then rep := rep || E'\n 11b ok   a plan that does not exist is refused';
  else fails := fails + 1; rep := rep || E'\n 11b FAIL an invented plan was accepted'; end if;

  -- ---------------------------------------------------------------- 12 ------
  -- Prices are rows: the owner changes them and the very next quote uses them.
  select * into r from wholesale_v2.v2_save_generation_pricing(jsonb_build_object('small_price', 3.5, 'extra_per_image', 2));
  if r.ok and wholesale_v2.v2_generation_quote(2) = 3.5 and wholesale_v2.v2_generation_quote(12) = 10 then
    rep := rep || E'\n 12 ok   the owner sets $3.50 / +$2 and the next quote follows — no build';
  else fails := fails + 1; rep := rep || format(E'\n 12 FAIL pricing save %s, quotes %s/%s', r.ok, wholesale_v2.v2_generation_quote(2), wholesale_v2.v2_generation_quote(12)); end if;

  select * into r from wholesale_v2.v2_save_generation_pricing(jsonb_build_object('large_max_images', 4));
  if not r.ok and (select large_max_images from wholesale_v2.v2_generation_pricing) = 10 then
    rep := rep || E'\n 12b ok   a second tier smaller than the first is refused, nothing changes';
  else fails := fails + 1; rep := rep || E'\n 12b FAIL an impossible tier was saved'; end if;

  select * into r from wholesale_v2.v2_save_plan(jsonb_build_object('code', 'desk_only', 'monthly_price', 25, 'name_ar', 'المكتب وحده'));
  if r.ok and (select monthly_price from wholesale_v2.v2_plans where code = 'desk_only') = 25 then
    rep := rep || E'\n 12c ok   the owner edits a plan''s price and Arabic name';
  else fails := fails + 1; rep := rep || format(E'\n 12c FAIL plan save %s', r.error); end if;

  select * into r from wholesale_v2.v2_save_plan(jsonb_build_object('code', 'website_only', 'active', false));
  if not r.ok then rep := rep || E'\n 12d ok   a plan a store is on cannot be switched off';
  else fails := fails + 1; rep := rep || E'\n 12d FAIL a plan in use was switched off'; end if;

  select * into r from wholesale_v2.v2_save_plan(jsonb_build_object('code', 'desk_only', 'unlocks', jsonb_build_array('marketplace')));
  if not r.ok and (select unlocks from wholesale_v2.v2_plans where code = 'desk_only') = array['desk'] then
    rep := rep || E'\n 12e ok   a plan cannot unlock something that does not exist';
  else fails := fails + 1; rep := rep || E'\n 12e FAIL a plan unlocked an unknown module'; end if;

  -- ---------------------------------------------------------------- 13 ------
  select count(*) into n from wholesale_v2.v2_owner_plans_overview() o where o.wid = w and o.plan_code = 'website_only' and o.month_items = 2;
  if n = 1 then rep := rep || E'\n 13 ok   the owner''s overview shows the store''s plan and this month''s 2 quoted items';
  else fails := fails + 1; rep := rep || E'\n 13 FAIL the owner overview is wrong'; end if;

  perform set_config('request.jwt.claims', '{}', true);
  begin
    perform wholesale_v2.v2_owner_plans_overview();
    fails := fails + 1; rep := rep || E'\n 13b FAIL a signed-out caller read every store''s plan';
  exception when others then rep := rep || E'\n 13b ok   a signed-out caller cannot read the overview';
  end;

  if fails > 0 then raise exception E'check_plans: % FAILURE(S)%', fails, rep; end if;
  raise exception E'ROLLBACK_WITH_REPORT%\n\n --- check_plans: ALL ASSERTIONS HELD (0 rows written) ---', rep;
end $$;
