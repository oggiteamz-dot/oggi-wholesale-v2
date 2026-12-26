-- 210 — Estalon posts to Instagram, Facebook and TikTok (E3, Desk #1142, Dec 26 2026)
-- Posting only: no comments, no messages, no statistics.
--   v2_social_settings   one row per company: "Post everything I approve", caption language, which way it posts
--   v2_social_accounts   the connected accounts. A key is never here: only the id of a Vault secret
--   v2_social_connects   a connection on its way (one use, one hour)
--   v2_social_media      the clean copy of a made image in the shape of the place, WITHOUT the item code
--   v2_social_posts      one post; v2_social_sends = that post on one account. One row per post and account, so nothing goes out twice
-- Everything stays behind v2_estalon_prefs.connected (made by e-00_places). The function estalon-social does the posting.
-- Rules kept by the database itself: nobody else's company, only approved images, and a post a person approved.

create table if not exists wholesale_v2.v2_social_settings (
  wid text primary key,
  auto_post boolean not null default false, auto_since timestamptz,
  lang text not null default 'en' check (lang in ('en', 'ar', 'both')),
  route text not null default 'service' check (route in ('service', 'meta', 'practice')),
  service_ref text, updated_at timestamptz not null default now(), updated_by text);

create table if not exists wholesale_v2.v2_social_accounts (
  id bigint generated always as identity primary key,
  wid text not null, place text not null check (place in ('instagram', 'facebook', 'tiktok')),
  route text not null check (route in ('service', 'meta', 'practice')),
  ref text not null, page_ref text, name text not null default '', picture text, secret uuid,
  expires_at timestamptz, status text not null default 'on' check (status in ('on', 'again', 'off')),
  connected_by text, synced_at timestamptz not null default now(), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (wid, route, place, ref));

create table if not exists wholesale_v2.v2_social_connects (
  code_hash text primary key, wid text not null, place text not null, route text not null, by_name text,
  created_at timestamptz not null default now(), used_at timestamptz);

create table if not exists wholesale_v2.v2_social_media (
  run bigint not null, shape text not null check (shape in ('feed', 'story')),
  wid text not null, url text not null, url45 text, w int, h int, how text, created_at timestamptz not null default now(),
  primary key (run, shape));

create table if not exists wholesale_v2.v2_social_posts (
  id bigint generated always as identity primary key,
  wid text not null, auto_job bigint, auto_item bigint not null, code text not null, once text not null,
  shape text not null check (shape in ('feed', 'story', 'reel')), runs bigint[] not null default '{}', video jsonb, media jsonb not null default '[]'::jsonb,
  caption text, lang text not null default 'en',
  status text not null check (status in ('preparing', 'waiting', 'ready', 'posting', 'posted', 'partly', 'failed', 'cancelled')),
  ask boolean not null default false, note text, post_at timestamptz not null default now(), auto boolean not null default false,
  made_by text, approved_by text, approved_at timestamptz, feed_post bigint, err text, tries int not null default 0, claimed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), posted_at timestamptz,
  unique (wid, once));
create index if not exists v2_social_posts_wid on wholesale_v2.v2_social_posts (wid, id desc);
create index if not exists v2_social_posts_open on wholesale_v2.v2_social_posts (post_at) where status in ('preparing', 'ready', 'posting');
create index if not exists v2_social_posts_feed on wholesale_v2.v2_social_posts (feed_post) where feed_post is not null;

create table if not exists wholesale_v2.v2_social_sends (
  id bigint generated always as identity primary key,
  post_id bigint not null references wholesale_v2.v2_social_posts(id) on delete cascade,
  account_id bigint not null references wholesale_v2.v2_social_accounts(id),
  place text not null, route text not null,
  status text not null default 'waiting' check (status in ('waiting', 'sending', 'sent', 'draft', 'failed', 'cancelled')),
  step text not null default '', ref jsonb not null default '{}'::jsonb, round int not null default 1, tries int not null default 0,
  url text, err text, claimed_at timestamptz, next_at timestamptz not null default now(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (post_id, account_id));
create index if not exists v2_social_sends_open on wholesale_v2.v2_social_sends (next_at) where status in ('waiting', 'sending');

alter table wholesale_v2.v2_social_settings enable row level security;      -- no policies: only the functions below
alter table wholesale_v2.v2_social_accounts enable row level security;
alter table wholesale_v2.v2_social_connects enable row level security;
alter table wholesale_v2.v2_social_media enable row level security;
alter table wholesale_v2.v2_social_posts enable row level security;
alter table wholesale_v2.v2_social_sends enable row level security;
revoke all on wholesale_v2.v2_social_settings, wholesale_v2.v2_social_accounts, wholesale_v2.v2_social_connects, wholesale_v2.v2_social_media,
  wholesale_v2.v2_social_posts, wholesale_v2.v2_social_sends from public, anon, authenticated;

-- the test stores post to a practice account: the whole way is real, only nothing is posted
insert into wholesale_v2.v2_social_settings (wid, route, updated_by)
select w.wid, 'practice', 'E3' from wholesale_v2.v2_wholesalers w where w.wid in ('hadi-test', 'v3-test', 'oak', 'sequoia') on conflict (wid) do nothing;

-- ---------------------------------------------------------------- who may use it
create or replace function wholesale_v2._soc_on(p_wid text) returns boolean language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare r boolean;
begin
  if p_wid is null or to_regclass('wholesale_v2.v2_estalon_prefs') is null then return false; end if;
  execute 'select connected from wholesale_v2.v2_estalon_prefs where wid = $1' into r using p_wid;
  return coalesce(r, false);
end $$;
create or replace function wholesale_v2._soc_wid() returns text language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _est_wid();
begin
  if w is null or coalesce(v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if not _soc_on(w) then raise exception 'not_on'; end if;
  return w;
end $$;
create or replace function wholesale_v2._soc_me() returns text language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select coalesce((select nullif(p.actor_label, '') from v2_user_profiles p where p.id = auth.uid()), 'Estalon app') $$;
create or replace function wholesale_v2._soc_route(p_wid text, p_place text) returns text language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  -- TikTok refuses an app that is only for our own accounts, so it always goes through the service
  select case when s.route = 'practice' then 'practice' when s.route = 'meta' and p_place <> 'tiktok' then 'meta' else 'service' end
    from (select coalesce((select route from v2_social_settings where wid = p_wid), 'service') as route) s $$;
create or replace function wholesale_v2._soc_can(p_wid text, p_place text) returns boolean language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select case _soc_route(p_wid, p_place) when 'practice' then true
    when 'meta' then (select count(*) from vault.secrets where name in ('social_meta_app_id', 'social_meta_app_secret')) = 2
    else exists (select 1 from vault.secrets where name = 'social_postzen_key') end $$;

-- ---------------------------------------------------------------- the mock page on the Desk (desk.feeds): the same post, to approve and move there
create or replace function wholesale_v2._soc_feed(p_wid text) returns bigint language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp' as $$
declare c text; f bigint; j bigint; test boolean;
begin
  select coalesce(nullif(brand, ''), name) into c from v2_wholesalers where wid = p_wid;
  if c is null then return null; end if;
  perform pg_advisory_xact_lock(hashtext('soc-feed:' || lower(c)));
  select id into f from desk.feeds where lower(client) = lower(c);
  if f is not null then return f; end if;
  test := _soc_route(p_wid, 'instagram') = 'practice';
  insert into desk.jobs (title, owner_label, type, status, private, where_text, summary, summary_at, waiting_for)
  values ('Approval page · ' || c, c, 'approval', 'in_progress', test, 'Hadi''s Desk › Approval › ' || c, 'Posts made in Estalon show up here before they go out.', now(), '') returning id into j;
  insert into desk.feeds (client, job_id, token, name, handle, lang)
  values (c, j, encode(gen_random_bytes(18), 'hex'), c, lower(regexp_replace(c, '[^A-Za-z0-9_.]+', '', 'g')), 'en') returning id into f;
  insert into desk.history (job_id, by_name, kind, status, note) values (j, 'Estalon', 'created', 'in_progress', 'Opened the approval page for ' || c);
  return f;
end $$;

create or replace function wholesale_v2._soc_to_feed(p_post bigint) returns void language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare p v2_social_posts; f bigint; k bigint; fs jsonb; pl text[];
begin
  select * into p from v2_social_posts where id = p_post;
  if p.id is null or p.status = 'cancelled' then return; end if;
  f := coalesce((select feed_id from desk.feed_posts where id = p.feed_post), _soc_feed(p.wid));
  if f is null then return; end if;
  select jsonb_agg(jsonb_build_object('id', 'est' || p.id || '-' || o, 'kind', m->>'kind', 'thumb', case when m->>'kind' = 'video' then coalesce(m->>'cover', '') else m->>'url' end,
           'url', m->>'url', 'w', m->'w', 'h', m->'h', 'name', p.code) order by o) into fs from jsonb_array_elements(p.media) with ordinality t(m, o);
  select array_agg(distinct case s.place when 'instagram' then 'ig' when 'facebook' then 'fb' else 'tt' end) into pl from v2_social_sends s where s.post_id = p.id;
  if p.feed_post is null then
    update desk.feed_posts set pos = pos + 1 where feed_id = f and not live;
    insert into desk.feed_posts (feed_id, local_id, pos, platforms, caption, planned, files, status, decided_by, decided_at)
    values (f, 'est-' || p.id, 0, coalesce(pl, '{ig}'), left(coalesce(p.caption, ''), 2200), (p.post_at at time zone 'Asia/Beirut')::date, coalesce(fs, '[]'::jsonb),
            case when p.approved_at is null then 'pending' else 'approved' end, p.approved_by, p.approved_at) returning id into k;
    update v2_social_posts set feed_post = k where id = p.id;
    insert into desk.feed_events (feed_id, post_id, by_name, side, kind) values (f, k, coalesce(p.made_by, 'Estalon'), 'team', 'add');
  end if;
  if p.ask then update desk.feeds set shared_at = now(), locked = false, approved_at = null where id = f; perform desk._feed_status(f, coalesce(p.made_by, 'Estalon'));
  else perform desk._feed_refresh(f); end if;
end $$;

-- what is decided or moved on the mock page counts here too. It may never stop the Desk.
create or replace function wholesale_v2._t_soc_feed() returns trigger language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare t timestamptz;
begin
  if tg_op = 'DELETE' then
    update v2_social_posts set status = 'cancelled', updated_at = now() where feed_post = old.id and status in ('preparing', 'waiting', 'ready');
    return null;
  end if;
  if new.status is distinct from old.status then
    if new.status = 'approved' then
      update v2_social_posts set status = 'ready', note = null, approved_by = coalesce(new.decided_by, 'Approval page'), approved_at = now(), updated_at = now() where feed_post = new.id and status = 'waiting';
    else      -- a change asked, or the approval taken back: it waits again, unless it is already on its way
      update v2_social_posts set status = 'waiting', ask = true, note = nullif(new.note, ''), approved_by = null, approved_at = null, updated_at = now() where feed_post = new.id and status in ('ready', 'waiting');
    end if;
  end if;
  if new.planned is distinct from old.planned and new.planned is not null then
    select (new.planned + (p.post_at at time zone 'Asia/Beirut')::time) at time zone 'Asia/Beirut' into t from v2_social_posts p where p.feed_post = new.id;
    update v2_social_posts set post_at = greatest(t, now() + interval '2 minutes'), updated_at = now() where feed_post = new.id and status in ('waiting', 'ready') and t is not null;
  end if;
  return null;
exception when others then return null;
end $$;
create or replace trigger soc_feed after update of status, planned on desk.feed_posts for each row when (new.local_id like 'est-%') execute function wholesale_v2._t_soc_feed();
create or replace trigger soc_feed_gone after delete on desk.feed_posts for each row when (old.local_id like 'est-%') execute function wholesale_v2._t_soc_feed();

-- ---------------------------------------------------------------- what the app asks
-- images of a product that may be posted: approved, the newest version, in the order of the product
create or replace function wholesale_v2._soc_runs(p_item bigint) returns table (run bigint, slot text, url text, path text, coded boolean, ok boolean) language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select r.id, r.slot, r.pub_path, r.out_path, r.coded_path is not null, f.status = 'approved'
    from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
   where r.auto_item = p_item and r.pub_path is not null and f.status not in ('replaced', 'removed')
   order by array_position(array['hero', 'worn', 'main', 'creative', 'colours', 'closeup', 'colour'], r.slot) nulls last, coalesce(f.first_id, f.id), r.id $$;

create or replace function wholesale_v2._soc_post_json(p wholesale_v2.v2_social_posts) returns jsonb language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select jsonb_build_object('id', p.id, 'code', p.code, 'item', p.auto_item, 'batch', p.auto_job, 'shape', p.shape, 'caption', p.caption, 'status', p.status, 'at', p.post_at, 'ask', p.ask, 'note', p.note,
    'auto', p.auto, 'by', p.made_by, 'approved_by', p.approved_by, 'err', p.err, 'media', p.media,
    'photo', coalesce(p.media->0->>'cover', p.media->0->>'url', (select r.pub_path from aistudio.runs r where r.id = p.runs[1])), 'n', greatest(jsonb_array_length(p.media), cardinality(p.runs)),
    'sends', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'place', s.place, 'name', a.name, 'status', s.status, 'url', s.url, 'err', s.err, 'practice', s.route = 'practice') order by s.id), '[]'::jsonb)
                from v2_social_sends s join v2_social_accounts a on a.id = s.account_id where s.post_id = p.id)) $$;

create or replace function wholesale_v2.v2_social_home() returns jsonb language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _est_wid(); st v2_social_settings;
begin
  if w is null or coalesce(v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if not _soc_on(w) then return jsonb_build_object('on', false); end if;
  select * into st from v2_social_settings where wid = w;
  return jsonb_build_object('on', true, 'auto', coalesce(st.auto_post, false), 'lang', coalesce(st.lang, 'en'), 'practice', coalesce(st.route, '') = 'practice',
    'can', jsonb_build_object('instagram', _soc_can(w, 'instagram'), 'facebook', _soc_can(w, 'facebook'), 'tiktok', _soc_can(w, 'tiktok')),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'place', a.place, 'name', a.name, 'picture', a.picture, 'status', case when a.expires_at < now() then 'again' else a.status end,
        'expires', a.expires_at, 'practice', a.route = 'practice', 'story', a.place = 'instagram' or (a.place = 'facebook' and a.route <> 'service')) order by a.place, a.id), '[]'::jsonb)
        from v2_social_accounts a where a.wid = w and a.status <> 'off'),
    'page', (select 'https://hadis-desk.oggi-teamz.workers.dev/approve#' || f.token from desk.feeds f join v2_wholesalers v on lower(f.client) = lower(coalesce(nullif(v.brand, ''), v.name)) where v.wid = w),
    'posts', (select coalesce(jsonb_agg(_soc_post_json(p) order by p.status in ('posted', 'partly', 'failed'), case when p.status in ('posted', 'partly', 'failed') then null else p.post_at end, p.id desc), '[]'::jsonb)
        from (select * from v2_social_posts x where x.wid = w and x.status <> 'cancelled' order by x.id desc limit 60) p));
end $$;

create or replace function wholesale_v2.v2_social_set(p_auto boolean default null, p_lang text default null) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _soc_wid();
begin
  if p_lang is not null and p_lang not in ('en', 'ar', 'both') then raise exception 'bad_lang'; end if;
  insert into v2_social_settings as s (wid, auto_post, auto_since, lang, updated_by) values (w, coalesce(p_auto, false), case when p_auto then now() end, coalesce(p_lang, 'en'), _soc_me())
  on conflict (wid) do update set auto_post = coalesce(p_auto, s.auto_post), auto_since = case when p_auto and not s.auto_post then now() when p_auto is false then null else s.auto_since end,
    lang = coalesce(p_lang, s.lang), updated_at = now(), updated_by = _soc_me();
  return jsonb_build_object('ok', true);
end $$;

-- the first step of connecting: a one-use code. The function estalon-social turns it into the network's own page.
create or replace function wholesale_v2.v2_social_connect(p_place text) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'extensions', 'pg_temp' as $$
declare w text := _soc_wid(); c text := encode(gen_random_bytes(24), 'hex'); r text; k int;
begin
  if p_place not in ('instagram', 'facebook', 'tiktok') then raise exception 'bad_place'; end if;
  if not _soc_can(w, p_place) then raise exception 'not_ready'; end if;
  r := _soc_route(w, p_place);
  if r = 'practice' then
    insert into v2_social_accounts (wid, place, route, ref, name, connected_by) values (w, p_place, 'practice', 'practice', 'Practice account', _soc_me())
    on conflict (wid, route, place, ref) do update set status = 'on', updated_at = now(), connected_by = excluded.connected_by;
    return jsonb_build_object('ok', true, 'practice', true);
  end if;
  select count(*) into k from v2_social_connects where wid = w and created_at > now() - interval '1 hour';
  if k >= 30 then raise exception 'too_many'; end if;
  insert into v2_social_connects (code_hash, wid, place, route, by_name) values (encode(digest(c, 'sha256'), 'hex'), w, p_place, r, _soc_me());
  return jsonb_build_object('ok', true, 'code', c);
end $$;
create or replace function wholesale_v2.v2_social_account_off(p_id bigint) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _soc_wid(); s uuid;
begin
  update v2_social_accounts set status = 'off', updated_at = now() where id = p_id and wid = w and status <> 'off' returning secret into s;
  if not found then raise exception 'not_found'; end if;
  update v2_social_accounts set secret = null where id = p_id;
  if s is not null then delete from vault.secrets where id = s; end if;
  update v2_social_sends set status = 'cancelled', err = 'The account was disconnected.', updated_at = now() where account_id = p_id and status = 'waiting';
  perform _soc_roll(x.post_id) from (select distinct post_id from v2_social_sends where account_id = p_id and status = 'cancelled') x;
  return jsonb_build_object('ok', true);
end $$;

-- one post. once = made on the phone, so a second tap or a bad connection never makes a second post
create or replace function wholesale_v2.v2_social_post_save(p jsonb) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
#variable_conflict use_variable
declare w text := _soc_wid(); it record; rs bigint[]; acc bigint[]; sh text := coalesce(p->>'shape', 'feed'); go text := coalesce(p->>'go', 'now'); t timestamptz; v jsonb; k bigint; o text := left(coalesce(p->>'once', ''), 80); me text := _soc_me(); cap text;
begin
  if length(o) < 8 then raise exception 'no_once'; end if;
  select x.id into k from v2_social_posts x where x.wid = w and x.once = o;
  if k is not null then return jsonb_build_object('ok', true, 'id', k, 'again', true); end if;
  select i.id, i.code, i.auto_job into it from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where i.id = (p->>'item')::bigint and a.wid = w and a.source = 'wholesale';
  if it.id is null then raise exception 'not_found'; end if;
  if sh not in ('feed', 'story', 'reel') or go not in ('now', 'at', 'ask') then raise exception 'bad_shape'; end if;
  if sh = 'reel' or p->'video' is not null and jsonb_typeof(p->'video') = 'object' then
    v := p->'video';
    if coalesce(v->>'path', '') !~ ('^' || regexp_replace(w, '([^a-zA-Z0-9])', '\\\1', 'g') || '/video/[0-9a-f-]{36}\.(mp4|mov)$') then raise exception 'bad_video'; end if;
    if not exists (select 1 from storage.objects x where x.bucket_id = 'estalon-social' and x.name = v->>'path') then raise exception 'bad_video'; end if;
    v := jsonb_build_object('path', v->>'path', 'secs', v->'secs', 'w', v->'w', 'h', v->'h', 'cover', case when v->>'cover' ~ ('^' || regexp_replace(w, '([^a-zA-Z0-9])', '\\\1', 'g') || '/video/[0-9a-f-]{36}\.jpg$') then v->>'cover' end);
    rs := '{}';
  else
    select array_agg(q.r order by q.o) into rs from (select (x)::bigint r, min(ord) o from jsonb_array_elements_text(coalesce(p->'runs', '[]'::jsonb)) with ordinality e(x, ord) group by 1) q;
    if coalesce(cardinality(rs), 0) = 0 then raise exception 'no_photos'; end if;
    if cardinality(rs) > (case when sh = 'story' then 1 else 10 end) then raise exception 'too_many_photos'; end if;
    if exists (select 1 from unnest(rs) r where not exists (select 1 from _soc_runs(it.id) x where x.run = r and x.ok)) then raise exception 'not_approved'; end if;
  end if;
  select array_agg(a.id) into acc from v2_social_accounts a where a.wid = w and a.status = 'on' and coalesce(a.expires_at, 'infinity') > now()
     and a.id in (select (x)::bigint from jsonb_array_elements_text(coalesce(p->'accounts', '[]'::jsonb)) x)
     and (sh <> 'story' or a.place = 'instagram' or (a.place = 'facebook' and a.route <> 'service'));
  if acc is null then raise exception 'no_account'; end if;
  t := case when go = 'now' then now() else coalesce(nullif(p->>'at', '')::timestamptz, now()) end;
  if t > now() + interval '180 days' then raise exception 'too_far'; end if;
  if go = 'at' and t < now() - interval '5 minutes' then raise exception 'in_the_past'; end if;
  cap := left(btrim(coalesce(p->>'caption', '')), 2200);
  if (select count(*) from v2_social_posts x where x.wid = w and x.created_at > now() - interval '1 day') >= 100 then raise exception 'too_many_today'; end if;
  insert into v2_social_posts (wid, auto_job, auto_item, code, once, shape, runs, video, caption, lang, status, ask, post_at, made_by, approved_by, approved_at)
  values (w, it.auto_job, it.id, it.code, o, sh, rs, v, cap, coalesce(nullif(p->>'lang', ''), 'en'), 'preparing', go = 'ask', t, me, case when go <> 'ask' then me end, case when go <> 'ask' then now() end)
  on conflict (wid, once) do nothing returning id into k;
  if k is null then select x.id into k from v2_social_posts x where x.wid = w and x.once = o; return jsonb_build_object('ok', true, 'id', k, 'again', true); end if;
  insert into v2_social_sends (post_id, account_id, place, route) select k, a.id, a.place, a.route from v2_social_accounts a where a.id = any(acc);
  perform _soc_media(k);
  perform _soc_kick();
  return jsonb_build_object('ok', true, 'id', k);
end $$;

create or replace function wholesale_v2.v2_social_post_act(p_id bigint, p_act text) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _soc_wid(); p v2_social_posts;
begin
  select * into p from v2_social_posts where id = p_id and wid = w for update;
  if p.id is null then raise exception 'not_found'; end if;
  if p_act = 'cancel' then
    if p.status not in ('preparing', 'waiting', 'ready', 'failed') or exists (select 1 from v2_social_sends where post_id = p.id and status in ('sending', 'sent', 'draft')) then raise exception 'already_going'; end if;
    update v2_social_sends set status = 'cancelled', updated_at = now() where post_id = p.id;
    update v2_social_posts set status = 'cancelled', updated_at = now(), feed_post = null where id = p.id;
    delete from desk.feed_posts where id = p.feed_post and not live;
  elsif p_act = 'now' then
    if p.status = 'preparing' and p.approved_at is not null then update v2_social_posts set post_at = now(), updated_at = now() where id = p.id;
    elsif p.status in ('waiting', 'ready') then
      update v2_social_posts set status = 'ready', post_at = now(), approved_by = coalesce(approved_by, _soc_me()), approved_at = coalesce(approved_at, now()), note = null, updated_at = now() where id = p.id;
      update desk.feed_posts set status = 'approved', decided_by = _soc_me(), decided_at = now() where id = p.feed_post and status <> 'approved';
    else raise exception 'already_going'; end if;
  elsif p_act = 'retry' then
    if p.status not in ('failed', 'partly') then raise exception 'already_going'; end if;
    -- an account that says it went out is never asked again. A new round only for the ones that failed
    update v2_social_sends s set status = 'waiting', err = null, tries = 0, next_at = now(), claimed_at = null, updated_at = now(),
      round = round + case when step = 'unsure' then 0 else 1 end, ref = case when step = 'unsure' then ref else '{}'::jsonb end, step = case when step = 'unsure' then 'publishing' else '' end
      where s.post_id = p.id and s.status = 'failed' and exists (select 1 from v2_social_accounts a where a.id = s.account_id and a.status = 'on');
    if not found and p.media <> '[]'::jsonb then raise exception 'connect_again'; end if;
    update v2_social_posts set status = case when media = '[]'::jsonb then 'preparing' else 'posting' end, err = null, tries = 0, claimed_at = null, post_at = least(post_at, now()), updated_at = now() where id = p.id;
  else raise exception 'bad_act'; end if;
  perform _soc_kick();
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- the engine (only the function estalon-social and the clock)
-- fills in the pictures once every shape is there; then the post is ready, or waits for its approval
create or replace function wholesale_v2._soc_media(p_post bigint) returns boolean language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare p v2_social_posts; m jsonb; base text := 'https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/estalon-social/';
begin
  select * into p from v2_social_posts where id = p_post for update;
  if p.id is null or p.status <> 'preparing' or p.caption is null then return false; end if;
  if p.video is not null then
    m := jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('kind', 'video', 'url', base || (p.video->>'path'), 'cover', base || (p.video->>'cover'), 'w', p.video->'w', 'h', p.video->'h', 'secs', p.video->'secs')));
  else
    if exists (select 1 from unnest(p.runs) r where not exists (select 1 from v2_social_media x where x.run = r and x.shape = case when p.shape = 'story' then 'story' else 'feed' end)) then return false; end if;
    select jsonb_agg(jsonb_build_object('kind', 'image', 'run', r.r, 'url', x.url, 'url45', x.url45, 'w', x.w, 'h', x.h) order by r.o) into m
      from unnest(p.runs) with ordinality r(r, o) join v2_social_media x on x.run = r.r and x.shape = case when p.shape = 'story' then 'story' else 'feed' end;
  end if;
  update v2_social_posts set media = m, status = case when approved_at is null then 'waiting' else 'ready' end, err = null, claimed_at = null, updated_at = now() where id = p.id;
  begin perform _soc_to_feed(p.id); exception when others then null; end;      -- the mock page is a help: it never holds a post back
  return true;
end $$;

create or replace function wholesale_v2._soc_roll(p_post bigint) returns void language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare n int; good int; bad int; open_n int; p v2_social_posts; st text;
begin
  select * into p from v2_social_posts where id = p_post for update;
  if p.id is null or p.status in ('cancelled', 'preparing') then return; end if;
  select count(*), count(*) filter (where status in ('sent', 'draft')), count(*) filter (where status = 'failed'), count(*) filter (where status in ('waiting', 'sending'))
    into n, good, bad, open_n from v2_social_sends where post_id = p_post;
  if open_n > 0 then return; end if;
  st := case when good = 0 and bad = 0 then 'cancelled' when bad = 0 then 'posted' when good = 0 then 'failed' else 'partly' end;
  update v2_social_posts set status = st, posted_at = case when good > 0 then coalesce(posted_at, now()) end, updated_at = now() where id = p_post;
  if good > 0 and p.feed_post is not null then
    begin
      update desk.feed_posts set live = true, updated_at = now() where id = p.feed_post and not live;
      perform desk._feed_refresh((select feed_id from desk.feed_posts where id = p.feed_post));
    exception when others then null; end;
  end if;
end $$;

-- the next accounts to post to. Checked again at the last moment: the switch, the account, and that every image is still approved
create or replace function wholesale_v2._soc_claim(p_n int default 4) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare s record; why text; out jsonb := '[]'::jsonb; key text;
begin
  for s in select x.*, p.wid, p.shape, p.media, p.caption, p.code, p.runs, p.status as pstatus, p.approved_at, a.ref as acc_ref, a.page_ref, a.status as astatus, a.expires_at, a.secret, a.name as acc_name
             from v2_social_sends x join v2_social_posts p on p.id = x.post_id join v2_social_accounts a on a.id = x.account_id
            where x.status in ('waiting', 'sending') and x.next_at <= now() and (x.claimed_at is null or x.claimed_at < now() - interval '3 minutes')
              and p.status in ('ready', 'posting') and p.post_at <= now()
            order by x.next_at, x.id limit greatest(1, least(p_n, 10)) for update of x skip locked loop
    why := case when s.approved_at is null then 'Nobody approved this post.' when not _soc_on(s.wid) then 'Posting is switched off for this company.'
                when s.astatus <> 'on' or coalesce(s.expires_at, 'infinity') < now() then 'Connect this account again.'
                when s.step = '' and exists (select 1 from unnest(s.runs) r where not exists (select 1 from aistudio.runs q join desk.job_files f on f.id = q.job_file_id where q.id = r and f.status = 'approved'))
                  then 'One of the photos is no longer approved.'
                when s.place = 'instagram' and s.step = '' and (select count(*) from v2_social_sends z where z.account_id = s.account_id and z.status = 'sent' and z.updated_at > now() - interval '24 hours') >= 50
                  then 'later' end;
    if why = 'later' then update v2_social_sends set next_at = now() + interval '30 minutes', err = 'Instagram takes 50 posts a day. This one goes out as soon as there is room.', updated_at = now() where id = s.id; continue; end if;
    if why is not null then update v2_social_sends set status = 'failed', err = why, updated_at = now() where id = s.id; perform _soc_roll(s.post_id); continue; end if;
    update v2_social_sends set status = 'sending', claimed_at = now(), tries = tries + 1, updated_at = now() where id = s.id;
    update v2_social_posts set status = 'posting', updated_at = now() where id = s.post_id and status = 'ready';
    key := case when s.secret is not null then (select decrypted_secret from vault.decrypted_secrets where id = s.secret) end;
    out := out || jsonb_build_object('id', s.id, 'post', s.post_id, 'account', s.account_id, 'place', s.place, 'route', s.route, 'step', s.step, 'ref', s.ref, 'round', s.round, 'tries', s.tries + 1,
      'acc', s.acc_ref, 'page', s.page_ref, 'token', key, 'shape', s.shape, 'media', s.media, 'caption', coalesce(s.caption, ''), 'code', s.code, 'wid', s.wid);
  end loop;
  return out;
end $$;

-- a step is written down BEFORE the request that posts leaves, so a crash in between is noticed and checked, never sent again blindly
create or replace function wholesale_v2._soc_step(p_send bigint, p_step text, p_ref jsonb) returns void language sql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  update v2_social_sends set step = p_step, ref = ref || coalesce(p_ref, '{}'::jsonb), updated_at = now() where id = p_send $$;
create or replace function wholesale_v2._soc_later(p_send bigint, p_secs int, p_err text default null) returns void language sql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  update v2_social_sends set next_at = now() + make_interval(secs => p_secs), claimed_at = null, err = p_err, updated_at = now() where id = p_send and status = 'sending' $$;
create or replace function wholesale_v2._soc_done(p_send bigint, p_status text, p_url text, p_err text, p_step text default null) returns void language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare s v2_social_sends; p v2_social_posts;
begin
  if p_status not in ('sent', 'draft', 'failed') then raise exception 'bad_status'; end if;
  update v2_social_sends set status = p_status, url = coalesce(nullif(p_url, ''), url), err = case when p_status = 'failed' then left(p_err, 300) end, step = coalesce(p_step, step), claimed_at = null, updated_at = now()
   where id = p_send and status = 'sending' returning * into s;
  if s.id is null then return; end if;
  select * into p from v2_social_posts where id = s.post_id;
  if p_status = 'sent' then perform _soc_link(s.id); end if;
  if p_status = 'failed' and p_err = 'Connect this account again.' then update v2_social_accounts set status = 'again', updated_at = now() where id = s.account_id; end if;
  perform _soc_roll(s.post_id);
end $$;
create or replace function wholesale_v2._soc_link(p_send bigint) returns void language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
begin
  insert into v2_estalon_links (wid, code, auto_item, place, url, source, added_by)
  select p.wid, p.code, p.auto_item, s.place, s.url, 'auto', 'Estalon' from v2_social_sends s join v2_social_posts p on p.id = s.post_id
   where s.id = p_send and s.status = 'sent' and s.url ~ '^https?://' and length(s.url) <= 600
  on conflict (wid, code, url) where source = 'auto' and place <> 'website' do nothing;
end $$;

-- "Post everything I approve": a product of a social media batch, once every image of it is decided
create or replace function wholesale_v2._soc_auto() returns int language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare c record; k bigint; n int := 0;
begin
  for c in select st.wid, st.lang, i.id, i.code, i.auto_job, max(f.decided_at) as at, (array_agg(f.decided_by order by f.decided_at desc nulls last))[1] as who
             from v2_social_settings st join aistudio.auto_jobs a on a.wid = st.wid and a.source = 'wholesale' and (a.channel = 'social' or coalesce(to_jsonb(a)->'places', '[]'::jsonb) ? 'social')
             join aistudio.auto_items i on i.auto_job = a.id join aistudio.runs r on r.auto_item = i.id join desk.job_files f on f.id = r.job_file_id and f.status not in ('replaced', 'removed')
            where st.auto_post and a.created_at > now() - interval '60 days' and _soc_on(st.wid) and not exists (select 1 from v2_social_posts x where x.wid = st.wid and x.once = 'auto:' || i.id)
              and exists (select 1 from v2_social_accounts z where z.wid = st.wid and z.status = 'on')
              and not exists (select 1 from aistudio.runs q where q.auto_item = i.id and q.status in ('queued', 'running'))
            group by st.wid, st.lang, st.auto_since, i.id, i.code, i.auto_job having bool_and(f.status = 'approved') and max(f.decided_at) > st.auto_since limit 5 loop
    insert into v2_social_posts (wid, auto_job, auto_item, code, once, shape, runs, caption, lang, status, auto, made_by, approved_by, approved_at)
    values (c.wid, c.auto_job, c.id, c.code, 'auto:' || c.id, 'feed', (select array_agg(x.run) from (select run from _soc_runs(c.id) where ok limit 10) x), null, c.lang, 'preparing', true, 'Estalon', coalesce(c.who, 'The company'), c.at)
    on conflict (wid, once) do nothing returning id into k;
    if k is null then continue; end if;
    insert into v2_social_sends (post_id, account_id, place, route) select k, a.id, a.place, a.route from v2_social_accounts a where a.wid = c.wid and a.status = 'on';
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function wholesale_v2._soc_kick() returns void language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare s text;
begin
  if coalesce(current_setting('wholesale_v2.soc_kicked', true), '') = txid_current()::text then return; end if;
  perform set_config('wholesale_v2.soc_kicked', txid_current()::text, true);
  select decrypted_secret into s from vault.decrypted_secrets where name = 'studio_hook_secret';
  perform net.http_post(url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/estalon-social?do=tick', headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook', s), body := '{}'::jsonb, timeout_milliseconds := 5000);
exception when others then null;      -- the clock comes by within a minute
end $$;
-- every minute; costs two small index looks when there is nothing to do
create or replace function wholesale_v2._soc_tick() returns void language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
begin
  if exists (select 1 from v2_social_settings where auto_post) then perform _soc_auto(); end if;
  if exists (select 1 from v2_social_posts where status in ('preparing', 'ready', 'posting') and post_at <= now() + interval '1 day' and (status = 'preparing' or post_at <= now()))
     or exists (select 1 from v2_social_accounts where status = 'on' and route <> 'practice' and synced_at < now() - interval '6 hours') then perform _soc_kick(); end if;
end $$;

-- the function's own questions
create table if not exists wholesale_v2.v2_social_uses (wid text not null, day date not null default current_date, n int not null default 0, primary key (wid, day));
alter table wholesale_v2.v2_social_uses enable row level security;
revoke all on wholesale_v2.v2_social_uses from public, anon, authenticated;
-- a signed-in company asks for a clean copy or a caption: is it theirs, and is it approved?
create or replace function wholesale_v2.v2_social_start(p_item bigint, p_runs bigint[] default null, p_caption boolean default false) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _soc_wid(); k int;
begin
  if not exists (select 1 from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where i.id = p_item and a.wid = w and a.source = 'wholesale') then raise exception 'not_found'; end if;
  if exists (select 1 from unnest(coalesce(p_runs, '{}')) r where not exists (select 1 from _soc_runs(p_item) x where x.run = r and x.ok)) then raise exception 'not_approved'; end if;
  if p_caption then
    insert into v2_social_uses as u (wid, n) values (w, 1) on conflict (wid, day) do update set n = u.n + 1 returning n into k;
    if k > 200 then raise exception 'too_many_today'; end if;
  end if;
  return jsonb_build_object('wid', w, 'item', p_item);
end $$;
-- posts that still need their pictures or their words
create or replace function wholesale_v2._soc_prepare(p_n int default 3) returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare p record; out jsonb := '[]'::jsonb;
begin
  for p in select x.* from v2_social_posts x where x.status = 'preparing' and (x.claimed_at is null or x.claimed_at < now() - interval '2 minutes') order by x.id limit p_n for update skip locked loop
    if p.tries >= 5 then
      update v2_social_posts set status = 'failed', err = coalesce(p.err, 'The photos could not be prepared.'), updated_at = now() where id = p.id;
      update v2_social_sends set status = 'failed', err = 'The photos could not be prepared.', updated_at = now() where post_id = p.id and status = 'waiting';
      continue;
    end if;
    update v2_social_posts set claimed_at = now(), tries = tries + 1 where id = p.id;
    out := out || jsonb_build_object('id', p.id, 'wid', p.wid, 'item', p.auto_item, 'lang', p.lang, 'caption', p.caption is null, 'shape', case when p.shape = 'story' then 'story' else 'feed' end, 'runs', to_jsonb(p.runs),
      'missing', (select coalesce(jsonb_agg(r), '[]'::jsonb) from unnest(p.runs) r where not exists (select 1 from v2_social_media m where m.run = r and m.shape = case when p.shape = 'story' then 'story' else 'feed' end)));
  end loop;
  return out;
end $$;
-- a connected account, as the network or the service describes it. A key goes into the Vault, never into a table
create or replace function wholesale_v2._soc_account(p_wid text, p_place text, p_route text, p_ref text, p_page text, p_name text, p_picture text, p_token text, p_expires timestamptz, p_status text, p_by text, p_fresh boolean) returns bigint
language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare a v2_social_accounts; s uuid;
begin
  select * into a from v2_social_accounts where wid = p_wid and route = p_route and place = p_place and ref = p_ref for update;
  if a.id is not null and a.status = 'off' and not p_fresh then return a.id; end if;      -- he disconnected it here: only he brings it back
  if p_token is not null then
    if a.secret is not null then delete from vault.secrets where id = a.secret; end if;
    s := vault.create_secret(p_token, 'social/' || p_wid || '/' || p_place || '/' || gen_random_uuid());
  end if;
  insert into v2_social_accounts as x (wid, place, route, ref, page_ref, name, picture, secret, expires_at, status, connected_by)
  values (p_wid, p_place, p_route, p_ref, p_page, left(coalesce(p_name, ''), 80), p_picture, s, p_expires, coalesce(p_status, 'on'), p_by)
  on conflict (wid, route, place, ref) do update set page_ref = excluded.page_ref, name = case when excluded.name <> '' then excluded.name else x.name end, picture = coalesce(excluded.picture, x.picture), secret = coalesce(excluded.secret, x.secret),
    expires_at = excluded.expires_at, status = excluded.status, connected_by = coalesce(excluded.connected_by, x.connected_by), synced_at = now(), updated_at = now() returning id into a.id;
  return a.id;
end $$;

-- ---------------------------------------------------------------- links: one website link per product, and as many post links as there are posts
create unique index if not exists v2_estalon_links_site on wholesale_v2.v2_estalon_links (wid, code) where source = 'auto' and place = 'website';
create unique index if not exists v2_estalon_links_post on wholesale_v2.v2_estalon_links (wid, code, url) where source = 'auto' and place <> 'website';
create or replace function aistudio._link_auto(p_shop text, p_code text, p_url text, p_live boolean, p_at timestamptz default now()) returns void
language plpgsql security definer set search_path to 'aistudio', 'wholesale_v2', 'pg_temp' as $$
declare s record; it bigint;
begin
  for s in select substr(client, 4) as wid from auto_settings where client like 'wh:%' and shopify_shop = p_shop and auto_live loop
    if not coalesce(p_live, false) then
      update v2_estalon_links set live = false, updated_at = now() where wid = s.wid and code = p_code and source = 'auto' and place = 'website' and live;
    elsif p_url ~ '^https?://' then
      select i.id into it from auto_items i join auto_jobs a on a.id = i.auto_job
       where i.code = p_code and (a.wid = s.wid or (a.wid is null and exists (select 1 from auto_settings z where z.client = a.client and z.shopify_shop = p_shop)))
       order by i.id desc limit 1;
      insert into v2_estalon_links as l (wid, code, auto_item, place, url, source, added_by, created_at)
      values (s.wid, p_code, it, 'website', _shop_link(p_shop, p_url), 'auto', 'Estalon', p_at)
      on conflict (wid, code) where source = 'auto' and place = 'website' do update set url = excluded.url, live = true, auto_item = coalesce(excluded.auto_item, l.auto_item), updated_at = now()
        where l.url is distinct from excluded.url or not l.live or l.auto_item is distinct from coalesce(excluded.auto_item, l.auto_item);
    end if;
  end loop;
end $$;
-- the one thing this change takes away: the old index that allowed a product only ONE link that Estalon saved itself. The two above take its place.
drop index if exists wholesale_v2.v2_estalon_links_auto;

-- ---------------------------------------------------------------- the files: clean copies (server) and his own videos (from the phone)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('estalon-social', 'estalon-social', true, 104857600, array['image/jpeg', 'video/mp4', 'video/quicktime']) on conflict (id) do nothing;
create or replace function wholesale_v2._soc_may_upload(p_name text) returns boolean language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select p_name ~ '^[^/]+/video/[0-9a-f-]{36}\.(mp4|mov|jpg)$' and split_part(p_name, '/', 1) in (select _est_wids()) and _soc_on(split_part(p_name, '/', 1)) $$;
do $$ begin if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'estalon_social_video') then
  create policy estalon_social_video on storage.objects for insert to authenticated with check (bucket_id = 'estalon-social' and wholesale_v2._soc_may_upload(name));
end if; end $$;

-- ---------------------------------------------------------------- doors
do $$ declare f record; begin
  for f in select p.oid::regprocedure as s, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'wholesale_v2' and (p.proname like '\_soc\_%' or p.proname like 'v2\_social\_%' or p.proname = '_t_soc_feed') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.s);
    if f.proname like 'v2\_social\_%' or f.proname = '_soc_may_upload' then execute format('grant execute on function %s to authenticated', f.s); end if;
  end loop;
  execute 'revoke execute on function aistudio._link_auto(text, text, text, boolean, timestamptz) from public, anon, authenticated';
end $$;
select cron.schedule('estalon-social', '* * * * *', 'select wholesale_v2._soc_tick()');
