-- =============================================================================
-- check_roles.sql — Chat 3 (Desk #778, batch 215), migration 143, 12 Dec 2026
-- =============================================================================
-- THE QUESTIONS, in Hadi's words from the 10 Dec walkthrough (Recording 163):
--   "The customer cannot change prices; the salesperson can change quantities
--    (and price, within what the owner allows); the owner sees everything.
--    The salesperson can place an order for a customer."
--
-- Usage:  psql -v ON_ERROR_STOP=1 -f checks/check_roles.sql <db>
-- Rolls itself back. Raises if any case fails.
--
-- RED PROOF (12 Dec 2026, scratch replay to 142a + 143). Each was applied to a
-- passing database, the gate run, then 143 re-applied:
--   * the allow_price_changes test removed from v2_set_client_override -> 1 fails
--   * the floor computed from 100% instead of max_discount_pct          -> 4, 10 fail
--   * v2_submit_order's 143 patch reverted (S1 open again)              -> 12 fails
--   * placed_by update removed from v2_sales_submit_order               -> 10 fails
-- Green on the unmodified database: 21 passed, 0 failed.
-- =============================================================================
\set ON_ERROR_STOP on
begin;
set local search_path = wholesale_v2, public;

do $check$
declare
  w     text := '__gate_roles__';
  w2    text := '__gate_roles_2__';
  prof  uuid := '77777777-aaaa-4aaa-8aaa-777777777777';
  v_loc uuid; v_prod uuid; v_var uuid; v_prod2 uuid; v_var2 uuid;
  v_rep uuid; v_rep_off uuid; v_cl_a uuid; v_cl_b uuid; v_cl_ban uuid; v_cl_other uuid;
  v_buyer_a uuid; v_res v2_stock_reservations; v_order v2_orders;
  r record; n int; v_ok int := 0; v_bad int := 0; v_err text; v_acc1 uuid; v_acc2 uuid;
  procedure_note text;
begin
  -- ---- fixture -------------------------------------------------------------
  insert into public.wholesalers (wid, name, active) values (w, 'Roles Co', true), (w2, 'Other Co', true);
  insert into v2_wholesalers (wid, name) values (w, 'Roles Co'), (w2, 'Other Co');
  insert into auth.users (id, email) values (prof, 'gate-roles@example.invalid');
  insert into v2_user_profiles (id, role, wid, actor_label) values (prof, 'wholesaler', w, 'Roles Co');

  insert into v2_locations (wid, name, is_default) values (w, 'roles-gate', true) returning id into v_loc;
  insert into v2_products (wid, name, moq_qty) values (w, 'ROLES gate shirt', 1) returning id into v_prod;
  insert into v2_product_variants (product_id, sku, price, extra_attrs)
    values (v_prod, 'ROLE-BLU-M', 10.00, jsonb_build_object('color','Blue','size','M')) returning id into v_var;
  insert into v2_inventory_balances (variant_id, location_id, qty_on_hand, qty_reserved) values (v_var, v_loc, 100, 0);
  insert into v2_products (wid, name, moq_qty) values (w2, 'OTHER store shirt', 1) returning id into v_prod2;
  insert into v2_product_variants (product_id, sku, price, extra_attrs)
    values (v_prod2, 'OTH-1', 10.00, '{}'::jsonb) returning id into v_var2;

  insert into v2_clients (wid, shop_name, phone, status) values (w, 'Shop A', '+961 1 111111', 'active') returning id into v_cl_a;
  insert into v2_clients (wid, shop_name, phone, status, owner_name) values (w, 'Shop B no login', '+961 1 222222', 'active', 'Bilal') returning id into v_cl_b;
  insert into v2_clients (wid, shop_name, phone, status) values (w, 'Shop banned', '+961 1 333333', 'banned') returning id into v_cl_ban;
  insert into v2_clients (wid, shop_name, phone, status) values (w2, 'Shop elsewhere', '+961 1 444444', 'active') returning id into v_cl_other;

  insert into v2_portal_accounts (wid, role, username, password_hash, actor_label, active)
    values (w, 'sales', '__gate_rep', 'x', 'Rami (rep)', true) returning id into v_rep;
  insert into v2_portal_accounts (wid, role, username, password_hash, actor_label, active)
    values (w, 'sales', '__gate_rep_off', 'x', 'Old rep', false) returning id into v_rep_off;
  insert into v2_portal_accounts (wid, role, username, password_hash, client_id, actor_label, active)
    values (w, 'buyer', '__gate_buyer_a', 'x', v_cl_a, 'Ali (Shop A)', true) returning id into v_buyer_a;

  -- No session: the browser of a buyer or a salesperson.
  perform set_config('request.jwt.claims', '{}', true);

  -- ---- 1. a new salesperson starts with NO price rights ----------------------
  select * into r from v2_set_client_override(v_rep, v_cl_a, v_var, 9.50, null, 'spoofed label');
  if not coalesce(r.ok, false) and r.error like '%not allowed you to change prices%' then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '1 FAIL a salesperson with no rights set a price (%)', r; end if;

  -- ---- 2. only the store owner can give rights -------------------------------
  select * into r from v2_set_sales_rights(v_rep, true, 10);
  if not coalesce(r.ok, false) then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '2 FAIL rights were changed with no owner session'; end if;

  if not has_function_privilege('anon', 'wholesale_v2.v2_set_sales_rights(uuid, boolean, numeric)', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_team_sales_rights()', 'execute')
     and not has_function_privilege('anon', 'wholesale_v2.v2_client_buyer_account(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'wholesale_v2.v2_client_buyer_account(uuid)', 'execute') then
    v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '2b FAIL a grant is too wide on the owner-only / internal functions'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', prof::text, 'role', 'authenticated')::text, true);
  select * into r from v2_set_sales_rights(v_rep, true, 10);
  select count(*) into n from v2_team_sales_rights() t where t.id = v_rep and t.allow_price_changes and t.max_discount_pct = 10;
  if coalesce(r.ok, false) and n = 1 then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '2c FAIL the owner could not give a salesperson 10%%'; end if;

  -- The owner is never limited: $1 on a $10 shirt.
  select * into r from v2_set_client_override(null, v_cl_a, v_var, 1.00, 'owner deal', 'Owner');
  if coalesce(r.ok, false) then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '2d FAIL the owner was limited (%)', r; end if;
  perform set_config('request.jwt.claims', '{}', true);

  -- ---- 3. within the limit: allowed, and labelled by the SERVER --------------
  select * into r from v2_set_client_override(v_rep, v_cl_a, v_var, 9.00, null, 'spoofed label');
  if coalesce(r.ok, false)
     and (select created_by from v2_client_price_overrides where client_id = v_cl_a and variant_id = v_var) = 'Rami (rep)' then
    v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '3 FAIL 10%% off ($9.00) was refused, or the browser chose the label (%)', r; end if;

  -- ---- 4. below the floor: refused, with the floor in the sentence -----------
  select * into r from v2_set_client_override(v_rep, v_cl_a, v_var, 8.99, null, null);
  if not coalesce(r.ok, false) and r.error like '%$9.00%' then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '4 FAIL $8.99 (over 10%% off) was allowed or badly explained (%)', r; end if;

  -- ---- 5. a buyer account can never price ------------------------------------
  select * into r from v2_set_client_override(v_buyer_a, v_cl_a, v_var, 0.01, null, null);
  if not coalesce(r.ok, false) and not has_table_privilege('anon', 'wholesale_v2.v2_product_variants', 'update')
     and not has_table_privilege('anon', 'wholesale_v2.v2_products', 'update')
     and not has_table_privilege('anon', 'wholesale_v2.v2_client_price_overrides', 'insert') then
    v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '5 FAIL a customer account could reach a price write'; end if;

  -- ---- 6. a disabled salesperson can do nothing ------------------------------
  select * into r from v2_set_client_override(v_rep_off, v_cl_a, v_var, 9.50, null, null);
  if not coalesce(r.ok, false) and (select count(*) from v2_sales_act_as(v_rep_off, v_cl_a) a where a.ok) = 0 then
    v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '6 FAIL a disabled salesperson priced or ordered'; end if;

  -- ---- 7. the salesperson adds a shop: discount capped -----------------------
  select * into r from v2_sales_create_client(v_rep, 'Rep shop 1', 'Hassan', '+961 70 555 001', array['menswear'], 15, 'trader');
  if not coalesce(r.ok, false) and r.msg like '%10%%' then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '7 FAIL a 15%% discount over a 10%% limit was allowed (%)', r; end if;

  select * into r from v2_sales_create_client(v_rep, 'Rep shop 1', 'Hassan', '+961 70 555 001', array['menswear'], 5, 'trader');
  if coalesce(r.ok, false) and r.username = '96170555001' and length(r.temp_password) >= 8
     and (select discount_pct from v2_clients where id = r.client_id) = 5
     and (select buyer_kind from v2_clients where id = r.client_id) = 'trader'
     and (select wid from v2_clients where id = r.client_id) = w then
    v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '7b FAIL 5%% within the limit was refused or stored wrong (%)', r; end if;

  -- With rights taken away, a discount is refused, 0% is not.
  update v2_portal_accounts set allow_price_changes = false where id = v_rep;
  select * into r from v2_sales_set_client_discount(v_rep, v_cl_a, 3);
  select count(*) into n from v2_sales_set_client_discount(v_rep, v_cl_a, 0) d where d.ok;
  if not coalesce(r.ok, false) and n = 1 then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '7c FAIL with no rights a discount was given, or 0%% was refused'; end if;

  -- And removing a negotiated price needs the right too.
  select count(*) into n from v2_remove_client_override(v_rep,
      (select id from v2_client_price_overrides where client_id = v_cl_a and variant_id = v_var)) x where x.ok;
  if n = 0 then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '7d FAIL a salesperson with no rights removed a negotiated price'; end if;
  update v2_portal_accounts set allow_price_changes = true where id = v_rep;

  -- ---- 8. ordering for a shop with no login makes ONE ordering account -------
  select a.account_id into v_acc1 from v2_sales_act_as(v_rep, v_cl_b) a where a.ok;
  select a.account_id into v_acc2 from v2_sales_act_as(v_rep, v_cl_b) a where a.ok;
  if v_acc1 is not null and v_acc1 = v_acc2
     and (select count(*) from v2_portal_accounts where client_id = v_cl_b and role = 'buyer') = 1 then
    v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '8 FAIL act-as on a shop with no login: % / %', v_acc1, v_acc2; end if;

  select a.account_id into v_acc1 from v2_sales_act_as(v_rep, v_cl_a) a where a.ok;
  if v_acc1 = v_buyer_a then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '8b FAIL act-as did not reuse the shop''s own login'; end if;

  -- ---- 9. not for a banned shop, not for another store's shop ---------------
  select count(*) into n from (
    select 1 from v2_sales_act_as(v_rep, v_cl_ban) a where a.ok
    union all select 1 from v2_sales_act_as(v_rep, v_cl_other) a where a.ok) x;
  if n = 0 then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '9 FAIL act-as reached a banned or foreign shop'; end if;

  -- ---- 9b. the rep's price list: their store only, with the shop's price --
  select count(*) into n from v2_sales_price_list(v_rep, v_cl_a) pl
   where pl.variant_id = v_var and pl.list_price = 10.00 and pl.override_price = 9.00;
  if n = 1 and (select count(*) from v2_sales_price_list(v_rep, v_cl_other)) = 0
     and (select count(*) from v2_sales_price_list(v_rep_off, v_cl_a)) = 0 then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '9b FAIL the rep price list leaked or missed the shop''s price'; end if;

  -- ---- 10. the salesperson's order: the shop's price, the rep's name ---------
  select * into v_res from v2_reserve_stock(v_var, v_loc, 4, gen_random_uuid());
  select * into v_order from v2_sales_submit_order(v_rep, v_cl_a, v_loc,
    jsonb_build_array(jsonb_build_object('variant_id', v_var, 'qty', 4, 'reservation_id', v_res.id, 'unit_price', 0.01)),
    null, 'for Saturday');
  if v_order.client_id = v_cl_a and v_order.placed_by_account_id = v_rep and v_order.placed_by_label = 'Rami (rep)'
     and v_order.subtotal = 36.00 and v_order.buyer_label = 'Ali (Shop A)' then
    v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '10 FAIL rep order: client %, by %, subtotal % (want 36.00 = 4 x the shop''s $9.00)',
         v_order.client_id, v_order.placed_by_label, v_order.subtotal; end if;

  -- ---- 11. a disabled salesperson's order is refused, and so is a foreign shop
  begin
    select * into v_order from v2_sales_submit_order(v_rep_off, v_cl_a, v_loc,
      jsonb_build_array(jsonb_build_object('variant_id', v_var, 'qty', 1)), null, null);
    v_err := null;
  exception when others then v_err := sqlerrm; end;
  begin
    perform v2_sales_submit_order(v_rep, v_cl_other, v_loc,
      jsonb_build_array(jsonb_build_object('variant_id', v_var2, 'qty', 1)), null, null);
    procedure_note := null;
  exception when others then procedure_note := sqlerrm; end;
  if v_err like '%no longer active%' and procedure_note like '%not on your list%' then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '11 FAIL disabled rep / foreign shop: "%" / "%"', v_err, procedure_note; end if;

  -- ---- 12. S1: a signed-out caller cannot claim to be a client ---------------
  select * into v_res from v2_reserve_stock(v_var, v_loc, 2, gen_random_uuid());
  select * into v_order from v2_submit_order(w, 'stranger', v_loc,
    jsonb_build_array(jsonb_build_object('variant_id', v_var, 'qty', 2, 'reservation_id', v_res.id)),
    v_cl_a, null, null, null);
  if v_order.client_id is null and v_order.subtotal = 20.00 then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '12 FAIL a signed-out caller was filed as Shop A (client %, subtotal %)',
         v_order.client_id, v_order.subtotal; end if;

  -- ... while the owner's own session still may order for a client.
  perform set_config('request.jwt.claims', json_build_object('sub', prof::text, 'role', 'authenticated')::text, true);
  select * into v_res from v2_reserve_stock(v_var, v_loc, 1, gen_random_uuid());
  select * into v_order from v2_submit_order(w, 'owner for A', v_loc,
    jsonb_build_array(jsonb_build_object('variant_id', v_var, 'qty', 1, 'reservation_id', v_res.id)),
    v_cl_a, null, null, null);
  if v_order.client_id = v_cl_a then v_ok := v_ok + 1;
  else v_bad := v_bad + 1; raise warning '12b FAIL the owner can no longer order for a client'; end if;
  perform set_config('request.jwt.claims', '{}', true);

  raise notice '----------------------------------------';
  raise notice 'check_roles: passed: %   failed: %', v_ok, v_bad;
  raise notice '----------------------------------------';
  if v_bad > 0 then raise exception 'check_roles: % case(s) failed', v_bad; end if;
end;
$check$;

rollback;
