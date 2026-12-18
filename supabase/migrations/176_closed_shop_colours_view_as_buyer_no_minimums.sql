-- 176 — Desk #942, 18 Dec 2026 (Hadi and his dad's walkthrough on the Honor Fold)
--   1. v2_storefront_goods        a shop with no prices still shows every colour and every picture of each item
--   2. v2_store_preview_session   "View as buyer": the wholesaler opens his own shop unlocked, without another account
--   3. v2_set_storefront_button   the banner's button does something, and the wholesaler picks what
--   4. minimum orders (MOQ) are gone: nothing checks them and nothing sends them to a shop. The old numbers stay in
--      their columns, unread, so nothing was destroyed.

-- ---------------------------------------------------------------- 1. the closed shop: colours and pictures, no price
-- Same gate as v2_storefront_preview (146): nothing at all unless the wholesaler shows goods before approval.
-- There is no price, cost, stock or SKU in here, and there must never be one.
create or replace function wholesale_v2.v2_storefront_goods(p_slug text) returns jsonb
 language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  with goods as (
    select p.*, sp.sort_key
      from v2_storefronts s
      cross join lateral v2__storefront_products(s.id) sp
      join v2_products p on p.id = sp.product_id
     where s.id = v2__storefront_by_slug(p_slug) and s.show_before_approval
     order by sp.sort_key, p.created_at desc
     limit 300
  ),
  vars as (
    select v.product_id, v.id, v.image_url, v.images,
           nullif(btrim(coalesce(v.extra_attrs ->> 'color', v.extra_attrs ->> 'colour', '')), '') as colour,
           nullif(btrim(v.extra_attrs ->> 'colorHex'), '') as hex,
           nullif(btrim(v.extra_attrs ->> 'size'), '') as size,
           case when (v.extra_attrs ->> 'colorRank') ~ '^\d{1,4}$' then (v.extra_attrs ->> 'colorRank')::int end as rnk,
           nullif(v.extra_attrs ->> 'cutoutUrl', '') as cutout,
           nullif(v.extra_attrs ->> 'heroImage', '') as hero
      from v2_product_variants v join goods g on g.id = v.product_id
     where not coalesce(v.archived, false)
  ),
  pics as (   -- every picture of every colour, once, in its own order
    select product_id, colour, u, min(o) as o from (
      select product_id, colour, image_url as u, 0::bigint as o from vars where coalesce(image_url, '') <> ''
      union all
      select vars.product_id, vars.colour, x.u, x.o from vars,
             lateral jsonb_array_elements_text(case when jsonb_typeof(vars.images) = 'array' then vars.images else '[]'::jsonb end) with ordinality as x(u, o)
    ) a where colour is not null and coalesce(u, '') <> '' group by 1, 2, 3
  ),
  cols as (
    select product_id, colour, min(hex) as hex, min(rnk) as rnk, min(cutout) as cutout, min(id::text) as firstid
      from vars where colour is not null group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', g.id, 'name', g.name, 'category', g.category, 'description', g.description, 'material', g.material,
           'created_at', g.created_at, 'selling_model', g.selling_model, 'hide_closeups', g.hide_closeups,
           'gallery', coalesce(g.gallery, '[]'::jsonb),
           'hero', (select min(v.hero) from vars v where v.product_id = g.id),
           'image', (select coalesce(nullif(v.image_url, ''), v.images ->> 0) from vars v
                      where v.product_id = g.id and (coalesce(v.image_url, '') <> '' or jsonb_array_length(case when jsonb_typeof(v.images) = 'array' then v.images else '[]'::jsonb end) > 0)
                      order by v.rnk nulls last, v.id limit 1),
           'sizes', (select coalesce(jsonb_agg(distinct v.size), '[]'::jsonb) from vars v where v.product_id = g.id and v.size is not null),
           'colours', (select coalesce(jsonb_agg(jsonb_build_object('name', c.colour, 'hex', c.hex, 'cutout', c.cutout,
                          'images', (select coalesce(jsonb_agg(k.u order by k.o, k.u), '[]'::jsonb) from pics k where k.product_id = g.id and k.colour = c.colour))
                          order by c.rnk nulls last, c.firstid), '[]'::jsonb) from cols c where c.product_id = g.id)
         ) order by g.sort_key, g.created_at desc), '[]'::jsonb)
    from goods g;
$$;
revoke all on function wholesale_v2.v2_storefront_goods(text) from public;
grant execute on function wholesale_v2.v2_storefront_goods(text) to anon, authenticated;

-- ------------------------------------------------------------------------------------------------ 2. View as buyer
-- One hidden buyer account per store, made the first time its own wholesaler asks, with a password nobody knows. It
-- belongs to no client, so it sees the store's normal prices and its offers. It can fill a cart; it can never send an order.
create or replace function wholesale_v2.v2_store_preview_session()
 returns table(ok boolean, account_id uuid, client_id uuid, wid text, wholesaler_name text, shop_name text, discount_pct numeric, actor_label text, main_slug text)
 language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp' as $$
#variable_conflict use_column
declare v_wid text := v2_my_wid(); v_id uuid;
begin
  if auth.uid() is null or v_wid is null then
    return query select false, null::uuid, null::uuid, null::text, null::text, null::text, null::numeric, null::text, null::text; return;
  end if;
  select a.id into v_id from v2_portal_accounts a where a.wid = v_wid and a.role = 'buyer' and a.username = '__store_preview';
  if v_id is null then
    insert into v2_portal_accounts (wid, role, username, password_hash, actor_label)
    values (v_wid, 'buyer', '__store_preview', crypt(gen_random_uuid()::text || gen_random_uuid()::text, gen_salt('bf')), 'Store preview')
    on conflict do nothing;
    select a.id into v_id from v2_portal_accounts a where a.wid = v_wid and a.role = 'buyer' and a.username = '__store_preview';
  end if;
  return query
    select true, v_id, null::uuid, w.wid, w.name, null::text, 0::numeric, 'Store preview'::text,
           (select s.slug from v2_storefronts s where s.wid = w.wid and s.active order by s.is_main desc, s.sort_order limit 1)
      from v2_wholesalers w where w.wid = v_wid;
end $$;
revoke all on function wholesale_v2.v2_store_preview_session() from public, anon;
grant execute on function wholesale_v2.v2_store_preview_session() to authenticated;

-- ------------------------------------------------------------------------------------------------ 3. the banner button
create or replace function wholesale_v2.v2_set_storefront_button(p_id uuid, p_text text, p_to text, p_key text default null)
 returns table(ok boolean, msg text)
 language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare v_wid text := v2_my_wid(); v_key text := nullif(left(btrim(coalesce(p_key, '')), 80), '');
begin
  if v_wid is null or not exists (select 1 from v2_storefronts s where s.id = p_id and s.wid = v_wid) then
    return query select false, 'That storefront is not yours.'; return;
  end if;
  if coalesce(p_to, '') not in ('collection', 'category', 'product', 'offer', 'signup') then
    return query select false, 'Choose what the button opens.'; return;
  end if;
  if p_to = 'category' and v_key is null then return query select false, 'Choose the category it opens.'; return; end if;
  if p_to = 'product' and not exists (select 1 from v2_products p where p.id::text = v_key and p.wid = v_wid) then
    return query select false, 'Choose the product it opens.'; return;
  end if;
  update v2_storefronts s
     set hero_cta = nullif(left(btrim(coalesce(p_text, '')), 40), ''),
         layout = coalesce(s.layout, '{}'::jsonb) || jsonb_build_object('cta', jsonb_strip_nulls(jsonb_build_object(
                    'to', p_to, 'key', case when p_to = 'category' then lower(v_key) when p_to = 'product' then v_key end))),
         updated_at = now()
   where s.id = p_id;
  return query select true, 'Saved.';
end $$;
revoke all on function wholesale_v2.v2_set_storefront_button(uuid, text, text, text) from public, anon;
grant execute on function wholesale_v2.v2_set_storefront_button(uuid, text, text, text) to authenticated;

-- ------------------------------------------------------------------------ edits to functions that already exist
-- Each edit is made on the function as it RUNS, not on an older file, and stops the migration if its place is not found.
do $mig$
declare d text; a int; b int;
begin
  -- the builder's own Save keeps the button's choice
  d := pg_get_functiondef('wholesale_v2.v2_set_storefront_layout(uuid, jsonb)'::regprocedure);
  if position($s$s.layout ? 'cta'$s$ in d) = 0 then
    a := position($s$'media', coalesce((p_layout ->> 'media') <> 'false', true)),$s$ in d);
    if a = 0 then raise exception '176: v2_set_storefront_layout is not the version expected'; end if;
    d := replace(d, $s$'media', coalesce((p_layout ->> 'media') <> 'false', true)),$s$,
      $s$'media', coalesce((p_layout ->> 'media') <> 'false', true))
                  || case when s.layout ? 'cta' then jsonb_build_object('cta', s.layout -> 'cta') else '{}'::jsonb end,$s$);
    execute d;
  end if;

  -- 4. no minimums: the order
  d := pg_get_functiondef('wholesale_v2.v2_submit_order(text, text, uuid, jsonb, uuid, uuid, uuid, text)'::regprocedure);
  if position('order_min_qty' in d) > 0 then
    a := position('  for v_line in select * from tmp_order_lines where qty < variant_moq_qty' in d);
    b := position('  select order_min_qty, order_min_value into v_wholesaler' in d);
    if a = 0 or b <= a then raise exception '176: v2_submit_order (item minimums) is not the version expected'; end if;
    d := left(d, a - 1) || substr(d, b);
    a := position('  select order_min_qty, order_min_value into v_wholesaler' in d);
    b := position('  -- Migration 086: notes = the BUYER' in d);
    if a = 0 or b <= a then raise exception '176: v2_submit_order (order minimum) is not the version expected'; end if;
    d := left(d, a - 1) || substr(d, b);
    a := position('  if v_wholesaler.order_min_value is not null' in d);
    b := position('  update v2_orders set subtotal = v_subtotal' in d);
    if a = 0 or b <= a then raise exception '176: v2_submit_order (minimum value) is not the version expected'; end if;
    d := left(d, a - 1) || substr(d, b);
  end if;
  if position('__store_preview' in d) = 0 then
    if position('    p_buyer_label := v_account.actor_label;' in d) = 0 then raise exception '176: v2_submit_order (buyer) is not the version expected'; end if;
    d := replace(d, '    p_buyer_label := v_account.actor_label;', $s$    p_buyer_label := v_account.actor_label;
    if v_account.username = '__store_preview' then      -- 176: View as buyer
      raise exception 'This is your own preview of the store, so the order was not sent.';
    end if;$s$);
  end if;
  execute d;

  -- 4. no minimums: per colour
  d := pg_get_functiondef('wholesale_v2.v2_enforce_selling_model(uuid, boolean, text)'::regprocedure);
  a := position('  if v_min is not null' in d);
  if a > 0 then
    b := position('end;' || chr(10) || '$function$' in d);
    if b <= a then raise exception '176: v2_enforce_selling_model is not the version expected'; end if;
    d := left(d, a - 1) || substr(d, b);
    d := replace(d, 'select selling_model, moq_per_colour into v_model, v_min', 'select selling_model into v_model');
    execute d;
  end if;

  -- 4. no minimums: what a shop is sent. The columns keep their names and places, so an app still open on an old version works.
  d := pg_get_functiondef('wholesale_v2.v2__catalog_rows(uuid)'::regprocedure);
  if position('p.moq_qty, p.moq_reorder_qty' in d) > 0 then
    d := replace(d, 'p.moq_qty, p.moq_reorder_qty', '1, null::integer');
    d := replace(d, 'p.moq_per_colour', 'null::integer');
    d := replace(d, 'v.extra_attrs, v.moq_qty,', 'v.extra_attrs, 1,');
    execute d;
  end if;
end $mig$;
