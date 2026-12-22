-- 194 — A STORE CAN HAVE ITS APPROVED PRODUCTS SENT BY THEMSELVES   (Square Wholesale / Khalil, 22 Dec 2026)
-- Hadi: "whenever he approves it, I want it to be sent to Square Produced."
-- v2_desk_links.default_channel  where a new Estalon batch goes unless the person picks something else (null = last place used, as before)
-- v2_desk_links.auto_send        WhatsApp batches: a product goes out by itself once EVERY image of it is approved.
--                                One product = one zip (the target's as_zip), so half a product is never sent.
-- Only 'sq' is switched on here. Every other store keeps the "Send to WhatsApp" button exactly as it was.
-- Undo: select cron.unschedule('estalon-send-finished');
--       update wholesale_v2.v2_desk_links set default_channel = null, auto_send = false where wid = 'sq';
alter table wholesale_v2.v2_desk_links
  add column if not exists default_channel text check (default_channel in ('store', 'social', 'whatsapp', 'drive')),
  add column if not exists auto_send boolean not null default false;

create or replace function wholesale_v2.v2_estalon_dest_info()
returns jsonb language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp'
as $function$
declare w text := wholesale_v2.v2_my_wid(); lk wholesale_v2.v2_desk_links; t desk.send_targets;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  select * into lk from v2_desk_links where wid = w;
  if lk.company is not null then
    select * into t from desk.send_targets x where x.active and x.company = lk.company and (lk.brand is null or x.brand is null or x.brand = lk.brand)
     order by (x.brand is not null) desc, x.id desc limit 1;
  end if;
  return jsonb_build_object('wa', nullif(regexp_replace(coalesce((select contact_phone from v2_wholesalers where wid = w), ''), '[^0-9]', '', 'g'), ''),
    'wa_target', t.label,
    'last', coalesce(lk.default_channel,      -- 194
      (select a.channel from aistudio.auto_jobs a where a.wid = w and a.channel is not null order by a.id desc limit 1)));
end $function$;

create or replace function wholesale_v2._est_send_finished()
returns integer language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp'
as $function$
declare b record; t desk.send_targets; files jsonb; req bigint; n int; total int := 0; open_n int; who text;
begin
  for b in select a.id, a.desk_job, a.wid from aistudio.auto_jobs a join v2_desk_links l on l.wid = a.wid
            where l.auto_send and a.source = 'wholesale' and a.channel = 'whatsapp' and a.created_at > now() - interval '120 days'
              and exists (select 1 from desk.job_files f where f.job_id = a.desk_job and f.status = 'approved' and not _est_delivered(f.id))
            order by a.id loop
    if not pg_try_advisory_xact_lock(hashtext('estalon-deliver:' || b.id)) then continue; end if;   -- the button is sending it right now
    t := desk._send_target(b.desk_job);
    if t.id is null then continue; end if;                                                          -- no chat set: the button still works
    select jsonb_agg(jsonb_build_object('file_id', f.id, 'drive_id', f.drive_id, 'kind', 'image', 'name', f.name, 'item', f.item) order by f.id)
      into files
      from aistudio.runs r join aistudio.auto_items i on i.id = r.auto_item join desk.job_files f on f.id = r.job_file_id
     where i.auto_job = b.id and f.status = 'approved' and coalesce(f.drive_id, '') <> '' and not _est_delivered(f.id)
       and i.status not in ('held', 'queued', 'photos', 'planning')
       and not exists (select 1 from aistudio.runs q where q.auto_item = i.id and q.status in ('queued', 'running'))
       and not exists (select 1 from aistudio.runs q join desk.job_files g on g.id = q.job_file_id
                        where q.auto_item = i.id and (g.status in ('review', 'changes')
                           or (g.status = 'approved' and (coalesce(g.drive_id, '') = '' or g.decided_at > now() - interval '30 seconds'))));
    n := coalesce(jsonb_array_length(files), 0);
    if n = 0 then continue; end if;
    who := coalesce((select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = b.wid), b.wid) || ' (Estalon app)';
    insert into desk.send_requests (job_id, asked_by, files, target) values (b.desk_job, who, files, to_jsonb(t)) returning id into req;
    insert into v2_estalon_deliveries (file_id, run_id, auto_job, wid, channel, request_id, by_name)
    select (x->>'file_id')::bigint, (select max(r.id) from aistudio.runs r where r.job_file_id = (x->>'file_id')::bigint), b.id, b.wid, 'whatsapp', req, who
      from jsonb_array_elements(files) x on conflict (file_id) do nothing;
    insert into desk.history (job_id, by_name, kind, note) values (b.desk_job, 'Estalon app', 'update',
      'Approved, so ' || n || ' image' || case when n = 1 then ' is' else 's are' end || ' going to ' || t.label || ' by itself.');
    select count(*) into open_n from desk.job_files f where f.job_id = b.desk_job and f.status not in ('replaced', 'removed')
       and (f.status in ('review', 'changes') or (f.status = 'approved' and not _est_delivered(f.id)));
    if open_n = 0 and not exists (select 1 from aistudio.auto_items i left join aistudio.runs r on r.auto_item = i.id and r.status in ('queued', 'running')
                                   where i.auto_job = b.id and (r.id is not null or i.status in ('held', 'queued', 'photos', 'planning'))) then
      update desk.jobs set status = 'done', waiting_for = '', summary = 'Every image was approved in the Estalon app and sent to ' || t.label || '.',
        summary_at = now(), updated_at = now() where id = b.desk_job and status <> 'done';
    end if;
    total := total + n;
  end loop;
  return total;
end $function$;
revoke all on function wholesale_v2._est_send_finished() from public, anon, authenticated;

update wholesale_v2.v2_desk_links set default_channel = 'whatsapp', auto_send = true where wid = 'sq';
select cron.schedule('estalon-send-finished', '* * * * *', 'select wholesale_v2._est_send_finished()');
