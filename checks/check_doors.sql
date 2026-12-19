-- Who can do what, tried for real and always rolled back (Wholesale V3 · C0, migration 192).
-- Run it on the live database. It signs in as a stranger, a shop, a salesperson, the warehouse, a wholesaler, another wholesaler and the OGGI
-- owner, holds stock, places orders, picks one and saves a secret, then throws everything away by raising an error at the end.
-- So it ALWAYS ends in an "error". Read the text: "ALL DOORS HOLD" is the pass, "FAIL" names every line that begins with BAD.
do $t$
declare out text := ''; buyer uuid; rep uuid; wh uuid; v uuid; loc uuid; other_v uuid; other_loc uuid; cart uuid := gen_random_uuid(); r record; hold bigint; ord uuid; n bigint; bal int; owner_uid uuid; mer uuid; other_uid uuid; code text; cl uuid; vprice numeric; tok text; b boolean; i int; lines jsonb;
begin
  select a.id, a.client_id into buyer, cl from wholesale_v2.v2_portal_accounts a where a.wid='demo-meridian' and a.username='nadia' and a.role='buyer';
  select a.id into rep from wholesale_v2.v2_portal_accounts a where a.username='rep-meridian';
  select s.id into wh from wholesale_v2.v2_staff_accounts s where s.username='wh-meridian';
  select p.id into owner_uid from wholesale_v2.v2_user_profiles p where p.role='owner' limit 1;
  select p.id into mer from wholesale_v2.v2_user_profiles p where p.wid='demo-meridian' limit 1;
  select p.id into other_uid from wholesale_v2.v2_user_profiles p where p.wid='demo-loom' limit 1;
  select ib.variant_id, ib.location_id into v, loc from wholesale_v2.v2_inventory_balances ib join wholesale_v2.v2_product_variants x on x.id=ib.variant_id join wholesale_v2.v2_products p on p.id=x.product_id
    where p.wid='demo-meridian' and not p.archived and not x.archived and not coalesce(p.catalog_only,false) and p.selling_model is distinct from 'prepack' and x.price is not null and x.sku is not null and ib.qty_on_hand - ib.qty_reserved > 20
      and not exists (select 1 from wholesale_v2.v2_pack_definitions d where d.product_id=p.id) limit 1;
  if v is null then select ib.variant_id, ib.location_id into v, loc from wholesale_v2.v2_inventory_balances ib join wholesale_v2.v2_product_variants x on x.id=ib.variant_id join wholesale_v2.v2_products p on p.id=x.product_id where p.wid='demo-meridian' and p.selling_model in ('open') and x.price is not null and ib.qty_on_hand - ib.qty_reserved > 20 limit 1; end if;
  select ib.variant_id, ib.location_id into other_v, other_loc from wholesale_v2.v2_inventory_balances ib join wholesale_v2.v2_product_variants x on x.id=ib.variant_id join wholesale_v2.v2_products p on p.id=x.product_id where p.wid='demo-loom' and ib.qty_on_hand>20 limit 1;
  select sku into code from wholesale_v2.v2_product_variants where id=v;
  out := out || format('setup v=%s code=%s', v is not null, code is not null);

  -- A stranger ----------------------------------------------------------------
  perform set_config('request.jwt.claims','{"role":"anon"}',true); set local role anon;
  begin perform wholesale_v2.v2_reserve_stock(v,loc,1,cart); out := out||E'\nBAD  stranger held stock'; exception when others then out := out||E'\nok   stranger cannot hold: '||sqlerrm; end;
  begin perform wholesale_v2.v2_set_integration_secret('demo-meridian','shopify','x','y'); out := out||E'\nBAD  stranger set a secret'; exception when others then out := out||E'\nok   stranger secret: '||sqlerrm; end;
  begin perform wholesale_v2.v2_confirm_reservation(1); out := out||E'\nBAD  stranger confirm'; exception when others then out := out||E'\nok   stranger confirm: '||sqlerrm; end;
  begin perform wholesale_v2.v2_rate_limit_check('x',1,1); out := out||E'\nBAD  stranger rate'; exception when others then out := out||E'\nok   stranger rate: '||sqlerrm; end;
  -- A shop --------------------------------------------------------------------
  begin select * into r from wholesale_v2.v2_reserve_stock(v,loc,3,cart,buyer); hold := r.id; out := out||E'\n'||case when hold is not null then 'ok   shop holds 3' else 'BAD  shop hold empty' end; exception when others then out := out||E'\nBAD  shop hold: '||sqlerrm; end;
  begin perform wholesale_v2.v2_reserve_stock(other_v,other_loc,1,cart,buyer); out := out||E'\nBAD  shop held another store'; exception when others then out := out||E'\nok   shop, other store: '||sqlerrm; end;
  perform wholesale_v2.v2_release_reservation(hold, gen_random_uuid()); perform wholesale_v2.v2_release_reservation(hold);
  reset role; select status='active' into b from wholesale_v2.v2_stock_reservations where id=hold; out := out||E'\n'||case when b then 'ok   a wrong cart cannot release' else 'BAD  wrong cart released' end; set local role anon;
  lines := jsonb_build_array(jsonb_build_object('reservation_id',hold,'variant_id',v,'qty',3));
  begin perform wholesale_v2.v2_submit_order('demo-meridian','x',loc,lines); out := out||E'\nBAD  stranger ordered'; exception when others then out := out||E'\nok   stranger order: '||sqlerrm; end;
  begin perform wholesale_v2.v2_submit_order('demo-meridian','x',loc,jsonb_set(lines,'{0,qty}','9'),null,buyer); out := out||E'\nBAD  order with wrong hold'; exception when others then out := out||E'\nok   wrong quantity: '||sqlerrm; end;
  begin select * into r from wholesale_v2.v2_submit_order('demo-meridian','x',loc,lines,null,buyer); ord := r.id; out := out||E'\nok   shop ordered, total '||r.subtotal||' store '||r.wid; exception when others then out := out||E'\nBAD  shop order: '||sqlerrm; end;
  select * into r from wholesale_v2.v2_reserve_stock(v,loc,2,cart,buyer); hold := r.id; perform wholesale_v2.v2_release_reservation(hold, cart);
  reset role; select status into code from wholesale_v2.v2_stock_reservations where id=hold; out := out||E'\n'||case when code='released' then 'ok   the cart releases its own hold' else 'BAD  own release '||coalesce(code,'null') end; set local role anon;
  -- A salesperson, for that shop
  begin select * into r from wholesale_v2.v2_reserve_stock(v,loc,2,cart,rep); select * into r from wholesale_v2.v2_sales_submit_order(rep,cl,loc,jsonb_build_array(jsonb_build_object('reservation_id',r.id,'variant_id',v,'qty',2))); out := out||E'\nok   salesperson ordered, total '||r.subtotal; exception when others then out := out||E'\nBAD  salesperson: '||sqlerrm; end;
  select count(*) into n from wholesale_v2.v2_buyer_store_read(buyer); out := out||E'\n'||case when n>0 then 'ok   ' else 'BAD  ' end||'shop reads the store rows '||n;
  select count(*) into n from wholesale_v2.v2_warehouse_queue(wh); out := out||E'\nok   warehouse queue '||n;
  -- The wholesaler --------------------------------------------------------------
  reset role; select sku into code from wholesale_v2.v2_product_variants where id=v;
  perform set_config('request.jwt.claims',json_build_object('role','authenticated','sub',mer)::text,true); set local role authenticated;
  begin select count(*) into n from wholesale_v2.v2_start_order_pick(ord); select * into r from wholesale_v2.v2_scan_pick_item(ord,code); out := out||E'\nok   wholesaler picks, lines '||n||' picked '||r.picked_qty; exception when others then out := out||E'\nBAD  wholesaler pick: '||sqlerrm; end;
  begin perform wholesale_v2.v2_set_integration_secret('demo-meridian','shopify','webhook_secret','t'); out := out||E'\n'||case when wholesale_v2.v2_has_integration_secret('demo-meridian','shopify','webhook_secret') then 'ok   ' else 'BAD  ' end||'wholesaler saves a secret'; exception when others then out := out||E'\nBAD  own secret: '||sqlerrm; end;
  begin perform wholesale_v2.v2_set_integration_secret('demo-loom','shopify','webhook_secret','t'); out := out||E'\nBAD  other store secret'; exception when others then out := out||E'\nok   other store secret: '||sqlerrm; end;
  begin perform wholesale_v2.v2_dispatch_integration_event('demo-meridian','zapier','test_event','{}'); out := out||E'\nok   wholesaler test event'; exception when others then out := out||E'\nBAD  test event: '||sqlerrm; end;
  begin select count(*) into n from wholesale_v2.v2_inventory_balances_live; select count(*) into i from wholesale_v2.v2_inventory_balances b where not exists (select 1 from wholesale_v2.v2_locations l where l.id=b.location_id and l.wid='demo-meridian'); out := out||E'\n'||case when n>0 and i=0 then 'ok   ' else 'BAD  ' end||'wholesaler sees own stock rows '||n||', others '||i; exception when others then out := out||E'\nBAD  stock read: '||sqlerrm; end;
  begin select count(*) into n from wholesale_v2.v2_pack_components; out := out||E'\nok   boxes '||n; exception when others then out := out||E'\nBAD  boxes: '||sqlerrm; end;
  begin select count(*) into n from wholesale_v2.v2_orders; select count(id) into i from wholesale_v2.v2_portal_accounts; out := out||E'\nok   orders '||n||', accounts '||i; exception when others then out := out||E'\nBAD  orders/accounts: '||sqlerrm; end;
  begin perform password_hash from wholesale_v2.v2_portal_accounts limit 1; out := out||E'\nBAD  password hashes readable'; exception when others then out := out||E'\nok   hashes: '||sqlerrm; end;
  begin update wholesale_v2.v2_portal_accounts set active=active where id=buyer; out := out||E'\nok   wholesaler can switch an account'; exception when others then out := out||E'\nBAD  switch account: '||sqlerrm; end;
  reset role; perform set_config('request.jwt.claims',json_build_object('role','authenticated','sub',other_uid)::text,true); set local role authenticated;
  begin perform wholesale_v2.v2_start_order_pick(ord); out := out||E'\nBAD  another store picked it'; exception when others then out := out||E'\nok   another store pick: '||sqlerrm; end;
  reset role; perform set_config('request.jwt.claims',json_build_object('role','authenticated','sub',owner_uid)::text,true); set local role authenticated;
  begin select count(*) into n from wholesale_v2.v2_owner_billing_list(); out := out||E'\nok   OGGI owner billing '||n; exception when others then out := out||E'\nBAD  owner: '||sqlerrm; end;
  reset role; perform set_config('request.jwt.claims','',true);
  execute 'create function wholesale_v2._c0_probe() returns int language sql as ''select 1'''; out := out||E'\n'||case when has_function_privilege('anon','wholesale_v2._c0_probe()','execute') or has_function_privilege('authenticated','wholesale_v2._c0_probe()','execute') then 'BAD  a new function is open' else 'ok   a new function is closed' end;
  perform wholesale_v2.v2_release_expired_reservations(); out := out||E'\nok   the timed job runs';
  select count(*) into n from pg_proc p where p.pronamespace='wholesale_v2'::regnamespace and has_function_privilege('anon',p.oid,'execute'); select count(*) into i from pg_proc p where p.pronamespace='wholesale_v2'::regnamespace and has_function_privilege('authenticated',p.oid,'execute'); out := out||E'\nopen to a stranger '||n||', to signed-in '||i;
  raise exception E'% (everything rolled back)\n%', case when position(E'\nBAD' in out) > 0 then 'FAIL' else 'ALL DOORS HOLD' end, out;
end $t$;
