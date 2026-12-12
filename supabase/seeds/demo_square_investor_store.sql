-- Investor demo store "SQUARE Wholesale (demo)", wid demo-square (12 Dec 2026, Desk #778 follow-up).
-- Square's real styles and approved photos (design/previews/square-storefront). Prices, fabric and stock are SAMPLES. Each colour carries only photos of that colour.
-- A separate store: Square's real store (wid sq) is not touched. Skips itself if demo-square already exists.
-- The investor buyer login is NOT in this file (public repo): it was made directly on the database for Hadi.
do $seed$
declare
  B constant text := 'https://oggi-wholesale-v2.oggi-teamz.workers.dev/design/previews/square-storefront/';
  D constant jsonb := '[{"c":"DT 49096","n":"Linen Pocket Shirt","cat":"Shirts","ck":"tops","p":9.5,"ph":{"BURGUNDY":["dt49096_hero"],"BEIGE":["dt49096_close"]},"fab":"Linen blend, relaxed fit"},{"c":"DT 49092","n":"Linen Popover Shirt","cat":"Shirts","ck":"tops","p":9,"ph":{"OLIVE":["dt49092_hero","dt49092_col"],"WHITE":["dt49092_col"],"NAVY":["dt49092_col"],"BEIGE":["dt49092_col"]},"fab":"Linen blend, half placket"},{"c":"DT 1708","n":"Drawstring Trousers","cat":"Trousers","ck":"bottoms","p":7.5,"ph":{"KHAKI":["dt1708_hero"],"GRAY":["dt1708_b"]},"fab":"Cotton twill, elastic drawstring waist"},{"c":"DT 1727","n":"Relaxed Drawstring Trousers","cat":"Trousers","ck":"bottoms","p":7.5,"ph":{"BEIGE":["dt1727_hero"],"LIGHT ARMY":["dt1727_b"]},"fab":"Cotton blend, tapered leg"},{"c":"DT 1707","n":"Tapered Drawstring Trousers","cat":"Trousers","ck":"bottoms","p":7.25,"ph":{"GRAY":["dt1707_hero"],"ARMY":["dt1707_b"],"NAVY":["dt1707_navy"]},"fab":"Soft stretch cotton"},{"c":"SQ 1706","n":"Everyday Drawstring Trousers","cat":"Trousers","ck":"bottoms","p":6.75,"ph":{"ARMY":["sq1706_hero"],"NAVY":["sq1706_b"]},"fab":"Cotton twill, regular fit"},{"c":"DT 1710","n":"Slim Chinos","cat":"Chinos","ck":"bottoms","p":8.5,"ph":{"COFFEE":["dt1710_hero","dt1710_close"]},"fab":"Stretch cotton chino, slim fit"},{"c":"DT 1732","n":"Classic Chinos","cat":"Chinos","ck":"bottoms","p":8.5,"ph":{"KHAKI":["dt1732_hero"],"NAVY":["dt1732_b"]},"fab":"Cotton chino, regular fit"},{"c":"SQ 33922","n":"Heavyweight Oversized Tee","cat":"T-shirts","ck":"tops","p":4.75,"ph":{"WHITE":["sq33922_hero","sq33922_col"],"BONE":["sq33922_col"],"BLACK":["sq33922_col"],"GREEN":["sq33922_col"]},"fab":"Heavy cotton jersey, dropped shoulder"},{"c":"SQ 33923","n":"Signature Oversized Tee","cat":"T-shirts","ck":"tops","p":4.75,"ph":{"WHITE":["sq33923_hero","sq33923_col"],"STONE":["sq33923_col"],"SAGE GREEN":["sq33923_col"],"BLACK":["sq33923_col"]},"fab":"Cotton jersey, small chest print"},{"c":"SQ 33924","n":"Back Print Oversized Tee","cat":"T-shirts","ck":"tops","p":5,"ph":{"BONE":["sq33924_hero","sq33924_col"],"FOREST GREEN":["sq33924_col"],"BLACK":["sq33924_col"],"WHITE":["sq33924_col"]},"fab":"Cotton jersey, back print"},{"c":"SQ 33937","n":"Embossed Oversized Tee","cat":"T-shirts","ck":"tops","p":5.25,"ph":{"WHITE":["sq33937_hero"],"STONE":["sq33937_b"]},"fab":"Heavy cotton, tonal emboss"},{"c":"SQ 73201","n":"Graphic Collar Tee","cat":"T-shirts","ck":"tops","p":5,"ph":{"WHITE":["sq73201_hero","sq73201_col"],"BROWN":["sq73201_col"],"STONE":["sq73201_col"],"SLATE BLUE":["sq73201_col"],"BLACK":["sq73201_col"]},"fab":"Cotton jersey, collar print"},{"c":"BS 73151","n":"Raised Logo Tee","cat":"T-shirts","ck":"tops","p":5.5,"ph":{"STONE":["bs73151_hero"],"BLACK":["bs73151_b"]},"fab":"Heavy cotton, raised logo"},{"c":"BS 73153","n":"Brushstroke Graphic Tee","cat":"T-shirts","ck":"tops","p":5.25,"ph":{"DUSTY BLUE":["bs73153_col"],"BLACK":["bs73153_col"],"GREEN":["bs73153_col"],"WHITE":["bs73153_col"]},"fab":"Cotton jersey, front graphic"}]';
  H constant jsonb := '{"BURGUNDY":"#6d1f2e","BEIGE":"#d8c7a8","WHITE":"#f5f3ee","OLIVE":"#6b6b3a","NAVY":"#1f2a44","KHAKI":"#b3a17a","SAND":"#cdb894","GRAY":"#8a8d91","GREY":"#8a8d91","BLACK":"#1a1a1a","LIGHT ARMY":"#8a8a5e","COFFEE":"#5a3d2b","ARMY":"#4b5320","BONE":"#e6dfd0","GREEN":"#3c6e47","STONE":"#b8ad9b","SAGE GREEN":"#9caf88","FOREST GREEN":"#2f4f3a","BROWN":"#6b4a33","SLATE BLUE":"#5f7590","DUSTY BLUE":"#8aa1b8"}';
  S constant text[] := array['S','M','L','XL','XXL'];
  Q constant int[]  := array[60,120,60,48,36];
  loc uuid; pid uuid; vid uuid; cat_all uuid; cat_tees uuid; cat_linen uuid; cat_offer uuid;
  p jsonb; col text; imgs text[]; i int := 0; r int; today date := (now() at time zone 'Asia/Beirut')::date;
begin
  if exists (select 1 from wholesale_v2.v2_wholesalers where wid = 'demo-square') then
    raise notice 'demo-square already exists — nothing done'; return;
  end if;
  insert into public.wholesalers (wid, brand, name, currency)
    values ('demo-square', 'SQUARE Wholesale', 'SQUARE Wholesale (demo)', '$') on conflict (wid) do nothing;
  insert into wholesale_v2.v2_wholesalers (wid, brand, name, currency, access_mode, show_before_approval, plan_code, trust_message, payment_terms, location)
    values ('demo-square', 'SQUARE Wholesale', 'SQUARE Wholesale (demo)', '$', 'open', true, 'desk_website',
            'Order by the series · confirmed on WhatsApp', 'Cash on delivery', 'Beirut');
  insert into wholesale_v2.v2_locations (wid, name, is_default) values ('demo-square', 'Main warehouse', true) returning id into loc;

  insert into wholesale_v2.v2_catalogs (wid, name, description, active, is_public, share_token, kind)
    values ('demo-square', 'Spring–Summer 2027', 'Every style, priced per piece, sold by the series', true, true,
            substr(md5(random()::text || clock_timestamp()::text), 1, 24), 'normal') returning id into cat_all;
  insert into wholesale_v2.v2_catalogs (wid, name, description, active, is_public, kind)
    values ('demo-square', 'Oversized tees', 'Heavyweight basics in bulk', true, false, 'normal') returning id into cat_tees;
  insert into wholesale_v2.v2_catalogs (wid, name, description, active, is_public, kind)
    values ('demo-square', 'Linen & trousers', 'Linen shirts, drawstring trousers and chinos', true, false, 'normal') returning id into cat_linen;
  insert into wholesale_v2.v2_catalogs (wid, name, description, active, is_public, kind, offer_pct, starts_on, ends_on, offer_combine)
    values ('demo-square', 'Launch offer — tees', '10% off every oversized tee', true, false, 'offer', 10, today, today + 21, false)
    returning id into cat_offer;

  for p in select * from jsonb_array_elements(D) loop
    insert into wholesale_v2.v2_products (wid, name, description, category, category_key, selling_model, ratio_curve, base_unit, source_ref, material, moq_qty, is_public)
      values ('demo-square', p->>'n', p->>'fab', p->>'cat', p->>'ck', 'ratio',
              jsonb_build_object('sizes', to_jsonb(S), 'weights', '[1,2,1,1,1]'::jsonb), 1, p->>'c', p->>'fab', 1, true)
      returning id into pid;
    -- one colour per photographed colour: each colour shows only photos of that colour
    -- (or Square's colour line-up picture); colours Square has no photo of are left out
    for col in select k from jsonb_each(p->'ph') with ordinality t(k, v, o) order by o loop
      select array_agg(B || 'img-web/' || x || '.webp' order by n) into imgs
        from jsonb_array_elements_text(p->'ph'->col) with ordinality t(x, n);
      for r in 1..5 loop
        insert into wholesale_v2.v2_product_variants (product_id, sku, price, retail_price, extra_attrs, image_url, images, size_rank)
          values (pid, replace(p->>'c', ' ', '') || '-' || replace(col, ' ', '') || '-' || S[r], (p->>'p')::numeric, round((p->>'p')::numeric * 2.2, 2),
                  jsonb_build_object('size', S[r], 'color', initcap(lower(col)), 'colorHex', H->>col, 'sellMode', 'ratio'),
                  imgs[1], coalesce(to_jsonb(imgs[2:]), '[]'::jsonb), r)
          returning id into vid;
        perform wholesale_v2.v2_receive_stock(vid, loc, Q[r], 'manual', null, null, 'Investor demo opening stock');
      end loop;
    end loop;
    insert into wholesale_v2.v2_catalog_products (catalog_id, product_id, sort_order, highlighted) values (cat_all, pid, i, i in (0, 2, 8));
    if p->>'cat' = 'T-shirts' then
      insert into wholesale_v2.v2_catalog_products (catalog_id, product_id, sort_order) values (cat_tees, pid, i), (cat_offer, pid, i);
    else
      insert into wholesale_v2.v2_catalog_products (catalog_id, product_id, sort_order) values (cat_linen, pid, i);
    end if;
    i := i + 1;
  end loop;

  update wholesale_v2.v2_storefronts set name = 'SQUARE Wholesale', tagline = 'Simple living — menswear wholesale',
      hero_url = B || 'video/square-hero.mp4', hero_media_type = 'video', hero_cta = 'Shop Spring–Summer 2027', show_before_approval = true
    where wid = 'demo-square' and is_main;
  insert into wholesale_v2.v2_storefronts (wid, slug, name, tagline, is_main, active, sort_order, hero_url, hero_media_type, hero_cta, show_before_approval) values
    ('demo-square', 'demo-square-tees',  'SQUARE Tees', 'Heavyweight oversized tees — 10% off this month', false, true, 10, B || 'img-web/sq33922_hero.webp', 'image', 'Shop the tees', true),
    ('demo-square', 'demo-square-linen', 'SQUARE Linen & Trousers', 'Linen shirts and easy trousers for the long days', false, true, 20, B || 'img-web/dt49096_hero.webp', 'image', 'Shop linen', true);
  insert into wholesale_v2.v2_storefront_catalogs (storefront_id, catalog_id)
    select s.id, c.id from wholesale_v2.v2_storefronts s, (values (cat_tees), (cat_offer)) c(id) where s.slug = 'demo-square-tees'
    union all
    select s.id, cat_linen from wholesale_v2.v2_storefronts s where s.slug = 'demo-square-linen';
end
$seed$;
