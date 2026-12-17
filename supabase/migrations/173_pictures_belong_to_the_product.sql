-- 173 — Pictures belong to the product; stock is optional (Desk #937, 17 Dec 2026, Hadi's call + Recording 168)
--
-- "The second you de-link a picture from a colour, it's removed from the product. That's a bad thing."
-- "I de-linked the pictures so each is on the correct colour … I pressed save … everything got relinked."
-- "Whatever Gemini or Estalon makes and puts on a product may only go when the customer presses X."  (Rec. 168, 07:58)
-- "Should a wholesaler be able to put an item up for sale without typing how many pieces they have?" — "Yes."
--
-- Until now a picture existed only ON a colour (v2_product_variants.images), and Estalon put every picture on EVERY colour.
--   v2_products.gallery          every picture of the product, in order: [{url, kind}]. Colours point at some of them.
--   v2_products.gallery_removed  pictures the wholesaler removed with X. Estalon can never bring one back.
--   v2_products.hide_closeups    the wholesaler's switch: close-ups stay inside the item, not on the small pictures.
--   aistudio._run_shows_colour() which colour an Estalon image shows, read from the plan that made it.
-- Stock: v2_products.catalog_only (062) now means "stock is not counted": it can be ordered without a number. The first
-- receipt turns counting on by itself. Additive. Undo: restore the five functions below from 001/064/147/172 and drop the columns.

alter table wholesale_v2.v2_products add column if not exists gallery jsonb not null default '[]'::jsonb;
alter table wholesale_v2.v2_products add column if not exists gallery_removed text[] not null default '{}';
alter table wholesale_v2.v2_products add column if not exists hide_closeups boolean not null default false;
alter table wholesale_v2.v2_stock_reservations add column if not exists untracked boolean not null default false;
comment on column wholesale_v2.v2_products.gallery is 'Every picture of the product, in order: [{"url","kind"}]. A colour''s own pictures are on its variants; unlinking one there leaves it here. 173';
comment on column wholesale_v2.v2_products.gallery_removed is 'Pictures the wholesaler removed with X. Estalon never re-adds one. 173';

-- what an Estalon file is, from its name (…/closeup-736.jpg); anything else is a photo the wholesaler put in
create or replace function wholesale_v2.v2__image_kind(p_url text) returns text language sql immutable set search_path to 'pg_temp' as $$
  select coalesce(substring(p_url from '/(main|hero|worn|closeup|colours|colour|creative)-[0-9]+\.[A-Za-z0-9]+$'), 'photo');
$$;

-- WHICH COLOUR DOES THIS IMAGE SHOW? The plan says which client photo it was made from, and which photos show which colour.
create or replace function aistudio._run_shows_colour(p_run bigint) returns text
 language plpgsql stable security definer set search_path to 'aistudio', 'pg_temp' as $$
declare r aistudio.runs; pl jsonb; im jsonb; cws jsonb; txt text; n int; best text; other text;
begin
  select * into r from aistudio.runs where id = p_run;
  if r.id is null then return null; end if;
  if r.colour is not null then return r.colour; end if;
  select plan into pl from aistudio.plans where id = r.plan_id;
  cws := coalesce(pl->'facts'->'colourways', '[]'::jsonb);
  if jsonb_array_length(cws) = 0 then return null; end if;
  if jsonb_array_length(cws) = 1 then return nullif(btrim(cws->0->>'name'), ''); end if;
  select x into im from jsonb_array_elements(coalesce(pl->'images', '[]'::jsonb)) x where x->>'prompt' = r.prompt and x->>'slot' = r.slot limit 1;
  if im is null then return null; end if;
  txt := lower(concat_ws(' ', im->'checks'->>'must_see', im->'checks'->>'top', im->'checks'->>'bottom', im->'checks'->>'shoes'));
  select count(*), (array_agg(c->>'name' order by (position(lower(c->>'name') in txt) > 0) desc, length(c->>'name') desc))[1]
    into n, best from jsonb_array_elements(cws) c where coalesce(c->'photos', '[]'::jsonb) @> jsonb_build_array(im->'refs'->0);
  -- a colour the client only wrote (no photo of it) is made from another colour's photo: there the words decide
  if best is null or position(lower(best) in txt) = 0 then
    select c->>'name' into other from jsonb_array_elements(cws) c
     where jsonb_array_length(coalesce(c->'photos', '[]'::jsonb)) = 0 and position(lower(c->>'name') in txt) > 0 order by length(c->>'name') desc limit 1;
    best := coalesce(other, best);
  end if;
  return nullif(btrim(best), '');
exception when others then return null;      -- not knowing the colour is never a reason to lose an image
end $$;
revoke all on function aistudio._run_shows_colour(bigint) from public, anon, authenticated;

-- puts one picture on one colour only (and takes it off the others)
create or replace function wholesale_v2.v2__link_picture(p_product uuid, p_url text, p_colour text) returns integer
 language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare n int;
begin
  update v2_product_variants v
     set images = coalesce(v.images, '[]'::jsonb) - p_url,
         image_url = case when v.image_url = p_url then (coalesce(v.images, '[]'::jsonb) - p_url)->>0 else v.image_url end, updated_at = now()
   where v.product_id = p_product and not v.archived and lower(coalesce(v.extra_attrs->>'color', '')) <> lower(p_colour)
     and (v.image_url = p_url or coalesce(v.images, '[]'::jsonb) ? p_url);
  update v2_product_variants v
     set images = jsonb_build_array(p_url) || (coalesce(v.images, '[]'::jsonb) - p_url), image_url = p_url, updated_at = now()
   where v.product_id = p_product and not v.archived and lower(v.extra_attrs->>'color') = lower(p_colour);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function wholesale_v2.v2__link_picture(uuid, text, text) from public, anon, authenticated;

create or replace function wholesale_v2.v2_auto_attach_image(p_wid text, p_code text, p_url text, p_slot text, p_facts jsonb default '{}'::jsonb, p_details jsonb default '{}'::jsonb)
 returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'public', 'extensions', 'pg_temp' as $function$
declare pid uuid; made boolean := false; nm text; key text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  colours text[]; sizes text[]; price numeric; c text; z text; nvar int := 0; cat uuid;
  rid bigint; shows text; kind text; linked text; isnew boolean := false; ab text; used text[] := '{}'; i int := 0;
begin
  if key = '' then raise exception 'no product code'; end if;
  perform pg_advisory_xact_lock(hashtext('v2-attach-image'), hashtext(p_wid || '/' || key));      -- 172
  select id into pid from v2_products
   where wid = p_wid and upper(regexp_replace(coalesce(source_ref, ''), '[^A-Za-z0-9]', '', 'g')) = key
   order by archived, created_at desc limit 1;
  if pid is null then
    price := nullif(regexp_replace(coalesce(p_details->>'price', ''), '[^0-9.]', '', 'g'), '')::numeric;
    nm := coalesce(nullif(btrim(p_details->>'name'), ''), initcap(coalesce(nullif(p_facts->>'garment_type', ''), 'Product')));
    if position(upper(p_code) in upper(nm)) = 0 then nm := nm || ' ' || p_code; end if;
    insert into v2_products (wid, name, description, category, source_ref, archived, catalog_only)      -- 173: stock is not counted until some is entered
    values (p_wid, left(nm, 140),
            nullif(concat_ws(' · ', nullif(p_facts->>'fabric', ''), nullif(lower(p_facts->>'fit_cut'), '')), ''),
            nullif(btrim(p_details->>'category'), ''), p_code, price is null, true)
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
      -- 173: two colours starting the same ("white with blue", "white with black") had the same code, and the second was dropped
      ab := upper(left(regexp_replace(c, '[^A-Za-z0-9]', '', 'g'), 4));
      if ab = '' or ab = any(used) then ab := ab || (i + 1)::text; end if;
      used := used || ab;
      foreach z in array sizes[1:12] loop
        insert into v2_product_variants (product_id, sku, price, extra_attrs)
        values (pid, left(p_code || '-' || ab || '-' || upper(regexp_replace(z, '\s+', '', 'g')), 80),
                price, jsonb_build_object('color', c, 'size', z, 'colorRank', i))
        on conflict do nothing;
        nvar := nvar + 1;
      end loop;
      i := i + 1;
    end loop;
    if made then   -- 163: filed even without a price; hidden (archived) until the wholesaler finishes it
      select sc.catalog_id into cat
        from v2_storefronts s
        join v2_storefront_catalogs sc on sc.storefront_id = s.id
        join v2_catalogs k on k.id = sc.catalog_id and k.active and coalesce(k.kind, 'normal') <> 'offer'
       where s.wid = p_wid and s.is_main
       order by sc.sort_order limit 1;
      if cat is null then select id into cat from v2_catalogs where wid = p_wid and is_default and active limit 1; end if;
      if cat is null then
        select id into cat from v2_catalogs where wid = p_wid and active and coalesce(v2_catalogs.kind, 'normal') <> 'offer' order by created_at limit 1;
      end if;
      if cat is not null then insert into v2_catalog_products (catalog_id, product_id) values (cat, pid) on conflict do nothing; end if;
    end if;
  end if;

  -- 173: the picture goes on the PRODUCT. Sending the same one again changes nothing: whatever the wholesaler did with it stands.
  if exists (select 1 from v2_products where id = pid and p_url = any(gallery_removed)) then
    return jsonb_build_object('product_id', pid, 'created', made, 'variants', nvar, 'catalog', cat, 'removed_by_store', true);
  end if;
  kind := case when p_slot in ('main','hero','worn','closeup','colours','colour','creative') then p_slot else v2__image_kind(p_url) end;
  update v2_products set gallery = gallery || jsonb_build_array(jsonb_build_object('url', p_url, 'kind', kind)), updated_at = now()
   where id = pid and not (gallery @> jsonb_build_array(jsonb_build_object('url', p_url)));
  isnew := found;
  if isnew and p_slot in ('main', 'hero', 'colour') then      -- one colour on its own: it belongs to that colour and no other
    rid := nullif(substring(p_url from '-([0-9]+)\.[A-Za-z0-9]+$'), '')::bigint;
    if rid is not null then shows := aistudio._run_shows_colour(rid); end if;
    if shows is not null then
      select v.extra_attrs->>'color' into linked from v2_product_variants v
       where v.product_id = pid and not v.archived and lower(v.extra_attrs->>'color') = lower(shows) limit 1;
    end if;
    if linked is null and p_slot <> 'colour'
       and not exists (select 1 from v2_product_variants v where v.product_id = pid and not v.archived and v.image_url is not null) then
      select v.extra_attrs->>'color' into linked from v2_product_variants v where v.product_id = pid and not v.archived
       order by (v.extra_attrs->>'colorRank')::numeric nulls last, v.created_at, v.id limit 1;
    end if;
    if linked is not null then
      perform v2__link_picture(pid, p_url, linked);
      update aistudio.runs set colour = linked where id = rid and colour is null and shows is not null;
    end if;
  end if;
  if isnew and p_slot in ('main', 'hero') then                 -- the cover, until the wholesaler picks another
    update v2_product_variants set extra_attrs = extra_attrs || jsonb_build_object('heroImage', p_url)
     where product_id = pid and not archived and coalesce(extra_attrs->>'heroImage', '') = '';
  end if;
  return jsonb_build_object('product_id', pid, 'created', made, 'variants', nvar, 'catalog', cat, 'colour', linked);
end $function$;

-- a buyer's pictures: the close-ups and other pictures that belong to no single colour (gated exactly like the fabric, 147)
create or replace function wholesale_v2.v2_buyer_product_media(p_account_id uuid, p_token text default null::text)
 returns table(product_id uuid, gallery jsonb, hide_closeups boolean)
 language sql stable security definer set search_path to 'wholesale_v2' as $$
  with cats as (
    select bc.id from wholesale_v2.v2_buyer_catalogs(p_account_id) bc where p_account_id is not null
    union
    select t.id from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) t where p_token is not null and t.status = 'ok'
  ), prods as (select distinct cp.product_id from cats c join wholesale_v2.v2_catalog_products cp on cp.catalog_id = c.id)
  select p.id, p.gallery, p.hide_closeups from wholesale_v2.v2_products p join prods on prods.product_id = p.id
   where not p.archived and (jsonb_array_length(p.gallery) > 0 or p.hide_closeups);
$$;
revoke all on function wholesale_v2.v2_buyer_product_media(uuid, text) from public;
grant execute on function wholesale_v2.v2_buyer_product_media(uuid, text) to anon, authenticated;

do $m$
declare d text; n text;
begin
  -- Estalon › "this image is that colour": the store follows
  select pg_get_functiondef('wholesale_v2.v2_estalon_set_colour(bigint,text)'::regprocedure) into d;
  n := replace(d, $a$  select * into st from aistudio.auto_settings where client = 'wh:' || w;$a$, $b$  perform wholesale_v2.v2__link_picture(p.id, g->>'url', nm) from wholesale_v2.v2_products p, jsonb_array_elements(p.gallery) g      -- 173
    where p.wid = w and p.source_ref = cd and not p.archived and (g->>'url') ~ ('-' || p_run || '\.[A-Za-z0-9]+$');
  select * into st from aistudio.auto_settings where client = 'wh:' || w;$b$);
  if n = d then raise exception 'set_colour: anchor not found'; end if;
  execute n;

  -- stock that is not counted: the hold is written down, no number moves
  select pg_get_functiondef('wholesale_v2.v2_reserve_stock(uuid,uuid,integer,uuid,uuid,integer)'::regprocedure) into d;
  n := replace(d, $a$  -- Dead carts do not get a vote on what is sellable. (064)$a$, $b$  if exists (select 1 from v2_product_variants v join v2_products p on p.id = v.product_id where v.id = p_variant_id and p.catalog_only) then      -- 173
    insert into v2_stock_reservations (variant_id, location_id, qty, cart_id, buyer_id, expires_at, untracked)
    values (p_variant_id, p_location_id, p_qty, p_cart_id, p_buyer_id, now() + interval '7 days', true) returning * into v_res;
    return v_res;
  end if;
  -- Dead carts do not get a vote on what is sellable. (064)$b$);
  if n = d then raise exception 'reserve: anchor not found'; end if;
  execute n;

  select pg_get_functiondef('wholesale_v2.v2_release_reservation(bigint)'::regprocedure) into d;
  n := replace(d, $a$  if v_res is null then return; end if;$a$, $b$  if v_res is null then return; end if;
  if v_res.untracked then update v2_stock_reservations set status = 'released' where id = p_reservation_id; return; end if;      -- 173$b$);
  if n = d then raise exception 'release: anchor not found'; end if;
  execute n;

  select pg_get_functiondef('wholesale_v2.v2_confirm_reservation(bigint,uuid,uuid)'::regprocedure) into d;
  n := replace(d, $a$  if v_res is null then raise exception 'reservation not active or not found'; end if;$a$, $b$  if v_res is null then raise exception 'reservation not active or not found'; end if;
  if v_res.untracked then update v2_stock_reservations set status = 'confirmed' where id = p_reservation_id; return null; end if;      -- 173$b$);
  if n = d then raise exception 'confirm: anchor not found'; end if;
  execute n;

  select pg_get_functiondef('wholesale_v2.v2_receive_stock(uuid,uuid,integer,text,uuid,uuid,text)'::regprocedure) into d;
  n := replace(d, $a$  if p_qty <= 0 then raise exception 'qty must be positive'; end if;$a$, $b$  if p_qty <= 0 then raise exception 'qty must be positive'; end if;
  update v2_products p set catalog_only = false from v2_product_variants v where v.id = p_variant_id and p.id = v.product_id and p.catalog_only;      -- 173: entering stock starts counting it$b$);
  if n = d then raise exception 'receive: anchor not found'; end if;
  execute n;

  select pg_get_functiondef('wholesale_v2.v2_buyer_reopen_order(uuid,uuid)'::regprocedure) into d;
  n := replace(d, $a$     group by oi.variant_id
  loop$a$, $b$       and exists (select 1 from wholesale_v2.v2_inventory_movements m where m.reference_id = p_order_id and m.variant_id = oi.variant_id and m.movement_type = 'sale')      -- 173: only stock that was counted out goes back
     group by oi.variant_id
  loop$b$);
  if n = d then raise exception 'reopen: anchor not found'; end if;
  execute n;

  -- the shop window before approval: the main picture first
  select pg_get_functiondef('wholesale_v2.v2_storefront_preview(text)'::regprocedure) into d;
  n := replace(d, $a$         (select coalesce(nullif(v.image_url, ''), v.images -> 0 ->> 'url')$a$, $b$         (select coalesce(nullif(v.extra_attrs ->> 'heroImage', ''), nullif(v.image_url, ''), v.images ->> 0)      -- 173$b$);
  if n = d then raise exception 'preview: anchor not found'; end if;
  execute n;
end $m$;

-- every product gets its pictures: the main one first, then each colour's, in colour order
with pics as (
  select v.product_id, u.url, min(case when v.extra_attrs->>'heroImage' = u.url then -1 else coalesce((v.extra_attrs->>'colorRank')::numeric, 999) end) r, min(u.o) o
    from wholesale_v2.v2_product_variants v
    cross join lateral (select v.image_url url, 0 o union all select x, t.o from jsonb_array_elements_text(case when jsonb_typeof(v.images) = 'array' then v.images else '[]'::jsonb end) with ordinality t(x, o)) u
   where coalesce(u.url, '') <> '' and not v.archived group by 1, 2
)
update wholesale_v2.v2_products p set gallery = g.j
  from (select product_id, jsonb_agg(jsonb_build_object('url', url, 'kind', wholesale_v2.v2__image_kind(url)) order by r, o, url) j from pics group by 1) g
 where g.product_id = p.id and p.gallery = '[]'::jsonb;

-- no piece was ever entered for it: it is sold without counting
update wholesale_v2.v2_products p set catalog_only = true
 where not p.catalog_only and not exists (select 1 from wholesale_v2.v2_product_variants v join wholesale_v2.v2_inventory_movements m on m.variant_id = v.id where v.product_id = p.id)
   and not exists (select 1 from wholesale_v2.v2_product_variants v join wholesale_v2.v2_inventory_balances b on b.variant_id = v.id where v.product_id = p.id and b.qty_on_hand <> 0);
