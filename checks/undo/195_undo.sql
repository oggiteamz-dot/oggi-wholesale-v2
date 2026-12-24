-- Undo of 195 (companies in Estalon). Put the app back first (the commit before), then run this. Companies, batches and boards that were made stay in the
-- database; every login simply goes back to its own store.
do $mig$
declare n text; d text;
begin
  foreach n in array array['_cats_wid', '_colour_wid', '_sg_identity', 'v2_estalon_add_item', 'v2_estalon_approve', 'v2_estalon_ask_change',
      'v2_estalon_batches', 'v2_estalon_close', 'v2_estalon_delete', 'v2_estalon_deliver', 'v2_estalon_dest_info', 'v2_estalon_restore',
      'v2_estalon_review', 'v2_estalon_shop'] loop
    select replace(pg_get_functiondef(p.oid), 'wholesale_v2._est_wid()', 'wholesale_v2.v2_my_wid()') into strict d
      from pg_proc p where p.pronamespace = 'wholesale_v2'::regnamespace and p.proname = n;
    execute d;
  end loop;
end $mig$;
revoke execute on function wholesale_v2.v2_estalon_companies() from authenticated;
revoke execute on function wholesale_v2.v2_estalon_company_add(text) from authenticated;
drop policy if exists v2_product_img_estalon_insert on storage.objects;
drop policy if exists v2_product_img_estalon_update on storage.objects;
-- Square Kids back on Square's boards:  update wholesale_v2.v2_desk_links set style_company = null where wid = 'square-kids';
