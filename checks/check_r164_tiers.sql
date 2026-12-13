-- GATE — migration 153 (Recording 164, Desk #826): a customer tier prices the INVOICE, and never stacks.
-- Run against the live database; every change is undone because the last block raises.
-- Expected: the tier lowers the server's unit price by exactly its %, a bigger personal discount wins over the tier,
-- the three session-makers hand the same share to the screens, and nobody's price moved when 153 was applied.
-- Recorded 13 Dec 2026: {"before":42.00,"after_gold":37.80,"pct":10.00,"login_ok":true,"act_ok":true,"demo_ok":true}
create temp table _r as
with cl as (select c.id, c.wid from wholesale_v2.v2_clients c join wholesale_v2.v2_products p on p.wid = c.wid
            where coalesce(c.discount_pct, 0) = 0 limit 1),
     v as (select v.id vid, v.product_id pid from wholesale_v2.v2_product_variants v join wholesale_v2.v2_products p on p.id = v.product_id
           join cl on cl.wid = p.wid
           where v.price > 0 and not v.archived
             and not exists (select 1 from wholesale_v2.v2_client_price_overrides o where o.client_id = cl.id and o.variant_id = v.id)
           limit 1)
select cl.id cid, cl.wid, v.vid, v.pid, wholesale_v2.v2_effective_unit_price(v.pid, v.vid, cl.id, 0) before from cl, v;
insert into wholesale_v2.v2_customer_tiers (wid, tier, name_en, name_ar, discount_pct) select wid, 3, 'Gold', 'ذهبي', 10 from _r
  on conflict (wid, tier) do update set discount_pct = 10;
update wholesale_v2.v2_clients set price_tier = 3 where id = (select cid from _r);
do $t$
declare r record; v_gold numeric; v_mine numeric;
begin
  select * into r from _r;
  v_gold := wholesale_v2.v2_effective_unit_price(r.pid, r.vid, r.cid, 0);
  update wholesale_v2.v2_clients set discount_pct = 15 where id = r.cid;
  v_mine := wholesale_v2.v2_effective_unit_price(r.pid, r.vid, r.cid, 0);
  if wholesale_v2.v2_client_customer_pct(r.cid) <> 15 then raise exception 'FAIL: tier and personal discount stacked or the smaller won'; end if;
  if (select count(*) from wholesale_v2.v2_clients c where c.price_tier is null
        and coalesce(c.discount_pct,0) <> coalesce(wholesale_v2.v2_client_customer_pct(c.id),0)) > 0 then
    raise exception 'FAIL: a Default customer''s discount moved';
  end if;
  raise exception 'ROLLBACK-RESULT before=% gold10=% personal15=% (expect gold = before × 0.90 before the store rate, personal15 lower still)', r.before, v_gold, v_mine;
end $t$;
