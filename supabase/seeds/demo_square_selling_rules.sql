-- Investor demo store "SQUARE Wholesale (demo)" (wid demo-square): every item gets ONE way of selling.
-- 12 Dec 2026, Desk #778 follow-up. Hadi, 22:25: "give it different rules. Each item has one of the different
-- rules ... per pack, per colour, per size". Before this, all 15 items were "ratio" with no packs, so none could be
-- ordered ("This product has no bundles set up yet").
--
-- The eight ways of selling, spread over the 15 items:
--   Any amount ............ open                         SQ 33937, DT 1710
--   Units of 6 ............ open, base_unit 6            BS 73151
--   Min N per colour ...... open, moq_per_colour         DT 1727 (12), DT 49096 (6)
--   Series 1-2-1-1-1 ...... ratio, one pack per colour   SQ 33922, DT 49092, DT 1708 (1-2-2-1-1)
--   By colour ............. prepack, one colour × every size, one pack per colour   SQ 33923 (1 each), DT 1707 (2 each)
--   By size ............... prepack, one size × every colour, one pack per size     SQ 33924, BS 73153
--   Carton of N ........... prepack, one mixed carton    SQ 1706
--   Full series ........... series, every colour × every size in one pack           SQ 73201, DT 1732
--
-- Archived variants (colours with no photo were archived) are never put in a pack.
-- demo-square ONLY. Safe to run again: it archives every pack the demo store has and makes them fresh.
-- (v2_pack_definitions.source only allows manual/suggested/series/ratio/prepack, so a pack's source is its rule.)
do $rules$
declare
  W constant text := 'demo-square';
  p record; c text; s text; pk uuid; n int;
  sizes text[] := array['S','M','L','XL','XXL'];
  curve int[];
begin
  if not exists (select 1 from wholesale_v2.v2_wholesalers where wid = W) then
    raise notice 'demo-square does not exist — nothing done'; return;
  end if;

  update wholesale_v2.v2_pack_definitions set archived = true, updated_at = now()
   where wid = W and not archived;

  for p in
    select pr.id, pr.source_ref,
           array(select distinct v.extra_attrs->>'color' from wholesale_v2.v2_product_variants v
                  where v.product_id = pr.id and not v.archived order by 1) as colours
      from wholesale_v2.v2_products pr
     where pr.wid = W and not pr.archived
  loop
    -- 1. the product's own rule
    update wholesale_v2.v2_products set
        selling_model = case
          when p.source_ref in ('SQ 33937','DT 1710','BS 73151','DT 1727','DT 49096') then 'open'
          when p.source_ref in ('SQ 33922','DT 49092','DT 1708') then 'ratio'
          when p.source_ref in ('SQ 73201','DT 1732') then 'series'
          else 'prepack' end,
        base_unit      = case when p.source_ref = 'BS 73151' then 6 else 1 end,
        moq_per_colour = case p.source_ref when 'DT 1727' then 12 when 'DT 49096' then 6 else null end,
        ratio_curve    = case
          when p.source_ref = 'DT 1708' then jsonb_build_object('sizes', to_jsonb(sizes), 'weights', '[1,2,2,1,1]'::jsonb)
          when p.source_ref in ('SQ 33922','DT 49092') then jsonb_build_object('sizes', to_jsonb(sizes), 'weights', '[1,2,1,1,1]'::jsonb)
          else ratio_curve end,
        updated_at = now()
     where id = p.id;

    update wholesale_v2.v2_product_variants v
       set extra_attrs = v.extra_attrs || jsonb_build_object('sellMode', pr.selling_model)
      from wholesale_v2.v2_products pr
     where pr.id = p.id and v.product_id = p.id;   -- archived variants too: their label should not lie

    -- 2. its packs
    if p.source_ref in ('SQ 33922','DT 49092','DT 1708') then
      curve := case when p.source_ref = 'DT 1708' then array[1,2,2,1,1] else array[1,2,1,1,1] end;
      foreach c in array p.colours loop
        insert into wholesale_v2.v2_pack_definitions (product_id, wid, name, color, source)
          values (p.id, W, 'Series ' || array_to_string(curve, '-'), c, 'ratio') returning id into pk;
        for n in 1..5 loop
          insert into wholesale_v2.v2_pack_components (pack_id, variant_id, qty_per_pack)
            select pk, v.id, curve[n] from wholesale_v2.v2_product_variants v
             where not v.archived and v.product_id = p.id and v.extra_attrs->>'color' = c and v.extra_attrs->>'size' = sizes[n];
        end loop;
      end loop;

    elsif p.source_ref in ('SQ 33923','DT 1707') then   -- by colour
      foreach c in array p.colours loop
        insert into wholesale_v2.v2_pack_definitions (product_id, wid, name, color, source)
          values (p.id, W, 'Colour pack', c, 'prepack') returning id into pk;
        insert into wholesale_v2.v2_pack_components (pack_id, variant_id, qty_per_pack)
          select pk, v.id, case when p.source_ref = 'DT 1707' then 2 else 1 end
            from wholesale_v2.v2_product_variants v where not v.archived and v.product_id = p.id and v.extra_attrs->>'color' = c;
      end loop;

    elsif p.source_ref in ('SQ 33924','BS 73153') then   -- by size
      foreach s in array sizes loop
        insert into wholesale_v2.v2_pack_definitions (product_id, wid, name, color, source)
          values (p.id, W, 'Size ' || s || ' — every colour', null, 'prepack') returning id into pk;
        insert into wholesale_v2.v2_pack_components (pack_id, variant_id, qty_per_pack)
          select pk, v.id, 1 from wholesale_v2.v2_product_variants v where not v.archived and v.product_id = p.id and v.extra_attrs->>'size' = s;
      end loop;

    elsif p.source_ref = 'SQ 1706' then                 -- one mixed carton: every colour × (S1 M2 L2 XL1)
      insert into wholesale_v2.v2_pack_definitions (product_id, wid, name, color, source)
        values (p.id, W, 'Mixed carton', null, 'prepack') returning id into pk;
      insert into wholesale_v2.v2_pack_components (pack_id, variant_id, qty_per_pack)
        select pk, v.id, case v.extra_attrs->>'size' when 'M' then 2 when 'L' then 2 else 1 end
          from wholesale_v2.v2_product_variants v
         where not v.archived and v.product_id = p.id and v.extra_attrs->>'size' in ('S','M','L','XL');

    elsif p.source_ref in ('SQ 73201','DT 1732') then   -- full series: every colour × every size
      insert into wholesale_v2.v2_pack_definitions (product_id, wid, name, color, source)
        values (p.id, W, 'Full series', null, 'series') returning id into pk;
      insert into wholesale_v2.v2_pack_components (pack_id, variant_id, qty_per_pack)
        select pk, v.id, 1 from wholesale_v2.v2_product_variants v where not v.archived and v.product_id = p.id;
    end if;
  end loop;

  -- Setting a product to 'series' also makes the app's own "<name> — Full series" pack by trigger. One series pack per
  -- item is enough, so the trigger's copy is archived and the one made above is kept.
  update wholesale_v2.v2_pack_definitions set archived = true, updated_at = now()
   where wid = W and source = 'series' and name <> 'Full series' and not archived;

  -- The store's default "Main Catalog" was empty, and a signed-in buyer's packs are read through the first visible
  -- catalog — the Main one — so no pack ever reached the screen. Every demo item goes into it, as in any real store.
  insert into wholesale_v2.v2_catalog_products (catalog_id, product_id, sort_order, highlighted)
  select mc.id, pr.id, coalesce(cp.sort_order, 0), coalesce(cp.highlighted, false)
    from wholesale_v2.v2_products pr
    join wholesale_v2.v2_catalogs mc on mc.wid = W and mc.is_default
    left join wholesale_v2.v2_catalogs ss on ss.wid = W and ss.name = 'Spring–Summer 2027'
    left join wholesale_v2.v2_catalog_products cp on cp.catalog_id = ss.id and cp.product_id = pr.id
   where pr.wid = W and not pr.archived
     and not exists (select 1 from wholesale_v2.v2_catalog_products x where x.catalog_id = mc.id and x.product_id = pr.id);
end
$rules$;
