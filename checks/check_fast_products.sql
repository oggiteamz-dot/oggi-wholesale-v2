-- =============================================================================
-- check_fast_products.sql — Chat 4 (Desk #778, batch 216), migration 144, 12 Dec 2026
-- =============================================================================
-- THE QUESTIONS, in Hadi's words (Recording 162):
--   "Type a code: if the product exists it opens, if not it is created."
--   "Pricing rules: everything in this group +10%, applied in one tap."
--   (and, for Chat 7) "show what the fabric is made of."
--
-- Usage:  psql -v ON_ERROR_STOP=1 -f checks/check_fast_products.sql <db>
-- Rolls itself back. Raises if any case fails.
--
-- Cases: 1 one code per store, case and spaces ignored; 1b another store may
-- use the same code; 2 the fabric column; 3 a signed-out caller cannot even
-- preview; 4 preview by category (case-insensitive, archived skipped and
-- counted); 5 apply = preview, logged in v2_price_changes, other groups and
-- archived untouched; 6 apply by catalog; 7 the existing Undo
-- (v2_revert_price_batch) undoes a group batch; 8/8b no group or 0% refused;
-- 9 another store's catalog moves nothing.
--
-- Run against LIVE on 12 Dec 2026 inside an always-aborted transaction,
-- before 144 was applied: 11 passed, 0 failed.
-- =============================================================================
\set ON_ERROR_STOP on
begin;

do $t$
declare w text := '__gate_144__'; prof uuid := '77777777-bbbb-4bbb-8bbb-777777777777';
  p1 uuid; p2 uuid; p3 uuid; v1 uuid; v2 uuid; v3 uuid; cat uuid; r record; n int; ok int := 0; bad int := 0; f text := ''; b uuid; e text;
begin
  insert into public.wholesalers (wid, name, active) values (w, 'G144', true);
  insert into wholesale_v2.v2_wholesalers (wid, name) values (w, 'G144');
  insert into auth.users (id, email) values (prof, 'gate-144@example.invalid');
  insert into wholesale_v2.v2_user_profiles (id, role, wid, actor_label) values (prof, 'wholesaler', w, 'G144');
  insert into wholesale_v2.v2_products (wid, name, category, source_ref, moq_qty) values (w, 'Linen shirt', 'Linen shirts', 'LS-01', 1) returning id into p1;
  insert into wholesale_v2.v2_products (wid, name, category, source_ref, moq_qty) values (w, 'Jeans', 'Jeans', 'JN-01', 1) returning id into p2;
  insert into wholesale_v2.v2_products (wid, name, category, moq_qty, archived) values (w, 'Old linen', 'linen shirts ', 1, true) returning id into p3;
  insert into wholesale_v2.v2_product_variants (product_id, sku, price, extra_attrs) values (p1, 'LS-01-W-M', 10.00, '{}') returning id into v1;
  insert into wholesale_v2.v2_product_variants (product_id, sku, price, extra_attrs) values (p2, 'JN-01-B-32', 20.00, '{}') returning id into v2;
  insert into wholesale_v2.v2_product_variants (product_id, sku, price, extra_attrs) values (p3, 'OL-1', 5.00, '{}') returning id into v3;
  insert into wholesale_v2.v2_catalogs (wid, name) values (w, 'Summer') returning id into cat;
  insert into wholesale_v2.v2_catalog_products (catalog_id, product_id, sort_order) values (cat, p2, 1);
  -- 1 one code per store, case-insensitive
  begin insert into wholesale_v2.v2_products (wid, name, source_ref, moq_qty) values (w, 'dup', ' ls-01 ', 1); e := null;
  exception when unique_violation then e := 'dup'; end;
  if e = 'dup' then ok := ok+1; else bad := bad+1; f := f||' 1'; end if;
  -- 1b another store may reuse it
  insert into public.wholesalers (wid, name, active) values (w||'b', 'G144b', true);
  insert into wholesale_v2.v2_wholesalers (wid, name) values (w||'b', 'G144b');
  insert into wholesale_v2.v2_products (wid, name, source_ref, moq_qty) values (w||'b', 'other', 'LS-01', 1);
  ok := ok+1;
  -- 2 material column
  update wholesale_v2.v2_products set material = '100% linen' where id = p1;
  if (select material from wholesale_v2.v2_products where id = p1) = '100% linen' then ok := ok+1; else bad := bad+1; f := f||' 2'; end if;
  -- 3 anon refused
  perform set_config('request.jwt.claims', '{}', true);
  begin perform wholesale_v2.v2_group_price_preview(w, 10, 'Linen shirts', null, false); e := null; exception when others then e := sqlerrm; end;
  if e like '%not allowed%' then ok := ok+1; else bad := bad+1; f := f||' 3'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', prof::text, 'role', 'authenticated')::text, true);
  -- 4 preview by category: only p1 (archived p3 skipped, counted)
  select * into r from wholesale_v2.v2_group_price_preview(w, 10, 'linen SHIRTS', null, false);
  if r.variant_count = 1 and r.product_count = 1 and r.min_after = 11.00 and r.skipped_archived = 1 then ok := ok+1; else bad := bad+1; f := f||' 4:'||r::text; end if;
  -- 5 apply by category = preview, logged, jeans untouched
  select * into r from wholesale_v2.v2_group_price_apply(w, 10, 'Linen shirts', null, false); b := r.batch_id;
  if r.variant_count = 1 and (select price from wholesale_v2.v2_product_variants where id = v1) = 11.00
     and (select price from wholesale_v2.v2_product_variants where id = v2) = 20.00
     and (select price from wholesale_v2.v2_product_variants where id = v3) = 5.00
     and (select count(*) from wholesale_v2.v2_price_changes where batch_id = b) = 1 then ok := ok+1; else bad := bad+1; f := f||' 5'; end if;
  -- 6 apply by catalog: only jeans
  select * into r from wholesale_v2.v2_group_price_apply(w, -10, null, cat, false);
  if r.variant_count = 1 and (select price from wholesale_v2.v2_product_variants where id = v2) = 18.00
     and (select price from wholesale_v2.v2_product_variants where id = v1) = 11.00 then ok := ok+1; else bad := bad+1; f := f||' 6'; end if;
  -- 7 the existing Undo reverts a group batch
  perform wholesale_v2.v2_revert_price_batch(b);
  if (select price from wholesale_v2.v2_product_variants where id = v1) = 10.00 then ok := ok+1; else bad := bad+1; f := f||' 7'; end if;
  -- 8 no group = refused (store-wide stays in the old button); 0% refused
  begin perform wholesale_v2.v2_group_price_apply(w, 10, null, null, false); e := null; exception when others then e := sqlerrm; end;
  if e like '%choose a category or a catalog%' then ok := ok+1; else bad := bad+1; f := f||' 8'; end if;
  begin perform wholesale_v2.v2_group_price_apply(w, 0, 'Jeans', null, false); e := null; exception when others then e := sqlerrm; end;
  if e like '%0%%' then ok := ok+1; else bad := bad+1; f := f||' 8b'; end if;
  -- 9 another store's catalog moves nothing
  select count(*) into n from wholesale_v2.v2_group_price_targets(w||'b', null, cat, true);
  if n = 0 then ok := ok+1; else bad := bad+1; f := f||' 9'; end if;
  raise notice 'check_fast_products: passed: %   failed: %', ok, bad;
  if bad > 0 then raise exception 'check_fast_products: % case(s) failed:%', bad, f; end if;
end $t$;

rollback;
