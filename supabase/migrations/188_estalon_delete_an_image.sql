-- 188 — Estalon: delete an image for good (Desk #965, Dec 18 2026)
-- An extra or bad image can be deleted in the review screen instead of approved or changed. It becomes 'removed' on the Desk (a state every
-- screen, the store and WhatsApp / Drive already leave out), so it never reaches the website. Nothing is erased: it waits in the batch's
-- "Deleted images", where it can be put back.
--   v2_estalon_delete(p_runs)    not for an image that is already delivered / on its way, or that is being redone right now
--   v2_estalon_restore(p_runs)   back to "To review"
-- A store that approves first (Orca): when the deleted image was the last one waiting, the approved rest of that product goes live.

create or replace function wholesale_v2.v2_estalon_delete(p_runs bigint[])
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); r record; who text; j bigint; x bigint; ch text; names text;
  ok_ids bigint[] := '{}'; files bigint[] := '{}'; jobs bigint[] := '{}'; items bigint[] := '{}'; busy int := 0; late int := 0; live int := 0;
  open_n int; appr_n int; left_n int; making int; n int;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if coalesce(array_length(p_runs, 1), 0) > 500 then raise exception 'too_many'; end if;
  who := coalesce((select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w), w) || ' (Estalon app)';
  for r in select ru.id as run_id, f.id as file_id, f.status as fstatus, a.desk_job, i.id as item_id, coalesce(a.channel, 'store') as channel
             from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
             join desk.job_files f on f.id = ru.job_file_id
            where ru.id = any(coalesce(p_runs, '{}')) and a.wid = w and a.source = 'wholesale'
            order by ru.id for update of f loop
    if r.fstatus not in ('review', 'changes', 'approved') then continue; end if;                       -- gone already, or an older version
    if r.fstatus = 'changes' and wholesale_v2._est_state(r.file_id, r.channel) = 'redoing' then busy := busy + 1; continue; end if;
    if r.fstatus = 'approved' then
      perform pg_advisory_xact_lock(hashtext('estalon-approve-first'), r.item_id::int);                -- not while the product is being handed over
      if wholesale_v2._est_delivered(r.file_id) or exists (select 1 from aistudio.auto_publish q where q.job_file_id = r.file_id) then
        late := late + 1; continue;
      end if;
    end if;
    update desk.job_files set status = 'removed', decided_by = who, decided_side = 'client', decided_at = now() where id = r.file_id;
    update desk.file_notes set status = 'cancelled' where file_id = r.file_id and kind = 'changes' and status = 'open';
    ok_ids := ok_ids || r.run_id; files := files || r.file_id;
    if not (r.desk_job = any(jobs)) then jobs := jobs || r.desk_job; end if;
    if r.channel = 'store' and not (r.item_id = any(items)) then items := items || r.item_id; end if;
  end loop;

  foreach x in array items loop live := live + aistudio._publish_when_approved(x); end loop;            -- does nothing unless the store approves first

  foreach j in array jobs loop
    select coalesce(a.channel, 'store') into ch from aistudio.auto_jobs a where a.desk_job = j limit 1;
    select count(*), left(string_agg(coalesce(nullif(btrim(f.item), ''), f.name), ', ' order by f.id), 300) into n, names
      from desk.job_files f where f.job_id = j and f.id = any(files);
    insert into desk.history (job_id, by_name, kind, note) values (j, who, 'update',
      'Deleted ' || n || ' image' || case when n = 1 then '' else 's' end || ' in the Estalon app (' || names || '). Never sent anywhere; can be put back from the batch.');
    select count(*) filter (where f.status in ('review', 'changes')), count(*) filter (where f.status = 'approved'),
           count(*) filter (where f.status = 'approved' and ch <> 'store' and not wholesale_v2._est_delivered(f.id))
      into open_n, appr_n, left_n from desk.job_files f where f.job_id = j and f.status not in ('replaced', 'removed');
    select count(*) into making from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
     where a.desk_job = j and (i.status in ('held', 'queued', 'photos', 'planning')
        or exists (select 1 from aistudio.runs ru where ru.auto_item = i.id and ru.status in ('queued', 'running')));
    if open_n > 0 or making > 0 then
      update desk.jobs set updated_at = now() where id = j;
    elsif left_n > 0 then
      update desk.jobs set status = 'approved', waiting_for = 'Store: tap "' || case ch when 'whatsapp' then 'Send to WhatsApp' else 'Save to Drive' end || '" in the Estalon app',
        updated_at = now() where id = j and status not in ('done', 'approved');
    else
      update desk.jobs set status = 'done', waiting_for = '', summary_at = now(), updated_at = now(),
        summary = case when appr_n = 0 then 'The store deleted every image of this batch in the Estalon app. Nothing was sent.'
                       else 'The store reviewed every image in the Estalon app: the approved ones were sent, the deleted ones never go out.' end
       where id = j and status <> 'done';
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'deleted', coalesce(array_length(ok_ids, 1), 0), 'runs', to_jsonb(ok_ids), 'redoing', busy, 'delivered', late, 'going_live', live);
end $$;

create or replace function wholesale_v2.v2_estalon_restore(p_runs bigint[])
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
#variable_conflict use_variable
declare w text := wholesale_v2.v2_my_wid(); r record; who text; n int := 0; jobs bigint[] := '{}'; j bigint;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if coalesce(array_length(p_runs, 1), 0) > 500 then raise exception 'too_many'; end if;
  who := coalesce((select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w), w) || ' (Estalon app)';
  for r in select f.id as file_id, a.desk_job
             from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
             join desk.job_files f on f.id = ru.job_file_id
            where ru.id = any(coalesce(p_runs, '{}')) and a.wid = w and a.source = 'wholesale' and f.status = 'removed' and f.decided_by like '% (Estalon app)'
            order by ru.id for update of f loop
    update desk.job_files set status = 'review', decided_by = null, decided_side = null, decided_at = null where id = r.file_id;
    n := n + 1;
    if not (r.desk_job = any(jobs)) then jobs := jobs || r.desk_job; end if;
  end loop;
  foreach j in array jobs loop
    insert into desk.history (job_id, by_name, kind, note) values (j, who, 'update', 'Put deleted images back to review in the Estalon app.');
    update desk.jobs set status = case when status in ('done', 'approved') then 'awaiting_review' else status end,
      waiting_for = case when status in ('done', 'approved') then 'Team: approve each image (or ask for a change)' else waiting_for end, updated_at = now() where id = j;
  end loop;
  return jsonb_build_object('ok', true, 'restored', n);
end $$;

revoke all on function wholesale_v2.v2_estalon_delete(bigint[]) from public, anon;
revoke all on function wholesale_v2.v2_estalon_restore(bigint[]) from public, anon;
grant execute on function wholesale_v2.v2_estalon_delete(bigint[]) to authenticated;
grant execute on function wholesale_v2.v2_estalon_restore(bigint[]) to authenticated;

-- v2_estalon_batches also returns each product's deleted images. Patched in place, so nothing another change added to it gets lost.
do $patch$
declare d text := pg_get_functiondef('wholesale_v2.v2_estalon_batches(integer)'::regprocedure);
  mark text := $m$'making', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.redo_of_file is null and r.status in ('queued', 'running')),$m$;
begin
  if position('''deleted'', (' in d) > 0 then return; end if;
  if position(mark in d) = 0 then raise exception 'v2_estalon_batches changed: patch by hand'; end if;
  execute replace(d, mark, $a$'deleted', (select coalesce(jsonb_agg(jsonb_build_object('run', r.id, 'slot', r.slot, 'url', r.pub_path) order by f.decided_at desc, r.id), '[]'::jsonb)
                          from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
                         where r.auto_item = i.id and r.pub_path is not null and f.status = 'removed' and f.decided_by like '% (Estalon app)'),
            $a$ || mark);
end $patch$;
