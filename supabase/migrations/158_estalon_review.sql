-- 158 — Estalon: per-image review, "Ask for a change", and delivery of approved images only (Desk #844, Dec 14 2026)
--
-- Before: one button per batch / per product approved AND delivered every image at once (v2_estalon_approve).
-- Now:
--   v2_estalon_review(runs[])                  approve images (only ones waiting for review). Store batches: an approved image goes
--                                              into the store by itself (existing trigger aistudio._t_file). Other places: only marked.
--   v2_estalon_change(run, text, voice, mime)  "Ask for a change" on one image. Writes a desk.file_notes row (kind changes, status open,
--                                              side client, as the store's Desk user) through the Desk's own desk._file_act, so the
--                                              existing trigger aistudio._t_note -> aistudio-lab ?hook=auto_redo makes a new version
--                                              (desk.file_new_version), which replaces the image in the app.
--   v2_estalon_deliver(batch, runs[] = null)   WhatsApp / Drive / Social batches: deliver approved images that were never delivered.
--                                              Never twice: ledger v2_estalon_deliveries (one row per file) + checks of desk.send_requests
--                                              (any request that already holds the file and did not fail) and desk.wa_sends (sent).
--   v2_estalon_approve(runs[])                 kept for app copies still open on phones = review + deliver those runs (no resend).
--   v2_estalon_batches(limit)                  + per image: file, v (version), state, note, changes_left, drive; per item: photos (all originals).
--
-- Image states: review | approved (not delivered yet) | sending | delivered | changes (change asked) | redoing
--
-- Decisions (Desk #844):
--   * an image with an open change request can't be approved until its new version arrives;
--   * a delivered image can't be changed; on store batches "approved" already means "going into the store", so no change after approval;
--   * at most 5 change requests per image (its whole version chain) — caps redo spend (~$0.06 each);
--   * Drive / Social: delivery is per image (each approved image's own Drive link, already shared by link when it was made); the product
--     folder is no longer opened to anyone with the link, because it also holds unapproved and old versions;
--   * before a change is saved the Desk task is put in_progress as "Estalon auto", so desk._files_rollup never sets it to 'queued'
--     and the Desk dispatcher never starts a paid Claude worker for an automatic redo;
--   * an Estalon Desk task with no company / requested_by (older batches) gets them from the store's Desk link, so the store's Desk user
--     passes desk._client_can_see.

-- ---------------------------------------------------------------- the deliveries ledger
create table if not exists wholesale_v2.v2_estalon_deliveries (
  file_id      bigint primary key references desk.job_files(id) on delete cascade,
  run_id       bigint,
  auto_job     bigint not null,
  wid          text not null,
  channel      text not null check (channel in ('whatsapp', 'drive', 'social')),
  request_id   bigint,                  -- desk.send_requests row (WhatsApp)
  by_name      text,
  delivered_at timestamptz not null default now()
);
create index if not exists v2_estalon_deliveries_job on wholesale_v2.v2_estalon_deliveries (auto_job);
alter table wholesale_v2.v2_estalon_deliveries enable row level security;   -- no policies: only the functions below touch it
revoke all on wholesale_v2.v2_estalon_deliveries from anon, authenticated;

-- images delivered before this migration: WhatsApp ones that were sent, Drive / Social ones that were approved
insert into wholesale_v2.v2_estalon_deliveries (file_id, run_id, auto_job, wid, channel, by_name, delivered_at)
select f.id, r.id, a.id, a.wid, a.channel, 'before #844', coalesce(f.decided_at, now())
  from aistudio.runs r join aistudio.auto_items i on i.id = r.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
  join desk.job_files f on f.id = r.job_file_id
 where a.source = 'wholesale' and a.channel in ('whatsapp', 'drive', 'social') and f.status = 'approved'
   and (a.channel <> 'whatsapp' or exists (select 1 from desk.wa_sends s where s.file_key = f.id::text and s.status = 'sent'))
on conflict (file_id) do nothing;

-- ---------------------------------------------------------------- helpers
-- has this file already gone out (or is it on its way) through any route?
create or replace function wholesale_v2._est_delivered(p_file bigint)
returns boolean language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select exists (select 1 from wholesale_v2.v2_estalon_deliveries d where d.file_id = p_file)
      or exists (select 1 from desk.wa_sends s where s.file_key = p_file::text and s.status in ('sent', 'sending'))
      or exists (select 1 from desk.send_requests q where q.status <> 'failed'
                  and q.files @> jsonb_build_array(jsonb_build_object('file_id', p_file)));
$$;
revoke all on function wholesale_v2._est_delivered(bigint) from public, anon, authenticated;

-- one image's state, as the app shows it
create or replace function wholesale_v2._est_state(p_file bigint, p_channel text)
returns text language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare f desk.job_files; pub text;
begin
  select * into f from desk.job_files where id = p_file;
  if f.id is null then return 'review'; end if;
  if f.status = 'approved' then
    if coalesce(p_channel, 'store') = 'store' then
      select p.status into pub from aistudio.auto_publish p where p.job_file_id = f.id order by p.id desc limit 1;
      return case when pub = 'done' then 'delivered' else 'sending' end;
    elsif p_channel = 'whatsapp' then
      if exists (select 1 from desk.wa_sends s where s.file_key = f.id::text and s.status = 'sent') then return 'delivered'; end if;
      return case when wholesale_v2._est_delivered(f.id) then 'sending' else 'approved' end;
    else
      return case when exists (select 1 from wholesale_v2.v2_estalon_deliveries d where d.file_id = f.id) then 'delivered' else 'approved' end;
    end if;
  end if;
  if f.status = 'changes' then
    if exists (select 1 from aistudio.runs r where r.redo_of_file = f.id and r.status in ('queued', 'running'))
       or exists (select 1 from desk.file_notes n where n.file_id = f.id and n.kind = 'changes' and n.status = 'open'
                    and n.created_at > now() - interval '5 minutes'
                    and not exists (select 1 from aistudio.runs r where r.redo_note_id = n.id and r.status = 'failed'))
    then return 'redoing'; end if;
    return 'changes';
  end if;
  return 'review';
end $$;
revoke all on function wholesale_v2._est_state(bigint, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- review: approve images
create or replace function wholesale_v2.v2_estalon_review(p_runs bigint[])
returns jsonb language plpgsql security definer
set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); r record; who text; n int := 0; skipped int := 0; jobs bigint[] := '{}'; j bigint;
  aj aistudio.auto_jobs; cnt int; ok_ids bigint[] := '{}'; open_n int; appr_n int; ch text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if coalesce(array_length(p_runs, 1), 0) > 500 then raise exception 'too_many'; end if;
  who := coalesce((select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w), w) || ' (Estalon app)';
  for r in select ru.id as run_id, f.id as file_id, f.status as fstatus, a.desk_job
             from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
             join desk.job_files f on f.id = ru.job_file_id
            where ru.id = any(coalesce(p_runs, '{}')) and a.wid = w and a.source = 'wholesale'
            order by ru.id for update of f loop
    if r.fstatus <> 'review' then skipped := skipped + 1; continue; end if;    -- approved already, change asked, or an old version
    update desk.job_files set status = 'approved', decided_by = who, decided_side = 'client', decided_at = now() where id = r.file_id;
    n := n + 1; ok_ids := ok_ids || r.run_id;
    if not (r.desk_job = any(jobs)) then jobs := jobs || r.desk_job; end if;
  end loop;

  foreach j in array jobs loop
    select * into aj from aistudio.auto_jobs where desk_job = j;
    ch := coalesce(aj.channel, 'store');
    select count(*) into cnt from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item
      join desk.job_files f on f.id = ru.job_file_id where i.auto_job = aj.id and ru.id = any(ok_ids);
    insert into desk.history (job_id, by_name, kind, note) values (j, who, 'update',
      'Approved ' || cnt || ' image' || case when cnt = 1 then '' else 's' end || ' in the Estalon app' ||
      case ch when 'store' then ' — they go into the store by themselves.' else ' — waiting for the store to send them.' end);
    select count(*) filter (where status in ('review', 'changes')), count(*) filter (where status = 'approved')
      into open_n, appr_n from desk.job_files where job_id = j and status not in ('replaced', 'removed');
    if open_n = 0 then
      if ch = 'store' then
        update desk.jobs set status = 'done', waiting_for = '', summary = 'The store approved every image in the Estalon app; they were sent into its wholesale store.',
          summary_at = now(), updated_at = now() where id = j and status <> 'done';
      else
        update desk.jobs set status = 'approved', waiting_for = 'Store: tap "' || case ch when 'whatsapp' then 'Send to WhatsApp' else 'Save to Drive' end || '" in the Estalon app',
          updated_at = now() where id = j and status not in ('done', 'approved');
      end if;
    else
      update desk.jobs set updated_at = now() where id = j;
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'approved', n, 'skipped', skipped, 'runs', to_jsonb(ok_ids));
end $$;
revoke all on function wholesale_v2.v2_estalon_review(bigint[]) from public, anon;
grant execute on function wholesale_v2.v2_estalon_review(bigint[]) to authenticated;

-- ---------------------------------------------------------------- "Ask for a change" on one image
create or replace function wholesale_v2.v2_estalon_change(p_run bigint, p_text text default '', p_voice text default null, p_mime text default null)
returns jsonb language plpgsql security definer
set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); x record; lk wholesale_v2.v2_desk_links; u desk.users; used int; res jsonb; st text;
  txt text := left(btrim(coalesce(p_text, '')), 2000);
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if txt = '' and coalesce(p_voice, '') = '' then raise exception 'empty'; end if;
  if p_voice is not null and length(p_voice) > 6000000 then raise exception 'voice_too_long'; end if;
  select ru.id as run_id, ru.status as rstatus, f.id as file_id, f.status as fstatus, f.first_id, a.id as aj_id, a.desk_job, coalesce(a.channel, 'store') as channel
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
  res := desk._file_act(u, 'client', x.file_id, 'changes', txt, nullif(p_voice, ''), coalesce(nullif(p_mime, ''), 'audio/mp4'), null, null);
  -- desk._files_rollup wrote "Desk worker: redo N files": this redo is Estalon's, not a Desk worker's
  update desk.jobs set worked_by = 'Estalon auto', worked_at = now(),
    waiting_for = 'Estalon (automatic): redoing the image the store asked to change' where id = x.desk_job;
  return jsonb_build_object('ok', true, 'file', x.file_id, 'changes_left', 4 - used);
end $$;
revoke all on function wholesale_v2.v2_estalon_change(bigint, text, text, text) from public, anon;
grant execute on function wholesale_v2.v2_estalon_change(bigint, text, text, text) to authenticated;

-- ---------------------------------------------------------------- deliver approved images (WhatsApp / Drive / Social)
create or replace function wholesale_v2.v2_estalon_deliver(p_batch bigint, p_runs bigint[] default null)
returns jsonb language plpgsql security definer
set search_path to 'wholesale_v2', 'public', 'extensions', 'pg_temp' as $$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); aj aistudio.auto_jobs; store text; who text; files jsonb; lst jsonb; n int; t desk.send_targets; tgt jsonb;
  phone text; req bigint; sent_to text; open_n int;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  select * into aj from aistudio.auto_jobs where id = p_batch and wid = w and source = 'wholesale';
  if aj.id is null then raise exception 'not_found'; end if;
  if coalesce(aj.channel, 'store') = 'store' then
    return jsonb_build_object('ok', true, 'delivered', 0, 'note', 'store batches go into the store when approved');
  end if;
  perform pg_advisory_xact_lock(hashtext('estalon-deliver:' || aj.id));     -- two taps at once never send twice
  store := coalesce((select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w), w);
  who := store || ' (Estalon app)';

  -- the approved images of this batch that never went out (no temp table: one list, built once)
  select coalesce(jsonb_agg(jsonb_build_object('file_id', f.id, 'run_id', ru.id, 'drive_id', f.drive_id, 'kind', 'image', 'name', f.name, 'item', f.item)
                            order by f.id), '[]'::jsonb)
    into lst
    from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join desk.job_files f on f.id = ru.job_file_id
   where i.auto_job = aj.id and f.status = 'approved' and coalesce(f.drive_id, '') <> ''
     and (p_runs is null or ru.id = any(p_runs))
     and not wholesale_v2._est_delivered(f.id)
     and not exists (select 1 from desk.file_notes nn where nn.file_id = f.id and nn.kind = 'changes' and nn.status = 'open');
  n := jsonb_array_length(lst);
  if n = 0 then return jsonb_build_object('ok', true, 'delivered', 0); end if;

  if aj.channel = 'whatsapp' then
    t := desk._send_target(aj.desk_job);
    phone := coalesce(aj.dest->>'wa', regexp_replace(coalesce((select contact_phone from v2_wholesalers where wid = w), ''), '[^0-9]', '', 'g'));
    if t.id is not null then tgt := to_jsonb(t);
    elsif length(coalesce(phone, '')) >= 10 then
      tgt := jsonb_build_object('company', coalesce((select company from desk.jobs where id = aj.desk_job), (wholesale_v2._ensure_desk_link(w)).company),
                                'label', store || ' WhatsApp (' || phone || ')',
                                'chats', jsonb_build_array(jsonb_build_object('name', store, 'phone', phone)), 'as_zip', false);
    else raise exception 'no_whatsapp_number'; end if;
    select jsonb_agg(x - 'run_id') into files from jsonb_array_elements(lst) x;
    insert into desk.send_requests (job_id, asked_by, files, target) values (aj.desk_job, who, files, tgt) returning id into req;
    update desk.wa_settings set companies = array_append(companies, tgt->>'company'), updated_at = now()
     where id = 1 and not ((tgt->>'company') = any(companies));
    sent_to := tgt->>'label';
    insert into wholesale_v2.v2_estalon_deliveries (file_id, run_id, auto_job, wid, channel, request_id, by_name)
    select (x->>'file_id')::bigint, (x->>'run_id')::bigint, aj.id, w, 'whatsapp', req, who from jsonb_array_elements(lst) x on conflict (file_id) do nothing;
    begin perform desk.wa_tick(); exception when others then null; end;
    insert into desk.history (job_id, by_name, kind, note) values (aj.desk_job, who, 'update',
      'Sent ' || n || ' approved image' || case when n = 1 then '' else 's' end || ' from the Estalon app to WhatsApp: ' || coalesce(sent_to, '?') || '.');
  else
    -- Drive / Social: every image file was shared by link when it was made; delivering = released to the store, one by one
    insert into wholesale_v2.v2_estalon_deliveries (file_id, run_id, auto_job, wid, channel, by_name)
    select (x->>'file_id')::bigint, (x->>'run_id')::bigint, aj.id, w, aj.channel, who from jsonb_array_elements(lst) x on conflict (file_id) do nothing;
    sent_to := 'Google Drive';
    insert into desk.history (job_id, by_name, kind, note) values (aj.desk_job, who, 'update',
      'Saved ' || n || ' approved image' || case when n = 1 then '' else 's' end || ' to Google Drive from the Estalon app' ||
      case when aj.channel = 'social' then ' (social media)' else '' end || '.');
  end if;

  -- nothing left to review or deliver: the task is done
  select count(*) into open_n from desk.job_files f where f.job_id = aj.desk_job and f.status not in ('replaced', 'removed')
     and (f.status in ('review', 'changes') or (f.status = 'approved' and not wholesale_v2._est_delivered(f.id)));
  if open_n = 0 then
    update desk.jobs set status = 'done', waiting_for = '',
      summary = 'The store approved and delivered every image in the Estalon app (' ||
        case aj.channel when 'whatsapp' then 'sent on WhatsApp' when 'social' then 'saved to Google Drive for social media' else 'saved to Google Drive' end || ').',
      summary_at = now(), updated_at = now() where id = aj.desk_job and status <> 'done';
  else
    update desk.jobs set updated_at = now() where id = aj.desk_job;
  end if;
  return jsonb_build_object('ok', true, 'delivered', n, 'sent_to', sent_to, 'request', req);
end $$;
revoke all on function wholesale_v2.v2_estalon_deliver(bigint, bigint[]) from public, anon;
grant execute on function wholesale_v2.v2_estalon_deliver(bigint, bigint[]) to authenticated;

-- ---------------------------------------------------------------- the old one-button approve (app copies still open) = review + deliver
create or replace function wholesale_v2.v2_estalon_approve(p_runs bigint[])
returns jsonb language plpgsql security definer
set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
declare w text := wholesale_v2.v2_my_wid(); rv jsonb; b bigint; dv jsonb; sent_to text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  rv := wholesale_v2.v2_estalon_review(p_runs);
  for b in select distinct i.auto_job from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item
            join aistudio.auto_jobs a on a.id = i.auto_job
           where ru.id = any(coalesce(p_runs, '{}')) and a.wid = w and coalesce(a.channel, 'store') <> 'store' loop
    dv := wholesale_v2.v2_estalon_deliver(b, p_runs);
    sent_to := coalesce(dv->>'sent_to', sent_to);
  end loop;
  return jsonb_build_object('ok', true, 'approved', (rv->>'approved')::int, 'sent_to', sent_to);
end $$;

-- ---------------------------------------------------------------- the batch list, with each image's review state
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
