-- 182 — Every store makes its own categories and subcategories (Desk #949, Dec 18 2026)
-- Hadi: "when they're choosing the category, they can create a new category, and they can create subcategories: kids, then kids boys, then kids boys
-- shorts, or kids boys hats, and so on" (first asked Dec 17: new stores start with Men, Women, Kids and a plus button, and a place to manage them).
--   v2_store_categories            the store's own tree. Men / Women / Kids are there from the start (base); Orca's website also has Clothing,
--                                  Shoes and Accessories under each, because its menu is made of them.
--   v2_estalon_cats()              the tree, for the product form and the Categories screen
--   v2_estalon_cat_add(parent, name)   a new one (the same name in the same place = the one that is there)
--   v2_estalon_cat_rename / _remove    the store's own ones only; a removed one disappears with everything under it, products keep their category
-- A product sends item.cat; details then hold cat, cat_path (names), cat_tags (one tag per own level, for the website), gender, dept and
-- category = "Kids · Boys · Shorts" (what the wholesale store shows). An older app sends no cat: nothing changes for it.
-- Undo: drop the functions and the table, and restore v2_estalon_add_item from 181.
create table if not exists wholesale_v2.v2_store_categories (
  id uuid primary key default gen_random_uuid(),
  wid text not null,
  parent uuid references wholesale_v2.v2_store_categories(id),
  base text check (base in ('men', 'women', 'kids', 'clothing', 'shoes', 'accessories')),
  name text not null check (length(name) between 1 and 40),
  slug text not null,                                   -- never changes, so the website's page stays the same after a rename
  sort int not null default 100,
  created_at timestamptz not null default now(),
  created_by uuid,
  gone_at timestamptz
);
alter table wholesale_v2.v2_store_categories enable row level security;
revoke all on wholesale_v2.v2_store_categories from public, anon, authenticated;
create unique index if not exists v2_store_categories_one on wholesale_v2.v2_store_categories (wid, coalesce(parent, '00000000-0000-0000-0000-000000000000'::uuid), lower(name)) where gone_at is null;

create or replace function wholesale_v2._cats_seed(p_wid text) returns void language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
begin
  if exists (select 1 from v2_store_categories where wid = p_wid) then return; end if;
  perform pg_advisory_xact_lock(hashtext('store-categories'), hashtext(p_wid));
  if exists (select 1 from v2_store_categories where wid = p_wid) then return; end if;
  insert into v2_store_categories (wid, base, name, slug, sort) values (p_wid, 'men', 'Men', 'men', 1), (p_wid, 'women', 'Women', 'women', 2), (p_wid, 'kids', 'Kids', 'kids', 3);
  if exists (select 1 from aistudio.auto_settings s where s.client = 'wh:' || p_wid and s.auto_live) then
    insert into v2_store_categories (wid, parent, base, name, slug, sort)
      select p_wid, c.id, x.b, initcap(x.b), x.b, x.n from v2_store_categories c, (values ('clothing', 1), ('shoes', 2), ('accessories', 3)) x(b, n) where c.wid = p_wid and c.parent is null;
  end if;
end $$;

create or replace function wholesale_v2._cats_wid() returns text language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := v2_my_wid();
begin
  if w is null or coalesce(v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return w;
end $$;

-- where a category sits: names from the top, who it is for, the section, and the website tags of the store's own levels
create or replace function wholesale_v2._cat_info(p_wid text, p_id uuid) returns jsonb language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  with recursive up as (select c.*, 0 d from v2_store_categories c where c.id = p_id and c.wid = p_wid
                        union all select c.*, up.d + 1 from v2_store_categories c join up on c.id = up.parent where up.d < 8),
  p as (select up.*, row_number() over (order by d desc) lvl from up),
  t as (select p.*, string_agg(slug, '-') over (order by lvl) tag, bool_or(base is null) over (order by lvl) own, string_agg(name, ' · ' ) over (order by lvl) title from p)
  select case when count(*) = 0 then null else jsonb_build_object('id', p_id, 'path', jsonb_agg(name order by lvl), 'label', string_agg(name, ' · ' order by lvl),
      'gender', max(case when lvl = 1 and base in ('men', 'women', 'kids') then initcap(base) end),
      'dept', (array_agg(base order by lvl desc) filter (where base in ('clothing', 'shoes', 'accessories')))[1],
      'tags', coalesce(jsonb_agg(jsonb_build_object('tag', 'cat-' || tag, 'title', title, 'name', name, 'level', lvl,
                 'parent', (select case when q.own then 'cat-' || q.tag else q.tag end from t q where q.lvl = t.lvl - 1)) order by lvl) filter (where own), '[]'::jsonb)) end from t
$$;

create or replace function wholesale_v2.v2_estalon_cats() returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _cats_wid();
begin
  perform _cats_seed(w);
  return coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', c.id, 'parent', c.parent, 'name', c.name, 'base', c.base)) order by c.sort, c.created_at, c.name)
                     from v2_store_categories c where c.wid = w and c.gone_at is null), '[]'::jsonb);
end $$;

create or replace function wholesale_v2.v2_estalon_cat_add(p_parent uuid, p_name text) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _cats_wid(); nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), 40); cid uuid; sl text; lv int := 0; isnew boolean := false;
begin
  perform _cats_seed(w);
  if nm = '' then raise exception 'no_name'; end if;
  if p_parent is not null then
    if not exists (select 1 from v2_store_categories where id = p_parent and wid = w and gone_at is null) then raise exception 'no_parent'; end if;
    lv := jsonb_array_length(_cat_info(w, p_parent)->'path');
  end if;
  if lv >= 5 then raise exception 'too_deep'; end if;
  if (select count(*) from v2_store_categories where wid = w and gone_at is null) >= 600 then raise exception 'too_many'; end if;
  select id into cid from v2_store_categories where wid = w and gone_at is null and parent is not distinct from p_parent and lower(name) = lower(nm);
  if cid is null then
    sl := btrim(regexp_replace(lower(nm), '[^a-z0-9]+', '-', 'g'), '-');
    cid := gen_random_uuid();
    if sl = '' or exists (select 1 from v2_store_categories where wid = w and gone_at is null and parent is not distinct from p_parent and slug = sl) then sl := btrim(sl || '-' || left(cid::text, 6), '-'); end if;
    insert into v2_store_categories (id, wid, parent, name, slug, created_by) values (cid, w, p_parent, nm, sl, auth.uid())
      on conflict (wid, coalesce(parent, '00000000-0000-0000-0000-000000000000'::uuid), lower(name)) where gone_at is null do nothing;
    isnew := found;
    if not isnew then select id into cid from v2_store_categories where wid = w and gone_at is null and parent is not distinct from p_parent and lower(name) = lower(nm); end if;
  end if;
  return jsonb_build_object('id', cid, 'new', isnew, 'cats', v2_estalon_cats());
end $$;

create or replace function wholesale_v2.v2_estalon_cat_rename(p_id uuid, p_name text) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _cats_wid(); nm text := left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), 40);
begin
  if nm = '' then raise exception 'no_name'; end if;
  begin
    update v2_store_categories set name = nm where id = p_id and wid = w and gone_at is null and base is null;
    if not found then raise exception 'not_yours'; end if;
  exception when unique_violation then raise exception 'name_taken';
  end;
  return v2_estalon_cats();
end $$;

create or replace function wholesale_v2.v2_estalon_cat_remove(p_id uuid) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _cats_wid();
begin
  if not exists (select 1 from v2_store_categories where id = p_id and wid = w and gone_at is null and base is null) then raise exception 'not_yours'; end if;
  with recursive down as (select id from v2_store_categories where id = p_id and wid = w union all select c.id from v2_store_categories c join down on c.parent = down.id)
  update v2_store_categories set gone_at = now() where id in (select id from down) and gone_at is null;
  return v2_estalon_cats();
end $$;

revoke all on function wholesale_v2._cats_seed(text), wholesale_v2._cats_wid(), wholesale_v2._cat_info(text, uuid), wholesale_v2.v2_estalon_cats(), wholesale_v2.v2_estalon_cat_add(uuid, text),
  wholesale_v2.v2_estalon_cat_rename(uuid, text), wholesale_v2.v2_estalon_cat_remove(uuid) from public, anon;
revoke all on function wholesale_v2._cats_seed(text), wholesale_v2._cats_wid(), wholesale_v2._cat_info(text, uuid) from authenticated;
grant execute on function wholesale_v2.v2_estalon_cats(), wholesale_v2.v2_estalon_cat_add(uuid, text), wholesale_v2.v2_estalon_cat_rename(uuid, text), wholesale_v2.v2_estalon_cat_remove(uuid) to authenticated;

-- a product keeps the category that was picked
do $fix$
declare d text := pg_get_functiondef('wholesale_v2.v2_estalon_add_item(text,jsonb,text)'::regprocedure); r record;
begin
  if position('-- 182' in d) > 0 then return; end if;
  for r in select * from (values
    ($a$price text; bid bigint;$a$, $b$price text; ctg jsonb; bid bigint;$b$),
    ($a$  info    := left(btrim($a$, $b$  if coalesce(p_item->>'cat', '') ~ '^[0-9a-f-]{36}$' then      -- 182: one removed a moment ago still counts, it was picked
    ctg := wholesale_v2._cat_info(w, (p_item->>'cat')::uuid);
    if ctg is not null then gender := ctg->>'gender'; end if;
  end if;
  info    := left(btrim($b$),
    ($a$    || case when jsonb_array_length(colours) > 0 then jsonb_build_array('Colours: '$a$, $b$    || case when ctg is not null and jsonb_array_length(ctg->'path') > 1 then jsonb_build_array('Category: ' || (ctg->>'label')) else '[]'::jsonb end
    || case when jsonb_array_length(colours) > 0 then jsonb_build_array('Colours: '$b$),
    ($a$'dept', case when lower(p_item->>'dept')$a$, $b$'cat', ctg->'id', 'cat_path', ctg->'path', 'cat_tags', ctg->'tags',
                             'dept', case when ctg is not null then ctg->>'dept' when lower(p_item->>'dept')$b$),
    ($a$'category', case gender when 'Men'$a$, $b$'category', case when ctg is not null then ctg->>'label' when gender = 'Men'$b$),
    ($a$then 'Men' when 'Women' then 'Women' when 'Kids' then 'Kids' end), 'held');$a$, $b$then 'Men' when gender = 'Women' then 'Women' when gender = 'Kids' then 'Kids' end), 'held');$b$)) v(a, b) loop
    if position(r.a in d) = 0 then raise exception 'v2_estalon_add_item changed near: %', r.a; end if;
    d := replace(d, r.a, r.b);
  end loop;
  execute d;
end $fix$;
