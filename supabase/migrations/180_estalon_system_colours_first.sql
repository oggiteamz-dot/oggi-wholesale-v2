-- 180 — The store's system is read BEFORE Gemini, and its extra colours are made by themselves (Desk #949, Dec 18 2026)
-- Hadi: "whenever the client writes the colours, or the client's system tells you there are additional colours, I want Gemini to add them ...
-- it takes data from the system before it sends to Gemini."
-- Before: the system's colour list was already in Gemini's brief, but a colour without a photo got no image and Gemini asked a question instead.
-- Now: Gemini gets the system's list AND the colours written on the form, says which of them no photo shows (facts.missing) and which are the same
-- colour twice (facts.duplicates). What is missing is made in the same batch, each colour once,
-- right after the photographed colours, from the lightest finished image (the route of migration 170). 12 extra colours at most.
-- Wholesale stores too: a product that is already in the store with colours gives its own list (only when "Each colour" is asked for).
-- Undo: restore _system_colours, _t_plan_style and _t_form_colours from 170.

-- the names themselves, as the store writes them
create or replace function aistudio._system_colour_names(p_item bigint) returns text[] language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $$
  select array_agg(c order by c) from (
    select distinct btrim(v->>'color_name') c from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job join aistudio.auto_settings s on s.client = a.client
        join orcashop.items o on o.code = i.code, jsonb_array_elements(coalesce(o.data->'data'->'variants', '[]'::jsonb)) v
     where i.id = p_item and s.auto_live and coalesce(btrim(v->>'color_name'), '') <> ''
    union
    select distinct btrim(v.extra_attrs->>'color') from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job join aistudio.auto_settings s on s.client = a.client
        join wholesale_v2.v2_products p on p.wid = a.wid and not p.archived
             and upper(regexp_replace(coalesce(p.source_ref, ''), '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(i.code, '[^A-Za-z0-9]', '', 'g'))
        join wholesale_v2.v2_product_variants v on v.product_id = p.id and not v.archived
     where i.id = p_item and not s.auto_live and i.task ? 'colour' and coalesce(btrim(v.extra_attrs->>'color'), '') not in ('', 'One colour')) q
$$;

-- what the store wrote on the form ("Missing colours")
create or replace function aistudio._typed_colours(p_item bigint) returns text[] language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $$
  select array_agg(m) from (select distinct on (lower(btrim(m))) btrim(m) m from aistudio.auto_items i,
      jsonb_array_elements_text(case when jsonb_typeof(i.details->'missing') = 'array' then i.details->'missing' else '[]'::jsonb end) m where i.id = p_item and btrim(m) <> '') q
$$;

create or replace function aistudio._system_colours(p_item bigint) returns text language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $$
  select case when cardinality(s) > 0 then E'\nTHE STORE''S OWN COLOUR LIST FOR THIS CODE: ' || array_to_string(s, ', ') || '.' else '' end ||
      case when cardinality(t) > 0 then E'\nCOLOURS THE STORE WROTE ON THE FORM: ' || array_to_string(t, ', ') || '.' else '' end ||
      case when cardinality(s) + cardinality(t) > 0 then
      E'\nCompare every photo with these names, shade by shade. Two photos with clearly different shades are two colours, also when one is only a close-up.' ||
      ' Each colour that a photo shows gets its own image. In every entry of "images" with slot main or colour add "system_colour": the exact name from the list' ||
      ' that fits the photo best (each name once; leave it out when none fits). Put every name that no photo shows in facts.missing, spelled exactly as given:' ||
      ' the studio makes those colours by itself, right after yours. Write no image for them and ask no question about them.' ||
      ' Every colour is made ONCE: when a written colour is the same colour as a photo or as another name of the list (navy and dark blue, grey and gray),' ||
      ' put it in facts.duplicates as {"written": "...", "same_as": "..."} and not in facts.missing.' else '' end
    from (select coalesce(aistudio._system_colour_names(p_item), '{}') s, coalesce(aistudio._typed_colours(p_item), '{}') t) q
$$;

-- wholesale stores get their own product's list as well
do $fix$
declare d text := pg_get_functiondef('aistudio._t_plan_style()'::regprocedure); a text := $a$                   else '' end;
      if t <> '' then$a$;
begin
  if position('-- 180' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception '_t_plan_style changed: add the colour list by hand'; end if;
  execute replace(d, a, $b$                   else '' end || aistudio._system_colours((new.plan_meta->>'auto_item')::bigint);      -- 180
      if t <> '' then$b$);
end $fix$;

create or replace function aistudio._t_form_colours() returns trigger language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
declare d jsonb; names jsonb; b bigint; sys text[]; f jsonb;
begin
  if new.auto_item is null or new.redo_of_file is not null then return null; end if;
  if not ((new.job_file_id is not null and old.job_file_id is null) or (new.status = 'failed' and old.status is distinct from 'failed')) then return null; end if;
  select details into d from aistudio.auto_items where id = new.auto_item for update;
  if d ? 'missing_done' or coalesce(d->>'kind', '') = 'colours' then return null; end if;
  if exists (select 1 from aistudio.runs r where r.auto_item = new.auto_item and r.id <> new.id and r.slot in ('main', 'colour') and r.status in ('queued', 'running')) then return null; end if;
  select r.id into b from aistudio.runs r where r.auto_item = new.auto_item and r.job_file_id is not null and r.out_path is not null and r.slot in ('main', 'colour', 'hero', 'worn')
   order by array_position(array['main', 'colour', 'hero', 'worn'], r.slot), r.id limit 1;
  if b is null then return null; end if;
  sys := coalesce(aistudio._system_colour_names(new.auto_item), '{}');
  select coalesce(p.plan->'facts', '{}'::jsonb) into f from aistudio.auto_items i join aistudio.plans p on p.id = i.plan_id where i.id = new.auto_item;
  -- written on the form (unless it is one we have already) + listed by the system and seen in no photo
  select coalesce(jsonb_agg(jsonb_build_object('name', x) order by k, x), '[]'::jsonb) into names from (
    select distinct on (lower(x)) x, k from (
      select coalesce((select s from unnest(sys) s where lower(s) = lower(m) limit 1), m) x, 1 k from unnest(coalesce(aistudio._typed_colours(new.auto_item), '{}')) m
       where not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(f->'duplicates') = 'array' then f->'duplicates' else '[]'::jsonb end) u where lower(btrim(u->>'written')) = lower(m))
      union all
      select s, 2 from unnest(sys) s where exists (select 1 from jsonb_array_elements_text(case when jsonb_typeof(f->'missing') = 'array' then f->'missing' else '[]'::jsonb end) m where lower(btrim(m)) = lower(s))) u
     where not exists (select 1 from aistudio.runs r where r.auto_item = new.auto_item and lower(r.colour) = lower(x))
     order by lower(x), k limit 12) q;
  if jsonb_array_length(names) = 0 then return null; end if;
  update aistudio.auto_items set details = details || jsonb_build_object('missing_done', true, 'added_colours', (select jsonb_agg(nw.v->>'name') from jsonb_array_elements(names) nw(v))) where id = new.auto_item;
  perform aistudio._queue_colours(new.auto_item, b, new.test, names);
  return null;
exception when others then return null;      -- an extra colour is never a reason to lose the product
end $$;
