-- 211 — Estalon: "Your batch is ready" on WhatsApp, Telegram and WeChat, and the page a link opens (Desk #1141, Dec 26 2026)
-- The same text as db/e2/*.sql in oggi-wholesale-v3, which is where it is changed and tested. Way back: plan/way-back/e2-messages.sql there.
-- ESTALON CONNECTED, E2: "YOUR BATCH IS READY" ON WHATSAPP, TELEGRAM AND WECHAT. Who gets it, what goes out, the page behind the link, and yes from the chat.
-- Stands on e-00_places. Only adds. Nothing happens for a company until v2_estalon_prefs.connected is true. The way back: plan/way-back/e2-messages.sql.
-- Functions called _est_msg_* are for the database itself, est_msg_* for the server function `estalon-messages` alone, v2_estalon_* for the app.

/* The switches: on these apps every batch is announced. A place picked for one batch counts beside them. */
alter table wholesale_v2.v2_estalon_prefs add column if not exists apps text[] not null default '{}';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'v2_estalon_prefs_apps_known') then
    alter table wholesale_v2.v2_estalon_prefs add constraint v2_estalon_prefs_apps_known check (apps <@ array['whatsapp', 'telegram', 'wechat']);
  end if;
end $$;

/* The three apps for the whole house. soon: shown as "Coming soon". ready: it sends. info: the bot's name, the approved messages, never a key. */
create table if not exists wholesale_v2.v2_estalon_apps (
  app text primary key check (app in ('whatsapp', 'telegram', 'wechat')),
  state text not null default 'soon' check (state in ('soon', 'ready')),
  info jsonb not null default '{}', updated_at timestamptz not null default now());
insert into wholesale_v2.v2_estalon_apps (app) values ('whatsapp'), ('telegram'), ('wechat') on conflict do nothing;

/* Who gets the messages of a company. address: a phone number with its country code, a Telegram chat, a WeChat follower.
   user_id: the login that added him. Yes from a chat counts as that login's yes, so it ends the moment the login loses the company. */
create table if not exists wholesale_v2.v2_estalon_receivers (
  id bigint generated always as identity primary key,
  wid text not null references wholesale_v2.v2_wholesalers (wid) on delete cascade,
  app text not null check (app in ('whatsapp', 'telegram', 'wechat')),
  name text not null default '', address text not null, kind text not null default 'person' check (kind in ('person', 'group')),
  is_on boolean not null default true, is_default boolean not null default false, may_approve boolean not null default false,
  lang text not null default 'en' check (lang in ('en', 'ar')),
  state text not null default 'ok' check (state in ('ok', 'blocked')),
  user_id uuid, last_in_at timestamptz, left_in_window integer not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint v2_estalon_receivers_once unique (wid, app, address));
create unique index if not exists v2_estalon_receivers_default on wholesale_v2.v2_estalon_receivers (wid, app) where is_default;
create index if not exists v2_estalon_receivers_address on wholesale_v2.v2_estalon_receivers (app, address);

/* A one-time code that connects a chat. Only its hash is kept. */
create table if not exists wholesale_v2.v2_estalon_connects (
  code_hash text primary key, wid text not null, app text not null, user_id uuid not null, may_approve boolean not null default false,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '1 day', used_at timestamptz);

/* The page behind the link. Every link is its own long code, only its hash is kept. */
create table if not exists wholesale_v2.v2_estalon_batch_links (
  code_hash text primary key, wid text not null, auto_job bigint not null, send_id bigint,
  created_at timestamptz not null default now(), expires_at timestamptz not null default now() + interval '30 days', closed_at timestamptz, opens integer not null default 0);
create index if not exists v2_estalon_batch_links_job on wholesale_v2.v2_estalon_batch_links (auto_job);

/* One message to one receiver. notice: the word that it is ready. photos: the photos themselves. A line of v2_estalon_out has one or both.
   photos is fixed when the line is made. step_begun and step_done: how far it came; a step that was begun and never answered is not sent again. */
create table if not exists wholesale_v2.v2_estalon_sends (
  id bigint generated always as identity primary key,
  out_id bigint references wholesale_v2.v2_estalon_out (id) on delete cascade,
  part text not null default 'photos' check (part in ('notice', 'photos')),
  wid text not null, auto_job bigint, app text not null, receiver_id bigint not null references wholesale_v2.v2_estalon_receivers (id) on delete cascade,
  what text not null check (what in ('batch_ready', 'product_ready', 'changed', 'test')),
  photos jsonb not null default '[]', planned integer not null default 0,
  state text not null default 'waiting' check (state in ('waiting', 'sending', 'sent', 'failed')),
  tries integer not null default 0, next_at timestamptz not null default now(), why text, note text,
  claim uuid, claimed_at timestamptz, step_begun integer not null default 0, step_done integer not null default 0,
  msg_ids text[] not null default '{}', usd numeric(10, 5) not null default 0,
  created_at timestamptz not null default now(), sent_at timestamptz,
  constraint v2_estalon_sends_once unique (out_id, part));
create index if not exists v2_estalon_sends_open on wholesale_v2.v2_estalon_sends (next_at) where state in ('waiting', 'sending');
create index if not exists v2_estalon_sends_wid on wholesale_v2.v2_estalon_sends (wid, id desc);
create index if not exists v2_estalon_sends_ids on wholesale_v2.v2_estalon_sends using gin (msg_ids);

/* What one message costs, by app, kind and country code. The longest code that fits counts; '' is everywhere else. */
create table if not exists wholesale_v2.v2_estalon_rates (
  app text not null, kind text not null check (kind in ('utility', 'service')), country text not null default '', usd numeric(10, 5) not null, from_day date not null, source text not null default '',
  primary key (app, kind, country, from_day));

-- no policy: only the functions below read and write them
alter table wholesale_v2.v2_estalon_apps enable row level security;
alter table wholesale_v2.v2_estalon_receivers enable row level security;
alter table wholesale_v2.v2_estalon_connects enable row level security;
alter table wholesale_v2.v2_estalon_batch_links enable row level security;
alter table wholesale_v2.v2_estalon_sends enable row level security;
alter table wholesale_v2.v2_estalon_rates enable row level security;
do $$ declare t text; begin
  foreach t in array array['v2_estalon_apps', 'v2_estalon_receivers', 'v2_estalon_connects', 'v2_estalon_batch_links', 'v2_estalon_sends', 'v2_estalon_rates'] loop
    execute format('revoke all on wholesale_v2.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------------------------------------------- small helpers
create or replace function wholesale_v2._est_msg_hash(p_code text) returns text language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(coalesce(p_code, ''), 'UTF8')), 'hex') $$;
create or replace function wholesale_v2._est_msg_code() returns text language sql volatile set search_path = '' as $$ select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') $$;
/* Where the page stands. One place, so that a name of its own can take over. The approved WhatsApp message carries the same beginning. */
create or replace function wholesale_v2._est_msg_base() returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select a.info ->> 'base' from wholesale_v2.v2_estalon_apps a where a.app = 'whatsapp'), 'https://oggi-wholesale-v2.oggi-teamz.workers.dev/b/') $$;
create or replace function wholesale_v2._est_msg_name(p_wid text) returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(nullif(btrim(v.brand), ''), v.name) from wholesale_v2.v2_wholesalers v where v.wid = p_wid), '') $$;
create or replace function wholesale_v2._est_msg_rate(p_app text, p_kind text, p_address text) returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce((select r.usd from wholesale_v2.v2_estalon_rates r where r.app = p_app and r.kind = p_kind and r.from_day <= (now() at time zone 'Asia/Beirut')::date and p_address like r.country || '%'
                    order by length(r.country) desc, r.from_day desc limit 1), 0) $$;

/* Every photo of a batch as it stands now. */
create or replace function wholesale_v2._est_msg_files(p_job bigint) returns table (run bigint, item bigint, n integer, code text, url text, status text, redo boolean, at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, i.id, i.n, i.code, r.pub_path, f.status, r.redo_of_file is not null, r.finished_at
    from aistudio.auto_items i join aistudio.runs r on r.auto_item = i.id join desk.job_files f on f.id = r.job_file_id
   where i.auto_job = p_job and r.status = 'done' and r.pub_path is not null and f.status not in ('replaced', 'removed') order by i.n, r.id $$;

/* Finished, also when he never pressed Save & exit: then after 30 quiet minutes with everything made. */
create or replace function wholesale_v2._est_msg_done(p_job bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select wholesale_v2._est_batch_done(p_job) or (
    exists (select 1 from aistudio.auto_jobs a where a.id = p_job and a.closed_at is null)
    and exists (select 1 from aistudio.auto_items i join aistudio.runs r on r.auto_item = i.id where i.auto_job = p_job and r.status = 'done')
    and not exists (select 1 from aistudio.auto_items i where i.auto_job = p_job and (i.status in ('queued', 'photos', 'planning') or i.created_at > now() - interval '30 minutes'))
    and not exists (select 1 from aistudio.auto_items i join aistudio.runs r on r.auto_item = i.id where i.auto_job = p_job and (r.status in ('queued', 'running') or r.finished_at > now() - interval '30 minutes'))) $$;
create or replace function wholesale_v2._est_msg_item_done(p_item bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from aistudio.auto_items i where i.id = p_item and i.status not in ('queued', 'photos', 'planning', 'held'))
     and not exists (select 1 from aistudio.runs r where r.auto_item = p_item and (r.status in ('queued', 'running') or r.finished_at > now() - interval '20 seconds' or (r.status = 'done' and r.job_file_id is null and r.finished_at > now() - interval '10 minutes'))) $$;

/* The end of his quiet hours when they are on right now, else null. They may run over midnight. */
create or replace function wholesale_v2._est_msg_quiet(p_wid text, p_now timestamptz default now()) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare f wholesale_v2.v2_estalon_prefs; l timestamp := p_now at time zone 'Asia/Beirut'; t time := l::time; d date := l::date;
begin
  select * into f from wholesale_v2.v2_estalon_prefs x where x.wid = p_wid;
  if f.quiet_from is null or f.quiet_to is null or f.quiet_from = f.quiet_to then return null; end if;
  if f.quiet_from < f.quiet_to then return case when t >= f.quiet_from and t < f.quiet_to then (d + f.quiet_to) at time zone 'Asia/Beirut' end; end if;
  return case when t >= f.quiet_from then (d + 1 + f.quiet_to) at time zone 'Asia/Beirut' when t < f.quiet_to then (d + f.quiet_to) at time zone 'Asia/Beirut' end;
end $$;

/* Wakes the sender. It asks for its work itself, so waking it twice does no harm. */
create or replace function wholesale_v2._est_msg_kick() returns void
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  select d.decrypted_secret into k from vault.decrypted_secrets d where d.name = 'estalon_messages_key' limit 1;
  if k is null then return; end if;
  perform net.http_post(url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/estalon-messages/run', headers := jsonb_build_object('Content-Type', 'application/json', 'x-estalon-key', k), body := '{}'::jsonb, timeout_milliseconds := 5000);
exception when others then raise warning 'estalon messages: %', sqlerrm;      -- the clock wakes it a minute later
end $$;

-- ---------------------------------------------------------------------------------------------------------------- what has to go out
/* One line on the list for one receiver, and its message. The key of v2_estalon_out lets the same thing in only once. */
create or replace function wholesale_v2._est_msg_put(r wholesale_v2.v2_estalon_receivers, p_job bigint, p_item bigint, p_what text, p_photos jsonb, p_planned integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_out bigint; v_version integer := 1;
begin
  if p_what <> 'batch_ready' then
    select 1 + coalesce(max(o.version), 0) into v_version from wholesale_v2.v2_estalon_out o where o.auto_job = p_job and o.auto_item is not distinct from p_item and o.place = r.app and o.receiver = r.id::text and o.what = p_what;
  end if;
  insert into wholesale_v2.v2_estalon_out (wid, auto_job, auto_item, place, receiver, what, version, detail) values (r.wid, p_job, p_item, r.app, r.id::text, p_what, v_version, jsonb_build_object('photos', jsonb_array_length(p_photos)))
  on conflict on constraint v2_estalon_out_once do nothing returning id into v_out;
  if v_out is null then return false; end if;
  -- WhatsApp and WeChat may only knock first, unless he wrote to us a moment ago. Telegram sends at once.
  insert into wholesale_v2.v2_estalon_sends (out_id, part, wid, auto_job, app, receiver_id, what, photos, planned)
  values (v_out, case when r.app = 'telegram' or wholesale_v2._est_msg_window(r) then 'photos' else 'notice' end, r.wid, p_job, r.app, r.id, p_what, p_photos, greatest(p_planned, jsonb_array_length(p_photos)));
  return true;
end $$;
/* May we write freely to him now? WhatsApp: 24 hours after his last word. WeChat: 48 hours, and five messages at most. An hour is kept back. */
create or replace function wholesale_v2._est_msg_window(r wholesale_v2.v2_estalon_receivers) returns boolean language sql stable set search_path = '' as $$
  select coalesce(case r.app when 'whatsapp' then r.last_in_at > now() - interval '23 hours' when 'wechat' then r.last_in_at > now() - interval '47 hours' and r.left_in_window >= 4 else true end, false) $$;

/* Once a minute, and cheap: nothing at all while no company is connected. Looks at what each receiver has not had yet. */
create or replace function wholesale_v2._est_msg_tick() returns integer
language plpgsql security definer set search_path = '' as $$
declare f wholesale_v2.v2_estalon_prefs; j record; r wholesale_v2.v2_estalon_receivers; x record; v_apps text[]; v_done boolean; v_open boolean; v_had boolean; n integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('estalon-messages-tick')) then return 0; end if;
  for f in select * from wholesale_v2.v2_estalon_prefs p where p.connected loop
    for j in select a.id, a.places, a.channel from aistudio.auto_jobs a where a.wid = f.wid and a.source = 'wholesale' and a.created_at >= f.connected_at and a.created_at > now() - interval '30 days' order by a.id loop
      select array_agg(distinct p) into v_apps from unnest(f.apps || wholesale_v2._est_places(j.id)) p where p in ('whatsapp', 'telegram', 'wechat');
      if v_apps is null then continue; end if;
      if not exists (select 1 from wholesale_v2.v2_estalon_receivers q where q.wid = f.wid and q.app = any (v_apps) and q.is_on and q.state = 'ok') then continue; end if;
      v_done := wholesale_v2._est_msg_done(j.id);
      v_open := exists (select 1 from wholesale_v2._est_msg_files(j.id) z where z.status in ('review', 'changes'));
      if not v_done and f.send_when <> 'product' then continue; end if;
      if v_open and f.send_when = 'approved' then continue; end if;
      for r in select * from wholesale_v2.v2_estalon_receivers q where q.wid = f.wid and q.app = any (v_apps) and q.is_on and q.state = 'ok' order by q.id loop
        v_had := exists (select 1 from wholesale_v2.v2_estalon_out o where o.auto_job = j.id and o.place = r.app and o.receiver = r.id::text);
        for x in
          with fresh as (select z.* from wholesale_v2._est_msg_files(j.id) z
                          where (f.send_when <> 'approved' or z.status = 'approved')
                            and not exists (select 1 from wholesale_v2.v2_estalon_sends s where s.receiver_id = r.id and s.auto_job = j.id and s.what <> 'test' and s.photos @> jsonb_build_array(jsonb_build_object('r', z.run)))),
               late as (select max(z.at) as at from fresh z)      -- somebody added after the batch was made is not flooded with old ones
          select case when whole.w then null else z.item end as item, bool_and(z.redo) as redo, jsonb_agg(jsonb_build_object('r', z.run, 'i', z.item) order by z.n, z.run) as photos
            from fresh z cross join late cross join (select f.send_when <> 'product' and not v_had as w) whole
           where coalesce(late.at, now()) > r.created_at group by 1
        loop
          if x.item is not null and not wholesale_v2._est_msg_item_done(x.item) then continue; end if;
          if wholesale_v2._est_msg_put(r, j.id, x.item, case when x.item is null then 'batch_ready' when x.redo then 'changed' else 'product_ready' end, x.photos,
               case when x.redo and x.item is not null then 0 else (select count(*) from aistudio.runs q join aistudio.auto_items i on i.id = q.auto_item where i.auto_job = j.id and (x.item is null or i.id = x.item) and q.redo_of_file is null
                    and f.send_when <> 'approved' and not exists (select 1 from desk.job_files g where g.id = q.job_file_id and g.status = 'removed'))::integer end) then n := n + 1; end if;
        end loop;
      end loop;
    end loop;
  end loop;
  -- the lines that only say "tell this company": done once somebody was told, a tap for him when there is nobody to tell
  update wholesale_v2.v2_estalon_out o set status = case when t.n > 0 then 'sent' else 'needs_tap' end, sent_at = case when t.n > 0 then now() end, updated_at = now(), detail = o.detail || jsonb_build_object('receivers', t.n) || case when t.n = 0 then '{"why":"nobody"}'::jsonb else '{}'::jsonb end
    from (select w.id, (select count(*) from wholesale_v2.v2_estalon_out p where p.auto_job = w.auto_job and p.place = w.place and p.receiver is not null) as n from wholesale_v2.v2_estalon_out w
           where w.receiver is null and w.place in ('whatsapp', 'telegram', 'wechat') and w.status in ('waiting', 'needs_tap')) t where t.id = o.id and (o.status = 'waiting' or t.n > 0);
  if exists (select 1 from wholesale_v2.v2_estalon_sends s where s.next_at <= now() and (s.state = 'waiting' or (s.state = 'sending' and s.claimed_at < now() - interval '4 minutes'))) or extract(minute from now())::integer % 10 = 3 then perform wholesale_v2._est_msg_kick(); end if;      -- every ten minutes it also looks after its keys
  if extract(minute from now()) = 7 then
    delete from wholesale_v2.v2_estalon_connects c where c.expires_at < now() - interval '1 day';
    delete from wholesale_v2.v2_estalon_batch_links l where l.expires_at < now() - interval '30 days';
  end if;
  return n;
end $$;

-- ---------------------------------------------------------------------------------------------------------------- the sender's own questions
/* How many more people WhatsApp lets us write to first today. The number is shared with the Lead Pool, so its people count too. */
create or replace function wholesale_v2._est_msg_room() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare w jsonb; v_used integer; v_all integer; v_limit integer;
begin
  w := leadpool.wa_room(); v_limit := coalesce((w ->> 'meta_limit')::integer, 250); v_all := floor(v_limit * 0.8);
  select count(distinct u.a) into v_used from (
    select regexp_replace(n.to_address, '\D', '', 'g') as a from leadpool.notification n where n.channel = 'whatsapp' and n.sent_at > now() - interval '24 hours'
    union all select r.address from wholesale_v2.v2_estalon_sends s join wholesale_v2.v2_estalon_receivers r on r.id = s.receiver_id where s.app = 'whatsapp' and s.part = 'notice' and (s.sent_at > now() - interval '24 hours' or s.state = 'sending')) u;
  return jsonb_build_object('limit', v_limit, 'allowed', v_all, 'used', v_used, 'room', greatest(0, v_all - v_used), 'on', leadpool.channel_ready('whatsapp'));
end $$;

/* Takes the next messages. Two senders at once never get the same one, and never two for the same chat. */
create or replace function wholesale_v2.est_msg_claim(p_max integer default 4) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s wholesale_v2.v2_estalon_sends; r wholesale_v2.v2_estalon_receivers; v_pretend boolean; v_q timestamptz; v_room jsonb; v_code text; v_claim uuid; out jsonb := '[]'; a wholesale_v2.v2_estalon_apps; v_ready boolean;
begin
  perform pg_advisory_xact_lock(hashtext('estalon-messages-claim'));
  for s in select * from wholesale_v2.v2_estalon_sends q where q.next_at <= now() and (q.state = 'waiting' or (q.state = 'sending' and q.claimed_at < now() - interval '4 minutes')) order by q.next_at, q.id limit 60 for update skip locked loop
    exit when jsonb_array_length(out) >= greatest(1, least(p_max, 10));
    select * into r from wholesale_v2.v2_estalon_receivers q where q.id = s.receiver_id;
    v_pretend := r.address like 'stand-in%';      -- nobody: what would be sent is only written down
    if not wholesale_v2._est_connected(s.wid) then update wholesale_v2.v2_estalon_sends set state = 'failed', why = 'off', claim = null where id = s.id; perform wholesale_v2._est_msg_mirror(s.id); continue; end if;
    if r.state = 'blocked' or not r.is_on then update wholesale_v2.v2_estalon_sends set state = 'failed', why = case when r.state = 'blocked' then 'blocked' else 'off' end, claim = null where id = s.id; perform wholesale_v2._est_msg_mirror(s.id); continue; end if;
    select * into a from wholesale_v2.v2_estalon_apps q where q.app = s.app; v_ready := a.state = 'ready' or v_pretend;
    if not v_ready then update wholesale_v2.v2_estalon_sends set next_at = now() + interval '30 minutes', state = 'waiting', claim = null, why = 'soon' where id = s.id; continue; end if;
    if exists (select 1 from wholesale_v2.v2_estalon_sends q join wholesale_v2.v2_estalon_receivers o on o.id = q.receiver_id where q.id <> s.id and q.state = 'sending' and q.claimed_at > now() - interval '4 minutes' and o.app = r.app and o.address = r.address) then continue; end if;
    if s.what <> 'test' and s.step_done = 0 and not (s.part = 'photos' and s.app <> 'telegram') then      -- what he asked for himself comes at once
      v_q := wholesale_v2._est_msg_quiet(s.wid);
      if v_q is not null then update wholesale_v2.v2_estalon_sends set next_at = v_q, state = 'waiting', claim = null, why = 'quiet' where id = s.id; continue; end if;
    end if;
    if s.app = 'whatsapp' and not v_pretend then
      v_room := wholesale_v2._est_msg_room();
      if not (v_room ->> 'on')::boolean then update wholesale_v2.v2_estalon_sends set next_at = now() + interval '30 minutes', state = 'waiting', claim = null, why = 'soon' where id = s.id; continue; end if;
      if s.part = 'notice' and (v_room ->> 'room')::integer <= 0 then
        update wholesale_v2.v2_estalon_sends set next_at = now() + interval '1 hour', state = 'waiting', claim = null, why = 'limit' where id = s.id; perform wholesale_v2._est_msg_limit_reached(v_room); continue;
      end if;
      if exists (select 1 from leadpool.wa_thread t where regexp_replace(coalesce(t.phone_e164, ''), '\D', '', 'g') = r.address and t.opted_out_at is not null) then      -- he told our number to stop
        update wholesale_v2.v2_estalon_receivers set state = 'blocked', is_on = false, updated_at = now() where id = r.id; update wholesale_v2.v2_estalon_sends set state = 'failed', why = 'blocked', claim = null where id = s.id; perform wholesale_v2._est_msg_mirror(s.id); continue;
      end if;
    end if;
    v_claim := gen_random_uuid(); v_code := null;
    if s.auto_job is not null then
      v_code := wholesale_v2._est_msg_code();
      delete from wholesale_v2.v2_estalon_batch_links l where l.send_id = s.id and l.opens = 0;      -- from a try that did not arrive
      insert into wholesale_v2.v2_estalon_batch_links (code_hash, wid, auto_job, send_id) values (wholesale_v2._est_msg_hash(v_code), s.wid, s.auto_job, s.id);
    end if;
    update wholesale_v2.v2_estalon_sends q set state = 'sending', claim = v_claim, claimed_at = now(), why = null, step_done = greatest(q.step_done, q.step_begun) where q.id = s.id returning * into s;
    if s.out_id is not null then update wholesale_v2.v2_estalon_out o set status = case when o.status = 'sent' then 'sent' else 'sending' end, claimed_at = now(), updated_at = now() where o.id = s.out_id; end if;
    out := out || (jsonb_build_object('id', s.id, 'claim', v_claim, 'app', s.app, 'part', s.part, 'what', s.what, 'to', r.address, 'kind', r.kind, 'lang', r.lang, 'pretend', v_pretend, 'company', wholesale_v2._est_msg_name(s.wid), 'done', s.step_done,
      'link', wholesale_v2._est_msg_base() || v_code, 'code', v_code, 'info', a.info, 'window', wholesale_v2._est_msg_window(r)) || wholesale_v2._est_msg_facts(s, r));
  end loop;
  return out;
end $$;

/* The numbers in the words, as they are at this moment, and the photos in their order. A photo that was taken away since is left out of the words but keeps its place. */
create or replace function wholesale_v2._est_msg_facts(s wholesale_v2.v2_estalon_sends, r wholesale_v2.v2_estalon_receivers) returns jsonb
language sql stable security definer set search_path = '' as $$
  with p as (select x.o, (x.v ->> 'r')::bigint as run from jsonb_array_elements(s.photos) with ordinality x(v, o)),
       q as (select p.o, p.run, u.pub_path as url, i.code, i.id as item, f.status from p join aistudio.runs u on u.id = p.run join aistudio.auto_items i on i.id = u.auto_item join desk.job_files f on f.id = u.job_file_id)
  select jsonb_build_object('photos', coalesce((select jsonb_agg(jsonb_build_object('url', q.url, 'code', q.code) order by q.o) from q), '[]'), 'n', (select count(*) from q), 'products', (select count(distinct q.item) from q),
    'codes', coalesce((select jsonb_agg(c.code order by c.o) from (select q.code, min(q.o) as o from q group by q.code) c), '[]'), 'planned', greatest(s.planned, (select count(*) from q)),
    'waiting', (select count(*) from q where q.status = 'review'), 'approve', r.kind = 'group' or r.may_approve) $$;

create or replace function wholesale_v2._est_msg_mirror(p_id bigint) returns void
language sql security definer set search_path = '' as $$
  update wholesale_v2.v2_estalon_out o set status = case when s.state = 'sent' or o.status = 'sent' then 'sent' else s.state end, tries = s.tries, sent_at = case when s.state = 'sent' then coalesce(o.sent_at, now()) else o.sent_at end, updated_at = now(),
    detail = o.detail || jsonb_strip_nulls(jsonb_build_object('why', s.why)) from wholesale_v2.v2_estalon_sends s where s.id = p_id and o.id = s.out_id $$;

/* Before a step: may I? After it: it arrived, with these ids, at this price. */
create or replace function wholesale_v2.est_msg_step(p_id bigint, p_claim uuid, p_step integer, p_done boolean, p_ids text[] default '{}', p_kind text default null, p_n integer default 0) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s wholesale_v2.v2_estalon_sends; r wholesale_v2.v2_estalon_receivers; v_usd numeric := 0;
begin
  select * into s from wholesale_v2.v2_estalon_sends q where q.id = p_id and q.claim = p_claim and q.state = 'sending' for update;
  if s.id is null then return false; end if;
  if not p_done then
    if p_step <= greatest(s.step_done, s.step_begun) then return false; end if;
    update wholesale_v2.v2_estalon_sends set step_begun = p_step, claimed_at = now() where id = p_id; return true;
  end if;
  select * into r from wholesale_v2.v2_estalon_receivers q where q.id = s.receiver_id;
  if p_kind is not null and r.address not like 'stand-in%' then v_usd := p_n * wholesale_v2._est_msg_rate(s.app, p_kind, r.address); end if;
  update wholesale_v2.v2_estalon_sends set step_done = p_step, claimed_at = now(), msg_ids = msg_ids || coalesce(p_ids, '{}'), usd = usd + v_usd where id = p_id;
  if s.app = 'wechat' and s.part = 'photos' then update wholesale_v2.v2_estalon_receivers set left_in_window = greatest(0, left_in_window - greatest(p_n, 1)) where id = r.id; end if;
  return true;
end $$;
/* A step that the other side refused was not sent: it may be tried again. */
create or replace function wholesale_v2.est_msg_step_back(p_id bigint, p_claim uuid, p_step integer) returns void language sql security definer set search_path = '' as $$
  update wholesale_v2.v2_estalon_sends set step_begun = step_done where id = p_id and claim = p_claim and step_begun = p_step and step_done < p_step $$;

/* How it ended. sent · retry (three tries, further and further apart) · wait (they asked us to slow down, not a try) · failed · blocked (he does not want us). */
create or replace function wholesale_v2.est_msg_end(p_id bigint, p_claim uuid, p_how text, p_why text default null, p_after integer default 0, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare s wholesale_v2.v2_estalon_sends; v text;
begin
  select * into s from wholesale_v2.v2_estalon_sends q where q.id = p_id and q.claim = p_claim and q.state = 'sending' for update;
  if s.id is null then return 'gone'; end if;
  v := case p_how when 'sent' then 'sent' when 'wait' then 'waiting' when 'retry' then case when s.tries + 1 >= 3 then 'failed' else 'waiting' end else 'failed' end;
  update wholesale_v2.v2_estalon_sends set state = v, claim = null, tries = tries + case when p_how = 'wait' then 0 else 1 end, sent_at = case when v = 'sent' then now() end, why = case when v = 'sent' then null else coalesce(p_why, 'lost') end, note = left(p_note, 300),
    next_at = case when v <> 'waiting' then next_at when p_how = 'wait' then now() + make_interval(secs => greatest(p_after, 1)) else now() + case s.tries when 0 then interval '2 minutes' else interval '15 minutes' end end where id = p_id;
  if p_how = 'blocked' then update wholesale_v2.v2_estalon_receivers set state = 'blocked', is_on = false, updated_at = now() where id = s.receiver_id; end if;
  perform wholesale_v2._est_msg_mirror(p_id);
  return v;
end $$;

/* 80% of the people WhatsApp allows in a day: one task on the Desk, once a day. */
create or replace function wholesale_v2._est_msg_limit_reached(p_room jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare t text := 'WhatsApp: the number is close to its daily limit, ' || to_char(now() at time zone 'Asia/Beirut', 'DD Mon YYYY');
begin
  if exists (select 1 from desk.jobs j where j.title = t) then return; end if;
  insert into desk.jobs (title, owner_label, type, status, waiting_for, summary, summary_at, internal) values (t, 'OGGI', 'admin', 'waiting_on_hadi', 'Nothing today. If it happens often, ask Meta for a higher limit',
    'OGGI Services wrote to ' || (p_room ->> 'used') || ' people first in the last 24 hours. Meta allows ' || (p_room ->> 'limit') || '. "Your batch is ready" messages wait and go out by themselves as soon as there is room.', now(), true);
end $$;

/* The state of an app, told by the server function after it looked. */
create or replace function wholesale_v2.est_msg_app(p_app text, p_state text, p_info jsonb default '{}') returns void language sql security definer set search_path = '' as $$
  update wholesale_v2.v2_estalon_apps set state = coalesce(p_state, state), info = info || coalesce(p_info, '{}'), updated_at = now() where app = p_app $$;
create or replace function wholesale_v2.est_msg_apps() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('base', wholesale_v2._est_msg_base()) || jsonb_object_agg(a.app, jsonb_build_object('state', a.state, 'info', a.info, 'at', a.updated_at)) from wholesale_v2.v2_estalon_apps a $$;
/* The keys, for the server function only. */
create or replace function wholesale_v2.est_msg_key(p_name text) returns text language sql stable security definer set search_path = '' as $$
  select d.decrypted_secret from vault.decrypted_secrets d where d.name = p_name and p_name in ('estalon_messages_key', 'estalon_telegram_token', 'estalon_telegram_secret', 'estalon_wechat_appid', 'estalon_wechat_secret', 'estalon_wechat_token') limit 1 $$;
