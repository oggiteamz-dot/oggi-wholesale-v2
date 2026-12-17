-- 174 — Storefronts replace catalogues (Desk #937, 18 Dec 2026)
-- Hadi: "I want to scrap the concept of a catalogue completely. It's a storefront. It's a website. We can have multiple storefronts,
-- each one could be active on its own, or we can turn them off whenever we want."
-- A storefront now has its OWN products: everything in the store, or the ones the wholesaler picked. The old catalogue table stays
-- underneath as the place a product list is kept (orders, offers and prices read it), but no screen shows one any more.
-- Nothing is deleted. Undo: put back the constraint and v2_save_storefront from 146, drop the functions below.

alter table wholesale_v2.v2_catalogs add column if not exists storefront_id uuid references wholesale_v2.v2_storefronts(id) on delete set null;
create unique index if not exists v2_catalogs_storefront_uq on wholesale_v2.v2_catalogs (storefront_id) where storefront_id is not null;
comment on column wholesale_v2.v2_catalogs.storefront_id is 'This list is the products of that storefront (174). null = the store''s full list (is_default), an offer, or a retired catalogue.';
alter table wholesale_v2.v2_storefronts drop constraint if exists v2_storefronts_main_is_live;

-- every product is always in the store's full list: "in no catalogue, so nobody can see it" cannot happen any more
create or replace function wholesale_v2._t_product_in_store() returns trigger language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
begin
  insert into v2_catalog_products (catalog_id, product_id) select c.id, new.id from v2_catalogs c where c.wid = new.wid and c.is_default on conflict do nothing;
  return new;
end $$;
drop trigger if exists product_in_store on wholesale_v2.v2_products;
create trigger product_in_store after insert on wholesale_v2.v2_products for each row execute function wholesale_v2._t_product_in_store();
insert into wholesale_v2.v2_catalog_products (catalog_id, product_id)
select c.id, p.id from wholesale_v2.v2_products p join wholesale_v2.v2_catalogs c on c.wid = p.wid and c.is_default on conflict do nothing;

-- the list behind one storefront (made the first time products are picked)
create or replace function wholesale_v2.v2__storefront_list(p_storefront uuid) returns uuid
 language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare v uuid; s v2_storefronts%rowtype;
begin
  select id into v from v2_catalogs where storefront_id = p_storefront;
  if v is null then
    select * into s from v2_storefronts where id = p_storefront;
    insert into v2_catalogs (wid, name, description, is_default, active, storefront_id)
    values (s.wid, s.name, 'The products of this storefront.', false, true, s.id) returning id into v;
  end if;
  update v2_catalogs set active = true where id = v and not active;
  delete from v2_storefront_catalogs where storefront_id = p_storefront and catalog_id <> v;
  insert into v2_storefront_catalogs (storefront_id, catalog_id, sort_order) values (p_storefront, v, 1) on conflict do nothing;
  return v;
end $$;
revoke all on function wholesale_v2.v2__storefront_list(uuid) from public, anon, authenticated;

create or replace function wholesale_v2.v2_storefront_picks(p_id uuid) returns jsonb
 language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := v2_my_wid(); lst uuid; whole boolean;
begin
  if w is null or not exists (select 1 from v2_storefronts where id = p_id and wid = w) then return null; end if;
  whole := not exists (select 1 from v2_storefront_catalogs where storefront_id = p_id);
  lst := case when whole then (select id from v2_catalogs where wid = w and is_default limit 1) else (select catalog_id from v2_storefront_catalogs where storefront_id = p_id order by sort_order limit 1) end;
  return jsonb_build_object('whole', whole,
    'products', (select coalesce(jsonb_agg(cp.product_id order by cp.highlighted desc, cp.sort_order, cp.added_at), '[]'::jsonb) from v2_catalog_products cp join v2_products p on p.id = cp.product_id and not p.archived where cp.catalog_id = lst),
    'pinned', (select coalesce(jsonb_agg(cp.product_id order by cp.sort_order), '[]'::jsonb) from v2_catalog_products cp where cp.catalog_id = lst and cp.highlighted));
end $$;

create or replace function wholesale_v2.v2_set_storefront_products(p_id uuid, p_whole boolean, p_products uuid[] default '{}', p_pinned uuid[] default '{}')
 returns table(ok boolean, msg text, product_count integer)
 language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := v2_my_wid(); lst uuid; ids uuid[];
begin
  if w is null or not exists (select 1 from v2_storefronts where id = p_id and wid = w) then return query select false, 'That storefront is not yours.', 0; return; end if;
  if p_whole then
    delete from v2_storefront_catalogs where storefront_id = p_id;
    select id into lst from v2_catalogs where wid = w and is_default limit 1;
  else
    select coalesce(array_agg(p.id order by array_position(p_products, p.id)), '{}') into ids from v2_products p where p.wid = w and p.id = any(p_products);
    if cardinality(ids) = 0 then return query select false, 'Pick at least one product, or choose "Everything in my store".', 0; return; end if;
    lst := v2__storefront_list(p_id);
    delete from v2_catalog_products where catalog_id = lst and product_id <> all(ids);
    insert into v2_catalog_products (catalog_id, product_id, sort_order) select lst, x.id, x.o::int from unnest(ids) with ordinality x(id, o)
      on conflict (catalog_id, product_id) do update set sort_order = excluded.sort_order;
  end if;
  update v2_catalog_products set highlighted = (product_id = any(coalesce(p_pinned, '{}'))) where catalog_id = lst and highlighted is distinct from (product_id = any(coalesce(p_pinned, '{}')));
  update v2_storefronts set updated_at = now() where id = p_id;
  return query select true, 'Saved.', (select count(*)::int from v2__storefront_products(p_id));
end $$;

-- each storefront on or off, the main one too
create or replace function wholesale_v2.v2_set_storefront_active(p_id uuid, p_active boolean) returns table(ok boolean, msg text)
 language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := v2_my_wid(); s v2_storefronts%rowtype;
begin
  select * into s from v2_storefronts where id = p_id and wid = w;
  if w is null or s.id is null then return query select false, 'That storefront is not yours.'; return; end if;
  update v2_storefronts set active = p_active, updated_at = now() where id = p_id;
  return query select true, case when p_active then 'On. Its link works now.' else 'Off. Nobody can open it until you switch it on again.' end;
end $$;

-- "Show in": which storefronts one product is in
create or replace function wholesale_v2.v2_product_storefronts(p_product uuid default null) returns table(id uuid, name text, slug text, is_main boolean, active boolean, whole boolean, shown boolean)
 language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select s.id, s.name, s.slug, s.is_main, s.active, w.whole,
         case when p_product is null then s.is_main or w.whole else w.whole or exists (select 1 from v2_storefront_catalogs sc join v2_catalog_products cp on cp.catalog_id = sc.catalog_id where sc.storefront_id = s.id and cp.product_id = p_product) end
    from v2_storefronts s cross join lateral (select not exists (select 1 from v2_storefront_catalogs sc where sc.storefront_id = s.id) as whole) w
   where s.wid = v2_my_wid() order by s.is_main desc, s.active desc, s.sort_order, s.name;
$$;

create or replace function wholesale_v2.v2_set_product_storefronts(p_product uuid, p_ids uuid[]) returns boolean
 language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := v2_my_wid(); s record; lst uuid; want boolean; whole boolean;
begin
  if w is null or not exists (select 1 from v2_products where id = p_product and wid = w) then return false; end if;
  for s in select id from v2_storefronts where wid = w loop
    want := s.id = any(coalesce(p_ids, '{}'));
    whole := not exists (select 1 from v2_storefront_catalogs where storefront_id = s.id);
    if whole and not want then            -- "everything" minus this one: from now on it is a picked list
      lst := v2__storefront_list(s.id);
      delete from v2_catalog_products where catalog_id = lst;
      insert into v2_catalog_products (catalog_id, product_id, sort_order, highlighted)
      select lst, p.id, row_number() over (order by d.highlighted desc nulls last, d.sort_order nulls last, p.created_at desc), coalesce(d.highlighted, false)
        from v2_products p left join (select cp.* from v2_catalog_products cp join v2_catalogs c on c.id = cp.catalog_id and c.wid = w and c.is_default) d on d.product_id = p.id
       where p.wid = w and not p.archived and p.id <> p_product;
    elsif not whole then
      select catalog_id into lst from v2_storefront_catalogs where storefront_id = s.id order by sort_order limit 1;
      if want then insert into v2_catalog_products (catalog_id, product_id, sort_order) values (lst, p_product, 0) on conflict do nothing;
      else delete from v2_catalog_products where catalog_id = lst and product_id = p_product; end if;
    end if;
  end loop;
  return true;
end $$;

-- where a store opens: its main storefront, or the first one that is on
create or replace function wholesale_v2.v2_home_storefront(p_wid text) returns text
 language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select s.slug from v2_storefronts s join v2_wholesalers w on w.wid = s.wid and coalesce(w.active, true)
   where s.wid = p_wid and s.active and v2_has_module(s.wid, 'website') order by s.is_main desc, s.sort_order, s.name limit 1;
$$;
-- an old catalogue link keeps working: it opens the storefront that took its place
create or replace function wholesale_v2.v2_storefront_for_token(p_token text) returns text
 language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select coalesce((select s.slug from v2_storefronts s where s.id = c.storefront_id and s.active), v2_home_storefront(c.wid))
    from v2_catalogs c where c.share_token = p_token and length(coalesce(p_token, '')) >= 8 limit 1;
$$;

revoke all on function wholesale_v2.v2_storefront_picks(uuid), wholesale_v2.v2_set_storefront_products(uuid, boolean, uuid[], uuid[]), wholesale_v2.v2_set_storefront_active(uuid, boolean),
  wholesale_v2.v2_product_storefronts(uuid), wholesale_v2.v2_set_product_storefronts(uuid, uuid[]), wholesale_v2.v2_home_storefront(text), wholesale_v2.v2_storefront_for_token(text) from public, anon;
grant execute on function wholesale_v2.v2_storefront_picks(uuid), wholesale_v2.v2_set_storefront_products(uuid, boolean, uuid[], uuid[]), wholesale_v2.v2_set_storefront_active(uuid, boolean),
  wholesale_v2.v2_product_storefronts(uuid), wholesale_v2.v2_set_product_storefronts(uuid, uuid[]) to authenticated;
grant execute on function wholesale_v2.v2_home_storefront(text), wholesale_v2.v2_storefront_for_token(text) to anon, authenticated;

do $m$
declare d text; n text; s record; c record; lst uuid; nid uuid; total int;
begin
  select pg_get_functiondef('wholesale_v2.v2_save_storefront(uuid,text,text,text,uuid,uuid[],boolean,text,boolean)'::regprocedure) into d;
  n := replace(d, $a$  if v_row.is_main and p_active is not null and not p_active then
    return query select false, 'The main storefront cannot be hidden. Make another one main first.', null::uuid, null::text; return;
  end if;$a$, $b$  -- 174: every storefront can be switched off, the main one too.$b$);
  if n = d then raise exception 'save_storefront: anchor not found'; end if;
  execute n;

  -- a storefront that showed catalogues gets them as its own list
  for s in select distinct sf.* from wholesale_v2.v2_storefronts sf join wholesale_v2.v2_storefront_catalogs sc on sc.storefront_id = sf.id loop
    lst := null;
    select k.id into lst from wholesale_v2.v2_storefront_catalogs sc join wholesale_v2.v2_catalogs k on k.id = sc.catalog_id
     where sc.storefront_id = s.id and k.kind = 'normal' and not k.is_default and k.storefront_id is null
       and not exists (select 1 from wholesale_v2.v2__storefront_products(s.id) x where not exists (select 1 from wholesale_v2.v2_catalog_products cp where cp.catalog_id = k.id and cp.product_id = x.product_id))
     order by sc.sort_order limit 1;
    if lst is null then
      insert into wholesale_v2.v2_catalogs (wid, name, description, is_default, active, storefront_id) values (s.wid, s.name, 'The products of this storefront.', false, true, s.id) returning id into lst;
      insert into wholesale_v2.v2_catalog_products (catalog_id, product_id, sort_order) select lst, x.product_id, row_number() over (order by x.sort_key) from wholesale_v2.v2__storefront_products(s.id) x;
    else
      update wholesale_v2.v2_catalogs set storefront_id = s.id, active = true where id = lst;
    end if;
    delete from wholesale_v2.v2_storefront_catalogs where storefront_id = s.id;
    insert into wholesale_v2.v2_storefront_catalogs (storefront_id, catalog_id, sort_order) values (s.id, lst, 1);
  end loop;

  -- every other catalogue with goods in it becomes a storefront, switched OFF until its wholesaler wants it; a copy of the whole store, or an empty one, retires
  for c in select k.* from wholesale_v2.v2_catalogs k where k.kind = 'normal' and not k.is_default and k.active and k.storefront_id is null loop
    select count(*) into total from wholesale_v2.v2_products p where p.wid = c.wid and not p.archived;
    if (select count(*) from wholesale_v2.v2_catalog_products cp join wholesale_v2.v2_products p on p.id = cp.product_id and not p.archived where cp.catalog_id = c.id) in (0, total) then
      update wholesale_v2.v2_catalogs set active = false where id = c.id;
    else
      insert into wholesale_v2.v2_storefronts (wid, slug, name, is_main, active, show_before_approval, sort_order)
      values (c.wid, wholesale_v2.v2_storefront_free_slug(c.wid || '-' || c.name), left(c.name, 80), false, false,
              coalesce((select w.show_before_approval from wholesale_v2.v2_wholesalers w where w.wid = c.wid), false),
              (select coalesce(max(sort_order), 100) + 10 from wholesale_v2.v2_storefronts x where x.wid = c.wid)) returning id into nid;
      update wholesale_v2.v2_catalogs set storefront_id = nid where id = c.id;
      insert into wholesale_v2.v2_storefront_catalogs (storefront_id, catalog_id, sort_order) values (nid, c.id, 1);
    end if;
  end loop;
end $m$;
