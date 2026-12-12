-- =============================================================================
-- check_offers.sql — Chat 5 (Desk #778, batch 217), migration 145, 12 Dec 2026
-- =============================================================================
-- THE QUESTIONS, in Hadi's words (Recordings 162/163):
--   "A catalog can be an offer: a discount on chosen items, from one date to
--    another." "Haj Zahed gets 5%." Customer % + catalog % -- "is it 16, 10 or
--    6?" -- "there must be a combine choice."
-- Brief decision: per offer, "Combine with customer discounts". Off (default)
-- = the bigger wins. On = they add up.
--
-- THE TEST THE BRIEF NAMED: Haj Zahed at 5% buying from a 6% offer, both ways.
--   off -> 6% wins   -> 94.00 on a 100.00 shirt
--   on  -> 5% + 6%   -> 89.00
--
-- And the rule from 7 Sep that an offer must not break: one price per buyer
-- whichever door. Cases 13-14 price the same buyer through two different
-- catalog ids with an offer live, and require the same number.
--
-- Usage:  psql -v ON_ERROR_STOP=1 -f checks/check_offers.sql <db>
-- Rolls itself back. Every row must read PASS.
-- =============================================================================
\set ON_ERROR_STOP on
begin;

insert into public.wholesalers          (wid, name) values ('zz145','Offer Co')  on conflict (wid) do nothing;
insert into wholesale_v2.v2_wholesalers (wid, name, discount_pct, discount_mode)
values ('zz145','Offer Co', 0.00, 'combine') on conflict (wid) do update
   set discount_pct = 0.00, discount_mode = 'combine';
insert into public.wholesalers          (wid, name) values ('zz145d','Dial Co')  on conflict (wid) do nothing;
insert into wholesale_v2.v2_wholesalers (wid, name, discount_pct, discount_mode)
values ('zz145d','Dial Co', 7.00, 'combine') on conflict (wid) do update
   set discount_pct = 7.00, discount_mode = 'combine';
insert into public.wholesalers          (wid, name) values ('zz145r','Rival Co') on conflict (wid) do nothing;
insert into wholesale_v2.v2_wholesalers (wid, name, discount_pct, discount_mode)
values ('zz145r','Rival Co', 0.00, 'combine') on conflict (wid) do update
   set discount_pct = 0.00, discount_mode = 'combine';

insert into wholesale_v2.v2_clients (id, wid, shop_name, access_tier, discount_pct)
values ('00000000-0000-4000-8000-000000145c01','zz145', 'Haj Zahed', 1,  5.00),
       ('00000000-0000-4000-8000-000000145c02','zz145', 'Big Ten',   1, 10.00),
       ('00000000-0000-4000-8000-000000145c03','zz145', 'No Rate',   1,  0.00),
       ('00000000-0000-4000-8000-000000145c04','zz145d','Dial Shop', 1,  5.00);

insert into wholesale_v2.v2_portal_accounts (id, wid, role, username, password_hash, client_id, actor_label, active)
values ('00000000-0000-4000-8000-000000145b01','zz145', 'buyer','zz145z','x','00000000-0000-4000-8000-000000145c01','Haj Zahed',true),
       ('00000000-0000-4000-8000-000000145b99','zz145r','buyer','zz145r','x',null,'RIVAL',true);

insert into wholesale_v2.v2_products (id, wid, name, selling_model)
values ('00000000-0000-4000-8000-000000145d01','zz145', 'Linen Shirt', 'open'),
       ('00000000-0000-4000-8000-000000145d02','zz145', 'Plain Tee',   'open'),
       ('00000000-0000-4000-8000-000000145d03','zz145d','Dial Shirt',  'open');

insert into wholesale_v2.v2_product_variants (id, product_id, sku, price)
values ('00000000-0000-4000-8000-000000145e01','00000000-0000-4000-8000-000000145d01','ZZ145-1', 100.00),
       ('00000000-0000-4000-8000-000000145e02','00000000-0000-4000-8000-000000145d01','ZZ145-2', 100.00),
       ('00000000-0000-4000-8000-000000145e03','00000000-0000-4000-8000-000000145d02','ZZ145-3', 100.00),
       ('00000000-0000-4000-8000-000000145e04','00000000-0000-4000-8000-000000145d03','ZZ145-4', 100.00);

insert into wholesale_v2.v2_pricing_tiers (product_id, min_qty, unit_price)
values ('00000000-0000-4000-8000-000000145d01', 12, 80.00);

insert into wholesale_v2.v2_client_price_overrides (client_id, variant_id, override_price)
values ('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e02', 71.00);

-- A NORMAL catalog carrying a 10% discount_pct: since 122 it must price nothing,
-- offer or no offer. And the offer itself.
update wholesale_v2.v2_catalogs set id = '00000000-0000-4000-8000-000000145a00',
       active = true, is_public = true, share_token = 'tok145_def'
 where wid = 'zz145' and is_default;
insert into wholesale_v2.v2_catalogs (id, wid, name, active, is_public, share_token, discount_pct, kind, offer_pct, starts_on, ends_on, offer_combine)
values ('00000000-0000-4000-8000-000000145a01','zz145','Summer shelf', true, true, 'tok145_sum', 10.00, 'normal',  0, null, null, false),
       ('00000000-0000-4000-8000-000000145a02','zz145','Eid offer',    true, true, 'tok145_eid',  0.00, 'offer',   6,
        (now() at time zone 'Asia/Beirut')::date - 3, (now() at time zone 'Asia/Beirut')::date, false);
insert into wholesale_v2.v2_catalogs (id, wid, name, active, kind, offer_pct, starts_on, ends_on)
values ('00000000-0000-4000-8000-000000145a03','zz145d','Dial offer', true, 'offer', 6, null, null);

insert into wholesale_v2.v2_catalog_products (catalog_id, product_id, sort_order)
values ('00000000-0000-4000-8000-000000145a00','00000000-0000-4000-8000-000000145d01', 1),
       ('00000000-0000-4000-8000-000000145a00','00000000-0000-4000-8000-000000145d02', 2),
       ('00000000-0000-4000-8000-000000145a01','00000000-0000-4000-8000-000000145d01', 1),
       ('00000000-0000-4000-8000-000000145a02','00000000-0000-4000-8000-000000145d01', 1),
       ('00000000-0000-4000-8000-000000145a03','00000000-0000-4000-8000-000000145d03', 1);

create temp table r (n int, label text, expected text, got text) on commit drop;

-- Shorthands, so each row reads as the sentence it tests.
create or replace function pg_temp.p(cl text, vr text, qty int default 1, cat text default null)
returns text language sql as $$
  select to_char(wholesale_v2.v2_effective_unit_price(
    (select product_id from wholesale_v2.v2_product_variants where id = vr::uuid),
    vr::uuid, cl::uuid, qty, cat::uuid), 'FM9990.00') $$;

-- ---------------------------------------------------- the brief's own test --
insert into r select 1, 'Haj Zahed 5% + 6% offer, combine OFF -> bigger wins (6%)', '94.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e01');

update wholesale_v2.v2_catalogs set offer_combine = true where id = '00000000-0000-4000-8000-000000145a02';
insert into r select 2, 'Haj Zahed 5% + 6% offer, combine ON -> 11%', '89.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e01');
update wholesale_v2.v2_catalogs set offer_combine = false where id = '00000000-0000-4000-8000-000000145a02';

-- --------------------------------------------------------- bigger wins ----
insert into r select 3, 'customer 10% beats a 6% offer when not combined', '90.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c02','00000000-0000-4000-8000-000000145e01');
insert into r select 4, 'a customer with no rate gets the offer', '94.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c03','00000000-0000-4000-8000-000000145e01');
insert into r select 5, 'a product NOT in the offer is untouched (Zahed 5%)', '95.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e03');

-- -------------------------------------------------- what must not change --
insert into r select 6, 'a negotiated price still wins outright, no offer on top', '71.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e02');
insert into r select 7, 'quantity break first, then the offer (80 less 6%)', '75.20',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e01', 12);
insert into r select 8, 'the store dial still counts: dial 7 + customer 5 = 12 beats offer 6', '88.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c04','00000000-0000-4000-8000-000000145e04');
insert into r select 9, 'the buyer''s own rate read is unchanged by an offer (5, not 6)', '5.00',
  to_char(wholesale_v2.v2_buyer_discount_pct('00000000-0000-4000-8000-000000145b01', null), 'FM990.00');

-- ----------------------------------------------------------- per item ----
update wholesale_v2.v2_catalog_products set offer_pct = 12
 where catalog_id = '00000000-0000-4000-8000-000000145a02' and product_id = '00000000-0000-4000-8000-000000145d01';
insert into r select 10, 'a chosen item''s own 12% beats the offer''s 6%', '88.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e01');
update wholesale_v2.v2_catalog_products set offer_pct = null
 where catalog_id = '00000000-0000-4000-8000-000000145a02' and product_id = '00000000-0000-4000-8000-000000145d01';

-- -------------------------------------------------------------- dates ----
update wholesale_v2.v2_catalogs set ends_on = (now() at time zone 'Asia/Beirut')::date - 1
 where id = '00000000-0000-4000-8000-000000145a02';
insert into r select 11, 'an offer that ended yesterday prices nothing', '95.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e01');
update wholesale_v2.v2_catalogs set starts_on = (now() at time zone 'Asia/Beirut')::date + 1,
       ends_on = (now() at time zone 'Asia/Beirut')::date + 9
 where id = '00000000-0000-4000-8000-000000145a02';
insert into r select 12, 'an offer starting tomorrow prices nothing yet', '95.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e01');
update wholesale_v2.v2_catalogs set starts_on = (now() at time zone 'Asia/Beirut')::date - 3,
       ends_on = (now() at time zone 'Asia/Beirut')::date
 where id = '00000000-0000-4000-8000-000000145a02';

-- ------------------------------------------- one price, whichever door ----
insert into r select 13, 'through the default catalog: 94.00', '94.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e01', 1, '00000000-0000-4000-8000-000000145a00');
insert into r select 14, 'through the 10% shelf: still 94.00 (the shelf adds nothing)', '94.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e01', 1, '00000000-0000-4000-8000-000000145a01');

-- -------------------------------------------------- switching it off ----
update wholesale_v2.v2_catalogs set active = false where id = '00000000-0000-4000-8000-000000145a02';
insert into r select 15, 'a switched-off offer prices nothing', '95.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e01');
update wholesale_v2.v2_catalogs set active = true where id = '00000000-0000-4000-8000-000000145a02';

-- -------------------------------------------------------- two offers ----
insert into wholesale_v2.v2_catalogs (id, wid, name, active, kind, offer_pct)
values ('00000000-0000-4000-8000-000000145a04','zz145','Flash 8%', true, 'offer', 8);
insert into wholesale_v2.v2_catalog_products (catalog_id, product_id, sort_order)
values ('00000000-0000-4000-8000-000000145a04','00000000-0000-4000-8000-000000145d01', 1);
insert into r select 16, 'two live offers: the bigger (8%) wins', '92.00',
  pg_temp.p('00000000-0000-4000-8000-000000145c01','00000000-0000-4000-8000-000000145e01');
delete from wholesale_v2.v2_catalog_products where catalog_id = '00000000-0000-4000-8000-000000145a04';

-- ---------------------------------------------------- what screens read ----
insert into r select 17, 'the buyer sees the offer on their product', 'Eid offer 6.00',
  (select catalog_name || ' ' || to_char(pct, 'FM990.00') from wholesale_v2.v2_offers_for(
     array['00000000-0000-4000-8000-000000145d01'::uuid], '00000000-0000-4000-8000-000000145b01'::uuid, null));
insert into r select 18, 'the offer names its last day', to_char((now() at time zone 'Asia/Beirut')::date, 'YYYY-MM-DD'),
  (select to_char(ends_on, 'YYYY-MM-DD') from wholesale_v2.v2_offers_for(
     array['00000000-0000-4000-8000-000000145d01'::uuid], '00000000-0000-4000-8000-000000145b01'::uuid, null));
insert into r select 19, 'a share link shows the same offer', '1',
  (select count(*)::text from wholesale_v2.v2_offers_for(
     array['00000000-0000-4000-8000-000000145d01'::uuid], null, 'tok145_def'));
insert into r select 20, 'another store''s buyer sees nothing', '0',
  (select count(*)::text from wholesale_v2.v2_offers_for(
     array['00000000-0000-4000-8000-000000145d01'::uuid], '00000000-0000-4000-8000-000000145b99'::uuid, null));
insert into r select 21, 'nobody signed in, no link: nothing', '0',
  (select count(*)::text from wholesale_v2.v2_offers_for(
     array['00000000-0000-4000-8000-000000145d01'::uuid], null, null));

-- ---------------------------------------------------- the constraints ----
do $$ begin
  begin
    insert into wholesale_v2.v2_catalogs (wid, name, kind, offer_pct) values ('zz145','Bad', 'offer', 150);
    insert into r values (22, 'an offer over 100% is refused', 'refused', 'accepted');
  exception when check_violation then
    insert into r values (22, 'an offer over 100% is refused', 'refused', 'refused');
  end;
  begin
    insert into wholesale_v2.v2_catalogs (wid, name, kind, offer_pct, starts_on, ends_on)
    values ('zz145','Backwards', 'offer', 5, current_date, current_date - 1);
    insert into r values (23, 'an offer ending before it starts is refused', 'refused', 'accepted');
  exception when check_violation then
    insert into r values (23, 'an offer ending before it starts is refused', 'refused', 'refused');
  end;
end $$;

select n, label, expected, got, case when got = expected then 'PASS' else 'FAIL' end as verdict
  from r order by n;

do $$
declare v_bad int;
begin
  select count(*) into v_bad from r where got is distinct from expected;
  raise notice 'check_offers: passed: %   failed: %', (select count(*) from r) - v_bad, v_bad;
  if v_bad > 0 then raise exception 'check_offers: % case(s) failed', v_bad; end if;
end $$;

rollback;
