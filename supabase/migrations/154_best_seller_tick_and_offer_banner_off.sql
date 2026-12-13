-- 154 — R164 corrections: the "Best seller" tick, and the big offer banner off unless switched on.  13 Dec 2026, Desk #829
--
-- Hadi reviewed the Recording 164 build (screenshot 7) and crossed out the home page's big "Launch offer" banner:
-- offers live in the On sale shelf. And the Best sellers shelf never showed on the demo store, because it needs
-- orders from at least two shops. So:
--
--   1. v2_products.best_seller — the wholesaler's own "Best seller" tick (product editor, store builder). The store
--      app's Best sellers shelf falls back to these when there isn't enough order history, and every ticked tile
--      carries the amber "Best seller" flag.
--   2. v2_best_seller_ids(account)   — the ticked products of the store this buyer account belongs to (ids only).
--      v2_my_best_seller_ids()       — the same for the signed-in wholesaler's console.
--      v2_set_best_seller(product,b) — tick / untick; only the product's own wholesaler.
--   3. v2_set_storefront_layout keeps a sixth switch, sections.offer_banner. The store app shows the big banner only
--      when it is TRUE (the old sections.offer default of "on" no longer brings it back). Nothing else changes.
--   4. demo-square: 8 products ticked so the shelf shows today.
-- Additive only: one column with a default, three new functions, one function re-created with one more key.

alter table wholesale_v2.v2_products
  add column if not exists best_seller boolean not null default false;

create index if not exists idx_v2_products_best_seller on wholesale_v2.v2_products(wid) where best_seller and not archived;

------------------------------------------------------------------ read: the buyer's store (ids only)
create or replace function wholesale_v2.v2_best_seller_ids(p_account_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select p.id
    from wholesale_v2.v2_portal_accounts a
    join wholesale_v2.v2_products p on p.wid = a.wid and p.best_seller and not p.archived
   where p_account_id is not null
     and a.id = p_account_id
     and wholesale_v2.v2_account_can_act(p_account_id)
   order by p.created_at desc
   limit 24;
$fn$;
revoke all on function wholesale_v2.v2_best_seller_ids(uuid) from public;
grant execute on function wholesale_v2.v2_best_seller_ids(uuid) to anon, authenticated;

------------------------------------------------------------------ read: the wholesaler's own ticks
create or replace function wholesale_v2.v2_my_best_seller_ids()
returns setof uuid
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select p.id from wholesale_v2.v2_products p
   where p.wid = wholesale_v2.v2_my_wid() and p.best_seller and not p.archived;
$fn$;
revoke all on function wholesale_v2.v2_my_best_seller_ids() from public, anon;
grant execute on function wholesale_v2.v2_my_best_seller_ids() to authenticated;

------------------------------------------------------------------ write: tick / untick (the product's wholesaler)
create or replace function wholesale_v2.v2_set_best_seller(p_product_id uuid, p_on boolean)
returns table (ok boolean, msg text)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public
as $fn$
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
$fn$;
revoke all on function wholesale_v2.v2_set_best_seller(uuid, boolean) from public, anon;
grant execute on function wholesale_v2.v2_set_best_seller(uuid, boolean) to authenticated;

------------------------------------------------------------------ the layout keeps offer_banner
create or replace function wholesale_v2.v2_set_storefront_layout(p_id uuid, p_layout jsonb)
returns table (ok boolean, msg text)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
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
                                     'media', coalesce((p_layout ->> 'media') <> 'false', true)),
         updated_at = now()
   where s.id = p_id;
  return query select true, 'Saved.';
end;
$fn$;
revoke all on function wholesale_v2.v2_set_storefront_layout(uuid, jsonb) from public, anon;
grant execute on function wholesale_v2.v2_set_storefront_layout(uuid, jsonb) to authenticated;

------------------------------------------------------------------ demo-square: eight best sellers ticked
-- A mix across the store's categories (2 shirts, 1 trousers, 2 chinos, 3 tees), so the shelf reads like a real one.
update wholesale_v2.v2_products p
   set best_seller = true
 where p.wid = (select s.wid from wholesale_v2.v2_storefronts s where s.slug = 'demo-square' limit 1)
   and not p.archived
   and p.name in ('Linen Pocket Shirt', 'Linen Popover Shirt', 'Relaxed Drawstring Trousers', 'Slim Chinos',
                  'Classic Chinos', 'Heavyweight Oversized Tee', 'Signature Oversized Tee', 'Graphic Collar Tee');
