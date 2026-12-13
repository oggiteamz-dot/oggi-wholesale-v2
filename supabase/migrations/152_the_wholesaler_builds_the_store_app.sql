-- 152 — the wholesaler builds the store app.                                    13 Dec 2026, Desk #823
--
-- Hadi, 14:54: "prep everything for me, the different views, and make sure the views are able to build this."
-- The buyer's store app (store-app.js) shows a banner, category tiles and home sections, but all of it picked
-- itself. This gives each storefront a LAYOUT the wholesaler sets from the console:
--
--   layout = {
--     v: 1,
--     slides:   [{ p: <product uuid>, title?: text, sub?: text }],   up to 6; empty = automatic (as before)
--     media:    true|false        the storefront's own picture/video as the first slide (default true)
--     cats:     { "<category lower-case>": { label?: text, cover?: https url, rank?: int, hidden?: bool } }
--     sections: { offer, fresh, collection, howto, others: bool }      default true each
--   }
--
-- Nothing is required: an empty layout is exactly the store as it was. The shop window reads it through
-- v2_storefront_layout (public, like v2_storefront_facts); only the storefront's own wholesaler writes it.
--
-- Also v2_store_readiness(wid): the store checklist — what is still missing before the app looks right —
-- for the wholesaler himself and for the owner (OGGI) looking at any wholesaler.

alter table wholesale_v2.v2_storefronts
  add column if not exists layout jsonb not null default '{}'::jsonb;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'v2_storefronts_layout_size') then
    alter table wholesale_v2.v2_storefronts
      add constraint v2_storefronts_layout_size check (jsonb_typeof(layout) = 'object' and octet_length(layout::text) <= 40000);
  end if;
end $$;

------------------------------------------------------------------ read (public)
create or replace function wholesale_v2.v2_storefront_layout(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select coalesce((select s.layout from wholesale_v2.v2_storefronts s
                    where s.id = wholesale_v2.v2__storefront_by_slug(p_slug)), '{}'::jsonb);
$fn$;
revoke all on function wholesale_v2.v2_storefront_layout(text) from public;
grant execute on function wholesale_v2.v2_storefront_layout(text) to anon, authenticated;

------------------------------------------------------------------ write (the storefront's wholesaler)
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

  -- sections: only the five known switches
  if jsonb_typeof(p_layout -> 'sections') = 'object' then
    foreach k in array array['offer', 'fresh', 'collection', 'howto', 'others'] loop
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

------------------------------------------------------------------ the store checklist
-- Counts only; no product rows leave the function. The wholesaler sees his own store, the owner any store.
create or replace function wholesale_v2.v2_store_readiness(p_wid text default null)
returns table (
  products integer, with_photo integer, with_category integer, categories integer,
  colours integer, colours_with_photo integer, colours_with_cutout integer, colour_products_unordered integer,
  pack_products integer, pack_products_without_packs integer,
  storefronts integer, storefronts_with_hero integer, storefronts_with_slides integer,
  category_covers integer)
language plpgsql
stable
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
declare
  v_wid text;
begin
  v_wid := coalesce(nullif(btrim(coalesce(p_wid, '')), ''), wholesale_v2.v2_my_wid());
  if v_wid is null then return; end if;
  if v_wid is distinct from wholesale_v2.v2_my_wid() and not wholesale_v2.v2_is_owner() then return; end if;
  return query
  with prod as (
    select p.* from wholesale_v2.v2_products p where p.wid = v_wid and not coalesce(p.archived, false)
  ), var as (
    select v.*, lower(btrim(coalesce(v.extra_attrs ->> 'color', ''))) as ckey
      from wholesale_v2.v2_product_variants v join prod on prod.id = v.product_id
     where not coalesce(v.archived, false)
  ), col as (
    select product_id, ckey,
           bool_or(coalesce(image_url, '') <> '' or jsonb_array_length(coalesce(images, '[]'::jsonb)) > 0) as has_photo,
           bool_or(coalesce(extra_attrs ->> 'cutoutUrl', '') <> '') as has_cut,
           bool_or(extra_attrs ? 'colorRank') as has_rank
      from var where ckey <> '' group by product_id, ckey
  ), sf as (
    select s.* from wholesale_v2.v2_storefronts s where s.wid = v_wid and s.active
  )
  select
    (select count(*)::int from prod),
    (select count(*)::int from prod where exists (select 1 from var where var.product_id = prod.id
        and (coalesce(var.image_url, '') <> '' or jsonb_array_length(coalesce(var.images, '[]'::jsonb)) > 0))),
    (select count(*)::int from prod where btrim(coalesce(prod.category, '')) <> ''),
    (select count(distinct lower(btrim(prod.category)))::int from prod where btrim(coalesce(prod.category, '')) <> ''),
    (select count(*)::int from col),
    (select count(*)::int from col where has_photo),
    (select count(*)::int from col where has_cut),
    (select count(*)::int from (select product_id from col group by product_id
        having count(*) > 1 and not bool_and(has_rank)) x),
    (select count(*)::int from prod where prod.selling_model in ('ratio', 'prepack')),
    (select count(*)::int from prod where prod.selling_model in ('ratio', 'prepack')
        and not exists (select 1 from wholesale_v2.v2_pack_definitions k where k.product_id = prod.id and not coalesce(k.archived, false))),
    (select count(*)::int from sf),
    (select count(*)::int from sf where coalesce(sf.hero_url, '') <> ''),
    (select count(*)::int from sf where jsonb_array_length(coalesce(sf.layout -> 'slides', '[]'::jsonb)) > 0),
    (select count(*)::int from sf, jsonb_each(coalesce(sf.layout -> 'cats', '{}'::jsonb)) c
        where coalesce(c.value ->> 'cover', '') <> '');
end;
$fn$;
revoke all on function wholesale_v2.v2_store_readiness(text) from public, anon;
grant execute on function wholesale_v2.v2_store_readiness(text) to authenticated;
