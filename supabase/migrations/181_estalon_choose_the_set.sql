-- 181 — The store chooses the images: as many heroes and close-ups as it wants (Desk #949, Dec 18 2026)
-- Hadi: "I want them to request what they want: one hero image, one or 2 or 3 close-ups ... Not the 3. They choose as many as they want." and
-- "the variations of the colours is based on the different colours he sends in the images, plus the colours he writes if they're not duplicated" (180).
-- The app sends item.set = {"hero": 0.., "closeups": 0..}; kept in auto_items.details.set. Stores with their own fixed set (Orca's website, SpeedX)
-- keep the order of that set; "main" and "colour" always stay, because every colour needs its product image. An older app sends no set: nothing
-- changes for it. 40 of one kind is the ceiling, only so a slipped finger can't order a thousand.
-- Undo: drop trigger zz_item_set on aistudio.auto_items.
create or replace function aistudio._set_n(p_set jsonb, p_key text, p_default int) returns int language sql immutable set search_path to 'pg_temp' as $$
  select least(40, case when p_set->>p_key ~ '^[0-9]{1,4}$' then (p_set->>p_key)::int else p_default end) $$;
create or replace function aistudio._set_task(p_task jsonb, p_set jsonb) returns jsonb language sql immutable set search_path to 'aistudio', 'pg_temp' as $$
  with t as (select x, min(o) o from jsonb_array_elements_text(p_task) with ordinality q(x, o) group by x),
  h as (select coalesce((select x from t where x in ('worn', 'hero') limit 1), 'hero') x, coalesce((select o from t where x in ('worn', 'hero') limit 1), 0.5) o),
  r as (select x, o::numeric, 1 k from t where x not in ('closeup', 'hero', 'worn')
        union all select h.x, h.o, k from h, generate_series(1, aistudio._set_n(p_set, 'hero', (select count(*)::int from t where x in ('worn', 'hero')))) k
        union all select 'closeup', coalesce((select o from t where x = 'closeup'), 2.5), k
                    from generate_series(1, aistudio._set_n(p_set, 'closeups', (select count(*)::int from jsonb_array_elements_text(p_task) y where y = 'closeup'))) k)
  select case when count(*) = 0 then p_task else jsonb_agg(x order by o, k) end from r
$$;
-- runs after live_item (alphabetical order), which puts the store's own set on the item
create or replace function aistudio._t_item_set() returns trigger language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
begin
  if jsonb_typeof(new.details->'set') = 'object' and jsonb_typeof(new.task) = 'array' then new.task := aistudio._set_task(new.task, new.details->'set'); end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists zz_item_set on aistudio.auto_items;
create trigger zz_item_set before insert on aistudio.auto_items for each row execute function aistudio._t_item_set();

-- told to Gemini with the item: the store's numbers win over the numbers in its style guide
create or replace function aistudio._set_words(p_item bigint) returns text language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $$
  select coalesce((select E'\nTHE STORE CHOSE ITS IMAGES FOR THIS ITEM: ' || h || ' hero image' || case when h = 1 then '' else 's' end || ' and ' || c || ' close-up' || case when c = 1 then '' else 's' end ||
      E'. These numbers win over any number in the style guide and the rulebook: make exactly as many as the task lists.' ||
      case when h > 1 then ' Each hero is a different photograph: another place, another pose, another crop; the person may stay the same.' else '' end ||
      case when c > 1 then ' Each close-up shows a different part of the item, the most interesting first; when the photos run out of details, use other parts of the item itself, other angles and other distances, never the same picture twice.' else '' end
    from (select (select count(*) from jsonb_array_elements_text(i.task) x where x in ('hero', 'worn')) h, (select count(*) from jsonb_array_elements_text(i.task) x where x = 'closeup') c
            from auto_items i where i.id = p_item and jsonb_typeof(i.details->'set') = 'object') q), '')
$$;
do $fix$
declare d text := pg_get_functiondef('aistudio._t_plan_style()'::regprocedure); a text := $a$aistudio._system_colours((new.plan_meta->>'auto_item')::bigint)$a$;
begin
  if position('_set_words' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception '_t_plan_style changed: add the set by hand'; end if;
  execute replace(d, a, a || $b$ || aistudio._set_words((new.plan_meta->>'auto_item')::bigint)$b$);
end $fix$;

-- v2_estalon_add_item keeps the choice on the item
do $fix$
declare d text := pg_get_functiondef('wholesale_v2.v2_estalon_add_item(text,jsonb,text)'::regprocedure); a text := $a$'app', 'estalon', 'price', price,$a$;
  b text := $a$  words := jsonb_build_array('Item code: ' || code)$a$;
begin
  if position('-- 181' in d) > 0 then return; end if;
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'v2_estalon_add_item changed: add the set by hand'; end if;
  d := replace(d, a, $b$'app', 'estalon', 'price', price, 'set', case when jsonb_typeof(p_item->'set') = 'object' then jsonb_build_object('hero', p_item->'set'->'hero', 'closeups', p_item->'set'->'closeups') end,      -- 181
                             $b$);
  execute replace(d, b, $b$  if jsonb_typeof(p_item->'set') = 'object' then      -- 181: the number of images this product asks for (one per colour is at least one)
    imgs := (select count(*) from jsonb_array_elements_text(aistudio._set_task(case when exists (select 1 from aistudio.auto_settings s where s.client = 'wh:' || w and (s.fixed_set or (s.auto_live and coalesce(p_item->>'dest', 'store') = 'store')))
              then (select s.task from aistudio.auto_settings s where s.client = 'wh:' || w) else task end, p_item->'set')) x where x <> 'colour')::int
            + case when styles ? 'colour' or exists (select 1 from aistudio.auto_settings s where s.client = 'wh:' || w and s.fixed_set) then greatest(jsonb_array_length(colours), 1) else 0 end;
  end if;
$b$ || b);
end $fix$;

-- For the credit system to come (Hadi, Dec 18 2026: "you don't need to calculate anything yet, but keep it available"): per product, what was asked
-- for, how many images of each kind were made, how many were made again, and what they really cost us. Read only; nothing is charged or shown.
create or replace view aistudio.item_usage as
  select i.id as item, a.id as batch, a.wid, a.client, a.channel, i.code, i.created_at,
         i.details->'set' as chosen, coalesce(i.details->>'kind', 'product') as kind,
         u.heroes, u.closeups, u.products as product_and_colour_images, coalesce(jsonb_array_length(i.details->'added_colours'), 0) as colours_without_photo,
         u.other, u.images, u.redone, u.usd as images_usd, coalesce(p.usd, 0) as plan_usd, u.usd + coalesce(p.usd, 0) as total_usd
    from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job left join aistudio.plans p on p.id = i.plan_id
    cross join lateral (select count(*) filter (where r.slot in ('hero', 'worn') and r.redo_of_file is null)::int heroes, count(*) filter (where r.slot = 'closeup' and r.redo_of_file is null)::int closeups,
           count(*) filter (where r.slot in ('main', 'colour') and r.redo_of_file is null)::int products, count(*) filter (where r.slot not in ('hero', 'worn', 'closeup', 'main', 'colour') and r.redo_of_file is null)::int other,
           count(*) filter (where r.redo_of_file is null)::int images, count(*) filter (where r.redo_of_file is not null)::int redone, coalesce(sum(r.usd), 0) usd
      from aistudio.runs r where r.auto_item = i.id and r.status = 'done') u;
revoke all on aistudio.item_usage from public, anon, authenticated;
