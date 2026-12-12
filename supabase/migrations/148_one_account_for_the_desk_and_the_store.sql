-- =============================================================================
-- 148 — ONE ACCOUNT FOR THE DESK AND THE STORE        Chat 8 of 10, Desk #778, 12 Dec 2026
-- =============================================================================
-- Brief section G (walkthrough 162 · 0:24–0:55, 11:14–11:40 · 163 · 12:43–19:00, 27:55):
--
--   G1  "The wholesale account and the Desk account are the same account and talk
--       to each other — but keep it as a separate function, so the Desk can still
--       be sold on its own."
--   G2  photograph -> Desk -> generation from the style guide -> approval -> on the
--       storefront by itself.
--   G3  "Everything we built for the Desk — approval, request a change, voice notes —
--       is here too."
--   G4  For a client on both services the Desk is the main place; the same jobs show
--       on both sides; the inventory fills itself.
--   G6  Edits after generation come straight from the client.
--
-- WHAT "ONE ACCOUNT" MEANS HERE (decided by Chat 8, written on Desk #778)
-- The two sides keep their own sign-in (Supabase Auth for the wholesaler, the
-- Desk's own phone + password for the client) — merging two password systems would
-- weaken both and break the Desk being sold alone. What makes them ONE account:
--   * v2_desk_links ties a wholesaler (wid) to its Desk company, brand and the Desk
--     login that acts for it (Square: wid 'sq' <-> company 'square', brand
--     'square-wholesale', login 'khalil'). No row = the two products stay apart.
--   * One tap moves you across, already signed in, both ways: a ONE-TIME code
--     (v2_account_handoffs, 2 minutes, single use). Store -> Desk is redeemed by
--     public.desk_client_handoff (Desk repo, db/cr0048_wholesale_link.sql);
--     Desk -> store by the edge function wholesale-desk-handoff, which may only call
--     v2_handoff_take below (service role only).
--   * Every photo request made in the store is a Desk job OF THAT CLIENT (company,
--     brand, asked by their own Desk login), so it shows on their Desk; every Desk
--     upload whose client publishes to this store shows in the store's
--     "My requests". Approving, asking for a change, writing a note or sending a
--     voice note on either side writes the SAME desk.file_notes row.
--
-- The three photo functions below were live since 9–10 Dec (Desk #754) but lived
-- only in the Desk repo (studio/aistudio/004 + 006). From this migration on, THIS
-- file is their home (census §0.2). Each keeps its exact signature.
-- =============================================================================

------------------------------------------------------------------- the link
create table if not exists wholesale_v2.v2_desk_links (
  wid        text primary key references wholesale_v2.v2_wholesalers(wid) on delete cascade,
  company    text not null references desk.companies(id),
  brand      text references desk.brands(id),
  desk_user  uuid not null references desk.users(id),
  created_at timestamptz not null default now()
);
alter table wholesale_v2.v2_desk_links enable row level security;   -- functions only

insert into wholesale_v2.v2_desk_links (wid, company, brand, desk_user)
select 'sq', 'square', 'square-wholesale', u.id
  from desk.users u
 where u.login = 'khalil' and u.role = 'client'
   and exists (select 1 from wholesale_v2.v2_wholesalers where wid = 'sq')
on conflict (wid) do nothing;

create table if not exists wholesale_v2.v2_account_handoffs (
  code       text primary key,
  direction  text not null check (direction in ('to_desk', 'to_store')),
  wid        text not null references wholesale_v2.v2_wholesalers(wid) on delete cascade,
  desk_user  uuid not null references desk.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);
create index if not exists v2_account_handoffs_wid on wholesale_v2.v2_account_handoffs (wid, created_at);
alter table wholesale_v2.v2_account_handoffs enable row level security;   -- functions only

create or replace function wholesale_v2._desk_link(p_wid text) returns wholesale_v2.v2_desk_links
language sql stable security definer set search_path = wholesale_v2, pg_temp as $$
  select * from wholesale_v2.v2_desk_links where wid = p_wid
$$;
revoke all on function wholesale_v2._desk_link(text) from public, anon, authenticated;

-- For the wholesaler's screens: is this store joined to a Desk, and as whom?
create or replace function wholesale_v2.v2_my_desk_link() returns jsonb
language plpgsql stable security definer set search_path = wholesale_v2, public, pg_temp as $$
declare w text := wholesale_v2.v2_my_wid(); lk wholesale_v2.v2_desk_links;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then return jsonb_build_object('linked', false); end if;
  lk := wholesale_v2._desk_link(w);
  if lk.wid is null then return jsonb_build_object('linked', false); end if;
  return jsonb_build_object('linked', true,
    'company', (select name from desk.companies where id = lk.company),
    'brand', (select name from desk.brands where id = lk.brand),
    'desk_name', (select name from desk.users where id = lk.desk_user and disabled_at is null));
end $$;
grant execute on function wholesale_v2.v2_my_desk_link() to authenticated;

-- Store -> Desk: a one-time code, good for two minutes, opened at the Desk's client page.
create or replace function wholesale_v2.v2_open_my_desk() returns jsonb
language plpgsql security definer set search_path = wholesale_v2, public, extensions, pg_temp as $$
declare w text := wholesale_v2.v2_my_wid(); lk wholesale_v2.v2_desk_links; c text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  lk := wholesale_v2._desk_link(w);
  if lk.wid is null then raise exception 'no_desk'; end if;
  if not exists (select 1 from desk.users where id = lk.desk_user and disabled_at is null) then raise exception 'desk_login_off'; end if;
  if (select count(*) from v2_account_handoffs where wid = w and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too_many';
  end if;
  c := encode(gen_random_bytes(24), 'hex');
  insert into v2_account_handoffs (code, direction, wid, desk_user, expires_at)
  values (c, 'to_desk', w, lk.desk_user, now() + interval '2 minutes');
  return jsonb_build_object('ok', true, 'url', 'https://hadis-desk.oggi-teamz.workers.dev/client#handoff=' || c);
end $$;
grant execute on function wholesale_v2.v2_open_my_desk() to authenticated;

-- Desk -> store: the edge function wholesale-desk-handoff (service role) trades the
-- one-time code for the wholesaler's sign-in email, and nothing else can call this.
create or replace function wholesale_v2.v2_handoff_take(p_code text) returns jsonb
language plpgsql security definer set search_path = wholesale_v2, public, pg_temp as $$
declare h wholesale_v2.v2_account_handoffs; em text;
begin
  update v2_account_handoffs set used_at = now()
   where code = coalesce(p_code, '') and direction = 'to_store' and used_at is null and expires_at > now()
  returning * into h;
  if h.code is null then return jsonb_build_object('ok', false, 'error', 'expired'); end if;
  select u.email into em from v2_user_profiles p join auth.users u on u.id = p.id
   where p.wid = h.wid and p.role = 'wholesaler' order by p.created_at nulls last limit 1;
  if em is null then return jsonb_build_object('ok', false, 'error', 'no_store_login'); end if;
  return jsonb_build_object('ok', true, 'email', em, 'wid', h.wid);
end $$;
revoke all on function wholesale_v2.v2_handoff_take(text) from public, anon, authenticated;
grant execute on function wholesale_v2.v2_handoff_take(text) to service_role;

------------------------------------------------------------------- who acts on the Desk
-- A linked store acts as its own Desk login (the job shows "Khalil (Square)"),
-- whenever that login may see the job; otherwise as the hidden 'wholesale-app' team
-- helper, exactly as before 148.
create or replace function wholesale_v2._photo_file(p_wid text, p_run bigint) returns bigint
language sql stable security definer set search_path = wholesale_v2, pg_temp as $$
  select x.job_file_id
    from aistudio.runs x
    join aistudio.auto_items i on i.id = x.auto_item
    join aistudio.auto_jobs a on a.id = i.auto_job
   where x.id = p_run and x.job_file_id is not null
     and (   (a.source = 'wholesale' and a.wid = p_wid)
          or (a.source = 'desk' and exists (select 1 from aistudio.auto_settings s where s.client = a.client and s.wid = p_wid)))
$$;
revoke all on function wholesale_v2._photo_file(text, bigint) from public, anon, authenticated;

create or replace function wholesale_v2._photo_act(p_wid text, p_file bigint, p_kind text, p_text text, p_b64 text, p_mime text)
returns jsonb language plpgsql security definer set search_path = wholesale_v2, public, pg_temp as $$
declare lk wholesale_v2.v2_desk_links := wholesale_v2._desk_link(p_wid); u desk.users; j desk.jobs;
begin
  select jb.* into j from desk.jobs jb join desk.job_files f on f.job_id = jb.id where f.id = p_file;
  if lk.wid is not null then
    select * into u from desk.users where id = lk.desk_user and disabled_at is null;
    if u.id is not null and desk._client_can_see(u, j) then
      return desk._file_act(u, 'client', p_file, p_kind, p_text, p_b64, p_mime, null, null);
    end if;
  end if;
  select * into u from desk.users where login = 'wholesale-app';
  return desk._file_act(u, 'team', p_file, p_kind, p_text, p_b64, p_mime, null, null);
end $$;
revoke all on function wholesale_v2._photo_act(text, bigint, text, text, text, text) from public, anon, authenticated;

------------------------------------------------------------------- the photo request (Desk #754, now linked)
-- Unchanged from 006 except the Desk job: for a linked store it belongs to the
-- client's company and brand and is asked by their own Desk login.
create or replace function wholesale_v2.v2_photo_request(p_items jsonb, p_note text default ''::text)
returns jsonb language plpgsql security definer
set search_path = wholesale_v2, public, extensions, pg_temp as $$
declare w text := wholesale_v2.v2_my_wid(); wh record; jid bigint; aid bigint; it jsonb; n int := 0; paths jsonb; words jsonb; dy text;
  p text; task jsonb; plan jsonb; lk wholesale_v2.v2_desk_links; who text; lbl text;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  select wid, coalesce(nullif(brand, ''), name) as brand into wh from v2_wholesalers where wid = w;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'no_items'; end if;
  if jsonb_array_length(p_items) > 50 then raise exception 'too_many_items'; end if;
  if (select count(*) from aistudio.auto_jobs where wid = w and source = 'wholesale' and created_at > now() - interval '1 day') >= 20 then
    raise exception 'too_many_requests_today';
  end if;
  lk := wholesale_v2._desk_link(w);
  who := coalesce((select name from desk.users where id = lk.desk_user), wh.brand || ' (wholesale app)');
  lbl := coalesce((select name from desk.brands where id = lk.brand), (select name from desk.companies where id = lk.company), 'Wholesale apps');
  dy := to_char(now() at time zone 'Asia/Beirut', 'FMDD Mon');
  insert into desk.jobs (title, owner_label, type, status, request_text, summary, summary_at, waiting_for, where_text, worked_by, worked_chat, worked_since, worked_at,
                         company, brand, requested_by)
  values ('Product photos · ' || wh.brand || ' (wholesale app) · ' || dy, lbl, 'upload', 'in_progress', left(coalesce(p_note, ''), 4000),
          wh.brand || ' asked for product images from the wholesale app (' || jsonb_array_length(p_items) || ' item' ||
            case when jsonb_array_length(p_items) = 1 then '' else 's' end || '). Estalon is making them automatically.',
          now(), 'Estalon (automatic): making the images', 'Wholesale app › ' || wh.brand, 'Estalon auto', 'aistudio-lab', now(), now(),
          lk.company, lk.brand, lk.desk_user)
  returning id into jid;
  insert into desk.history (job_id, by_name, kind, status, note)
  values (jid, who, 'created', 'in_progress', 'Sent a product-images request from the wholesale app.');
  insert into aistudio.auto_jobs (desk_job, client, source, wid, status) values (jid, 'wh:' || w, 'wholesale', w, 'starting') returning id into aid;
  for it in select * from jsonb_array_elements(p_items) loop
    n := n + 1;
    paths := '[]'::jsonb;
    for p in select * from jsonb_array_elements_text(coalesce(it->'photos', '[]'::jsonb)) loop
      if p not like w || '/_requests/%' or p like '%..%' then raise exception 'bad_photo_path'; end if;
      paths := paths || to_jsonb('pub:' || p);
    end loop;
    if jsonb_array_length(paths) = 0 then raise exception 'item % has no photos', n; end if;
    if coalesce(btrim(it->>'code'), '') = '' then raise exception 'item % has no code', n; end if;
    words := jsonb_build_array('Item code: ' || btrim(it->>'code'))
      || case when coalesce(it->>'name', '') <> '' then jsonb_build_array('Name: ' || (it->>'name')) else '[]'::jsonb end
      || case when jsonb_array_length(coalesce(it->'colours', '[]'::jsonb)) > 0 then jsonb_build_array('Colours: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(it->'colours') x)) else '[]'::jsonb end
      || case when jsonb_array_length(coalesce(it->'sizes', '[]'::jsonb)) > 0 then jsonb_build_array('Sizes: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(it->'sizes') x)) else '[]'::jsonb end
      || case when coalesce(it->>'note', '') <> '' then jsonb_build_array('Additional info: ' || (it->>'note')) else '[]'::jsonb end
      || case when coalesce(p_note, '') <> '' then jsonb_build_array('Request: ' || p_note) else '[]'::jsonb end;
    task := case when jsonb_array_length(coalesce(it->'styles', '[]'::jsonb)) > 0
                 then (select jsonb_agg(x) from jsonb_array_elements_text(it->'styles') x where x in ('hero', 'closeup', 'colours', 'creative'))
                 else null end;
    insert into aistudio.auto_items (auto_job, n, code, words, task, photo_paths, details, status)
    values (aid, n, left(btrim(it->>'code'), 40), words, task, paths,
            jsonb_build_object('name', it->>'name', 'colours', coalesce(it->'colours', '[]'::jsonb), 'sizes', coalesce(it->'sizes', '[]'::jsonb),
                               'price', it->>'price', 'category', it->>'category'), 'held');
  end loop;
  plan := aistudio._cap_plan_wholesale(aid);
  return jsonb_build_object('ok', true, 'request', aid, 'desk_job', jid, 'items', n,
                            'started', coalesce((plan->>'allowed')::int, 0), 'waiting', coalesce((plan->>'held')::int, 0));
end $$;

------------------------------------------------------------------- "My requests" — both sides' jobs
-- Same shape as before, plus: Desk uploads of a client that publishes to THIS store
-- (aistudio.auto_settings.wid), 'source', 'desk_job', and per image the number of
-- notes and whether a change is still open.
create or replace function wholesale_v2.v2_my_photo_requests() returns jsonb
language plpgsql stable security definer set search_path = wholesale_v2, public, pg_temp as $$
declare w text := wholesale_v2.v2_my_wid();
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'created_at', a.created_at, 'status', a.status, 'source', a.source, 'desk_job', a.desk_job,
      'items', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', i.id, 'n', i.n, 'code', i.code, 'status', i.status, 'details', i.details,
          'photos', (select coalesce(jsonb_agg('https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/v2-product-img/' || substr(x, 5)), '[]'::jsonb)
                       from jsonb_array_elements_text(i.photo_paths) x where x like 'pub:%'),
          'images', (select coalesce(jsonb_agg(jsonb_build_object(
              'run', r.id, 'slot', r.slot, 'url', r.pub_path, 'file_status', f.status, 'version', f.version,
              'published', exists (select 1 from aistudio.auto_publish q where q.job_file_id = f.id and q.status = 'done'),
              'change_open', exists (select 1 from desk.file_notes fn where fn.file_id = f.id and fn.kind = 'changes' and fn.status = 'open'),
              'notes', (select count(*) from desk.file_notes fn join desk.job_files g on g.id = fn.file_id
                         where coalesce(g.first_id, g.id) = coalesce(f.first_id, f.id)))
              order by r.id), '[]'::jsonb)
            from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
            where r.auto_item = i.id and r.pub_path is not null and f.status not in ('replaced', 'removed')),
          'making', (select count(*) from aistudio.runs r where r.auto_item = i.id and r.status in ('queued', 'running')))
          order by i.n), '[]'::jsonb) from aistudio.auto_items i where i.auto_job = a.id))
      order by a.id desc)
    from aistudio.auto_jobs a
   where a.created_at > now() - interval '120 days'
     and (   (a.wid = w and a.source = 'wholesale')
          or (a.source = 'desk' and exists (select 1 from aistudio.auto_settings s where s.client = a.client and s.wid = w)))), '[]'::jsonb);
end $$;

------------------------------------------------------------------- approve / change (same signature as 004)
create or replace function wholesale_v2.v2_photo_decide(p_run bigint, p_act text, p_note text default ''::text)
returns jsonb language plpgsql security definer set search_path = wholesale_v2, public, pg_temp as $$
declare w text := wholesale_v2.v2_my_wid(); fid bigint; out jsonb;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if p_act not in ('approve', 'change') then raise exception 'bad_act'; end if;
  fid := wholesale_v2._photo_file(w, p_run);
  if fid is null then raise exception 'not_found'; end if;
  if p_act = 'change' and coalesce(btrim(p_note), '') = '' then raise exception 'say_what_to_change'; end if;
  out := wholesale_v2._photo_act(w, fid, case when p_act = 'approve' then 'approve' else 'changes' end,
                                 case when p_act = 'approve' then '' else p_note end, null, null);
  return jsonb_build_object('ok', true, 'result', out);
end $$;

------------------------------------------------------------------- G3: notes and voice notes, the Desk's own thread
-- p_kind 'changes' = ask for a change (text and/or voice; redone automatically,
-- also on an image already approved or on the store); 'note' = a comment only.
create or replace function wholesale_v2.v2_photo_note(p_run bigint, p_kind text, p_text text default '',
                                                      p_b64 text default null, p_mime text default null)
returns jsonb language plpgsql security definer set search_path = wholesale_v2, public, pg_temp as $$
declare w text := wholesale_v2.v2_my_wid(); fid bigint;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if p_kind not in ('changes', 'note') then raise exception 'bad_kind'; end if;
  if p_mime is not null and p_mime !~ '^audio/[a-z0-9.+-]+(;.*)?$' then raise exception 'bad_mime'; end if;
  fid := wholesale_v2._photo_file(w, p_run);
  if fid is null then raise exception 'not_found'; end if;
  if coalesce(btrim(p_text), '') = '' and coalesce(p_b64, '') = '' then raise exception 'empty'; end if;
  return jsonb_build_object('ok', true, 'result',
    wholesale_v2._photo_act(w, fid, p_kind, coalesce(p_text, ''), nullif(p_b64, ''), split_part(coalesce(p_mime, ''), ';', 1)));
end $$;
grant execute on function wholesale_v2.v2_photo_note(bigint, text, text, text, text) to authenticated;

-- Every note on this image and its earlier versions, from both sides, oldest first.
create or replace function wholesale_v2.v2_photo_thread(p_run bigint) returns jsonb
language plpgsql stable security definer set search_path = wholesale_v2, public, pg_temp as $$
declare w text := wholesale_v2.v2_my_wid(); fid bigint; root bigint;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  fid := wholesale_v2._photo_file(w, p_run);
  if fid is null then raise exception 'not_found'; end if;
  select coalesce(first_id, id) into root from desk.job_files where id = fid;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', n.id, 'at', n.created_at, 'by', n.by_name, 'side', n.side, 'kind', n.kind, 'text', n.text,
      'voice', n.voice, 'transcript', (select m.transcript from desk.media m where m.id = n.voice),
      'status', n.status, 'version', g.version) order by n.id)
      from desk.file_notes n join desk.job_files g on g.id = n.file_id
     where coalesce(g.first_id, g.id) = root), '[]'::jsonb);
end $$;
grant execute on function wholesale_v2.v2_photo_thread(bigint) to authenticated;

-- Play a voice note of that thread (either side's).
create or replace function wholesale_v2.v2_photo_voice(p_run bigint, p_media bigint) returns jsonb
language plpgsql stable security definer set search_path = wholesale_v2, public, pg_temp as $$
declare w text := wholesale_v2.v2_my_wid(); fid bigint; m desk.media;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  fid := wholesale_v2._photo_file(w, p_run);
  if fid is null then raise exception 'not_found'; end if;
  select md.* into m from desk.media md
   where md.id = p_media and md.kind = 'voice'
     and exists (select 1 from desk.file_notes n join desk.job_files g on g.id = n.file_id
                  where n.voice = md.id
                    and coalesce(g.first_id, g.id) = (select coalesce(first_id, id) from desk.job_files where id = fid));
  if m.id is null then raise exception 'not_found'; end if;
  return jsonb_build_object('mime', m.mime, 'b64', encode(m.data, 'base64'));
end $$;
grant execute on function wholesale_v2.v2_photo_voice(bigint, bigint) to authenticated;
