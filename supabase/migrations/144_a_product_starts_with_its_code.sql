-- =============================================================================
-- 144 — A PRODUCT STARTS WITH ITS CODE
--       Chat 4 of 10 (Desk #778, batch 216), 12 Dec 2026
-- =============================================================================
--
-- HADI, Recording 162 (14:03–31:00), walking through the live apps:
--   "90% of our customers only have a phone." "Create the product first and
--    give it its ID — the code written on the box, the label, the invoice —
--    before any photo is uploaded or generated." "Type a code: if it exists
--    it opens, if not it is created." "Pricing rules: everything in this
--    group plus 10%, in one tap." And, for the buyer page (brief E3, built by
--    Chat 7): "show what the fabric is made of."
--
-- WHAT THIS ADDS
--
--   1. ONE CODE PER STORE. v2_products.source_ref has held the product's
--      code (article number / reference) since migration 002, indexed but not
--      unique. A code typed into "Quick add" must open THE product, so two
--      products of one store may no longer share a code (case and spaces
--      ignored). Checked on 12 Dec 2026: 110 of 129 products carry a code and
--      no store has a duplicate, so this index changes nothing that exists.
--      Different stores may use the same code.
--
--   2. v2_products.material — "Fabric / made of", free text, optional.
--      Written from the product form's "Details / Advanced information";
--      shown to buyers by Chat 7.
--
--   3. PRICING RULES FOR A GROUP. v2_bulk_price_preview / v2_bulk_update_prices
--      (078/078a) reprice the WHOLE store. Two new functions take the same
--      percentage for one CATEGORY or one CATALOG. Same rules as 078: the
--      preview and the apply select rows with the identical predicate, 0% is
--      refused, prices floor at zero, every change is written to
--      v2_price_changes under one batch id — so the existing "Undo" button
--      (v2_revert_price_batch) undoes a group change exactly as it undoes a
--      store-wide one. The 078 functions are not touched.
--
-- Nothing is removed. Existing products keep their codes and their prices.
-- =============================================================================

-- ---------------------------------------------------------- 1. one code ----
create unique index if not exists v2_products_code_per_store_uq
  on wholesale_v2.v2_products (wid, upper(btrim(source_ref)))
  where nullif(btrim(source_ref), '') is not null;

comment on index wholesale_v2.v2_products_code_per_store_uq is
  '144. One product per code per store (case and surrounding spaces ignored). The code is what a wholesaler types or scans to open a product.';

-- ------------------------------------------------------- 2. the fabric -----
alter table wholesale_v2.v2_products
  add column if not exists material text;

comment on column wholesale_v2.v2_products.material is
  '144. What the item is made of ("100% cotton"). Optional; set under Details / Advanced. Shown to buyers (Chat 7).';

-- ------------------------------------------------ 3. pricing for a group --
-- One predicate, used by both functions below, so the preview can never
-- describe a different set of rows from the one the apply changes.
create or replace function wholesale_v2.v2_group_price_targets(
  p_wid text, p_category text, p_catalog_id uuid, p_include_archived boolean)
returns table (variant_id uuid, price numeric, is_archived boolean)
language sql stable security definer set search_path = wholesale_v2
as $$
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
$$;

revoke all on function wholesale_v2.v2_group_price_targets(text, text, uuid, boolean) from public, anon, authenticated;

create or replace function wholesale_v2.v2_group_price_preview(
  p_wid              text    default null,
  p_pct              numeric default 0,
  p_category         text    default null,
  p_catalog_id       uuid    default null,
  p_include_archived boolean default false
)
returns table (
  variant_count    int,
  product_count    int,
  min_before       numeric,
  max_before       numeric,
  min_after        numeric,
  max_after        numeric,
  skipped_archived int
)
language plpgsql stable security definer set search_path = wholesale_v2
as $$
declare
  v_wid text := coalesce(p_wid, wholesale_v2.v2_my_wid());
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
$$;

revoke all on function wholesale_v2.v2_group_price_preview(text, numeric, text, uuid, boolean) from public, anon;
grant execute on function wholesale_v2.v2_group_price_preview(text, numeric, text, uuid, boolean) to authenticated;

create or replace function wholesale_v2.v2_group_price_apply(
  p_wid              text    default null,
  p_pct              numeric default 0,
  p_category         text    default null,
  p_catalog_id       uuid    default null,
  p_include_archived boolean default false
)
returns table (batch_id uuid, variant_count int)
language plpgsql volatile security definer set search_path = wholesale_v2
as $$
declare
  v_wid    text := coalesce(p_wid, wholesale_v2.v2_my_wid());
  v_batch  uuid := gen_random_uuid();
  v_count  int;
  v_reason text;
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
    select t.variant_id, t.price as old_price,
           greatest(round(t.price * (1 + p_pct / 100.0), 2), 0) as new_price
      from wholesale_v2.v2_group_price_targets(v_wid, p_category, p_catalog_id, p_include_archived) t
     where p_include_archived or not t.is_archived
  ), upd as (
    update wholesale_v2.v2_product_variants v
       set price = t.new_price, updated_at = now()
      from target t
     where v.id = t.variant_id
    returning v.id, t.old_price, t.new_price
  )
  insert into wholesale_v2.v2_price_changes (batch_id, wid, variant_id, old_price, new_price, pct_delta, reason, changed_by)
  select v_batch, v_wid, upd.id, upd.old_price, upd.new_price, p_pct, left(v_reason, 200), auth.uid()
    from upd;

  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'nothing to reprice -- no priced products in that group';
  end if;

  return query select v_batch, v_count;
end;
$$;

revoke all on function wholesale_v2.v2_group_price_apply(text, numeric, text, uuid, boolean) from public, anon;
grant execute on function wholesale_v2.v2_group_price_apply(text, numeric, text, uuid, boolean) to authenticated;

-- ------------------------------------------------------------- self-test ----
do $$
begin
  assert exists (select 1 from pg_indexes where schemaname = 'wholesale_v2' and indexname = 'v2_products_code_per_store_uq'),
    '144 ASSERT 1: the one-code-per-store index is missing';
  assert exists (select 1 from information_schema.columns where table_schema = 'wholesale_v2'
                  and table_name = 'v2_products' and column_name = 'material'),
    '144 ASSERT 2: v2_products.material is missing';
  assert not has_function_privilege('anon', 'wholesale_v2.v2_group_price_apply(text, numeric, text, uuid, boolean)', 'execute'),
    '144 ASSERT 3: anon can reprice a group';
  assert not has_function_privilege('authenticated', 'wholesale_v2.v2_group_price_targets(text, text, uuid, boolean)', 'execute'),
    '144 ASSERT 4: the internal target list is callable from the browser';
  raise notice 'migration 144 self-test passed';
end $$;
