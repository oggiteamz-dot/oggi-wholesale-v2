-- 220 (Dec 31 2026): three asks of Hadi's for Estalon / Orca.
-- A. Items without a colour/size matrix in Orca's system may go live (the rule itself is in orca-shop; _plain_code_why says when not).
-- B. Edit an item's code, category and note after it was sent. A code Orca's system doesn't know stops BEFORE any image is made, and starts by itself once it is right.
-- C. Hero images: the studio draws a place and a time of day per item (hero_scenes, hero_times), so a page of products no longer looks like one shoot in one street.

-- ---------------------------------------------------------------- A
create or replace function aistudio._plain_code_why(p_shop text, p_code text) returns text
 language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $function$
  with it as (select i.id from auto_items i join auto_jobs a on a.id = i.auto_job join auto_settings s on s.client = a.client
               where i.code = p_code and s.shopify_shop = p_shop and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store' and not wholesale_v2._off_archived(i.id)
                 and exists (select 1 from runs r join desk.job_files f on f.id = r.job_file_id where r.auto_item = i.id and f.status not in ('replaced', 'removed'))),
  c as (select count(*) n from runs r join desk.job_files f on f.id = r.job_file_id where r.auto_item in (select id from it) and r.slot in ('main', 'colour') and f.status not in ('replaced', 'removed'))
  select case when (select count(*) from it) > 1 then 'the same code is on ' || (select count(*) from it) || ' items here, and Orca''s system has no colours to tell them apart'
              when (select n from c) > 1 then 'the images show ' || (select n from c) || ' colours, Orca''s system has none for this code' end $function$;

-- ---------------------------------------------------------------- B: the code is checked before images are made
create or replace function aistudio._code_checked(p_job bigint) returns boolean
 language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $function$
  select exists (select 1 from auto_jobs a join auto_settings s on s.client = a.client where a.id = p_job and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store' and s.auto_live) $function$;

create or replace function aistudio._code_look(p_code text) returns void
 language plpgsql security definer set search_path to 'aistudio', 'public', 'pg_temp' as $function$
begin
  perform net.http_get(url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/orca-shop?hook=item&code=' || p_code || '&s=' ||
    (select decrypted_secret from vault.decrypted_secrets where name = 'studio_hook_secret'), timeout_milliseconds := 20000);
end $function$;

create or replace function aistudio._code_fail(p_code text, p_item bigint default null) returns integer
 language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $function$
declare x record; n int := 0;
begin
  for x in update auto_items i set status = 'failed', error = 'code_not_found' where i.code = p_code and i.status = 'queued' and (p_item is null or i.id = p_item) and _code_checked(i.auto_job)
           returning i.id, i.code, (select desk_job from auto_jobs a where a.id = i.auto_job) dj loop
    n := n + 1;
    insert into desk.history (job_id, by_name, kind, note) values (x.dj, 'Estalon', 'update', x.code || ' is not in the store''s system, so no images were made. It starts by itself once the code is corrected in the Estalon app, or once the store adds it to its system.');
  end loop;
  return n;
end $function$;

-- queued: ask the store's system about the code (again)
create or replace function aistudio._t_code_gate() returns trigger
 language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $function$
begin
  if not _code_checked(new.auto_job) then return null; end if;
  if new.code ~ '^[0-9]{5,12}$' then perform _code_look(new.code); else perform _code_fail(new.code, new.id); end if;
  return null;
exception when others then return null;
end $function$;
create trigger code_gate after update of status on aistudio.auto_items for each row when (new.status = 'queued' and old.status is distinct from 'queued') execute function aistudio._t_code_gate();

-- it only starts when the answer is not "unknown code"; no answer after 3 minutes = it starts anyway
create or replace function aistudio._t_wait_for_code() returns trigger
 language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $function$
declare o record;
begin
  if not _code_checked(new.auto_job) then return new; end if;
  select ok, http_status into o from orcashop.items where code = new.code;
  if not found then
    if greatest(new.created_at, coalesce((new.details->>'code_at')::timestamptz, new.created_at)) > now() - interval '3 minutes' then return null; end if;
  elsif o.ok is false and o.http_status = 404 then return null; end if;
  return new;
exception when others then return new;
end $function$;
create trigger wait_for_code before update of status on aistudio.auto_items for each row when (new.status = 'photos' and old.status = 'queued') execute function aistudio._t_wait_for_code();

-- the answer came
create or replace function aistudio._t_code_answer() returns trigger
 language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $function$
declare x record;
begin
  if new.ok is false and new.http_status = 404 then perform _code_fail(new.code);
  elsif new.ok then
    for x in update auto_items i set status = 'queued', error = null where i.code = new.code and i.status = 'failed' and i.error = 'code_not_found' and not wholesale_v2._off_archived(i.id) returning i.auto_job loop
      update auto_jobs set status = 'generating', updated_at = now() where id = x.auto_job; end loop;
    for x in select i.id from auto_items i where i.code = new.code and i.status = 'queued' and _code_checked(i.auto_job) loop perform _kick('hook=auto_item&item=' || x.id); end loop;
  end if;
  return null;
exception when others then return null;
end $function$;
create trigger code_answer after insert or update on orcashop.items for each row execute function aistudio._t_code_answer();
create index if not exists auto_items_code on aistudio.auto_items (code);

create or replace function aistudio.code_sweep() returns integer
 language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $function$
declare x record; n int := 0;
begin
  for x in select i.code from auto_items i left join orcashop.items o on o.code = i.code where i.status = 'failed' and i.error = 'code_not_found' and i.code ~ '^[0-9]{5,12}$'
             and i.created_at > now() - interval '14 days' and not wholesale_v2._off_archived(i.id) and coalesce(o.fetched_at, '2000-01-01') < now() - interval '30 minutes'
           group by i.code, o.fetched_at order by o.fetched_at nulls first limit 3 loop perform _code_look(x.code); n := n + 1; end loop;
  for x in select distinct a.desk_job from auto_items i join auto_jobs a on a.id = i.auto_job where i.details ? 'recode' and (i.details->'recode'->>'at')::timestamptz between now() - interval '1 day' and now() - interval '4 minutes' loop
    perform _kick('hook=code_job&job=' || x.desk_job); n := n + 1; end loop;
  return n;
end $function$;
select cron.schedule('estalon-code-sweep', '*/10 * * * *', 'select aistudio.code_sweep()');

-- an image with the new code printed on it keeps the approval it had
create or replace function aistudio._t_recode_keep() returns trigger
 language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $function$
declare d jsonb; l jsonb;
begin
  select details->'recode' into d from auto_items where id = new.auto_item for update;
  if d is null then return null; end if;
  l := coalesce((select jsonb_agg(v) from jsonb_array_elements(d->'left') v where v <> to_jsonb(new.id)), '[]'::jsonb);
  update auto_items set details = case when jsonb_array_length(l) = 0 then details - 'recode' else jsonb_set(details, '{recode,left}', l) end where id = new.auto_item;
  if d->'ok' @> to_jsonb(new.id) then
    update desk.job_files set status = 'approved', decided_by = d->>'by', decided_side = 'client', decided_at = now() where id = new.job_file_id and status = 'review';
  end if;
  return null;
end $function$;
create trigger recode_keep after update of job_file_id on aistudio.runs for each row when (new.job_file_id is distinct from old.job_file_id and old.job_file_id is not null and new.auto_item is not null) execute function aistudio._t_recode_keep();

create or replace function wholesale_v2.v2_estalon_item_edit(p_item bigint, p jsonb) returns jsonb
 language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $function$
declare w text := _est_wid(); it aistudio.auto_items; aj aistudio.auto_jobs; st aistudio.auto_settings; who text; c text; dg text; old text; moved boolean; made boolean; ctg jsonb; gen text; info text; d jsonb; ws jsonb;
  mine bigint[]; ok_ jsonb; left_ jsonb; others bigint[]; stamp boolean; live_ boolean; n int;
begin
  if w is null or coalesce(v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  select i.* into it from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where i.id = p_item and a.wid = w and a.source = 'wholesale' for update of i;
  if it.id is null or _off_archived(it.id) then raise exception 'no_item'; end if;
  select * into aj from aistudio.auto_jobs where id = it.auto_job;
  select * into st from aistudio.auto_settings where client = aj.client;
  live_ := aistudio._code_checked(aj.id); old := it.code;
  who := coalesce((select nullif(btrim(x.actor_label), '') from v2_user_profiles x where x.id = auth.uid()), 'Estalon app');
  if it.details ? 'recode' or it.status in ('queued', 'photos', 'planning') or exists (select 1 from aistudio.runs r where r.auto_item = it.id and r.status in ('queued', 'running'))
     or exists (select 1 from aistudio.runs r join desk.job_files f on f.id = r.job_file_id where r.auto_item = it.id and f.status = 'changes') then raise exception 'still_making'; end if;

  c := left(btrim(coalesce(p->>'code', old)), 40);
  if c = '' then raise exception 'no_code'; end if;
  if live_ then dg := regexp_replace(c, '[^0-9]', '', 'g'); c := case length(dg) when 12 then right(dg, 7) when 7 then dg else c end; end if;
  moved := _off_key(c) <> _off_key(old);
  if moved then
    perform pg_advisory_xact_lock(hashtext('estalon-off:' || w), hashtext(k)) from (select unnest(array[_off_key(old), _off_key(c)]) k order by 1) q;
    if _off_hidden(w, old) or _off_hidden(w, c) then raise exception 'is_hidden'; end if;
    if not coalesce((p->>'sure')::boolean, false) then
      select count(*) into n from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where a.wid = w and a.source = 'wholesale' and i.id <> it.id and _off_key(i.code) = _off_key(c) and not _off_archived(i.id);
      if n > 0 then raise exception 'code_used'; end if;
    end if;
  end if;

  d := coalesce(it.details, '{}'::jsonb); gen := d->>'gender'; info := coalesce(d->>'note', '');
  if coalesce(p->>'cat', '') ~ '^[0-9a-f-]{36}$' then
    ctg := _cat_info(w, (p->>'cat')::uuid);
    if ctg is null then raise exception 'bad_cat'; end if;
    gen := ctg->>'gender';
    d := d || jsonb_build_object('gender', gen, 'dept', ctg->>'dept', 'cat', ctg->'id', 'cat_path', ctg->'path', 'cat_tags', ctg->'tags', 'category', ctg->>'label');
  end if;
  if p ? 'note' then info := left(btrim(coalesce(p->>'note', '')), 2000); d := d || jsonb_build_object('note', info); end if;
  ws := jsonb_build_array('Item code: ' || c) || case when gen is not null then jsonb_build_array('Made for: ' || gen) else '[]'::jsonb end
     || case when jsonb_array_length(coalesce(nullif(d->'cat_path', 'null'::jsonb), '[]'::jsonb)) > 1 then jsonb_build_array('Category: ' || (d->>'category')) else '[]'::jsonb end
     || case when info <> '' then jsonb_build_array('Additional info (what it is made of etc.): ' || info) else '[]'::jsonb end
     || coalesce((select jsonb_agg(x order by o) from jsonb_array_elements_text(coalesce(it.words, '[]'::jsonb)) with ordinality t(x, o) where x !~ '^(Item code|Made for|Category|Additional info[^:]*): '), '[]'::jsonb);

  select array_agg(r.id), coalesce(jsonb_agg(r.id), '[]'), coalesce(jsonb_agg(r.id) filter (where f.status = 'approved'), '[]') into mine, left_, ok_
    from aistudio.runs r join desk.job_files f on f.id = r.job_file_id where r.auto_item = it.id and r.status = 'done' and f.status not in ('replaced', 'removed');
  made := mine is not null;

  if moved and made then
    if exists (select 1 from aistudio.runs r where r.auto_item = it.id and r.job_file_id is not null and _est_on_its_way(r.job_file_id)) then raise exception 'sending_now'; end if;
    if 'store' = any (_est_places(aj.id)) then
      if not live_ then raise exception 'change_in_store'; end if;
      if exists (select 1 from aistudio.auto_publish q where q.run_id in (select r.id from aistudio.runs r where r.auto_item = it.id)) then
        -- the page under the old code is taken down. Items that really have that code are sent again by the 5-minute sweep, on a page of their own
        select array_agg(i.id) into others from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
         where a.wid = w and a.source = 'wholesale' and _off_key(i.code) = _off_key(old) and i.id <> it.id and not _off_archived(i.id);
        if exists (select 1 from aistudio.runs r where r.auto_item = any (others) and r.job_file_id is not null and _est_on_its_way(r.job_file_id)) then raise exception 'sending_now'; end if;
        perform aistudio._code_off(w, old, who, true);
        delete from aistudio.auto_publish q using aistudio.runs r where r.id = q.run_id and (r.auto_item = it.id or r.auto_item = any (others));
      end if;
    end if;
    stamp := coalesce(st.code_on_image, true) and c ~ '[A-Za-z0-9]';
    if stamp then
      d := d || jsonb_build_object('recode', jsonb_build_object('ok', ok_, 'left', left_, 'by', who, 'at', now()));
      update desk.job_files f set status = case when f.status = 'approved' then 'review' else f.status end, item = replace(f.item, old, c), name = replace(f.name, old, c)
        from aistudio.runs r where r.id = any (mine) and f.id = r.job_file_id;
      update aistudio.runs set coded_path = null where id = any (mine);
    end if;
  end if;
  if moved then d := d || jsonb_build_object('code_at', now(), 'code_was', old); end if;

  update aistudio.auto_items set code = c, words = ws, details = d where id = it.id;
  if moved then
    update v2_generation_charges set code = c where auto_job = aj.id and item_n = it.n;
    perform _off_note(aj.desk_job, who, 'Item ' || it.n || ': the code was changed from ' || old || ' to ' || c || ' in the Estalon app.', w, c, 'item_edited');
  else perform _off_note(aj.desk_job, who, c || ': its details were changed in the Estalon app.', w, c, 'item_edited'); end if;

  if it.status = 'failed' and not made then      -- back in the queue
    update aistudio.auto_jobs set status = 'generating', updated_at = now() where id = aj.id;
    update desk.jobs set status = 'in_progress', waiting_for = 'Estalon (automatic): making the images', worked_by = 'Estalon auto', updated_at = now() where id = aj.desk_job;
    update aistudio.auto_items set status = 'queued', error = null, plan_id = null where id = it.id;
    if not live_ then perform aistudio._kick('hook=auto_item&item=' || it.id); end if;
    return jsonb_build_object('ok', true, 'code', c, 'did', 'queued');
  end if;
  if moved and made and stamp then
    perform aistudio._kick('hook=code_job&job=' || aj.desk_job);
    if live_ and c ~ '^[0-9]{5,12}$' then perform aistudio._code_look(c); end if;
    return jsonb_build_object('ok', true, 'code', c, 'did', 'reprint');
  end if;
  if live_ and made then      -- the same code: look at it again now, and put it in its category
    update aistudio.shopify_products set retry_at = case when live then retry_at else now() end, media_due_at = now(), media_tries = 0 where shop = st.shopify_shop and code = c and product_id like 'gid:%';
  end if;
  return jsonb_build_object('ok', true, 'code', c, 'did', 'saved');
end $function$;

-- the app's own words about a code: no matrix is no longer a problem, and has no stock number
do $m$ declare f text; a text; begin
  f := pg_get_functiondef('wholesale_v2.v2_estalon_shop()'::regprocedure); a := f;
  f := replace(f, $q$when o.ok and jsonb_array_length(coalesce(o.data->'data'->'variants', '[]'::jsonb)) = 0 then$q$, $q$when o.ok and jsonb_array_length(coalesce(o.data->'data'->'variants', '[]'::jsonb)) = 0 and coalesce(o.data->'data'->>'matrix', '') <> 'false' then$q$);
  if f = a then raise exception '220: v2_estalon_shop looks different'; end if;
  execute f;
end $m$;

-- ---------------------------------------------------------------- C: places and times of day for the hero
create table aistudio.hero_scenes (id int generated always as identity primary key, place text not null, inside boolean not null default false, kids boolean not null default true, active boolean not null default true);
create table aistudio.hero_times (id int generated always as identity primary key, words text not null, inside boolean not null default false, active boolean not null default true);
create table aistudio.hero_used (id bigint generated always as identity primary key, client text not null, auto_item bigint, scene int not null, time_id int not null, at timestamptz not null default now());
create index hero_used_client on aistudio.hero_used (client, scene, at desc);
alter table aistudio.hero_scenes enable row level security; alter table aistudio.hero_times enable row level security; alter table aistudio.hero_used enable row level security;
insert into aistudio.hero_scenes (place, inside, kids) values
('a quiet old-town street of pale limestone houses with weathered wooden shutters', false, true),
('a wide city pavement along a row of cream stucco townhouses with black iron railings', false, true),
('a colonnade of tall sandstone arches, the columns receding in soft focus', false, true),
('a pine forest path with a soft floor of needles and tall straight trunks behind', false, true),
('a cypress-lined gravel driveway leading to a country house', false, true),
('terraced vineyard rows in the hills, low stone walls between them', false, true),
('a high mountain meadow of dry golden grass with hazy ridges far behind', false, true),
('a wooden lakeside jetty, still water and low hills behind', false, true),
('a wide empty sandy beach with dune grass, the sea far out of focus', false, true),
('smooth sun-bleached coastal rocks with the pale sea behind', false, true),
('the wooden deck of a classic sailing boat moored in a marina', false, false),
('a village square with a worn stone fountain and a big plane tree', false, true),
('an open-air market street with canvas awnings and crates of citrus, blurred behind', false, true),
('the doorway of an old bakery with a painted wood front', false, true),
('a cobbled back lane with a parked vintage cream car', false, false),
('a tree-lined city boulevard with fallen leaves on the pavement', false, true),
('a park avenue with old benches and tall bare trees', false, true),
('a stone bridge over a narrow river, old houses behind', false, true),
('the wide steps of a neoclassical museum', false, true),
('a modern concrete and glass house with a still reflecting pool', false, false),
('a minimalist courtyard with a single olive tree against a clay-plaster wall', false, true),
('a rammed-earth wall and tall ornamental grasses', false, true),
('a flat city rooftop with planters and the hazy skyline low behind', false, true),
('an old railway platform with an iron canopy', false, true),
('a gravel yard beside a rustic timber barn', false, true),
('a horse paddock with a weathered wooden fence and soft fields behind', false, true),
('a walled kitchen garden with brick paths and espaliered fruit trees', false, true),
('a covered arcade of a small seaside hotel with cane chairs', false, true),
('a cedar-shaded terrace high above a green valley', false, true),
('a wheat-coloured hillside road with a dry stone wall', false, true),
('a school-quiet street corner with a corner bookshop window', false, true),
('a tennis club terrace, clay court and striped awning in the background', false, true),
('a sunlit home library with floor-to-ceiling oak shelves', true, true),
('a loft living room with a linen sofa, a big steel-framed window and a plaster wall', true, true),
('a hotel lobby with travertine floors, low bouclé armchairs and tall plants', true, true),
('a small café interior with dark wood tables and a marble counter', true, true),
('an art gallery with pale walls, one large abstract canvas in earthy tones and an oak floor', true, true),
('a curved plaster staircase in a quiet villa', true, true),
('a ceramics studio with wooden shelves of unglazed clay pots', true, true),
('a glasshouse full of palms and terracotta pots', true, true),
('a country-house hallway with a stone floor, an oak bench and coats hung behind', true, true),
('a mountain chalet room with a stone fireplace and wool throws', true, true),
('a vaulted stone wine cellar turned into a dining room', true, false),
('a tailor''s atelier with a long cutting table and rolls of cloth', true, false);
insert into aistudio.hero_times (words, inside) values
('early morning, low clean sun and long soft shadows, a little haze in the distance', false),
('mid-morning, clear fresh light with crisp gentle shadows', false),
('bright midday in open shade, soft even light bouncing off pale walls', false),
('a softly overcast day, pearly light with almost no shadows', false),
('late afternoon, warm side light with a gentle rim on the shoulders', false),
('golden hour, low warm sun behind the person and glowing edges', false),
('dappled light falling through leaves, bright patches on the ground', false),
('just after rain, clean cool air, damp ground with faint reflections and soft bright sky', false),
('early dusk, the sky still bright, first warm lamps glowing far behind, the person clearly lit', false),
('morning light through tall windows, soft and bright from one side', true),
('bright diffused daylight filling the whole room', true),
('late-afternoon sun falling in warm stripes across the wall and floor', true),
('a cool grey day outside, warm lamps on inside, the item clearly and evenly lit', true);

create or replace function aistudio._hero_scene(p_item bigint) returns text
 language plpgsql volatile security definer set search_path to 'aistudio', 'pg_temp' as $function$
declare cl text; kid boolean; a hero_scenes; b hero_scenes; t hero_times;
begin
  select j.client, coalesce(lower(i.details->>'gender'), '') = 'kids' into cl, kid from auto_items i join auto_jobs j on j.id = i.auto_job where i.id = p_item;
  if cl is null then return ''; end if;
  perform pg_advisory_xact_lock(hashtext('hero-scene:' || cl));      -- items of one batch are planned at the same moment
  select s.* into a from hero_scenes s where s.active and (s.kids or not kid) order by (select max(u.at) from hero_used u where u.client = cl and u.scene = s.id) nulls first, random() limit 1;
  select s.* into b from hero_scenes s where s.active and (s.kids or not kid) and s.id <> a.id and s.inside = a.inside order by (select max(u.at) from hero_used u where u.client = cl and u.scene = s.id) nulls first, random() limit 1;
  select h.* into t from hero_times h where h.active and h.inside = a.inside order by (select max(u.at) from hero_used u where u.client = cl and u.time_id = h.id) nulls first, random() limit 1;
  if a.id is null or t.id is null then return ''; end if;
  insert into hero_used (client, auto_item, scene, time_id, at) values (cl, p_item, a.id, t.id, clock_timestamp());
  return E'\nSCENE FOR THE HERO (slot `worn`), drawn by the studio so that no two items look like the same photo shoot. It wins over any list of places in the style guide:' ||
    E'\n- PLACE: ' || a.place || '.' || E'\n- TIME AND LIGHT: ' || t.words || '.' ||
    case when b.id is not null then E'\n- Only when that place truly cannot fit this item, use this one, with the same light: ' || b.place || '.' else '' end ||
    E'\nWrite this place, and this light, into the hero prompt with one or two concrete details of its own, and into plan.setting. The mood, the earthy neutral colours, the person, the pose rules, the crop and' ||
    ' the size of the item stay exactly as the style guide says, and the item keeps its true colour in this light. Every other image is written as if this scene did not exist.';
exception when others then return '';
end $function$;

do $m$ declare f text; a text; s text; m1 int; m2 int; begin
  f := pg_get_functiondef('aistudio._t_plan_style()'::regprocedure); a := f;
  f := replace(f, $q$aistudio._system_colours((new.plan_meta->>'auto_item')::bigint) || aistudio._set_words((new.plan_meta->>'auto_item')::bigint));
      return new;$q$, $q$aistudio._system_colours((new.plan_meta->>'auto_item')::bigint) || aistudio._set_words((new.plan_meta->>'auto_item')::bigint) ||
        case when aistudio._board_text(bd) = '' and new.plan_meta->>'style' = 'STYLE_ORCA_v5_web' then aistudio._hero_scene((new.plan_meta->>'auto_item')::bigint) else '' end);      -- 220: a mood board decides the place itself
      return new;$q$);
  if f = a then raise exception '220: _t_plan_style looks different'; end if;
  execute f;
  select body into s from aistudio.docs where name = 'STYLE_ORCA_v4_web';
  m1 := position('- A real, lived-in location that fits the item' in s); m2 := position('- MOOD: elevated casual' in s);
  if m1 = 0 or m2 < m1 then raise exception '220: STYLE_ORCA_v4_web looks different'; end if;
  s := left(s, m1 - 1) || $q$- A real, lived-in place, different for every item. The ITEM block names the place and the time of day for this item (SCENE FOR THE HERO): use
  them. Without one, choose a place yourself that is unlike everything in the `avoid` list: town or country, coast, hills or forest, garden or
  architecture, or a beautiful interior. Winter items (coats, puffers, heavy knits, lined boots) get a crisp cool-season version of the place and
  winter layers.
- Shot like a lookbook: 85mm feel, natural light, the item bright and clear in it and filling the frame. The time of day and the weather change from
  item to item; the calm, warm, lived-in feeling stays the same. Frame 4:5.
$q$ || substr(s, m2);
  s := replace(s, '(STYLE_ORCA_v4_web) — Dec 16 2026', '(STYLE_ORCA_v5_web) — Dec 31 2026');
  insert into aistudio.docs (name, body) values ('STYLE_ORCA_v5_web', s);
  update aistudio.auto_settings set style_doc = 'STYLE_ORCA_v5_web', updated_at = now() where client in ('wh:orca', 'Orca') and style_doc = 'STYLE_ORCA_v4_web';
end $m$;

revoke all on function aistudio._plain_code_why(text, text), aistudio._code_checked(bigint), aistudio._code_look(text), aistudio._code_fail(text, bigint), aistudio._t_code_gate(), aistudio._t_wait_for_code(), aistudio._t_code_answer(),
  aistudio.code_sweep(), aistudio._t_recode_keep(), aistudio._hero_scene(bigint) from public, anon, authenticated;
revoke all on function wholesale_v2.v2_estalon_item_edit(bigint, jsonb) from public, anon;
grant execute on function wholesale_v2.v2_estalon_item_edit(bigint, jsonb) to authenticated;
