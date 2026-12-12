-- =============================================================================
-- 145 — AN OFFER PRICES THE PRODUCT, NOT THE DOOR
--       Chat 5 of 10 (Desk #778, batch 217), 12 Dec 2026
-- =============================================================================
--
-- HADI, Recording 162 (5:54–8:36) and 163 (21:00–21:50), walking the live apps:
--   "A catalog can be an offer: a discount on chosen items, from one date to
--    another." "Haj Zahed gets 5%." Customer 10% + catalog 6% -- "is it 16, 10
--    or 6?" -- "there must be a combine choice."
--
-- Brief, open point decided: a per-offer switch "Combine with customer
-- discounts". OFF (the default) -> the BIGGER discount wins. ON -> they add up.
--
-- THE RULE THIS MUST NOT BREAK. Migration 122, Hadi on 7 Sep 2026: "They
-- should get the same price" -- one price per buyer, whichever door (store
-- screen, share link, marketplace) they came through. That is why a SHELF's
-- discount_pct has priced nothing since 122.
--
-- So an offer is NOT a shelf discount coming back. An offer is attached to
-- the PRODUCT while it runs: every buyer who can see the product pays the
-- offer price for it, wherever they opened it. The door still decides nothing.
-- checks/check_one_price_per_buyer.sql keeps passing unchanged; the new gate
-- checks/check_offers.sql adds the door test with a live offer in place.
--
-- WHAT THIS ADDS
--   1. v2_catalogs.kind ('normal' | 'offer'), offer_pct (0..100),
--      starts_on / ends_on (dates, Beirut), offer_combine (bool, default off).
--   2. v2_catalog_products.offer_pct -- a chosen item's own % (null = the
--      offer's %).
--   3. v2_offer_for_product(product, day) -- the best live offer on a product.
--      Two live offers on one product: the bigger one wins.
--   4. v2_apply_offer_pct(base, offer, combine) -- the one stacking rule.
--   5. v2_effective_unit_price -- SAME signature, one extra step: the buyer's
--      normal rate R (store dial + customer, per the store's mode, exactly as
--      before) meets the offer O: combine ? R+O : greatest(R,O). A negotiated
--      price for that customer still wins outright and is never discounted.
--   6. v2_offers_for(products, account, token) -- what the cart and the card
--      show: the offer, its name and its end date. Gated like every other
--      buyer read: an active account, a live link, or the store's own login.
--
-- WHY THIS MOVES NO PRICE TODAY
--   Every existing catalog becomes kind = 'normal'. Offers only exist once a
--   wholesaler makes one. The 7 normal catalogs that carry a discount_pct keep
--   it as data and it keeps pricing nothing (122). Past orders cannot move:
--   v2_order_items.unit_price is stored. The DO block at the foot proves it.
-- =============================================================================

-- ----------------------------------------------------------- 1. the offer --
alter table wholesale_v2.v2_catalogs
  add column if not exists kind          text    not null default 'normal',
  add column if not exists offer_pct     numeric not null default 0,
  add column if not exists starts_on     date,
  add column if not exists ends_on       date,
  add column if not exists offer_combine boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'v2_catalogs_kind_ck') then
    alter table wholesale_v2.v2_catalogs
      add constraint v2_catalogs_kind_ck check (kind in ('normal','offer'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'v2_catalogs_offer_pct_ck') then
    -- An offer is a discount. 0 is allowed (a draft offer with no % yet prices
    -- nothing); a markup is not an offer.
    alter table wholesale_v2.v2_catalogs
      add constraint v2_catalogs_offer_pct_ck check (offer_pct >= 0 and offer_pct <= 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'v2_catalogs_offer_dates_ck') then
    alter table wholesale_v2.v2_catalogs
      add constraint v2_catalogs_offer_dates_ck
      check (starts_on is null or ends_on is null or ends_on >= starts_on);
  end if;
end $$;

comment on column wholesale_v2.v2_catalogs.kind is
  '145. normal = a shelf (prices nothing since 122). offer = a dated discount on the products in it, applied to the PRODUCT for every buyer while live.';
comment on column wholesale_v2.v2_catalogs.offer_pct is
  '145. The offer''s discount, 0..100. A product in the offer may carry its own % in v2_catalog_products.offer_pct.';
comment on column wholesale_v2.v2_catalogs.starts_on is
  '145. First day the offer prices (Beirut date). Null = from now.';
comment on column wholesale_v2.v2_catalogs.ends_on is
  '145. Last day the offer prices, inclusive (Beirut date). Null = until switched off.';
comment on column wholesale_v2.v2_catalogs.offer_combine is
  '145. "Combine with customer discounts". false (default): the bigger of the buyer''s own rate and the offer wins. true: they add up.';

alter table wholesale_v2.v2_catalog_products
  add column if not exists offer_pct numeric;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'v2_catalog_products_offer_pct_ck') then
    alter table wholesale_v2.v2_catalog_products
      add constraint v2_catalog_products_offer_pct_ck
      check (offer_pct is null or (offer_pct >= 0 and offer_pct <= 100));
  end if;
end $$;

comment on column wholesale_v2.v2_catalog_products.offer_pct is
  '145. This item''s own % inside an offer catalog. Null = the offer''s %. Ignored in a normal catalog.';

-- Column grants, the way 045 set them: a new column is published on purpose.
grant select (kind, offer_pct, starts_on, ends_on, offer_combine) on wholesale_v2.v2_catalogs to authenticated;
grant insert (kind, offer_pct, starts_on, ends_on, offer_combine) on wholesale_v2.v2_catalogs to authenticated;
grant update (kind, offer_pct, starts_on, ends_on, offer_combine) on wholesale_v2.v2_catalogs to authenticated;
grant select (offer_pct) on wholesale_v2.v2_catalog_products to authenticated;
grant insert (offer_pct) on wholesale_v2.v2_catalog_products to authenticated;
grant update (offer_pct) on wholesale_v2.v2_catalog_products to authenticated;

-- The offer page lists the live and upcoming offers of one store.
create index if not exists v2_catalogs_offers_idx
  on wholesale_v2.v2_catalogs (wid) where kind = 'offer' and active;

-- ------------------------------------------------- 2. the one stacking rule --
create or replace function wholesale_v2.v2_apply_offer_pct(
  p_base_pct numeric, p_offer_pct numeric, p_combine boolean)
returns numeric
language sql immutable
set search_path to 'wholesale_v2', 'public'
as $$
  select case
    when coalesce(p_offer_pct, 0) <= 0 then coalesce(p_base_pct, 0)
    when coalesce(p_combine, false)    then coalesce(p_base_pct, 0) + p_offer_pct
    else greatest(coalesce(p_base_pct, 0), p_offer_pct)
  end
$$;

comment on function wholesale_v2.v2_apply_offer_pct(numeric, numeric, boolean) is
  '145. The buyer''s normal rate meets a live offer. No offer: unchanged. combine: add up. Otherwise the bigger wins. Mirrored by js/data/pricing.js applyOfferPct().';

-- ------------------------------------------- 3. the best live offer on a product
-- "Today" is Beirut's day: an offer ending on the 31st runs to midnight in
-- Beirut, not to 02:00 the next morning.
create or replace function wholesale_v2.v2_offer_for_product(
  p_product_id uuid,
  p_on date default (now() at time zone 'Asia/Beirut')::date)
returns table (pct numeric, combine boolean, catalog_id uuid, catalog_name text, ends_on date)
language sql stable security definer
set search_path to 'wholesale_v2', 'public'
as $$
  select coalesce(cp.offer_pct, c.offer_pct) as pct,
         c.offer_combine, c.id, c.name, c.ends_on
    from wholesale_v2.v2_catalog_products cp
    join wholesale_v2.v2_catalogs c on c.id = cp.catalog_id
   where cp.product_id = p_product_id
     and c.kind = 'offer'
     and c.active
     and (c.starts_on is null or c.starts_on <= p_on)
     and (c.ends_on   is null or c.ends_on   >= p_on)
     and coalesce(cp.offer_pct, c.offer_pct) > 0
   -- Two live offers: the bigger discount; then the one that combines (it can
   -- only be worth more to the buyer); then the one ending first, so the
   -- banner names the deadline the buyer actually faces.
   order by coalesce(cp.offer_pct, c.offer_pct) desc, c.offer_combine desc,
            c.ends_on asc nulls last, c.id
   limit 1
$$;

revoke all on function wholesale_v2.v2_offer_for_product(uuid, date) from public, anon, authenticated;

comment on function wholesale_v2.v2_offer_for_product(uuid, date) is
  '145. The single live offer that prices this product on this Beirut day, or no row. Internal: read by v2_effective_unit_price and v2_offers_for.';

-- ------------------------------------------------ 4. the price, one more step
-- Same signature as 053/122 (a defaulted argument would be a second overload:
-- see 113/114). Everything above the offer step is 122's body, unchanged.
create or replace function wholesale_v2.v2_effective_unit_price(
  p_product_id uuid, p_variant_id uuid, p_client_id uuid, p_aggregate_qty bigint,
  p_catalog_id uuid default null)
returns numeric
language plpgsql stable security definer
set search_path to 'wholesale_v2', 'public'
as $function$
declare
  v_price numeric;
  v_pct   numeric;
  v_wid   text;
  v_offer record;
begin
  -- A negotiated price is an absolute number and still wins outright: the
  -- store rate, the customer rate and any offer are all discarded. It is a
  -- promise somebody made to this customer.
  if p_client_id is not null then
    select override_price into v_price
    from wholesale_v2.v2_client_price_overrides
    where client_id = p_client_id and variant_id = p_variant_id;
    if v_price is not null then
      return v_price;
    end if;
  end if;

  -- The quantity break is chosen BEFORE the discount (check_discount_stacking
  -- assertion 10).
  select unit_price into v_price
  from wholesale_v2.v2_pricing_tiers
  where product_id = p_product_id and min_qty <= p_aggregate_qty
  order by min_qty desc
  limit 1;

  if v_price is null then
    select price into v_price from wholesale_v2.v2_product_variants where id = p_variant_id;
  end if;

  if v_price is null then
    return null;
  end if;

  -- 122: the buyer's normal rate comes from the STORE the product belongs to,
  -- never from the shelf the caller named. p_catalog_id is still ignored.
  select p.wid into v_wid from wholesale_v2.v2_products p where p.id = p_product_id;
  v_pct := wholesale_v2.v2_store_discount_pct(v_wid, p_client_id);

  -- 145: a live offer on THIS PRODUCT -- the same for every buyer and every door.
  select * into v_offer from wholesale_v2.v2_offer_for_product(p_product_id);
  if v_offer.pct is not null then
    v_pct := wholesale_v2.v2_apply_offer_pct(v_pct, v_offer.pct, v_offer.combine);
  end if;

  if v_pct is null or v_pct = 0 then
    return round(v_price, 2);
  end if;

  return round(greatest(v_price * (1 - v_pct / 100.0), 0), 2);
end;
$function$;

comment on function wholesale_v2.v2_effective_unit_price(uuid, uuid, uuid, bigint, uuid) is
  '145. negotiated price > (quantity break or list) less [store+customer rate, met by any live offer on the product: bigger wins, or added when the offer combines]. p_catalog_id is ignored (122). Mirrored by js/data/pricing.js effectivePrice().';

-- ------------------------------------------------ 5. what the screens show --
create or replace function wholesale_v2.v2_offers_for(
  p_product_ids uuid[], p_account_id uuid default null, p_token text default null)
returns table (product_id uuid, pct numeric, combine boolean, catalog_name text, ends_on date)
language plpgsql stable security definer
set search_path to 'wholesale_v2', 'public'
as $function$
declare
  v_wid text;
begin
  if p_product_ids is null or array_length(p_product_ids, 1) is null then
    return;
  end if;

  -- Who is asking decides WHICH STORE's offers can come back -- never a
  -- parameter naming a store. Same three doors as the price reads.
  if p_account_id is not null then
    select a.wid into v_wid from wholesale_v2.v2_portal_accounts a
     where a.id = p_account_id and a.role in ('buyer','sales') and a.active;
  end if;
  if v_wid is null and p_token is not null then
    select r.wid into v_wid
      from wholesale_v2.v2_catalog_by_token(p_token, p_account_id) r
     where r.status = 'ok';
  end if;
  if v_wid is null then
    v_wid := wholesale_v2.v2_my_wid();   -- the wholesaler's own login
  end if;
  if v_wid is null then
    return;
  end if;

  return query
  select p.id, o.pct, o.combine, o.catalog_name, o.ends_on
    from wholesale_v2.v2_products p
    cross join lateral wholesale_v2.v2_offer_for_product(p.id) o
   where p.id = any(p_product_ids)
     and p.wid = v_wid;
end;
$function$;

revoke all on function wholesale_v2.v2_offers_for(uuid[], uuid, text) from public;
grant execute on function wholesale_v2.v2_offers_for(uuid[], uuid, text) to anon, authenticated;

comment on function wholesale_v2.v2_offers_for(uuid[], uuid, text) is
  '145. Live offers on these products, for the caller''s own store only (active buyer/sales account, a live link, or the wholesaler''s login). Shown on the card and in the cart; the price itself is still v2_effective_unit_price''s.';

-- ------------------------------------------------------------- THE PROOF --
-- No catalog is an offer yet, so the new step cannot have moved a price.
do $$
declare
  v_offers int;
begin
  select count(*) into v_offers from wholesale_v2.v2_catalogs where kind = 'offer';
  if v_offers <> 0 then
    raise exception '145: expected no offer catalogs at migration time, found %', v_offers;
  end if;
  if wholesale_v2.v2_apply_offer_pct(5, 6, false) <> 6
     or wholesale_v2.v2_apply_offer_pct(5, 6, true) <> 11
     or wholesale_v2.v2_apply_offer_pct(10, 6, false) <> 10
     or wholesale_v2.v2_apply_offer_pct(5, null, false) <> 5 then
    raise exception '145: v2_apply_offer_pct does not follow the brief';
  end if;
end $$;
