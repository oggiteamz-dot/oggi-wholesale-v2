-- 159 — Estalon: draw over the image when asking for a change (Desk #844 follow-up, Dec 14 2026)
--
-- The store draws over the exact area to fix. The app sends the made image with the red marks drawn on it (JPEG, long side
-- up to 1280 px) — the same kind of drawing the Desk's own review screen makes. It goes through desk._file_act (p_draw), which
-- keeps it in desk.media (kind 'markup') and on desk.file_notes.drawing. aistudio-lab ?hook=auto_redo then adds that marked
-- image as the LAST reference image for Gemini, with the line "the marks show where the change goes; the marks never appear in
-- the new photograph" (aistudio-lab index.ts, autoRedo + loadInput -> inline_data).
--
--   v2_estalon_ask_change(run, text, voice, mime, draw)   new: note and/or voice note and/or drawing (any one is enough)
--   v2_estalon_change(run, text, voice, mime)             kept for app copies still open on phones: calls the new one without a drawing
--   v2_estalon_batches                                   + per image 'drawn' (the open change has a drawing)
--
-- A drawing with no words gets the instruction "Fix the area marked in red on the image." so Gemini always has a sentence to act on.

create or replace function wholesale_v2.v2_estalon_ask_change(p_run bigint, p_text text default '', p_voice text default null,
                                                             p_mime text default null, p_draw text default null)
returns jsonb language plpgsql security definer
set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); x record; lk wholesale_v2.v2_desk_links; u desk.users; used int; res jsonb; st text;
  txt text := left(btrim(coalesce(p_text, '')), 2000);
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if txt = '' and coalesce(p_voice, '') = '' and coalesce(p_draw, '') = '' then raise exception 'empty'; end if;
  if p_voice is not null and length(p_voice) > 6000000 then raise exception 'voice_too_long'; end if;
  if p_draw is not null and length(p_draw) > 4000000 then raise exception 'drawing_too_big'; end if;
  if txt = '' and coalesce(p_voice, '') = '' then txt := 'Fix the area marked in red on the image.'; end if;
  select ru.id as run_id, f.id as file_id, f.status as fstatus, f.first_id, a.desk_job, coalesce(a.channel, 'store') as channel
    into x
    from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
    join desk.job_files f on f.id = ru.job_file_id
   where ru.id = p_run and a.wid = w and a.source = 'wholesale';
  if x.run_id is null then raise exception 'not_found'; end if;
  perform 1 from desk.job_files where id = x.file_id for update;
  if x.fstatus in ('replaced', 'removed') then raise exception 'old_version'; end if;
  if x.fstatus = 'changes' then raise exception 'change_already_asked'; end if;
  st := wholesale_v2._est_state(x.file_id, x.channel);
  if st in ('delivered', 'sending') then raise exception 'already_delivered'; end if;
  select count(*) into used from desk.file_notes n join desk.job_files f on f.id = n.file_id
   where coalesce(f.first_id, f.id) = coalesce(x.first_id, x.file_id) and n.kind = 'changes' and n.status <> 'cancelled';
  if used >= 5 then raise exception 'too_many_changes'; end if;

  lk := wholesale_v2._ensure_desk_link(w);
  select * into u from desk.users where id = lk.desk_user;
  if u.id is null or u.disabled_at is not null then raise exception 'no_desk_user'; end if;
  -- older Estalon tasks were made without a company / requester: give them the store's, so the store's Desk user may act on them
  update desk.jobs set company = coalesce(company, lk.company), requested_by = coalesce(requested_by, lk.desk_user) where id = x.desk_job
     and (company is null or requested_by is null);
  -- the redo is Estalon's (automatic): keep the task off the Desk worker queue (no 'queued' -> no dispatcher)
  update desk.jobs set status = 'in_progress', worked_by = 'Estalon auto', worked_chat = 'aistudio-lab', worked_at = now(),
    waiting_for = 'Estalon (automatic): redoing the image the store asked to change', updated_at = now() where id = x.desk_job;
  res := desk._file_act(u, 'client', x.file_id, 'changes', txt, nullif(p_voice, ''), coalesce(nullif(p_mime, ''), 'audio/mp4'), null, nullif(p_draw, ''));
  -- desk._files_rollup wrote "Desk worker: redo N files": this redo is Estalon's, not a Desk worker's
  update desk.jobs set worked_by = 'Estalon auto', worked_at = now(),
    waiting_for = 'Estalon (automatic): redoing the image the store asked to change' where id = x.desk_job;
  return jsonb_build_object('ok', true, 'file', x.file_id, 'drawing', res->'drawing', 'changes_left', 4 - used);
end $$;
revoke all on function wholesale_v2.v2_estalon_ask_change(bigint, text, text, text, text) from public, anon;
grant execute on function wholesale_v2.v2_estalon_ask_change(bigint, text, text, text, text) to authenticated;

create or replace function wholesale_v2.v2_estalon_change(p_run bigint, p_text text default '', p_voice text default null, p_mime text default null)
returns jsonb language sql security definer
set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
  select wholesale_v2.v2_estalon_ask_change(p_run, p_text, p_voice, p_mime, null);
$$;

create or replace function wholesale_v2.v2_estalon_batches(p_limit integer default 40)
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
        'desk_job', a.desk_job, 'channel', coalesce(a.channel, 'store'), 'wa', a.dest->>'wa',
        'items', (select coalesce(jsonb_agg(jsonb_build_object(
            'id', i.id, 'n', i.n, 'code', i.code, 'status', i.status, 'error', i.error, 'key', i.details->>'key', 'folder', i.drive_folder,
            'styles', coalesce(i.task, '[]'::jsonb), 'details', i.details,
            'photo', (select 'https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/v2-product-img/' || substr(x, 5)
                        from jsonb_array_elements_text(i.photo_paths) x where x like 'pub:%' limit 1),
            'photos', (select coalesce(jsonb_agg('https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/v2-product-img/' || substr(x, 5)), '[]'::jsonb)
                        from jsonb_array_elements_text(i.photo_paths) x where x like 'pub:%'),
            'planned', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.redo_of_file is null),
            'making', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.redo_of_file is null and r.status in ('queued', 'running')),
            'redoing', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.redo_of_file is not null and r.status in ('queued', 'running')),
            'images', (select coalesce(jsonb_agg(m order by (m->>'pos')::int, (m->>'run')::bigint), '[]'::jsonb) from (
                 select jsonb_build_object('run', r.id, 'slot', r.slot, 'url', r.pub_path, 'status', f.status, 'file', f.id, 'v', f.version,
                          'pos', coalesce(f.first_id, f.id),
                          'state', wholesale_v2._est_state(f.id, coalesce(a.channel, 'store')),
                          'note', (select n.text from desk.file_notes n where n.file_id = f.id and n.kind = 'changes' and n.status = 'open' order by n.id desc limit 1),
                          'voice', (select n.voice is not null from desk.file_notes n where n.file_id = f.id and n.kind = 'changes' and n.status = 'open' order by n.id desc limit 1),
                          'drawn', (select n.drawing is not null from desk.file_notes n where n.file_id = f.id and n.kind = 'changes' and n.status = 'open' order by n.id desc limit 1),
                          'changes_left', greatest(0, 5 - (select count(*) from desk.file_notes n join desk.job_files ff on ff.id = n.file_id
                                    where coalesce(ff.first_id, ff.id) = coalesce(f.first_id, f.id) and n.kind = 'changes' and n.status <> 'cancelled')),
                          'drive', case when coalesce(a.channel, 'store') in ('drive', 'social')
                                          and exists (select 1 from wholesale_v2.v2_estalon_deliveries d where d.file_id = f.id) then f.drive_id end,
                          'store', (select p.status from aistudio.auto_publish p where p.run_id = r.id order by p.id desc limit 1),
                          'sent', (select s.status from desk.wa_sends s where s.file_key = r.job_file_id::text order by s.id desc limit 1)) as m
                   from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
                  where r.auto_item = i.id and r.pub_path is not null and f.status not in ('replaced', 'removed')) imgs))
            order by i.n), '[]'::jsonb) from aistudio.auto_items i where i.auto_job = a.id)) as b
        from aistudio.auto_jobs a
       where a.wid = w and a.source = 'wholesale' and a.created_at > now() - interval '120 days'
       order by a.id desc limit greatest(least(coalesce(p_limit, 40), 100), 1)) t), '[]'::jsonb));
end $$;
