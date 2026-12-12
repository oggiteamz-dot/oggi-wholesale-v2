-- =============================================================================
-- 148b — AN APPROVED PHOTO GOES ON DISPLAY          Chat 8 of 10, Desk #778, 12 Dec 2026
-- =============================================================================
-- Brief G2: "photograph -> Desk -> AI generation -> approval -> posted to their
-- website automatically."
--
-- FOUND IN CHAT 8's PHONE TEST: approving a photo of a NEW code made the product and
-- hung the photo on it, and the app said "On your store ✓" — but a buyer sees only
-- products that sit in a catalog that is switched on (v2__catalog_rows reads
-- v2_catalog_products; Chat 5 shows such products in red as "Not on display").
-- A brand-new product was in no catalog, so no buyer could ever see it.
--
-- Now, when v2_auto_attach_image MAKES a product (not when it adds photos to one that
-- exists — a product the wholesaler hid stays hidden), it is put in:
--   1. the first switched-on, non-offer catalog of the store's MAIN storefront, or
--   2. the store's default catalog, or
--   3. its oldest switched-on, non-offer catalog.
-- A product made without a price is still made archived (unchanged): nothing is shown
-- that cannot be priced.
--
-- Everything else is the live definition from the Desk repo (studio/aistudio/004),
-- unchanged; this file is now its home. The reply gains 'catalog'.
-- =============================================================================
create or replace function wholesale_v2.v2_auto_attach_image(p_wid text, p_code text, p_url text, p_slot text,
                                                             p_facts jsonb default '{}'::jsonb, p_details jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer
set search_path = wholesale_v2, public, extensions, pg_temp as $$
declare pid uuid; made boolean := false; nm text; key text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  colours text[]; sizes text[]; price numeric; c text; z text; nvar int := 0; cat uuid;
begin
  if key = '' then raise exception 'no product code'; end if;
  select id into pid from v2_products
   where wid = p_wid and upper(regexp_replace(coalesce(source_ref, ''), '[^A-Za-z0-9]', '', 'g')) = key
   order by archived, created_at desc limit 1;
  if pid is null then
    price := nullif(regexp_replace(coalesce(p_details->>'price', ''), '[^0-9.]', '', 'g'), '')::numeric;
    nm := coalesce(nullif(btrim(p_details->>'name'), ''), initcap(coalesce(nullif(p_facts->>'garment_type', ''), 'Product')));
    if position(upper(p_code) in upper(nm)) = 0 then nm := nm || ' ' || p_code; end if;
    insert into v2_products (wid, name, description, category, source_ref, archived)
    values (p_wid, left(nm, 140),
            nullif(concat_ws(' · ', nullif(p_facts->>'fabric', ''), nullif(lower(p_facts->>'fit_cut'), '')), ''),
            nullif(btrim(p_details->>'category'), ''), p_code, price is null)
    returning id into pid;
    made := true;
    select array_agg(btrim(x)) into colours from jsonb_array_elements_text(coalesce(nullif(p_details->'colours', 'null'::jsonb), '[]'::jsonb)) x where btrim(x) <> '';
    if colours is null then
      select array_agg(x->>'name') into colours from jsonb_array_elements(coalesce(p_facts->'colourways', '[]'::jsonb)) x where coalesce(x->>'name', '') <> '';
    end if;
    select array_agg(btrim(x)) into sizes from jsonb_array_elements_text(coalesce(nullif(p_details->'sizes', 'null'::jsonb), '[]'::jsonb)) x where btrim(x) <> '';
    colours := coalesce(colours, array['One colour']);
    sizes := coalesce(sizes, array['One size']);
    foreach c in array colours[1:12] loop
      foreach z in array sizes[1:12] loop
        insert into v2_product_variants (product_id, sku, price, extra_attrs)
        values (pid, left(p_code || '-' || upper(left(regexp_replace(c, '[^A-Za-z0-9]', '', 'g'), 4)) || '-' || upper(regexp_replace(z, '\s+', '', 'g')), 80),
                price, jsonb_build_object('color', c, 'size', z))
        on conflict do nothing;
        nvar := nvar + 1;
      end loop;
    end loop;
    -- 148b: on display
    if price is not null then
      select sc.catalog_id into cat
        from v2_storefronts s
        join v2_storefront_catalogs sc on sc.storefront_id = s.id
        join v2_catalogs k on k.id = sc.catalog_id and k.active and coalesce(k.kind, 'normal') <> 'offer'
       where s.wid = p_wid and s.is_main
       order by sc.sort_order limit 1;
      if cat is null then select id into cat from v2_catalogs where wid = p_wid and is_default and active limit 1; end if;
      if cat is null then
        select id into cat from v2_catalogs where wid = p_wid and active and coalesce(kind, 'normal') <> 'offer' order by created_at limit 1;
      end if;
      if cat is not null then insert into v2_catalog_products (catalog_id, product_id) values (cat, pid) on conflict do nothing; end if;
    end if;
  end if;
  update v2_product_variants
     set images = case when made and p_slot = 'hero' then jsonb_build_array(p_url) || (coalesce(images, '[]'::jsonb) - p_url)
                       else (coalesce(images, '[]'::jsonb) - p_url) || jsonb_build_array(p_url) end,
         image_url = case when image_url is null or (made and p_slot = 'hero') then p_url else image_url end,
         updated_at = now()
   where product_id = pid and not archived;
  update v2_products set updated_at = now() where id = pid;
  return jsonb_build_object('product_id', pid, 'created', made, 'variants', nvar, 'catalog', cat);
end $$;
