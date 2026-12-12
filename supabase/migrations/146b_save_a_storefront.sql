-- =============================================================================
-- 146b — SAVE A STOREFRONT                     Chat 6 of 10, Desk #778, 12 Dec 2026
-- =============================================================================
-- Split from 146 only because it was applied as its own step. See 146 for the
-- whole story. Create (p_id null) or change a storefront: name, link, tagline,
-- brand, catalogues, "show products before approval", custom domain, shown or
-- hidden. The hero has its own call (v2_set_storefront_hero, in 146).
-- =============================================================================

-- Create (p_id null) or change a storefront. Everything except the hero, which
-- has its own call so a slow upload never holds the rest of the form.
create or replace function wholesale_v2.v2_save_storefront(
  p_id uuid, p_name text, p_slug text, p_tagline text, p_brand_id uuid,
  p_catalog_ids uuid[], p_show_before_approval boolean, p_custom_domain text, p_active boolean)
returns table (ok boolean, msg text, storefront_id uuid, slug text)
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public, extensions
as $fn$
declare
  v_wid    text;
  v_row    wholesale_v2.v2_storefronts%rowtype;
  v_slug   text;
  v_domain text;
  v_name   text := btrim(coalesce(p_name, ''));
  i        integer;
begin
  v_wid := wholesale_v2.v2_my_wid();
  if v_wid is null then
    return query select false, 'Only the wholesaler can change storefronts.', null::uuid, null::text; return;
  end if;
  if char_length(v_name) = 0 or char_length(v_name) > 80 then
    return query select false, 'Give the storefront a name (up to 80 letters).', null::uuid, null::text; return;
  end if;

  if p_id is not null then
    select * into v_row from wholesale_v2.v2_storefronts s where s.id = p_id and s.wid = v_wid for update;
    if v_row.id is null then
      return query select false, 'That storefront is not yours.', null::uuid, null::text; return;
    end if;
  end if;

  if p_brand_id is not null and not exists (
       select 1 from wholesale_v2.v2_wholesaler_brands b where b.id = p_brand_id and b.wid = v_wid) then
    return query select false, 'That brand is not one of yours.', null::uuid, null::text; return;
  end if;

  if p_catalog_ids is not null and exists (
       select 1 from unnest(p_catalog_ids) x(cid)
        where not exists (select 1 from wholesale_v2.v2_catalogs c where c.id = x.cid and c.wid = v_wid)) then
    return query select false, 'One of those catalogues is not yours.', null::uuid, null::text; return;
  end if;

  -- The link. Asked for → must be free (or already this storefront's). Not
  -- asked for → kept when editing, made from the name when creating.
  if nullif(btrim(coalesce(p_slug, '')), '') is not null then
    v_slug := wholesale_v2.v2_storefront_slugify(p_slug);
    if v_slug is null or v_slug !~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$' then
      return query select false, 'Use letters, numbers and dashes for the link.', null::uuid, null::text; return;
    end if;
    if exists (select 1 from wholesale_v2.v2_storefronts s where s.slug = v_slug and s.id is distinct from p_id) then
      return query select false, 'That link is taken. Try another one.', null::uuid, null::text; return;
    end if;
  elsif v_row.id is not null then
    v_slug := v_row.slug;
  else
    v_slug := wholesale_v2.v2_storefront_free_slug(v_wid || '-' || v_name);
  end if;

  v_domain := nullif(regexp_replace(lower(btrim(coalesce(p_custom_domain, ''))), '^(https?://)?(www\.)?|/.*$', '', 'g'), '');
  if v_domain is not null then
    if v_domain !~ '^[a-z0-9]([a-z0-9.-]{0,250}[a-z0-9])?\.[a-z]{2,}$' then
      return query select false, 'That does not look like a web address (example: shop.mybrand.com).', null::uuid, null::text; return;
    end if;
    if exists (select 1 from wholesale_v2.v2_storefronts s where s.custom_domain = v_domain and s.id is distinct from p_id) then
      return query select false, 'That web address is already used by another storefront.', null::uuid, null::text; return;
    end if;
  end if;

  if v_row.is_main and p_active is not null and not p_active then
    return query select false, 'The main storefront cannot be hidden. Make another one main first.', null::uuid, null::text; return;
  end if;

  if v_row.id is null then
    insert into wholesale_v2.v2_storefronts
      (wid, slug, name, tagline, brand_id, show_before_approval, custom_domain, active, sort_order)
    values
      (v_wid, v_slug, v_name, nullif(btrim(coalesce(p_tagline, '')), ''), p_brand_id,
       coalesce(p_show_before_approval,
                (select w.show_before_approval from wholesale_v2.v2_wholesalers w where w.wid = v_wid), false),
       v_domain, coalesce(p_active, true),
       (select coalesce(max(s.sort_order), 100) + 10 from wholesale_v2.v2_storefronts s where s.wid = v_wid))
    returning * into v_row;
  else
    update wholesale_v2.v2_storefronts s
       set name = v_name,
           slug = v_slug,
           tagline = case when p_tagline is null then s.tagline else nullif(btrim(p_tagline), '') end,
           brand_id = p_brand_id,
           show_before_approval = coalesce(p_show_before_approval, s.show_before_approval),
           custom_domain = case when p_custom_domain is null then s.custom_domain else v_domain end,
           active = coalesce(p_active, s.active),
           updated_at = now()
     where s.id = v_row.id
    returning * into v_row;
  end if;

  if p_catalog_ids is not null then
    delete from wholesale_v2.v2_storefront_catalogs sc where sc.storefront_id = v_row.id;
    for i in 1 .. coalesce(array_length(p_catalog_ids, 1), 0) loop
      insert into wholesale_v2.v2_storefront_catalogs (storefront_id, catalog_id, sort_order)
      values (v_row.id, p_catalog_ids[i], i)
      on conflict do nothing;
    end loop;
  end if;

  -- The main storefront and Chat 2's Settings switch are one switch.
  if v_row.is_main then
    update wholesale_v2.v2_wholesalers w
       set show_before_approval = v_row.show_before_approval, updated_at = now()
     where w.wid = v_wid and w.show_before_approval is distinct from v_row.show_before_approval;
  end if;

  return query select true, 'Saved.', v_row.id, v_row.slug;
end;
$fn$;
revoke all on function wholesale_v2.v2_save_storefront(uuid, text, text, text, uuid, uuid[], boolean, text, boolean) from public, anon;
grant execute on function wholesale_v2.v2_save_storefront(uuid, text, text, text, uuid, uuid[], boolean, text, boolean) to authenticated;

