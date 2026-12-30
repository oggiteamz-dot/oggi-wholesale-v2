-- 219 (Desk #1281): hide and archive on the live rows of Hadi Test Store and Orca, then everything is undone (the last line always raises).
-- Good = the error message ends with "bad: (none)". If a named item is gone one day, pick another of the same kind.
do $t$
declare bad text := ''; r jsonb; n int; pid uuid; t uuid; o uuid;
begin
  select id into t from wholesale_v2.v2_user_profiles where wid = 'hadi-test' and role = 'wholesaler' limit 1;
  select id into o from wholesale_v2.v2_user_profiles where wid = 'orca' and role = 'wholesaler' order by created_at limit 1;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', t, 'role', 'authenticated')::text, true);
  select id into pid from wholesale_v2.v2_products where wid = 'hadi-test' and source_ref = 'EST-T1' and not archived;
  perform wholesale_v2.v2_estalon_item_off(133, 'hidden');
  if not (select archived from wholesale_v2.v2_products where id = pid) then bad := bad || ' store-hide'; end if;
  r := wholesale_v2.v2_estalon_item_off(133, 'archived');
  if r->>'site' <> 'off' or wholesale_v2.v2_estalon_batches(40)#>>'{archived,0,code}' <> 'EST-T1' then bad := bad || ' store-archive'; end if;
  perform wholesale_v2.v2_estalon_item_on(array[133]);
  if (select archived or source_ref is distinct from 'EST-T1' from wholesale_v2.v2_products where id = pid) then bad := bad || ' store-back'; end if;
  begin perform wholesale_v2.v2_estalon_item_off(352, 'hidden'); bad := bad || ' other-company'; exception when others then if sqlerrm <> 'no_item' then bad := bad || sqlerrm; end if; end;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', o, 'role', 'authenticated')::text, true);
  r := wholesale_v2.v2_estalon_item_off(190, 'archived'); if r->>'site' <> 'kept' then bad := bad || ' another batch has it'; end if;
  r := wholesale_v2.v2_estalon_item_off(229, 'archived', true); if r->>'site' <> 'off' or exists (select 1 from aistudio.shopify_products where code = '2611311') then bad := bad || ' orca-off'; end if;
  select count(*) into n from aistudio.auto_publish; insert into aistudio.auto_publish (job_file_id, run_id, auto_job, target) select r2.job_file_id, r2.id, 86, 'shopify' from aistudio.runs r2 where r2.auto_item = 352 limit 1;
  if (select count(*) from aistudio.auto_publish) <> n then bad := bad || ' went out while archived'; end if;
  r := wholesale_v2.v2_estalon_item_on(array[352]); if r->>'site' <> 'on' or not exists (select 1 from aistudio.shopify_products where code = '2611311' and live) then bad := bad || ' orca-back'; end if;
  if has_function_privilege('anon', 'wholesale_v2.v2_estalon_item_off(bigint,text,boolean)', 'execute') then bad := bad || ' doors'; end if;
  raise exception 'UNDONE bad: %', coalesce(nullif(bad, ''), '(none)');
end $t$;
