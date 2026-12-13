-- 155 — Estalon app (Desk #832, 14 Dec 2026)
-- A minimal wholesaler app at /estalon/. A batch = one Desk task; every product goes into the automatic
-- Gemini -> Nano Banana 3 pipeline (aistudio-lab) the moment the wholesaler taps "+". Applied live as
-- migration "estalon_app_per_product" (+ two in-place fixes: max(x.n) alias, and 'wid' in v2_estalon_batches).
-- The functions below are copied from the live database.

alter table aistudio.auto_jobs add column if not exists app_key text;
alter table aistudio.auto_jobs add column if not exists closed_at timestamptz;
create unique index if not exists auto_jobs_app_key_uq on aistudio.auto_jobs (wid, app_key) where app_key is not null;

-- Rulebook for app batches: the v3 rulebook plus two image types the app offers (creative, each colour).
insert into aistudio.docs (name, body)
select 'RULEBOOK_v3_nb3_app', body || E'\n\n## 9. Extra image types (Estalon app, Dec 2026)\n' ||
E'Use these only when the task asks for them.\n\n' ||
E'- `creative` — ONE editorial / spectacle photograph built on a bold idea from the style guide''s creative section (an unexpected real location, a striking composition, dramatic but true light). The garment is still the hero, fully readable and exactly as in the references; nothing about its colour, print or cut changes. refs: up to 4, like `hero`.\n' ||
E'- `colour` — EACH COLOUR ON ITS OWN. When the task contains `colour`, make one `colour` image for EVERY entry in `colourways`, in that order (the task lists `colour` once; the plan holds as many `colour` images as there are colourways). Each `colour` image: one model wearing the garment in that one colour, mostly a mid shot on the item (a full-body frame only when the item is a full set or the shape needs it). All `colour` images of one item share the same setting and light so they read as a set; the pose changes in each. refs: the photos that show THAT colour (up to 4) plus the clearest photo of the shape. The colour must match its photos exactly. If the item has only one colourway, make one `colour` image anyway (a second on-model angle).\n' ||
E'- Every image type keeps the business rules: the model never looks at the camera (looks off into the distance), and a top is never tucked into trousers or shorts.\n'
from aistudio.docs where name = 'RULEBOOK_v3_nb3'
on conflict (name) do update set body = excluded.body, updated_at = now();

-- Square's store uses Square's own style guide. wid stays NULL on purpose: aistudio._company_of() finds the
-- company through the row whose wid = 'sq' (Square Wholesale), so the monthly cap is unchanged.
insert into aistudio.auto_settings (client, enabled, enabled_at, prompter, image_model, fallback_model, size, task, rulebook, style_doc,
  profile_client, budget_client, publish_to, wid, note, aspect, shopify_live)
select 'wh:sq', true, now(), prompter, image_model, fallback_model, size, task, 'RULEBOOK_v3_nb3_app', style_doc, profile_client, budget_client,
  publish_to, null, 'Estalon app + wholesale app photo requests from the SQUARE store (wid sq). Mirrors Square Wholesale, with the app rulebook. Desk #832.', aspect, false
from aistudio.auto_settings where client = 'Square Wholesale'
on conflict (client) do nothing;

-- every other wholesaler: house style + the app rulebook (made on its first batch)
create or replace function aistudio._ensure_wh_settings(p_wid text)
returns void language sql security definer set search_path to 'aistudio', 'pg_temp' as $$
  insert into aistudio.auto_settings (client, enabled, enabled_at, prompter, image_model, fallback_model, size, task, rulebook, style_doc,
    profile_client, budget_client, publish_to, wid, note, aspect, shopify_live)
  values ('wh:' || p_wid, true, now(), 'gemini-3.1-pro-preview', 'gemini-nano-banana-3', 'gemini-nano-banana-2.1', '2K',
    '["hero","closeup","colours"]'::jsonb, 'RULEBOOK_v3_nb3_app', 'STYLE_WHOLESALE_HOUSE_v1', null, 'wh:' || p_wid, 'storefront', null,
    'Made by the Estalon app on this store''s first batch (Desk #832). wid NULL on purpose (see _company_of).', '3:4', false)
  on conflict (client) do nothing;
$$;

create or replace function wholesale_v2.v2_estalon_add_item(p_batch_key text, p_item jsonb, p_note text default '')
returns jsonb language plpgsql security definer
set search_path to 'wholesale_v2', 'public', 'extensions', 'pg_temp' as $$
declare w text := wholesale_v2.v2_my_wid(); wh record; aj aistudio.auto_jobs; jid bigint; lk wholesale_v2.v2_desk_links; who text; lbl text;
  n int; paths jsonb := '[]'::jsonb; p text; words jsonb; task jsonb; styles jsonb; colours jsonb; sizes jsonb; imgs int; plan jsonb;
  code text; gender text; info text; key text; existing aistudio.auto_items; dy text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if not wholesale_v2.v2_has_module(w, 'desk') then raise exception 'plan_no_desk'; end if;
  if coalesce(p_batch_key, '') !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'bad_batch'; end if;
  key := coalesce(nullif(btrim(p_item->>'key'), ''), gen_random_uuid()::text);
  code := left(btrim(coalesce(p_item->>'code', '')), 40);
  if code = '' then raise exception 'no_code'; end if;
  select wid, coalesce(nullif(brand, ''), name) as brand into wh from v2_wholesalers where wid = w;
  perform aistudio._ensure_wh_settings(w);

  -- the batch: one Desk task, made with the first product
  perform pg_advisory_xact_lock(hashtext('estalon-batch:' || w || ':' || p_batch_key));
  select * into aj from aistudio.auto_jobs where wid = w and app_key = p_batch_key;
  if aj.id is null then
    if (select count(*) from aistudio.auto_jobs where wid = w and source = 'wholesale' and created_at > now() - interval '1 day') >= 40 then
      raise exception 'too_many_requests_today';
    end if;
    lk := wholesale_v2._desk_link(w);
    who := coalesce((select name from desk.users where id = lk.desk_user), wh.brand || ' (Estalon app)');
    lbl := coalesce((select name from desk.brands where id = lk.brand), (select name from desk.companies where id = lk.company), 'Wholesale apps');
    dy := to_char(now() at time zone 'Asia/Beirut', 'FMDD Mon, HH24:MI');
    insert into desk.jobs (title, owner_label, type, status, request_text, summary, summary_at, waiting_for, where_text, worked_by, worked_chat,
                           worked_since, worked_at, company, brand, requested_by)
    values ('Estalon batch · ' || wh.brand || ' · ' || dy, lbl, 'upload', 'in_progress', left(coalesce(p_note, ''), 4000),
            wh.brand || ' is adding products in the Estalon app. Each product starts the moment it is added; Estalon makes the images automatically.',
            now(), 'Estalon (automatic): making the images', 'Estalon app › ' || wh.brand, 'Estalon auto', 'aistudio-lab', now(), now(),
            lk.company, lk.brand, lk.desk_user)
    returning id into jid;
    insert into desk.history (job_id, by_name, kind, status, note) values (jid, who, 'created', 'in_progress', 'Started a batch in the Estalon app.');
    insert into aistudio.auto_jobs (desk_job, client, source, wid, status, app_key)
    values (jid, 'wh:' || w, 'wholesale', w, 'open', p_batch_key) returning * into aj;
  end if;

  -- the same product sent twice (a retry after a dropped connection) is never made twice
  select * into existing from aistudio.auto_items where auto_job = aj.id and details->>'key' = key;
  if existing.id is not null then
    return jsonb_build_object('ok', true, 'again', true, 'batch', aj.id, 'desk_job', aj.desk_job, 'n', existing.n, 'status', existing.status);
  end if;

  for p in select * from jsonb_array_elements_text(coalesce(p_item->'photos', '[]'::jsonb)) loop
    if p not like w || '/_requests/%' or p like '%..%' then raise exception 'bad_photo_path'; end if;
    paths := paths || to_jsonb('pub:' || p);
  end loop;
  if jsonb_array_length(paths) = 0 then raise exception 'no_photos'; end if;
  if jsonb_array_length(paths) > 14 then raise exception 'too_many_photos'; end if;

  colours := coalesce((select jsonb_agg(btrim(x)) from jsonb_array_elements_text(coalesce(p_item->'colours', '[]'::jsonb)) x where btrim(x) <> ''), '[]'::jsonb);
  sizes   := coalesce((select jsonb_agg(btrim(x)) from jsonb_array_elements_text(coalesce(p_item->'sizes', '[]'::jsonb)) x where btrim(x) <> ''), '[]'::jsonb);
  gender  := case lower(coalesce(p_item->>'gender', '')) when 'men' then 'Men' when 'women' then 'Women' when 'kids' then 'Kids' else null end;
  info    := left(btrim(coalesce(p_item->>'note', '')), 2000);
  styles  := coalesce((select jsonb_agg(x order by array_position(array['hero','colours','closeup','creative','colour'], x))
               from (select distinct x from jsonb_array_elements_text(coalesce(p_item->'styles', '[]'::jsonb)) x
                     where x in ('hero','colours','closeup','creative','colour')) s), '["hero","closeup","colours"]'::jsonb);
  task := styles;
  imgs := (select count(*) from jsonb_array_elements_text(styles) x where x <> 'colour')::int
          + case when styles ? 'colour' then greatest(jsonb_array_length(colours), 1) else 0 end;

  words := jsonb_build_array('Item code: ' || code)
    || case when gender is not null then jsonb_build_array('Made for: ' || gender) else '[]'::jsonb end
    || case when jsonb_array_length(colours) > 0 then jsonb_build_array('Colours: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(colours) x)) else '[]'::jsonb end
    || case when jsonb_array_length(sizes) > 0 then jsonb_build_array('Sizes: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(sizes) x)) else '[]'::jsonb end
    || case when info <> '' then jsonb_build_array('Additional info (what it is made of etc.): ' || info) else '[]'::jsonb end
    || jsonb_build_array('Images asked for: ' || (select string_agg(case x when 'hero' then 'Hero (full body or mid shot)' when 'colours' then 'Multicolour (all colours in one image)'
          when 'closeup' then 'Close-ups' when 'creative' then 'Creative' when 'colour' then 'Each colour on its own (one image per colour)' end, ', ')
          from jsonb_array_elements_text(styles) x))
    || case when coalesce(p_note, '') <> '' then jsonb_build_array('Batch note: ' || p_note) else '[]'::jsonb end;

  n := coalesce((select max(x.n) from aistudio.auto_items x where x.auto_job = aj.id), 0) + 1;
  insert into aistudio.auto_items (auto_job, n, code, words, task, photo_paths, details, status)
  values (aj.id, n, code, words, task, paths,
          jsonb_build_object('key', key, 'name', p_item->>'name', 'colours', colours, 'sizes', sizes, 'gender', gender, 'note', info,
                             'styles', styles, 'app', 'estalon'), 'held');
  perform wholesale_v2._record_generation_quote(w, aj.desk_job, aj.id, n, code, imgs);

  -- a batch that was already waiting for review goes back to work
  update desk.jobs set status = 'in_progress', waiting_for = 'Estalon (automatic): making the images', worked_by = 'Estalon auto', updated_at = now()
   where id = aj.desk_job and status in ('awaiting_review', 'done', 'approved');
  update desk.jobs set summary = wh.brand || ' added ' || n || ' product' || case when n = 1 then '' else 's' end ||
       ' in the Estalon app. Each one starts the moment it is added; Estalon makes the images automatically.', summary_at = now(), updated_at = now()
   where id = aj.desk_job;
  insert into desk.history (job_id, by_name, kind, note) values (aj.desk_job, 'Estalon app', 'update',
    'Product ' || n || ' added: ' || code || ' (' || jsonb_array_length(paths) || ' photo' || case when jsonb_array_length(paths) = 1 then '' else 's' end ||
    ', ' || imgs || ' image' || case when imgs = 1 then '' else 's' end || ' asked for). Started straight away.');

  plan := aistudio._cap_plan_wholesale(aj.id);
  return jsonb_build_object('ok', true, 'batch', aj.id, 'desk_job', aj.desk_job, 'n', n, 'images', imgs,
    'started', coalesce((plan->>'allowed')::int, 0), 'waiting', coalesce((plan->>'held')::int, 0));
end $$;

create or replace function wholesale_v2.v2_estalon_close(p_batch_key text)
returns jsonb language plpgsql security definer
set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
declare w text := wholesale_v2.v2_my_wid(); aj aistudio.auto_jobs; c int;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  select * into aj from aistudio.auto_jobs where wid = w and app_key = p_batch_key;
  if aj.id is null then return jsonb_build_object('ok', true, 'empty', true); end if;
  if aj.closed_at is null then
    update aistudio.auto_jobs set closed_at = now() where id = aj.id;
    select count(*) into c from aistudio.auto_items where auto_job = aj.id;
    insert into desk.history (job_id, by_name, kind, note) values (aj.desk_job, 'Estalon app', 'update',
      'Finished adding products: ' || c || ' in this batch.');
  end if;
  return jsonb_build_object('ok', true, 'batch', aj.id);
end $$;

-- the app's home: every batch of this store with its products, photos and images
create or replace function wholesale_v2.v2_estalon_batches(p_limit int default 40)
returns jsonb language plpgsql stable security definer
set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
declare w text := wholesale_v2.v2_my_wid(); co text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  co := aistudio._company_of('wh:' || w);
  return jsonb_build_object(
    'wid', w, 'store', (select coalesce(nullif(brand, ''), name) from v2_wholesalers where wid = w),
    'cap', aistudio.cap_status(co),
    'batches', coalesce((
    select jsonb_agg(b order by (b->>'id')::bigint desc) from (
      select jsonb_build_object('id', a.id, 'key', a.app_key, 'created_at', a.created_at, 'closed_at', a.closed_at, 'status', a.status,
        'desk_job', a.desk_job,
        'items', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', i.id, 'n', i.n, 'code', i.code, 'status', i.status, 'error', i.error, 'key', i.details->>'key',
            'styles', coalesce(i.task, '[]'::jsonb), 'details', i.details,
            'photo', (select 'https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/v2-product-img/' || substr(x, 5)
                        from jsonb_array_elements_text(i.photo_paths) x where x like 'pub:%' limit 1),
            'planned', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.redo_of_file is null),
            'making', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.status in ('queued', 'running')),
            'images', (select coalesce(jsonb_agg(jsonb_build_object('run', r.id, 'slot', r.slot, 'url', r.pub_path, 'status', f.status) order by r.id), '[]'::jsonb)
                         from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
                        where r.auto_item = i.id and r.pub_path is not null and f.status not in ('replaced', 'removed')))
            order by i.n), '[]'::jsonb) from aistudio.auto_items i where i.auto_job = a.id)) as b
        from aistudio.auto_jobs a
       where a.wid = w and a.source = 'wholesale' and a.created_at > now() - interval '120 days'
       order by a.id desc limit greatest(least(coalesce(p_limit, 40), 100), 1)) t), '[]'::jsonb));
end $$
;

revoke all on function wholesale_v2.v2_estalon_add_item(text, jsonb, text) from public, anon;
revoke all on function wholesale_v2.v2_estalon_close(text) from public, anon;
revoke all on function wholesale_v2.v2_estalon_batches(int) from public, anon;
grant execute on function wholesale_v2.v2_estalon_add_item(text, jsonb, text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_close(text) to authenticated;
grant execute on function wholesale_v2.v2_estalon_batches(int) to authenticated;
revoke all on function aistudio._ensure_wh_settings(text) from public, anon, authenticated;
