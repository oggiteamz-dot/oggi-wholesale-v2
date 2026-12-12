-- =============================================================================
-- 146 — A WHOLESALER HAS STOREFRONTS            Chat 6 of 10, Desk #778, 12 Dec 2026
-- =============================================================================
-- Brief section B (walkthrough 162 · 5:20–6:50, 8:38–9:30 · 163 · 1:25–2:06):
--
--   B1  One wholesaler runs SEVERAL storefronts — one per brand, or one
--       women-only and one men-only (Khalil / Square).
--   B2  The main domain opens the main storefront; every storefront also has
--       its own link.
--   B3  The home page hero takes any image or a video, chosen by the wholesaler.
--   B4  Shop by category at the top (built in the browser from the rows below —
--       every row already carries the product's category).
--
-- WHAT A STOREFRONT IS. A shop window over CATALOGUES the wholesaler picks.
-- It is never a second product list: products, prices, packs and the tier gate
-- all stay exactly where they are. A storefront with NO catalogues ticked shows
-- the whole store — that is what every wholesaler's automatic MAIN storefront
-- is, so on the day this ships nothing anybody sees changes.
--
-- A STOREFRONT ONLY EVER NARROWS. v2_storefront_product_ids() starts from
-- v2_buyer_catalogs() — the same gate every buyer read uses — and intersects.
-- There is no path through a storefront to a product the buyer could not
-- already reach from #/buyer.
--
-- LINK: #/shop/<slug>. (#/s/<token> is the store SIGN-UP link from 142, Chat 2;
-- both keep working.) The main storefront's slug is the wholesaler code, so
-- #/shop/sq opens Square — the code buyers already type on the sign-in screen.
--
-- "SHOW PRODUCTS BEFORE APPROVAL" (142) moves onto each storefront. Each copy
-- starts at the wholesaler's value. The MAIN storefront and the wholesaler row
-- are kept in step both ways, so the switch Chat 2 put on Settings keeps
-- working unchanged and v2_store_preview (142) keeps reading the same answer.
-- As in 142: the preview has NO price column, so no screen can leak one.
-- =============================================================================

------------------------------------------------------------------- tables
create table if not exists wholesale_v2.v2_storefronts (
  id                   uuid primary key default gen_random_uuid(),
  wid                  text not null references wholesale_v2.v2_wholesalers(wid) on delete cascade,
  slug                 text not null,
  name                 text not null,
  tagline              text,
  brand_id             uuid references wholesale_v2.v2_wholesaler_brands(id) on delete set null,
  is_main              boolean not null default false,
  active               boolean not null default true,
  sort_order           integer not null default 100,
  hero_url             text,
  hero_media_type      text not null default 'image',
  hero_cta             text,
  hero_product_id      uuid references wholesale_v2.v2_products(id) on delete set null,
  show_before_approval boolean not null default false,
  custom_domain        text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint v2_storefronts_slug_shape check (slug ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'),
  constraint v2_storefronts_name_len check (char_length(btrim(name)) between 1 and 80),
  constraint v2_storefronts_hero_type check (hero_media_type in ('image', 'video')),
  constraint v2_storefronts_domain_shape check (
    custom_domain is null or custom_domain ~ '^[a-z0-9]([a-z0-9.-]{0,250}[a-z0-9])?\.[a-z]{2,}$'),
  -- The main storefront is the one the bare store opens on: it cannot be hidden.
  constraint v2_storefronts_main_is_live check (not is_main or active)
);

create unique index if not exists v2_storefronts_slug_unique on wholesale_v2.v2_storefronts (slug);
create unique index if not exists v2_storefronts_one_main on wholesale_v2.v2_storefronts (wid) where is_main;
create unique index if not exists v2_storefronts_domain_unique
  on wholesale_v2.v2_storefronts (custom_domain) where custom_domain is not null;
create index if not exists v2_storefronts_wid on wholesale_v2.v2_storefronts (wid);

create table if not exists wholesale_v2.v2_storefront_catalogs (
  storefront_id uuid not null references wholesale_v2.v2_storefronts(id) on delete cascade,
  catalog_id    uuid not null references wholesale_v2.v2_catalogs(id) on delete cascade,
  sort_order    integer not null default 0,
  primary key (storefront_id, catalog_id)
);
create index if not exists v2_storefront_catalogs_catalog on wholesale_v2.v2_storefront_catalogs (catalog_id);

-- Reached only through the functions below. No grants to anon or authenticated.
alter table wholesale_v2.v2_storefronts enable row level security;
alter table wholesale_v2.v2_storefront_catalogs enable row level security;
revoke all on wholesale_v2.v2_storefronts from anon, authenticated;
revoke all on wholesale_v2.v2_storefront_catalogs from anon, authenticated;

comment on table wholesale_v2.v2_storefronts is
  'B1 (146, 12 Dec 2026): a shop window over catalogues the wholesaler picks; none picked = the whole store. '
  'Link #/shop/<slug>. One is_main per wholesaler (slug = wholesaler code), created automatically.';

-- A storefront may only hold its own wholesaler's catalogues.
create or replace function wholesale_v2.v2_storefront_catalog_same_store()
returns trigger
language plpgsql
set search_path = wholesale_v2, public
as $fn$
begin
  if not exists (select 1 from wholesale_v2.v2_storefronts s
                   join wholesale_v2.v2_catalogs c on c.wid = s.wid
                  where s.id = new.storefront_id and c.id = new.catalog_id) then
    raise exception 'A storefront can only show catalogues from its own store';
  end if;
  return new;
end;
$fn$;
create or replace trigger v2_storefront_catalog_same_store
  before insert or update on wholesale_v2.v2_storefront_catalogs
  for each row execute function wholesale_v2.v2_storefront_catalog_same_store();

------------------------------------------------------------------- slugs
create or replace function wholesale_v2.v2_storefront_slugify(p_text text)
returns text
language sql
immutable
as $fn$
  select nullif(left(btrim(regexp_replace(lower(coalesce(p_text, '')), '[^a-z0-9]+', '-', 'g'), '-'), 60), '');
$fn$;

-- A free slug, starting from the wanted one: square, square-2, square-3 …
create or replace function wholesale_v2.v2_storefront_free_slug(p_wanted text, p_except uuid default null)
returns text
language plpgsql
stable
set search_path = wholesale_v2, public
as $fn$
declare
  v_base text := coalesce(wholesale_v2.v2_storefront_slugify(p_wanted), 'store');
  v_try  text := v_base;
  n      integer := 1;
begin
  v_base := btrim(left(v_base, 54), '-');
  v_try := v_base;
  while exists (select 1 from wholesale_v2.v2_storefronts s
                 where s.slug = v_try and s.id is distinct from p_except) loop
    n := n + 1;
    v_try := v_base || '-' || n;
  end loop;
  return v_try;
end;
$fn$;
revoke all on function wholesale_v2.v2_storefront_free_slug(text, uuid) from public, anon, authenticated;

---------------------------------------------- every wholesaler has a main one
create or replace function wholesale_v2.v2_ensure_main_storefront(p_wid text)
returns uuid
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
declare
  v_id uuid;
  w    wholesale_v2.v2_wholesalers%rowtype;
  c    wholesale_v2.v2_catalogs%rowtype;
begin
  select s.id into v_id from wholesale_v2.v2_storefronts s where s.wid = p_wid and s.is_main;
  if v_id is not null then return v_id; end if;
  select * into w from wholesale_v2.v2_wholesalers where wid = p_wid;
  if w.wid is null then return null; end if;
  -- The default catalogue's billboard, if it has one, becomes the first hero.
  select * into c from wholesale_v2.v2_catalogs
   where wid = p_wid and is_default and billboard_enabled and coalesce(billboard_image_url, '') <> ''
   limit 1;
  insert into wholesale_v2.v2_storefronts
    (wid, slug, name, is_main, show_before_approval, hero_url, hero_media_type, hero_cta, hero_product_id, sort_order)
  values
    (p_wid, wholesale_v2.v2_storefront_free_slug(p_wid), coalesce(nullif(btrim(w.name), ''), p_wid), true,
     coalesce(w.show_before_approval, false),
     c.billboard_image_url, coalesce(c.billboard_media_type, 'image'), c.billboard_cta, c.billboard_product_id, 0)
  returning id into v_id;
  return v_id;
end;
$fn$;
revoke all on function wholesale_v2.v2_ensure_main_storefront(text) from public, anon, authenticated;

-- Back-fill: one main storefront for every wholesaler there is today.
do $$
declare r record;
begin
  for r in select wid from wholesale_v2.v2_wholesalers loop
    perform wholesale_v2.v2_ensure_main_storefront(r.wid);
  end loop;
end $$;

-- And for every wholesaler created from now on.
create or replace function wholesale_v2.v2_wholesaler_gets_main_storefront()
returns trigger
language plpgsql
security definer
set search_path = wholesale_v2, public
as $fn$
begin
  perform wholesale_v2.v2_ensure_main_storefront(new.wid);
  return new;
end;
$fn$;
create or replace trigger v2_wholesaler_gets_main_storefront
  after insert on wholesale_v2.v2_wholesalers
  for each row execute function wholesale_v2.v2_wholesaler_gets_main_storefront();

-- Chat 2's Settings switch (v2_set_store_access) writes the wholesaler row.
-- Keep the main storefront in step with it. (The other direction is done by
-- v2_save_storefront below, which writes both when the storefront is main.)
create or replace function wholesale_v2.v2_main_storefront_follows_store()
returns trigger
language plpgsql
security definer
set search_path = wholesale_v2, public
as $fn$
begin
  if new.show_before_approval is distinct from old.show_before_approval then
    update wholesale_v2.v2_storefronts s
       set show_before_approval = new.show_before_approval, updated_at = now()
     where s.wid = new.wid and s.is_main
       and s.show_before_approval is distinct from new.show_before_approval;
  end if;
  return new;
end;
$fn$;
create or replace trigger v2_main_storefront_follows_store
  after update of show_before_approval on wholesale_v2.v2_wholesalers
  for each row execute function wholesale_v2.v2_main_storefront_follows_store();

----------------------------------------------- which products a storefront has
-- Internal. The storefront's products for SHOWING (the preview), before any
-- buyer gate: the picked catalogues' products, or the whole store when none
-- are picked. Archived products never.
create or replace function wholesale_v2.v2__storefront_products(p_storefront uuid)
returns table (product_id uuid, sort_key integer)
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  with sf as (select s.id, s.wid from wholesale_v2.v2_storefronts s where s.id = p_storefront),
  picked as (
    select sc.catalog_id, sc.sort_order
      from wholesale_v2.v2_storefront_catalogs sc
      join wholesale_v2.v2_catalogs c on c.id = sc.catalog_id and c.active
     where sc.storefront_id = p_storefront
  )
  select cp.product_id, min(pk.sort_order * 100000 + coalesce(cp.sort_order, 0))::integer
    from picked pk
    join wholesale_v2.v2_catalog_products cp on cp.catalog_id = pk.catalog_id
    join wholesale_v2.v2_products p on p.id = cp.product_id and not coalesce(p.archived, false)
   group by cp.product_id
  union all
  select p.id, 0
    from sf
    join wholesale_v2.v2_products p on p.wid = sf.wid and not coalesce(p.archived, false)
   where not exists (select 1 from picked);
$fn$;
revoke all on function wholesale_v2.v2__storefront_products(uuid) from public, anon, authenticated;

-- Internal. Slug (or a wholesaler code) → a live storefront id.
create or replace function wholesale_v2.v2__storefront_by_slug(p_slug text)
returns uuid
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select s.id
    from wholesale_v2.v2_storefronts s
    join wholesale_v2.v2_wholesalers w on w.wid = s.wid and coalesce(w.active, true)
   where s.active
     and (s.slug = lower(btrim(coalesce(p_slug, '')))
          or (s.is_main and lower(s.wid) = lower(btrim(coalesce(p_slug, '')))))
   order by (s.slug = lower(btrim(coalesce(p_slug, '')))) desc
   limit 1;
$fn$;
revoke all on function wholesale_v2.v2__storefront_by_slug(text) from public, anon, authenticated;

----------------------------------------------------------- the public side
-- What the storefront page needs before it knows who is looking. Public by
-- design: it is the shop window. Volatile because it makes sure the store's
-- sign-up link (142) exists, exactly as v2_store_signup_link does.
create or replace function wholesale_v2.v2_storefront_facts(p_slug text)
returns table (id uuid, wid text, slug text, name text, tagline text, wholesaler_name text,
               brand_name text, is_main boolean, hero_url text, hero_media_type text,
               hero_cta text, hero_product_id uuid, show_before_approval boolean,
               access_mode text, store_token text, currency text, sibling_count integer)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
declare
  v_id   uuid;
  v_wid  text;
  v_link wholesale_v2.v2_share_links%rowtype;
begin
  v_id := wholesale_v2.v2__storefront_by_slug(p_slug);
  if v_id is null then return; end if;   -- nothing, not an error
  select s.wid into v_wid from wholesale_v2.v2_storefronts s where s.id = v_id;
  v_link := wholesale_v2.v2_ensure_store_link(v_wid);
  return query
    select s.id, s.wid, s.slug, s.name, s.tagline, w.name, b.name, s.is_main,
           s.hero_url, s.hero_media_type, s.hero_cta, s.hero_product_id,
           s.show_before_approval, w.access_mode, v_link.token, coalesce(w.currency, '$'),
           (select count(*)::integer from wholesale_v2.v2_storefronts o
             where o.wid = s.wid and o.active and o.id <> s.id)
      from wholesale_v2.v2_storefronts s
      join wholesale_v2.v2_wholesalers w on w.wid = s.wid
      left join wholesale_v2.v2_wholesaler_brands b on b.id = s.brand_id
     where s.id = v_id;
end;
$fn$;
revoke all on function wholesale_v2.v2_storefront_facts(text) from public;
grant execute on function wholesale_v2.v2_storefront_facts(text) to anon, authenticated;

-- The other storefronts of the same store, for the "our other shops" strip.
create or replace function wholesale_v2.v2_storefront_siblings(p_slug text)
returns table (slug text, name text, hero_url text, hero_media_type text, is_main boolean)
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select o.slug, o.name, o.hero_url, o.hero_media_type, o.is_main
    from wholesale_v2.v2_storefronts s
    join wholesale_v2.v2_storefronts o on o.wid = s.wid and o.active and o.id <> s.id
   where s.id = wholesale_v2.v2__storefront_by_slug(p_slug)
   order by o.is_main desc, o.sort_order, o.name;
$fn$;
revoke all on function wholesale_v2.v2_storefront_siblings(text) from public;
grant execute on function wholesale_v2.v2_storefront_siblings(text) to anon, authenticated;

-- A5 on a storefront: names, photos, categories, colours. NO PRICE COLUMN.
-- Returns nothing unless THIS storefront's switch is on.
create or replace function wholesale_v2.v2_storefront_preview(p_slug text)
returns table (product_id uuid, name text, category text, image_url text, colours integer)
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select p.id, p.name, p.category,
         (select coalesce(nullif(v.image_url, ''), v.images -> 0 ->> 'url')
            from wholesale_v2.v2_product_variants v
           where v.product_id = p.id
             and (coalesce(v.image_url, '') <> '' or jsonb_array_length(coalesce(v.images, '[]'::jsonb)) > 0)
           order by v.image_url is null, v.id
           limit 1),
         (select count(distinct coalesce(v.extra_attrs ->> 'color', v.extra_attrs ->> 'colour', ''))::integer
            from wholesale_v2.v2_product_variants v where v.product_id = p.id)
    from wholesale_v2.v2_storefronts s
    cross join lateral wholesale_v2.v2__storefront_products(s.id) sp
    join wholesale_v2.v2_products p on p.id = sp.product_id
   where s.id = wholesale_v2.v2__storefront_by_slug(p_slug)
     and s.show_before_approval
   order by sp.sort_key, p.created_at desc
   limit 300;
$fn$;
revoke all on function wholesale_v2.v2_storefront_preview(text) from public;
grant execute on function wholesale_v2.v2_storefront_preview(text) to anon, authenticated;

-- B2: the app opened on a custom domain with no page in the address.
create or replace function wholesale_v2.v2_storefront_by_host(p_host text)
returns text
language sql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
  select s.slug
    from wholesale_v2.v2_storefronts s
    join wholesale_v2.v2_wholesalers w on w.wid = s.wid and coalesce(w.active, true)
   where s.active
     and s.custom_domain is not null
     and s.custom_domain in (lower(btrim(coalesce(p_host, ''))),
                             regexp_replace(lower(btrim(coalesce(p_host, ''))), '^www\.', ''))
   limit 1;
$fn$;
revoke all on function wholesale_v2.v2_storefront_by_host(text) from public;
grant execute on function wholesale_v2.v2_storefront_by_host(text) to anon, authenticated;

---------------------------------------------------- the signed-in buyer's side
-- Which of this buyer's products the storefront shows. THE GATE IS
-- v2_buyer_catalogs(), not re-implemented: start from what this account may
-- see, keep the storefront's catalogues (all of them when none are picked),
-- and only this storefront's store. A storefront only ever narrows.
create or replace function wholesale_v2.v2_storefront_product_ids(p_slug text, p_account_id uuid)
returns table (product_id uuid)
language plpgsql
stable
security definer
set search_path = wholesale_v2, public
as $fn$
declare
  v_id  uuid;
  v_wid text;
  v_any boolean;
begin
  if p_account_id is null then return; end if;
  v_id := wholesale_v2.v2__storefront_by_slug(p_slug);
  if v_id is null then return; end if;
  select s.wid into v_wid from wholesale_v2.v2_storefronts s where s.id = v_id;
  select exists (select 1 from wholesale_v2.v2_storefront_catalogs sc where sc.storefront_id = v_id) into v_any;

  return query
    select distinct r.product_id
      from wholesale_v2.v2_buyer_catalogs(p_account_id) bc
      join wholesale_v2.v2_catalogs c on c.id = bc.id and c.wid = v_wid
      cross join lateral wholesale_v2.v2__catalog_rows(bc.id) r
     where not v_any
        or bc.id in (select sc.catalog_id from wholesale_v2.v2_storefront_catalogs sc
                      where sc.storefront_id = v_id);
end;
$fn$;
revoke all on function wholesale_v2.v2_storefront_product_ids(text, uuid) from public;
grant execute on function wholesale_v2.v2_storefront_product_ids(text, uuid) to anon, authenticated;

----------------------------------------------------------- the wholesaler side
create or replace function wholesale_v2.v2_my_storefronts()
returns table (id uuid, slug text, name text, tagline text, brand_id uuid, brand_name text,
               is_main boolean, active boolean, sort_order integer, hero_url text,
               hero_media_type text, hero_cta text, hero_product_id uuid,
               show_before_approval boolean, custom_domain text, catalog_ids uuid[],
               product_count integer, updated_at timestamptz)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
declare
  v_wid text;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then return; end if;
  perform wholesale_v2.v2_ensure_main_storefront(v_wid);
  return query
    select s.id, s.slug, s.name, s.tagline, s.brand_id, b.name, s.is_main, s.active, s.sort_order,
           s.hero_url, s.hero_media_type, s.hero_cta, s.hero_product_id, s.show_before_approval,
           s.custom_domain,
           coalesce((select array_agg(sc.catalog_id order by sc.sort_order)
                       from wholesale_v2.v2_storefront_catalogs sc where sc.storefront_id = s.id),
                    '{}'::uuid[]),
           (select count(*)::integer from wholesale_v2.v2__storefront_products(s.id)),
           s.updated_at
      from wholesale_v2.v2_storefronts s
      left join wholesale_v2.v2_wholesaler_brands b on b.id = s.brand_id
     where s.wid = v_wid
     order by s.is_main desc, s.active desc, s.sort_order, s.name;
end;
$fn$;
revoke all on function wholesale_v2.v2_my_storefronts() from public, anon;
grant execute on function wholesale_v2.v2_my_storefronts() to authenticated;

-- B3. The hero: any image, GIF or video (uploaded with the billboard uploader,
-- same bucket, same wholesaler-folder rule). p_url null clears it.
create or replace function wholesale_v2.v2_set_storefront_hero(
  p_id uuid, p_url text, p_media_type text, p_cta text, p_product_id uuid)
returns table (ok boolean, msg text)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
declare
  v_wid text;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null or not exists (select 1 from wholesale_v2.v2_storefronts s where s.id = p_id and s.wid = v_wid) then
    return query select false, 'That storefront is not yours.'; return;
  end if;
  if p_media_type is not null and p_media_type not in ('image', 'video') then
    return query select false, 'The hero is a picture or a video.'; return;
  end if;
  if p_url is not null and p_url !~ '^https://' then
    return query select false, 'Upload the hero from this screen.'; return;
  end if;
  if p_product_id is not null and not exists (
       select 1 from wholesale_v2.v2_products p where p.id = p_product_id and p.wid = v_wid) then
    return query select false, 'That product is not one of yours.'; return;
  end if;
  update wholesale_v2.v2_storefronts s
     set hero_url = nullif(btrim(coalesce(p_url, '')), ''),
         hero_media_type = coalesce(p_media_type, s.hero_media_type),
         hero_cta = nullif(btrim(coalesce(p_cta, '')), ''),
         hero_product_id = p_product_id,
         updated_at = now()
   where s.id = p_id;
  return query select true, 'Saved.';
end;
$fn$;
revoke all on function wholesale_v2.v2_set_storefront_hero(uuid, text, text, text, uuid) from public, anon;
grant execute on function wholesale_v2.v2_set_storefront_hero(uuid, text, text, text, uuid) to authenticated;

-- Make another storefront the main one (the one the store code and the main
-- domain open). The old main keeps everything it had; only the flag moves.
create or replace function wholesale_v2.v2_set_main_storefront(p_id uuid)
returns table (ok boolean, msg text)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
declare
  v_wid text;
  v_row wholesale_v2.v2_storefronts%rowtype;
begin
  v_wid := wholesale_v2.v2_my_wid();
  select * into v_row from wholesale_v2.v2_storefronts s where s.id = p_id and s.wid = v_wid;
  if v_wid is null or v_row.id is null then
    return query select false, 'That storefront is not yours.'; return;
  end if;
  if not v_row.active then
    return query select false, 'Show this storefront first, then make it main.'; return;
  end if;
  update wholesale_v2.v2_storefronts s set is_main = false, updated_at = now()
   where s.wid = v_wid and s.is_main and s.id <> p_id;
  update wholesale_v2.v2_storefronts s set is_main = true, updated_at = now() where s.id = p_id;
  update wholesale_v2.v2_wholesalers w
     set show_before_approval = v_row.show_before_approval, updated_at = now()
   where w.wid = v_wid and w.show_before_approval is distinct from v_row.show_before_approval;
  return query select true, 'This is now your main storefront.';
end;
$fn$;
revoke all on function wholesale_v2.v2_set_main_storefront(uuid) from public, anon;
grant execute on function wholesale_v2.v2_set_main_storefront(uuid) to authenticated;
