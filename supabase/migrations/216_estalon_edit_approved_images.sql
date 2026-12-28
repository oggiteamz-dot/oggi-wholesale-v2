-- 216 — Estalon: an approved image can still be edited (Desk #1196, Dec 28 2026)
-- Hadi: "if they approve an image and then realize it was wrong, all they have to do is click a button, edit approved images inside that item,
-- and it would replace the old image live."
--
-- Before: v2_estalon_ask_change refused every image that was delivered or on its way. Now an approved image, delivered or not, can be edited:
--   * the version people have now is written down (v2_estalon_edits) and STAYS where it is, live, until the new one is approved
--   * approved: the new version takes its place. Orca: aistudio-lab dropOldPhotos. DESIC: estalon-shopify sends the approved set. Our own storefront:
--     estalon_swap, now for every store (before only for connected ones; the others got the new photo NEXT to the old one)
--   * a product that is on the website already doesn't wait for its other images: each new version goes live the moment it is approved
--   * v2_estalon_keep_old: the edit came out worse, so the version from before the edit stays
--   * WhatsApp / Drive can't swap a file that was sent: the new version goes out as a new photo
-- Same limit as before: 5 changes per image.

create table if not exists wholesale_v2.v2_estalon_edits (
  id bigint generated always as identity primary key,
  picture bigint not null,                 -- the first version of this image (desk.job_files.first_id, or the file itself)
  file_id bigint not null,                 -- the approved version that was edited
  run_id bigint not null,
  wid text not null,
  live boolean not null,                   -- it was delivered already (store, WhatsApp, Drive)
  by_name text not null default '',
  at timestamptz not null default now()
);
create index if not exists v2_estalon_edits_picture on wholesale_v2.v2_estalon_edits (picture, id desc);
comment on table wholesale_v2.v2_estalon_edits is 'Approved images somebody edited afterwards: which version was approved before the edit (Desk #1196).';
alter table wholesale_v2.v2_estalon_edits enable row level security;
revoke all on wholesale_v2.v2_estalon_edits from public, anon, authenticated;

-- is this version out: in the store, on WhatsApp, in Drive
create or replace function wholesale_v2._est_is_out(p_file bigint)
returns boolean language sql stable security definer set search_path to '' as $$
  select wholesale_v2._est_delivered(p_file)
      or exists (select 1 from aistudio.auto_publish q where q.job_file_id = p_file and q.status = 'done')
      or exists (select 1 from wholesale_v2.v2_estalon_file_places d where d.file_id = p_file)
$$;

-- is it going out at this very moment (a send that hangs longer than 10 minutes doesn't count: then a change must stay possible)
create or replace function wholesale_v2._est_on_its_way(p_file bigint)
returns boolean language sql stable security definer set search_path to '' as $$
  select exists (select 1 from aistudio.auto_publish q where q.job_file_id = p_file and q.status in ('queued', 'running', 'site_queued', 'site_running')
                    and coalesce(q.claimed_at, q.created_at) > now() - interval '10 minutes')
      or exists (select 1 from desk.wa_sends s where s.file_key = p_file::text and s.status = 'sending' and s.claimed_at > now() - interval '10 minutes')
      or exists (select 1 from desk.send_requests r where r.status in ('pending', 'sending') and r.asked_at > now() - interval '10 minutes'
                    and r.files @> jsonb_build_array(jsonb_build_object('file_id', p_file)))
$$;

-- the version from before the edit, while the edit is still open (being made, or waiting for a yes)
create or replace function wholesale_v2._est_old(p_file bigint)
returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object('run', e.run_id, 'url', r.pub_path, 'live', e.live)
    from desk.job_files c
    join wholesale_v2.v2_estalon_edits e on e.picture = coalesce(c.first_id, c.id)
    join desk.job_files o on o.id = e.file_id and o.status in ('replaced', 'changes')
    join aistudio.runs r on r.id = e.run_id
   where c.id = p_file and c.status in ('review', 'changes')
   order by e.id desc limit 1
$$;
revoke all on function wholesale_v2._est_is_out(bigint) from public, anon, authenticated;
revoke all on function wholesale_v2._est_on_its_way(bigint) from public, anon, authenticated;
revoke all on function wholesale_v2._est_old(bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------- asking: approved images too
do $patch$
declare d text := pg_get_functiondef('wholesale_v2.v2_estalon_ask_change(bigint, text, text, text, text)'::regprocedure);
  mark text := $m$  if st in ('delivered', 'sending') then raise exception 'already_delivered'; end if;$m$;
  mark2 text := $m$  update desk.jobs set status = 'in_progress', worked_by = 'Estalon auto', worked_chat = 'aistudio-lab', worked_at = now(),$m$;
begin
  if position('v2_estalon_edits' in d) > 0 then return; end if;
  if position(mark in d) = 0 or position(mark2 in d) = 0 then raise exception 'v2_estalon_ask_change changed: patch by hand'; end if;
  d := replace(d, mark, $a$  if x.fstatus = 'approved' and wholesale_v2._est_on_its_way(x.file_id) then raise exception 'on_its_way'; end if;      -- 216$a$);
  d := replace(d, mark2, $a$  if x.fstatus = 'approved' then      -- 216: the version people have now stays until the new one is approved
    insert into wholesale_v2.v2_estalon_edits (picture, file_id, run_id, wid, live, by_name)
    values (coalesce(x.first_id, x.file_id), x.file_id, x.run_id, w, wholesale_v2._est_is_out(x.file_id), u.name);
  end if;
$a$ || mark2);
  execute d;
end $patch$;

-- ---------------------------------------------------------------- "Keep the old one"
create or replace function wholesale_v2.v2_estalon_keep_old(p_run bigint)
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
#variable_conflict use_variable
declare w text := wholesale_v2._est_wid(); x record; e wholesale_v2.v2_estalon_edits; who text; ch text; places text[]; open_n int; left_n int;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  select f.id as file_id, coalesce(f.first_id, f.id) as picture, a.id as batch, a.desk_job, coalesce(a.channel, 'store') as channel, f.item
    into x
    from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
    join desk.job_files f on f.id = ru.job_file_id
   where ru.id = p_run and a.wid = w and a.source = 'wholesale';
  if x.file_id is null then raise exception 'not_found'; end if;
  perform 1 from desk.job_files where coalesce(first_id, id) = x.picture order by id for update;
  if not exists (select 1 from desk.job_files where id = x.file_id and status in ('review', 'changes')) then raise exception 'old_version'; end if;
  if wholesale_v2._est_state(x.file_id, x.channel) = 'redoing' then raise exception 'redoing'; end if;
  select y.* into e from wholesale_v2.v2_estalon_edits y join desk.job_files o on o.id = y.file_id and o.status in ('replaced', 'changes')
   where y.picture = x.picture order by y.id desc limit 1;
  if e.id is null then raise exception 'nothing_to_keep'; end if;

  who := coalesce((select coalesce(nullif(v.brand, ''), v.name) from v2_wholesalers v where v.wid = w), w) || ' (Estalon app)';
  update desk.file_notes set status = 'cancelled' where file_id = x.file_id and kind = 'changes' and status = 'open';
  if e.file_id <> x.file_id then                                          -- not under "Deleted images": putting it back would show the image twice
    update desk.job_files set status = 'removed', decided_by = who || ', kept the old one', decided_side = 'client', decided_at = now() where id = x.file_id;
  end if;
  update desk.job_files set status = 'approved', decided_by = who, decided_side = 'client', decided_at = now() where id = e.file_id;

  insert into desk.history (job_id, by_name, kind, note) values (x.desk_job, who, 'update',
    'Kept the old image of «' || coalesce(nullif(btrim(x.item), ''), 'one product') || '» in the Estalon app: the edited one is not used.');
  places := wholesale_v2._est_places(x.batch);
  ch := case when 'whatsapp' = any(places) then 'whatsapp' else x.channel end;
  select count(*) filter (where f.status in ('review', 'changes')),
         count(*) filter (where f.status = 'approved' and wholesale_v2._est_state_in(f.id, places) = 'approved')
    into open_n, left_n from desk.job_files f where f.job_id = x.desk_job and f.status not in ('replaced', 'removed');
  if open_n > 0 then update desk.jobs set updated_at = now() where id = x.desk_job;
  elsif left_n > 0 then
    update desk.jobs set status = 'approved', waiting_for = 'Store: tap "' || case ch when 'whatsapp' then 'Send to WhatsApp' else 'Save to Drive' end || '" in the Estalon app',
      updated_at = now() where id = x.desk_job;
  else
    update desk.jobs set status = 'done', waiting_for = '', summary = 'The store approved every image in the Estalon app. After an edit it kept the old image.',
      summary_at = now(), updated_at = now() where id = x.desk_job;
  end if;
  return jsonb_build_object('ok', true, 'run', e.run_id, 'live', e.live);
end $$;
revoke all on function wholesale_v2.v2_estalon_keep_old(bigint) from public, anon;
grant execute on function wholesale_v2.v2_estalon_keep_old(bigint) to authenticated;

-- ---------------------------------------------------------------- the app hears about the old version
do $patch$
declare d text := pg_get_functiondef('wholesale_v2.v2_estalon_batches(integer)'::regprocedure);
  mark text := $m$where s.file_key = r.job_file_id::text order by s.id desc limit 1)) as m$m$;
begin
  if position('_est_old' in d) > 0 then return; end if;
  if position(mark in d) = 0 then raise exception 'v2_estalon_batches changed: patch by hand'; end if;
  execute replace(d, mark, $a$where s.file_key = r.job_file_id::text order by s.id desc limit 1),
                          'old', case when f.status in ('review', 'changes') then wholesale_v2._est_old(f.id) end) as m$a$);
end $patch$;

-- ---------------------------------------------------------------- a store that approves first: a product that is live doesn't wait again
do $patch$
declare d text := pg_get_functiondef('aistudio._publish_when_approved(bigint)'::regprocedure);
  m1 text := $m$declare n int; app boolean;$m$;
  m2 text := $m$  if exists (select 1 from aistudio.runs where auto_item = p_item and status in ('queued', 'running')) then return 0; end if;$m$;
  m3 text := $m$  if exists (select 1 from aistudio.runs r join desk.job_files f on f.id = r.job_file_id$m$;
  m4 text := $m$  insert into aistudio.auto_publish (job_file_id, run_id, auto_job, target, status)$m$;
begin
  if position('216' in d) > 0 then return; end if;
  if position(m1 in d) = 0 or position(m2 in d) = 0 or position(m3 in d) = 0 or position(m4 in d) = 0 then raise exception '_publish_when_approved changed: patch by hand'; end if;
  d := replace(d, m1, 'declare n int; app boolean; again boolean;');
  d := replace(d, m2, $a$  -- 216: already on the website (target shopify) = an edit of a live image: it replaces the old one at once, whatever its other images are waiting for.
  -- Not for target site: there the whole product is sent as one set, so it goes when none of its images are waiting.
  again := exists (select 1 from aistudio.auto_publish q join aistudio.runs r on r.id = q.run_id where r.auto_item = p_item and q.target = 'shopify' and q.status = 'done');
  if not again and exists (select 1 from aistudio.runs where auto_item = p_item and status in ('queued', 'running')) then return 0; end if;$a$);
  d := replace(d, m3, $a$  if not again and exists (select 1 from aistudio.runs r join desk.job_files f on f.id = r.job_file_id$a$);
  d := replace(d, m4, $a$  -- 216: the new version shows the same colour as the one it replaces (the website ties photos to colours)
  update aistudio.runs r set colour = (select o.colour from aistudio.runs o join desk.job_files g on g.id = o.job_file_id
                                        where coalesce(g.first_id, g.id) = coalesce(f.first_id, f.id) and o.id < r.id and o.colour is not null order by o.id desc limit 1)
    from desk.job_files f where f.id = r.job_file_id and r.auto_item = p_item and f.status = 'approved' and r.redo_of_file is not null and r.colour is null;
$a$ || m4);
  execute d;
end $patch$;

-- ---------------------------------------------------------------- our own storefront: the new version takes the old one's place in every store
do $patch$
declare d text := pg_get_functiondef('wholesale_v2.v2_auto_attach_image(text, text, text, text, jsonb, jsonb)'::regprocedure);
  m1 text := $m$  con := wholesale_v2._est_connected(p_wid);
  if con then
    run := $m$;
  m2 text := $m$      -- the picture's name ends in the number of its run
$m$;
  m3 text := $m$  if con and run is not null and wholesale_core.estalon_swap(pid, p_url, kind, run) then      -- a redone photo takes the old one's place
    perform wholesale_core.estalon_attached(pid, run);$m$;
begin
  if position('216' in d) > 0 then return; end if;
  if position(m1 in d) = 0 or position(m2 in d) = 0 or position(m3 in d) = 0 then raise exception 'v2_auto_attach_image changed: patch by hand'; end if;
  d := replace(d, m1, $a$  con := wholesale_v2._est_connected(p_wid);
  run := $a$);      -- 216: worked out for every store
  d := replace(d, m2, m2 || $a$  if con then      -- 216
$a$);
  d := replace(d, m3, $a$  if run is not null and wholesale_core.estalon_swap(pid, p_url, kind, run) then      -- a redone photo takes the old one's place (216: in every store)
    if con then perform wholesale_core.estalon_attached(pid, run); end if;$a$);
  execute d;
end $patch$;
