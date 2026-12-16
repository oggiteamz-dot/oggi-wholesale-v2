-- 167 — Several mood boards, one picked for every batch; photos and links are really studied (Desk #914, Dec 16 2026)
--
-- Hadi: "I want them to be able to make multiple mood boards. And each batch they can set what mood board they want. They can put in a
-- rule that this mood board is for shoes, this mood board is for pants. So it's not that one is the active one. Instead there is the
-- main, but they choose which one they want per batch, and the main is the default choice."
--
--   * desk.sg_directions = the mood boards. is_main: exactly one per company. use_for: the rule ("Shoes", "Pants", any words).
--     "active" stays as a mirror of is_main, so nothing that still reads it breaks. The old "used for a place" tag (channel) is retired.
--   * aistudio.auto_jobs.direction_id + board: the board of that batch and a COPY of its look, taken when the batch is made. Changing, deleting
--     or replacing a board, or making another one Main, never changes a batch that exists.
--   * The image maker only reads text. Photos and links added to a board are therefore studied (aistudio-lab ?hook=board_study, Gemini) and
--     written down in sg_directions.look. Every photo / link says if it is used, still being studied, or could not be opened (sg_notes.study).
--     A batch made while its board is being studied waits for the study (at most 10 minutes).
--   * A board shapes the HERO only (slot worn / hero). Product images on grey, the shoe on the ground, colours and close-ups keep the
--     style guide. This now reaches Orca's website batches too.
-- The same functions serve the Desk's Style Guide tab and the Estalon app.

-- ---------------------------------------------------------------- 1. columns
alter table desk.sg_directions
  add column if not exists use_for       text not null default '',
  add column if not exists is_main       boolean not null default false,
  add column if not exists deleted_at    timestamptz,
  add column if not exists look          text not null default '',
  add column if not exists study_state   text not null default 'none' check (study_state in ('none', 'queued', 'running', 'done', 'failed')),
  add column if not exists study_rev     int not null default 0,
  add column if not exists study_tries   int not null default 0,
  add column if not exists study_photos  int not null default 0,
  add column if not exists study_error   text,
  add column if not exists study_at      timestamptz;
alter table desk.sg_notes
  add column if not exists study       text check (study in ('waiting', 'used', 'failed')),
  add column if not exists study_why   text,
  add column if not exists study_found int,
  add column if not exists study_pics  text[];
alter table aistudio.auto_jobs
  add column if not exists direction_id bigint references desk.sg_directions(id),
  add column if not exists board        jsonb;
comment on column desk.sg_directions.look is 'what Gemini learned from the photos and links of this board (167); the store''s own words stay in note';
comment on column aistudio.auto_jobs.board is 'copy of the batch''s mood board: id, name, use_for, text, pending (167). Never rewritten once pending is false';

-- ---------------------------------------------------------------- 2. moving over: who is Main
-- Turbo: the board that is on (Summer mood). Every other store: its main look. All other boards stay as ordinary boards.
update desk.sg_directions d set is_main = true
 where d.company = 'turbo' and d.active and d.channel = 'all' and not d.is_default
   and not exists (select 1 from desk.sg_directions x where x.company = d.company and x.is_main);
update desk.sg_directions d set is_main = true
 where d.is_default and not exists (select 1 from desk.sg_directions x where x.company = d.company and x.is_main);
update desk.sg_directions set use_for = 'Shoes' where name ilike 'shoes' and use_for = '';
-- a look that was already studied by hand goes to its own place
update desk.sg_directions set look = note, note = '', study_state = 'done', study_photos = 42, study_at = updated_at
 where note like 'GENERAL LOOK, taken from all 42 photos on the board.%';
update desk.sg_notes n set study = 'used', study_found = 42 from desk.sg_directions d
 where d.id = n.direction_id and n.link is not null and d.look like 'GENERAL LOOK, taken from all 42 photos%';
update desk.sg_directions set study_state = 'done', study_photos = 29, study_at = updated_at where company = 'turbo' and is_main and note like '%Use the 29 photos%';

drop index if exists desk.sg_one_active;
update desk.sg_directions set active = is_main, channel = 'all' where active <> is_main or channel <> 'all';
create unique index if not exists sg_one_main on desk.sg_directions (company) where is_main;

create or replace function desk._t_sg_active() returns trigger language plpgsql set search_path to 'desk', 'pg_temp' as $$
begin new.active := new.is_main; return new; end $$;
drop trigger if exists sg_active_mirror on desk.sg_directions;
create trigger sg_active_mirror before insert or update on desk.sg_directions for each row execute function desk._t_sg_active();

-- ---------------------------------------------------------------- 3. helpers
create or replace function desk._sg_set_main(p_company text, p_id bigint) returns void
language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
begin
  perform pg_advisory_xact_lock(hashtext('sg-main:' || p_company));
  update desk.sg_directions set is_main = false, updated_at = now() where company = p_company and is_main and id <> p_id;
  update desk.sg_directions set is_main = true, updated_at = now() where company = p_company and id = p_id and deleted_at is null and not is_main;
end $$;

-- every store has its main look, and always exactly one Main
create or replace function desk._sg_ensure_default(p_company text) returns bigint
language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
declare v bigint; cname text;
begin
  select id into v from desk.sg_directions where company = p_company and is_default;
  if v is null then
    perform pg_advisory_xact_lock(hashtext('sg-main:' || p_company));
    select id into v from desk.sg_directions where company = p_company and is_default;
  end if;
  if v is null then
    select name into cname from desk.companies where id = p_company;
    insert into desk.sg_directions (company, name, note, is_default, is_main, created_by, channel)
    values (p_company, coalesce(cname, p_company) || ' main look (our current style guide)',
            'The look we use today, from the client profile on the Desk.', true,
            not exists (select 1 from desk.sg_directions where company = p_company and is_main), 'OGGI', 'all')
    returning id into v;
  end if;
  if not exists (select 1 from desk.sg_directions where company = p_company and is_main) then perform desk._sg_set_main(p_company, v); end if;
  return v;
end $$;

create or replace function desk._sg_links(p_text text) returns setof text
language sql immutable set search_path to 'pg_temp' as $$
  select distinct rtrim(m[1], '.,;:!?)"''') from regexp_matches(coalesce(p_text, ''), '(https?://[^\s<>"]+)', 'g') m limit 5
$$;

-- something was added to (or taken off) a board: study it again
create or replace function desk._sg_study(p_dir bigint) returns void
language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
declare st text;
begin
  update desk.sg_directions set study_rev = study_rev + 1, study_tries = 0, study_error = null,
         study_at = case when study_state = 'running' then study_at else now() end,
         study_state = case when study_state = 'running' then 'running' else 'queued' end
   where id = p_dir and deleted_at is null returning study_state into st;
  if st = 'queued' then perform aistudio._kick('hook=board_study&board=' || p_dir); end if;
end $$;

create or replace function desk._t_sg_note_study() returns trigger
language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
begin
  if tg_op = 'INSERT' then
    if new.direction_id is not null and (new.link is not null or new.audio is not null) then perform desk._sg_study(new.direction_id); end if;
  elsif new.deleted and not old.deleted and new.direction_id is not null and (new.link is not null or new.audio is not null) then
    perform desk._sg_study(new.direction_id);
  end if;
  return null;
end $$;
drop trigger if exists sg_note_study on desk.sg_notes;
create trigger sg_note_study after insert or update of deleted on desk.sg_notes for each row execute function desk._t_sg_note_study();

create or replace function desk._t_sg_note_mark() returns trigger language plpgsql set search_path to 'desk', 'pg_temp' as $$
begin
  if new.direction_id is not null and new.study is null and (new.link is not null or new.audio is not null) then new.study := 'waiting'; end if;
  return new;
end $$;
drop trigger if exists sg_note_mark on desk.sg_notes;
create trigger sg_note_mark before insert on desk.sg_notes for each row execute function desk._t_sg_note_mark();

-- photos added on the Desk's own Style Guide tab arrive as uploads
create or replace function desk._t_sg_upload_study() returns trigger
language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
declare d bigint;
begin
  select x.id into d from desk.upload_batches b join desk.uploads u on u.id = b.upload_id join desk.sg_directions x on x.job_id = u.job_id and x.deleted_at is null
   where b.id = new.batch_id limit 1;
  if d is not null then perform desk._sg_study(d); end if;
  return null;
exception when others then return null;      -- never a reason to lose an upload
end $$;
drop trigger if exists sg_upload_study on desk.upload_files;
create trigger sg_upload_study after update of status on desk.upload_files for each row
  when (new.status = 'sent' and old.status is distinct from 'sent' and new.kind = 'image') execute function desk._t_sg_upload_study();

-- ---------------------------------------------------------------- 4. the boards, for both apps
create or replace function desk._sg_directions_json(p_company text) returns jsonb
language sql stable security definer set search_path to 'desk', 'pg_temp' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'note', case when d.is_default then '' else d.note end, 'active', d.is_main, 'is_main', d.is_main,
      'is_default', d.is_default, 'use_for', d.use_for, 'channel', 'all', 'look', d.look,
      'study', d.study_state, 'study_photos', d.study_photos, 'study_error', d.study_error,
      'job_id', d.job_id, 'created_by', d.created_by, 'created_at', d.created_at,
      'covers', coalesce((select jsonb_agg(u) from (
          select u from desk.sg_notes n cross join lateral unnest(case when n.study_pics is not null then n.study_pics when n.link ~* '\.(jpe?g|png|webp|gif|avif)(\?|$)' then array[n.link] end) u
           where n.direction_id = d.id and not n.deleted order by n.at desc limit 4) c), '[]'::jsonb),
      'files', coalesce((select count(*) from desk.uploads u join desk.upload_batches b on b.upload_id = u.id join desk.upload_files f on f.batch_id = b.id
                          where d.job_id is not null and u.job_id = d.job_id and f.status = 'sent'), 0),
      'notes', (select count(*) from desk.sg_notes n where n.direction_id = d.id and not n.deleted))
    order by d.is_main desc, d.is_default desc, d.created_at desc), '[]'::jsonb)
  from desk.sg_directions d where d.company = p_company and d.deleted_at is null
$$;

drop function if exists public.sg_direction_new(text, text, text, boolean, text, text);
create function public.sg_direction_new(p_token text, p_name text, p_note text default '', p_activate boolean default false, p_company text default null,
                                        p_channel text default 'all', p_use_for text default '') returns jsonb
language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
declare w record; did bigint; jid bigint; cname text; raw text := btrim(coalesce(p_name, '')); nm text; bid text; rule text := left(btrim(coalesce(p_use_for, '')), 60); l text;
begin
  select * into w from desk._sg_who(p_token, p_company);
  if raw = '' then raise exception 'need_name'; end if;
  -- a link pasted as the name is a reference, not a name
  nm := left(btrim(regexp_replace(raw, 'https?://\S+', '', 'g')), 80);
  if nm = '' then nm := case when raw ~* '(pin\.it|pinterest\.)' then 'Pinterest board' else 'New mood board' end; end if;
  perform desk._sg_ensure_default(w.company);
  select name into cname from desk.companies where id = w.company;
  select x.id into bid from desk.brands x where x.company_id = w.company order by x.is_default desc, x.sort limit 1;
  insert into desk.jobs (title, owner_label, company, brand, type, status, requested_by, summary, summary_at, waiting_for, where_text, private, updated_at)
  values ('Style Guide · ' || cname || ' · mood board: ' || nm, cname, w.company, bid, 'style_ref', 'done', case when w.is_team then null else w.user_id end,
          'Mood board "' || nm || '" made by ' || w.name || ' on the Style Guide tab' || case when rule <> '' then ' (for ' || rule || ')' else '' end ||
          '. Not a task: its photos, links and notes are the references for batches that use this board.', now(), '', 'Style Guide tab', false, now())
  returning id into jid;
  insert into desk.history(job_id, by_name, kind, status, note)
  values (jid, w.name, 'status', 'done', 'New mood board on the Style Guide tab: ' || nm || case when coalesce(btrim(p_note),'') <> '' then ' — ' || btrim(p_note) else '' end);
  insert into desk.sg_directions(company, name, note, job_id, created_by, channel, use_for)
  values (w.company, nm, btrim(coalesce(p_note, '')), jid, w.name, 'all', rule) returning id into did;
  if coalesce(p_activate, false) then perform desk._sg_set_main(w.company, did); end if;
  for l in select desk._sg_links(raw || ' ' || coalesce(p_note, '')) loop
    insert into desk.sg_notes(company, user_id, by_name, direction_id, text, link) values (w.company, w.user_id, w.name, did, '', l);
  end loop;
  return jsonb_build_object('ok', true, 'id', did, 'job_id', jid, 'directions', desk._sg_directions_json(w.company));
end $$;

drop function if exists public.sg_direction_edit(text, bigint, text, text, text, text);
create function public.sg_direction_edit(p_token text, p_id bigint, p_name text, p_note text, p_company text default null, p_channel text default null,
                                         p_use_for text default null) returns jsonb
language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
declare w record; d desk.sg_directions; ok boolean; l text;
begin
  select * into w from desk._sg_who(p_token, p_company);
  select * into d from desk.sg_directions where id = p_id and company = w.company and deleted_at is null;
  if d.id is null then raise exception 'not_found'; end if;
  update desk.sg_directions set name = coalesce(nullif(left(btrim(coalesce(p_name,'')),80),''), name), note = btrim(coalesce(p_note, note)),
         use_for = left(btrim(coalesce(p_use_for, use_for)), 60), updated_at = now()
   where id = p_id and (not is_default or w.is_team);
  ok := found;
  if ok and p_note is not null then
    for l in select x from desk._sg_links(p_note) x where not exists (select 1 from desk.sg_notes n where n.direction_id = d.id and n.link = x and not n.deleted) loop
      insert into desk.sg_notes(company, user_id, by_name, direction_id, text, link) values (w.company, w.user_id, w.name, d.id, '', l);
    end loop;
  end if;
  return jsonb_build_object('ok', ok, 'directions', desk._sg_directions_json(w.company));
end $$;

-- "make this the Main board". (An app that was not updated yet still calls it a switch: on = Main, off = back to the main look.)
create or replace function public.sg_direction_toggle(p_token text, p_id bigint, p_on boolean, p_company text default null) returns jsonb
language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
declare w record; dflt bigint; d desk.sg_directions; to_id bigint;
begin
  select * into w from desk._sg_who(p_token, p_company);
  select * into d from desk.sg_directions where id = p_id and company = w.company and deleted_at is null;
  if d.id is null then raise exception 'not_found'; end if;
  dflt := desk._sg_ensure_default(w.company);
  to_id := case when p_on then d.id when d.is_main then dflt end;
  if to_id is not null then
    perform desk._sg_set_main(w.company, to_id);
    insert into desk.history(job_id, by_name, kind, note)
    select d.job_id, w.name, 'update', 'Style Guide: "' || d.name || '" is ' || case when p_on then 'now the Main mood board' else 'no longer the Main mood board' end where d.job_id is not null;
  end if;
  return jsonb_build_object('ok', true, 'directions', desk._sg_directions_json(w.company));
end $$;

create or replace function public.sg_direction_delete(p_token text, p_id bigint, p_company text default null) returns jsonb
language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
declare w record; d desk.sg_directions;
begin
  select * into w from desk._sg_who(p_token, p_company);
  select * into d from desk.sg_directions where id = p_id and company = w.company and deleted_at is null;
  if d.id is null then raise exception 'not_found'; end if;
  if d.is_default then raise exception 'main_look_stays'; end if;
  if d.is_main then perform desk._sg_set_main(w.company, desk._sg_ensure_default(w.company)); end if;
  update desk.sg_directions set deleted_at = now(), is_main = false, updated_at = now() where id = d.id;    -- kept, so batches that used it still say its name
  insert into desk.history(job_id, by_name, kind, note) select d.job_id, w.name, 'update', 'Style Guide: mood board "' || d.name || '" deleted' where d.job_id is not null;
  return jsonb_build_object('ok', true, 'directions', desk._sg_directions_json(w.company));
end $$;

-- "study it again" (after a failure)
create or replace function public.sg_direction_study(p_token text, p_id bigint, p_company text default null) returns jsonb
language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
declare w record;
begin
  select * into w from desk._sg_who(p_token, p_company);
  if not exists (select 1 from desk.sg_directions where id = p_id and company = w.company and deleted_at is null and study_state = 'failed') then raise exception 'not_found'; end if;
  update desk.sg_notes set study = 'waiting', study_why = null where direction_id = p_id and not deleted and study = 'failed';
  perform desk._sg_study(p_id);
  return jsonb_build_object('ok', true, 'directions', desk._sg_directions_json(w.company));
end $$;

do $mig$
declare d text; a text; b text;
begin
  -- a link typed inside a note is a link too
  d := pg_get_functiondef('public.sg_note(text,bigint,bigint,text,text,text,text,text)'::regprocedure);
  a := $a$declare w record; nid bigint;$a$;
  b := $b$declare w record; nid bigint; l text; ln text := nullif(btrim(coalesce(p_link,'')),'');$b$;
  if strpos(d, a) = 0 then raise exception '167: sg_note (declare) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$d.id = p_direction and d.company = w.company)$a$;
  b := $b$d.id = p_direction and d.company = w.company and d.deleted_at is null)$b$;
  if strpos(d, a) = 0 then raise exception '167: sg_note (board) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$p_mime, nullif(btrim(coalesce(p_link,'')),''))$a$;
  b := $b$p_mime, ln)$b$;
  if strpos(d, a) = 0 then raise exception '167: sg_note (link) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$  return jsonb_build_object('ok', true, 'id', nid);$a$;
  b := $b$  if p_direction is not null then
    for l in select x from desk._sg_links(p_text) x where x is distinct from ln loop   -- 167
      insert into desk.sg_notes(company, user_id, by_name, direction_id, text, link) values (w.company, w.user_id, w.name, p_direction, '', l);
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'id', nid);$b$;
  if strpos(d, a) = 0 then raise exception '167: sg_note (return) is not as expected'; end if;
  execute replace(d, a, b);

  d := pg_get_functiondef('public.sg_notes(text,bigint,bigint,text)'::regprocedure);
  a := $a$'mine', n.user_id = w.user_id)$a$;
  b := $b$'mine', n.user_id = w.user_id, 'study', n.study, 'study_why', n.study_why, 'found', n.study_found, 'pics', to_jsonb(n.study_pics))$b$;
  if strpos(d, a) = 0 then raise exception '167: sg_notes is not as expected'; end if;
  execute replace(d, a, b);

  d := pg_get_functiondef('public.sg_upload_start(text,bigint,integer)'::regprocedure);
  a := $a$where id = p_direction and company = u.company;$a$;
  b := $b$where id = p_direction and company = u.company and deleted_at is null;$b$;
  if strpos(d, a) = 0 then raise exception '167: sg_upload_start is not as expected'; end if;
  execute replace(d, a, b);

  -- the Desk worker: Main, unless the request names another board; every board is listed with its rule
  d := pg_get_functiondef('desk.style_guide_for(text)'::regprocedure);
  a := $a$where company = p_company and active order by (channel = 'all') desc, updated_at desc limit 1;$a$;
  b := $b$where company = p_company and is_main limit 1;$b$;
  if strpos(d, a) = 0 then raise exception '167: style_guide_for (main) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$'rule', 'Follow the ACTIVE direction as the primary visual guide.$a$;
  b := $b$'rule', 'The client keeps several MOOD BOARDS (mood_boards). Use the MAIN one (active_direction) unless the request names another board; its "use_for" says what a board is meant for. A mood board shapes the HERO image only: product images on grey, shoes on the ground, colours and close-ups keep their own rules. "look" is what was learned from its photos and links. Follow the board as the primary visual guide for the hero.$b$;
  if strpos(d, a) = 0 then raise exception '167: style_guide_for (rule) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$'note', act.note, 'is_default', act.is_default,$a$;
  b := $b$'note', act.note, 'look', act.look, 'use_for', act.use_for, 'is_default', act.is_default,$b$;
  if strpos(d, a) = 0 then raise exception '167: style_guide_for (look) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$    'profile_client',$a$;
  b := $b$    'mood_boards', (select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'is_main', m.is_main, 'use_for', m.use_for, 'note', case when m.is_default then '' else m.note end, 'look', m.look) order by m.is_main desc, m.id)
        from desk.sg_directions m where m.company = p_company and m.deleted_at is null),
    'profile_client',$b$;
  if strpos(d, a) = 0 then raise exception '167: style_guide_for (boards) is not as expected'; end if;
  execute replace(d, a, b);
end $mig$;

-- ---------------------------------------------------------------- 5. the board of a batch
-- what a board says, in words (the image maker reads nothing else)
create or replace function aistudio._board_copy(p_dir bigint) returns jsonb
language plpgsql stable security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare d desk.sg_directions; t text := ''; nt text;
begin
  select * into d from desk.sg_directions where id = p_dir;
  if d.id is null then return null; end if;
  if not d.is_default and btrim(d.note) <> '' then t := t || E'\nIn the client''s own words: ' || btrim(regexp_replace(d.note, 'https?://\S+', '', 'g')); end if;
  select string_agg('- ' || x, E'\n' order by at) into nt from (
    select n.at, btrim(regexp_replace(coalesce(n.text, ''), 'https?://\S+', '', 'g') || ' ' || coalesce(n.transcript, '')) x from desk.sg_notes n
     where n.direction_id = d.id and not n.deleted and coalesce(n.text, '') <> 'Mood board photo' order by n.at desc limit 25) q where length(x) > 2;
  if nt is not null then t := t || E'\nThe client''s notes:\n' || nt; end if;
  if btrim(d.look) <> '' then t := t || E'\nThe look, learned from the photos on the board:\n' || btrim(d.look); end if;
  return jsonb_build_object('id', d.id, 'name', case when d.is_default then 'Main look' else d.name end, 'use_for', d.use_for, 'is_default', d.is_default,
    'text', t, 'pending', d.study_state in ('queued', 'running') and d.deleted_at is null, 'at', now());
end $$;

create or replace function aistudio._board_company(p_wid text, p_client text) returns text
language sql stable security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
  select coalesce((select l.company from wholesale_v2.v2_desk_links l where l.wid = coalesce(p_wid, case when p_client like 'wh:%' then substr(p_client, 4) end)), aistudio._company_of(p_client))
$$;

-- every batch gets its board the moment it is made: the one that was picked, otherwise Main
create or replace function aistudio._t_job_board() returns trigger
language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare co text;
begin
  if new.direction_id is null then
    co := aistudio._board_company(new.wid, new.client);
    if co is not null and exists (select 1 from desk.companies where id = co) then
      perform desk._sg_ensure_default(co);
      select id into new.direction_id from desk.sg_directions where company = co and is_main;
    end if;
  end if;
  if new.direction_id is not null then new.board := aistudio._board_copy(new.direction_id); end if;
  return new;
exception when others then return new;       -- a look is never a reason to lose a batch
end $$;
drop trigger if exists job_board on aistudio.auto_jobs;
create trigger job_board before insert on aistudio.auto_jobs for each row execute function aistudio._t_job_board();

-- the batch's own copy. Taken again only while the board was still being studied when the batch was made.
create or replace function aistudio._job_board(p_job bigint) returns jsonb
language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare b jsonb; d bigint;
begin
  select board, direction_id into b, d from aistudio.auto_jobs where id = p_job;
  if d is not null and (b is null or coalesce((b->>'pending')::boolean, false)) then
    b := aistudio._board_copy(d);
    update aistudio.auto_jobs set board = b where id = p_job;
  end if;
  return b;
end $$;

create or replace function aistudio._board_text(p_board jsonb) returns text
language sql immutable set search_path to 'pg_temp' as $$
  select case when btrim(coalesce(p_board->>'text', '')) = '' then '' else
    E'\n\nMOOD BOARD FOR THIS BATCH — "' || (p_board->>'name') || '"' || case when coalesce(p_board->>'use_for', '') <> '' then ' (made for: ' || (p_board->>'use_for') || ')' else '' end ||
    E'. The client picked it. It is for THE HERO ONLY: the one image in slot `worn` (or `hero`).\n' ||
    E'- In that image the board decides the place, light, colours around the item, mood, camera feel, pose idea, props and styling; there it replaces the style guide''s menu of places and its mood. Make a different scene inside this look for every item.\n' ||
    E'- In that image these stay as the style guide says, whatever the board shows: the item exactly as photographed, the item large and fully readable, where the frame starts and ends for this kind of item, a real person wearing it (cast rule), eyes looking away from the camera, tops untucked, the aspect ratio, no text or other brands'' logos.\n' ||
    E'- EVERY OTHER IMAGE (`main`, `colour`, `closeup`, `colours` and any other slot) is written exactly as if this board did not exist: same grey, same direction, shoe on the ground, same light, same crops. Never carry the board''s place, light or colours into them. The list of images does not change.\n' ||
    'THE BOARD:' || (p_board->>'text') end
$$;

drop function if exists aistudio.live_style_text(text, text);
create function aistudio.live_style_text(p_wid text, p_channel text default null, p_board jsonb default null) returns text
language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare co text; out text := ''; s text; yes text; no text; ny int; nn int; fixed boolean; bt text;
begin
  select company into co from wholesale_v2.v2_desk_links where wid = p_wid;
  if co is null then return aistudio._board_text(p_board); end if;
  if p_board is null then     -- a caller without a batch: Main
    select aistudio._board_copy(id) into p_board from desk.sg_directions where company = co and is_main;
  end if;
  bt := aistudio._board_text(p_board);
  select coalesce(bool_or(x.fixed_set or x.auto_live), false) into fixed from aistudio.auto_settings x where x.client = 'wh:' || p_wid;
  foreach s in array array['mood', 'poses', 'faces', 'multicolour'] loop
    continue when fixed and s = 'multicolour';     -- these stores have no image with all colours together
    select count(*) filter (where v.vote = 1), count(*) filter (where v.vote = -1),
           left(string_agg(distinct case when v.vote = 1 then coalesce(nullif(i.label, ''), i.grp) ||
                case when s = 'poses' and i.meta ? 'how' then ' (' || (i.meta->>'how') || ')' else '' end ||
                case when s <> 'faces' and coalesce(i.grp, '') <> '' and coalesce(i.label, '') <> '' then ' [' || i.grp || ']' else '' end end, '; '), 1800),
           left(string_agg(distinct case when v.vote = -1 then coalesce(nullif(i.label, ''), i.grp) end, '; '), 600)
      into ny, nn, yes, no
      from desk.sg_votes v join desk.sg_items i on i.id = v.item_id join desk.sg_sets st on st.id = i.set_id
     where v.company = co and st.section = s;
    if coalesce(ny, 0) + coalesce(nn, 0) > 0 then
      out := out || E'\n' || upper(s) || case when s = 'faces' then ' (LOOK ONLY — never copy a real face)' else '' end ||
             ' — liked (' || ny || '): ' || coalesce(yes, '-') || '. Avoid (' || nn || '): ' || coalesce(no, '-') || '.';
    end if;
  end loop;
  if out <> '' then
    out := E'\n\nLIVE STYLE GUIDE — what this client picked on its Style Guide tab (Desk / Estalon app). ' ||
      case when fixed then 'For THE HERO ONLY (slot `worn`): choose its mood, pose and kind of person from these picks, inside the style guide''s rules. Every other image is written exactly as the style guide says, as if these picks did not exist.'
           else 'Follow it on top of the style guide; where they disagree the client''s picks win, but every product rule still applies.' end ||
      case when bt <> '' then ' Where a pick and the mood board disagree, the mood board wins in the hero.' else '' end || out;
  end if;
  return out || bt;
end $$;

do $mig$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('aistudio._t_plan_style()'::regprocedure);
  a := $a$declare w text; ch text; t text; lv boolean;$a$;
  b := $b$declare w text; ch text; t text; lv boolean; jb bigint; bd jsonb;$b$;
  if strpos(d, a) = 0 then raise exception '167: _t_plan_style (declare) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$      into w, ch, lv
      from$a$;
  b := $b$, a.id into w, ch, lv, jb
      from$b$;
  if strpos(d, a) = 0 then raise exception '167: _t_plan_style (into) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$    if lv and coalesce(ch, 'store') = 'store' then
      new.plan_meta := new.plan_meta || jsonb_build_object('extra', '');$a$;
  b := $b$    bd := aistudio._job_board(jb);      -- 167: the mood board of THIS batch
    new.plan_meta := new.plan_meta || jsonb_build_object('board', bd->'id');
    if lv and coalesce(ch, 'store') = 'store' then
      new.plan_meta := new.plan_meta || jsonb_build_object('extra', ltrim(aistudio._board_text(bd), E'\n'));$b$;
  if strpos(d, a) = 0 then raise exception '167: _t_plan_style (website) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$coalesce(aistudio.live_style_text(w, ch), '')$a$;
  b := $b$coalesce(aistudio.live_style_text(w, ch, bd), '')$b$;
  if strpos(d, a) = 0 then raise exception '167: _t_plan_style (text) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$      if t <> '' then
        new.plan_meta := jsonb_set(new.plan_meta, '{extra}', to_jsonb(coalesce(new.plan_meta->>'extra', '') || t));
      end if;
    end if;$a$;
  b := $b$      if t <> '' then
        new.plan_meta := jsonb_set(new.plan_meta, '{extra}', to_jsonb(coalesce(new.plan_meta->>'extra', '') || t));
      end if;
    elsif aistudio._board_text(bd) <> '' then      -- 167: a client without a store place (photos sent on the Desk)
      new.plan_meta := jsonb_set(new.plan_meta, '{extra}', to_jsonb(coalesce(new.plan_meta->>'extra', '') || aistudio._board_text(bd)));
    end if;$b$;
  if strpos(d, a) = 0 then raise exception '167: _t_plan_style (desk) is not as expected'; end if;
  execute replace(d, a, b);

  -- the app sends the board with the first product of a batch
  d := pg_get_functiondef('wholesale_v2.v2_estalon_add_item(text,jsonb,text)'::regprocedure);
  a := $a$  code text; gender text; info text; key text; existing aistudio.auto_items; dy text; price text;$a$;
  b := $b$  code text; gender text; info text; key text; existing aistudio.auto_items; dy text; price text; bid bigint; bname text;$b$;
  if strpos(d, a) = 0 then raise exception '167: v2_estalon_add_item (declare) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$    lk := wholesale_v2._desk_link(w);
$a$;
  b := $b$    lk := wholesale_v2._desk_link(w);
    if coalesce(p_item->>'board', '') <> '' then     -- 167: only a board of this store (one deleted a moment ago still counts: it was picked)
      select sd.id into bid from desk.sg_directions sd where sd.id::text = p_item->>'board' and sd.company = (select x.company from v2_desk_links x where x.wid = w);
      if bid is null then raise exception 'bad_board'; end if;
    end if;
$b$;
  if strpos(d, a) = 0 then raise exception '167: v2_estalon_add_item (board) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$(desk_job, client, source, wid, status, app_key, channel, dest)$a$;
  b := $b$(desk_job, client, source, wid, status, app_key, direction_id, channel, dest)$b$;
  if strpos(d, a) = 0 then raise exception '167: v2_estalon_add_item (insert) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$'wholesale', w, 'open', p_batch_key,$a$;
  b := $b$'wholesale', w, 'open', p_batch_key, bid,$b$;
  if strpos(d, a) = 0 then raise exception '167: v2_estalon_add_item (values) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$    returning * into aj;
$a$;
  b := $b$    returning * into aj;
    update desk.history h set note = h.note || ' Mood board: ' || (aj.board->>'name') || '.' where h.job_id = jid and h.kind = 'created' and aj.board ? 'name';
$b$;
  if strpos(d, a) = 0 then raise exception '167: v2_estalon_add_item (note) is not as expected'; end if;
  execute replace(d, a, b);

  d := pg_get_functiondef('wholesale_v2.v2_estalon_batches(integer)'::regprocedure);
  a := $a$'wa', a.dest->>'wa',$a$;
  b := $b$'wa', a.dest->>'wa', 'board', case when a.board ? 'name' then jsonb_build_object('id', a.direction_id, 'name', a.board->>'name', 'use_for', a.board->>'use_for', 'pending', a.board->'pending') end,$b$;
  if strpos(d, a) = 0 then raise exception '167: v2_estalon_batches is not as expected'; end if;
  execute replace(d, a, b);
end $mig$;

-- ---------------------------------------------------------------- 6. who may call what
revoke all on function desk._sg_set_main(text, bigint), desk._sg_links(text), desk._sg_study(bigint), desk._t_sg_active(), desk._t_sg_note_study(), desk._t_sg_note_mark(),
  desk._t_sg_upload_study(), aistudio._board_copy(bigint), aistudio._board_company(text, text), aistudio._t_job_board(), aistudio._job_board(bigint),
  aistudio._board_text(jsonb), aistudio.live_style_text(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.sg_direction_new(text, text, text, boolean, text, text, text), public.sg_direction_edit(text, bigint, text, text, text, text, text),
  public.sg_direction_toggle(text, bigint, boolean, text), public.sg_direction_delete(text, bigint, text), public.sg_direction_study(text, bigint, text) to anon, authenticated;
