-- 175 — A new product always reaches the main storefront (Desk #937, 18 Dec 2026)
-- A storefront shows everything, or a picked list (174). Once the MAIN one is a picked list (one product was taken off it), a product
-- added later by Estalon, quick add or an import would have been on no website at all. It joins the main list too, at the top.
create or replace function wholesale_v2._t_product_in_store() returns trigger language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
begin
  insert into v2_catalog_products (catalog_id, product_id) select c.id, new.id from v2_catalogs c where c.wid = new.wid and c.is_default on conflict do nothing;
  insert into v2_catalog_products (catalog_id, product_id, sort_order)
  select sc.catalog_id, new.id, 0 from v2_storefronts s join v2_storefront_catalogs sc on sc.storefront_id = s.id where s.wid = new.wid and s.is_main on conflict do nothing;
  return new;
end $$;

-- "The shop is closed": the wholesaler switched every storefront off. A store whose plan has no website is NOT closed — its buyers order as before.
create or replace function wholesale_v2.v2_store_closed(p_wid text) returns boolean
 language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select v2_has_module(p_wid, 'website') and exists (select 1 from v2_storefronts where wid = p_wid)
     and not exists (select 1 from v2_storefronts where wid = p_wid and active);
$$;
revoke all on function wholesale_v2.v2_store_closed(text) from public;
grant execute on function wholesale_v2.v2_store_closed(text) to anon, authenticated;
