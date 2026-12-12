-- =============================================================================
-- check_buyer_reopen_order.sql — Chat 7 (Desk #778, batch 219), migration 147
-- =============================================================================
-- THE QUESTION, in Hadi's words (voice note 163, 07:10):
--   "On the cart I see all my orders and I can edit them right here."
--
-- v2_buyer_reopen_order puts an order that is still 'new' back into the cart.
-- What must hold, every time:
--   1-3  the order's stock goes back on the shelf, exactly, with one
--        'sale_reversal' movement per variant against that order
--   4    the order becomes 'cancelled'
--   5    the wholesaler's warehouse note says the buyer changed it
--   6    every line comes back (so the cart can be rebuilt), with its photo key
--   7    an audit row is written
--   8    another buyer of the SAME store cannot reopen it
--   9    a buyer of ANOTHER store cannot reopen it (same message as "no such")
--  10    a confirmed order cannot be reopened -- the wholesaler has started
--  11    reopening twice is refused (it is no longer new)
--  12    an inactive account is refused
-- v2_buyer_product_fabrics (the fabric, Chat 4's 144 column):
--  13    a product in a catalogue this buyer may see returns its fabric
--  14    a product with no fabric returns nothing (no empty strings)
--  15    a buyer of another store gets nothing from this store
--
-- Usage:  psql -v ON_ERROR_STOP=1 -f checks/check_buyer_reopen_order.sql <db>
-- Rolls itself back. Every row must read PASS.
-- =============================================================================
\set ON_ERROR_STOP on
begin;

create temp table r (n int, label text, expected text, got text) on commit drop;

insert into public.wholesalers          (wid, name) values ('zz147','Reopen Co') on conflict (wid) do nothing;
insert into wholesale_v2.v2_wholesalers (wid, name) values ('zz147','Reopen Co') on conflict (wid) do nothing;
insert into public.wholesalers          (wid, name) values ('zz147r','Rival Co') on conflict (wid) do nothing;
insert into wholesale_v2.v2_wholesalers (wid, name) values ('zz147r','Rival Co') on conflict (wid) do nothing;

insert into wholesale_v2.v2_clients (id, wid, shop_name, access_tier)
values ('00000000-0000-4000-8000-000000147c01','zz147','Shop One', 1),
       ('00000000-0000-4000-8000-000000147c02','zz147','Shop Two', 1);

insert into wholesale_v2.v2_portal_accounts (id, wid, role, username, password_hash, client_id, actor_label, active)
values ('00000000-0000-4000-8000-000000147b01','zz147', 'buyer','zz147a','x','00000000-0000-4000-8000-000000147c01','Shop One',true),
       ('00000000-0000-4000-8000-000000147b02','zz147', 'buyer','zz147b','x','00000000-0000-4000-8000-000000147c02','Shop Two',true),
       ('00000000-0000-4000-8000-000000147b03','zz147', 'buyer','zz147c','x','00000000-0000-4000-8000-000000147c01','Shop One old login',false),
       ('00000000-0000-4000-8000-000000147b99','zz147r','buyer','zz147r','x',null,'RIVAL',true);

insert into wholesale_v2.v2_locations (id, wid, name, is_default)
values ('00000000-0000-4000-8000-000000147a01','zz147','Main', true);

insert into wholesale_v2.v2_products (id, wid, name, selling_model, material)
values ('00000000-0000-4000-8000-000000147d01','zz147','Linen Shirt','open','100% linen'),
       ('00000000-0000-4000-8000-000000147d02','zz147','Plain Tee',  'open', null);

insert into wholesale_v2.v2_product_variants (id, product_id, sku, price, extra_attrs)
values ('00000000-0000-4000-8000-000000147e01','00000000-0000-4000-8000-000000147d01','ZZ147-1', 10.00, '{"color":"Khaki","size":"M"}'),
       ('00000000-0000-4000-8000-000000147e02','00000000-0000-4000-8000-000000147d01','ZZ147-2', 10.00, '{"color":"Khaki","size":"L"}'),
       ('00000000-0000-4000-8000-000000147e03','00000000-0000-4000-8000-000000147d02','ZZ147-3', 10.00, '{"color":"White","size":"M"}');

-- What is left on the shelf AFTER the order was placed (submit already took it).
insert into wholesale_v2.v2_inventory_balances (variant_id, location_id, qty_on_hand, qty_reserved)
values ('00000000-0000-4000-8000-000000147e01','00000000-0000-4000-8000-000000147a01', 8, 0),
       ('00000000-0000-4000-8000-000000147e02','00000000-0000-4000-8000-000000147a01', 3, 0),
       ('00000000-0000-4000-8000-000000147e03','00000000-0000-4000-8000-000000147a01', 0, 0);

insert into wholesale_v2.v2_catalogs (id, wid, name, is_default, active, access_tier)
values ('00000000-0000-4000-8000-000000147f01','zz147','Summer', false, true, 1);   -- 'Main' exists: a wholesaler gets one on creation
insert into wholesale_v2.v2_catalog_products (catalog_id, product_id)
values ('00000000-0000-4000-8000-000000147f01','00000000-0000-4000-8000-000000147d01'),
       ('00000000-0000-4000-8000-000000147f01','00000000-0000-4000-8000-000000147d02');

insert into wholesale_v2.v2_orders (id, wid, buyer_label, client_id, location_id, status, subtotal)
values ('00000000-0000-4000-8000-0000001470a1','zz147','Shop One','00000000-0000-4000-8000-000000147c01',
        '00000000-0000-4000-8000-000000147a01','new', 100.00),
       ('00000000-0000-4000-8000-0000001470a2','zz147','Shop One','00000000-0000-4000-8000-000000147c01',
        '00000000-0000-4000-8000-000000147a01','confirmed', 20.00);
insert into wholesale_v2.v2_order_items (order_id, variant_id, qty, unit_price, line_total)
values ('00000000-0000-4000-8000-0000001470a1','00000000-0000-4000-8000-000000147e01', 2, 10.00, 20.00),
       ('00000000-0000-4000-8000-0000001470a1','00000000-0000-4000-8000-000000147e02', 4, 10.00, 40.00),
       ('00000000-0000-4000-8000-0000001470a1','00000000-0000-4000-8000-000000147e03', 4, 10.00, 40.00),
       ('00000000-0000-4000-8000-0000001470a2','00000000-0000-4000-8000-000000147e01', 2, 10.00, 20.00);

do $$
declare
  v_res jsonb; v_err text;
  v_ord uuid := '00000000-0000-4000-8000-0000001470a1';
begin
  -- 8, 9, 12 first: refusals must change nothing
  begin
    perform wholesale_v2.v2_buyer_reopen_order('00000000-0000-4000-8000-000000147b02', v_ord);
    insert into r values (8, 'another buyer of the same store is refused', 'refused', 'accepted');
  exception when others then
    insert into r values (8, 'another buyer of the same store is refused', 'refused',
      case when sqlerrm like 'that order is not in your account%' then 'refused' else sqlerrm end);
  end;
  begin
    perform wholesale_v2.v2_buyer_reopen_order('00000000-0000-4000-8000-000000147b99', v_ord);
    insert into r values (9, 'a buyer of another store is refused', 'refused', 'accepted');
  exception when others then
    insert into r values (9, 'a buyer of another store is refused', 'refused',
      case when sqlerrm like 'that order is not in your account%' then 'refused' else sqlerrm end);
  end;
  begin
    perform wholesale_v2.v2_buyer_reopen_order('00000000-0000-4000-8000-000000147b03', v_ord);
    insert into r values (12, 'an inactive login is refused', 'refused', 'accepted');
  exception when others then
    insert into r values (12, 'an inactive login is refused', 'refused',
      case when sqlerrm like 'invalid or inactive buyer session%' then 'refused' else sqlerrm end);
  end;
  begin
    perform wholesale_v2.v2_buyer_reopen_order('00000000-0000-4000-8000-000000147b01', '00000000-0000-4000-8000-0000001470a2');
    insert into r values (10, 'a confirmed order cannot be reopened', 'refused', 'accepted');
  exception when others then
    insert into r values (10, 'a confirmed order cannot be reopened', 'refused',
      case when sqlerrm like 'the wholesaler has already started%' then 'refused' else sqlerrm end);
  end;

  v_res := wholesale_v2.v2_buyer_reopen_order('00000000-0000-4000-8000-000000147b01', v_ord);

  insert into r select 1, 'Khaki M back on the shelf: 8 + 2', '10', qty_on_hand::int::text
    from wholesale_v2.v2_inventory_balances where variant_id = '00000000-0000-4000-8000-000000147e01';
  insert into r select 2, 'Khaki L back on the shelf: 3 + 4', '7', qty_on_hand::int::text
    from wholesale_v2.v2_inventory_balances where variant_id = '00000000-0000-4000-8000-000000147e02';
  insert into r select 3, 'one sale_reversal per variant, totalling the order', '3 rows / 10 pieces',
    count(*) || ' rows / ' || coalesce(sum(qty_delta), 0)::int || ' pieces'
    from wholesale_v2.v2_inventory_movements
   where reference_id = v_ord and movement_type = 'sale_reversal';
  insert into r select 4, 'the order is cancelled', 'cancelled', status
    from wholesale_v2.v2_orders where id = v_ord;
  insert into r select 5, 'the warehouse note says the buyer changed it', 'yes',
    case when fulfil_note like '%Changed by the buyer%' then 'yes' else coalesce(fulfil_note, '(none)') end
    from wholesale_v2.v2_orders where id = v_ord;
  insert into r values (6, 'every line comes back, with an imageUrl key', '3 lines, key present',
    jsonb_array_length(v_res->'items') || ' lines, key ' ||
    case when (v_res->'items'->0) ? 'imageUrl' then 'present' else 'missing' end);
  insert into r select 7, 'an audit row is written', '1', count(*)::text
    from wholesale_v2.v2_audit_log where action = 'buyer_reopened_order' and target_id = v_ord::text;

  begin
    perform wholesale_v2.v2_buyer_reopen_order('00000000-0000-4000-8000-000000147b01', v_ord);
    insert into r values (11, 'reopening twice is refused', 'refused', 'accepted');
  exception when others then
    insert into r values (11, 'reopening twice is refused', 'refused',
      case when sqlerrm like 'the wholesaler has already started%' then 'refused' else sqlerrm end);
  end;

  insert into r select 13, 'the linen shirt''s fabric reaches its buyer', '100% linen', coalesce(max(material), '(none)')
    from wholesale_v2.v2_buyer_product_fabrics('00000000-0000-4000-8000-000000147b01')
   where product_id = '00000000-0000-4000-8000-000000147d01';
  insert into r select 14, 'a product with no fabric returns no row', '0', count(*)::text
    from wholesale_v2.v2_buyer_product_fabrics('00000000-0000-4000-8000-000000147b01')
   where product_id = '00000000-0000-4000-8000-000000147d02';
  insert into r select 15, 'another store''s buyer gets nothing from this store', '0', count(*)::text
    from wholesale_v2.v2_buyer_product_fabrics('00000000-0000-4000-8000-000000147b99')
   where product_id in ('00000000-0000-4000-8000-000000147d01','00000000-0000-4000-8000-000000147d02');
end $$;

select n, label, expected, got, case when got = expected then 'PASS' else 'FAIL' end as verdict
  from r order by n;

do $$
declare v_bad int;
begin
  select count(*) into v_bad from r where got is distinct from expected;
  raise notice 'check_buyer_reopen_order: passed: %   failed: %', (select count(*) from r) - v_bad, v_bad;
  if v_bad > 0 then raise exception 'check_buyer_reopen_order: % case(s) failed', v_bad; end if;
end $$;

rollback;
