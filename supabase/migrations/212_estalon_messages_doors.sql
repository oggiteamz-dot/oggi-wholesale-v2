-- 212 — Estalon messages: what the app, the page and the bots may ask (Desk #1141). From db/e2/e2-02_doors.sql in oggi-wholesale-v3.
-- E2: what comes in from the chats, the Messages page, and the page behind the link.

-- ---------------------------------------------------------------------------------------------------------------- yes, from a chat or from the page
/* Yes to these photos in the name of a login, through the app's own function: whatever approving does there (store, website, Desk) happens here too.
   A login that is gone, or that lost the company, can't. */
create or replace function wholesale_v2._est_msg_approve(p_user uuid, p_wid text, p_runs bigint[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; c text := current_setting('request.jwt.claims', true); h text := current_setting('request.headers', true); s text := current_setting('request.jwt.claim.sub', true);
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true), set_config('request.jwt.claim.sub', p_user::text, true), set_config('request.headers', jsonb_build_object('x-estalon-company', p_wid)::text, true);
  begin
    if not exists (select 1 from wholesale_v2._est_wids() x where x = p_wid) then raise exception 'not_signed_in'; end if;
    v := jsonb_build_object('ok', true) || wholesale_v2.v2_estalon_approve(p_runs);
  exception when raise_exception then v := jsonb_build_object('ok', false, 'why', sqlerrm); end;
  perform set_config('request.jwt.claims', coalesce(c, ''), true), set_config('request.headers', coalesce(h, ''), true), set_config('request.jwt.claim.sub', coalesce(s, ''), true);
  return v;
end $$;

-- ---------------------------------------------------------------------------------------------------------------- Telegram
/* He pressed Start with his code, or put the bot in a group with it. */
create or replace function wholesale_v2.est_tg_start(p_code text, p_chat text, p_group boolean, p_name text, p_lang text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c wholesale_v2.v2_estalon_connects; r wholesale_v2.v2_estalon_receivers;
begin
  select * into c from wholesale_v2.v2_estalon_connects q where q.code_hash = wholesale_v2._est_msg_hash(p_code) and q.app = 'telegram' for update;
  if c.code_hash is null then return jsonb_build_object('ok', false, 'why', 'code'); end if;
  select * into r from wholesale_v2.v2_estalon_receivers q where q.wid = c.wid and q.app = 'telegram' and q.address = p_chat;
  if c.used_at is not null or c.expires_at < now() then return case when r.id is not null and r.state = 'ok' then jsonb_build_object('ok', true, 'again', true, 'company', wholesale_v2._est_msg_name(c.wid)) else jsonb_build_object('ok', false, 'why', 'code') end; end if;
  if not wholesale_v2._est_connected(c.wid) then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  if r.id is null and (select count(*) from wholesale_v2.v2_estalon_receivers q where q.wid = c.wid) >= 40 then return jsonb_build_object('ok', false, 'why', 'many'); end if;
  update wholesale_v2.v2_estalon_connects set used_at = now() where code_hash = c.code_hash;
  insert into wholesale_v2.v2_estalon_receivers as x (wid, app, name, address, kind, may_approve, lang, user_id, last_in_at, is_default)
  values (c.wid, 'telegram', left(coalesce(p_name, ''), 60), p_chat, case when p_group then 'group' else 'person' end, c.may_approve and not p_group, case when p_lang like 'ar%' then 'ar' else 'en' end, c.user_id, now(),
    not exists (select 1 from wholesale_v2.v2_estalon_receivers q where q.wid = c.wid and q.app = 'telegram' and q.is_default))
  on conflict on constraint v2_estalon_receivers_once do update set state = 'ok', is_on = true, name = excluded.name, may_approve = excluded.may_approve, user_id = excluded.user_id, updated_at = now();
  update wholesale_v2.v2_estalon_prefs f set apps = array(select distinct u from unnest(f.apps || array['telegram']) u), updated_at = now() where f.wid = c.wid;      -- connecting is saying yes to the switch
  return jsonb_build_object('ok', true, 'company', wholesale_v2._est_msg_name(c.wid), 'approve', c.may_approve and not p_group);
end $$;
/* He blocked the bot, or threw it out of the group: the switch goes off, and the page says why. */
create or replace function wholesale_v2.est_msg_gone(p_app text, p_address text, p_back boolean default false) returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_back then update wholesale_v2.v2_estalon_receivers set state = 'ok', is_on = true, updated_at = now() where app = p_app and address = p_address and state = 'blocked';
  else update wholesale_v2.v2_estalon_receivers set state = 'blocked', is_on = false, updated_at = now() where app = p_app and address = p_address and state = 'ok'; end if;
  get diagnostics n = row_count; return n;
end $$;
/* A small group became a large one: Telegram gives it another number. */
create or replace function wholesale_v2.est_tg_moved(p_from text, p_to text) returns void language sql security definer set search_path = '' as $$
  update wholesale_v2.v2_estalon_receivers r set address = p_to, updated_at = now() where r.app = 'telegram' and r.address = p_from and not exists (select 1 from wholesale_v2.v2_estalon_receivers q where q.wid = r.wid and q.app = 'telegram' and q.address = p_to) $$;

/* A button under a message. p_from: who pressed, not where. He must be connected himself, in this company, and allowed to say yes. Only the photos of that message count. */
create or replace function wholesale_v2.est_tg_press(p_send bigint, p_chat text, p_from text, p_yes boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s wholesale_v2.v2_estalon_sends; me wholesale_v2.v2_estalon_receivers; w wholesale_v2.v2_estalon_receivers; v_runs bigint[]; v jsonb;
begin
  select * into s from wholesale_v2.v2_estalon_sends q where q.id = p_send and q.app = 'telegram';
  select * into w from wholesale_v2.v2_estalon_receivers q where q.id = s.receiver_id;
  if s.id is null or w.address is distinct from p_chat then return '{"ok":false,"why":"no"}'; end if;
  select * into me from wholesale_v2.v2_estalon_receivers q where q.app = 'telegram' and q.wid = s.wid and q.address = p_from and q.kind = 'person' and q.state = 'ok' and q.is_on and q.may_approve and q.user_id is not null;
  if me.id is null or not wholesale_v2._est_connected(s.wid) then return '{"ok":false,"why":"not_allowed"}'; end if;
  select array_agg(f.run) into v_runs from wholesale_v2._est_msg_files(s.auto_job) f where f.status = 'review' and s.photos @> jsonb_build_array(jsonb_build_object('r', f.run));
  if v_runs is null then return '{"ok":true,"n":0}'; end if;
  if not p_yes then return jsonb_build_object('ok', true, 'ask', cardinality(v_runs)); end if;
  v := wholesale_v2._est_msg_approve(me.user_id, s.wid, v_runs);
  return case when (v ->> 'ok')::boolean then jsonb_build_object('ok', true, 'n', (v ->> 'approved')::integer) else '{"ok":false,"why":"not_allowed"}'::jsonb end;
end $$;

-- ---------------------------------------------------------------------------------------------------------------- WhatsApp and WeChat: his answer
/* "Send me the photos": the photos of that message, once. */
create or replace function wholesale_v2._est_msg_wants(p_send bigint, r wholesale_v2.v2_estalon_receivers) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s wholesale_v2.v2_estalon_sends;
begin
  select * into s from wholesale_v2.v2_estalon_sends q where q.receiver_id = r.id and q.state = 'sent' and q.part = 'notice' and (p_send is null or q.id = p_send)
     and not exists (select 1 from wholesale_v2.v2_estalon_sends z where z.out_id = q.out_id and z.part = 'photos') order by q.id desc limit 1;
  if s.id is null then return false; end if;
  insert into wholesale_v2.v2_estalon_sends (out_id, part, wid, auto_job, app, receiver_id, what, photos, planned) values (s.out_id, 'photos', s.wid, s.auto_job, s.app, s.receiver_id, s.what, s.photos, s.planned) on conflict on constraint v2_estalon_sends_once do nothing;
  perform wholesale_v2._est_msg_kick();
  return true;
end $$;

/* A message that came to OGGI's WhatsApp number. Is it ours? Only when it answers one of our messages, presses one of our buttons, or comes from a receiver
   who got something from us in the last days and whom the Lead Pool does not know. Everything else: taken = false, and the Lead Pool goes on as always. */
create or replace function wholesale_v2.est_wa_in(p_from text, p_payload text, p_context text, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_from text := regexp_replace(coalesce(p_from, ''), '\D', '', 'g'); v_send bigint; s wholesale_v2.v2_estalon_sends; r wholesale_v2.v2_estalon_receivers; v_word text := lower(btrim(coalesce(p_text, ''))); v_ids bigint[];
begin
  if v_from = '' then return '{"taken":false}'; end if;
  if p_payload ~ '^EST:\d{1,18}$' then v_send := substr(p_payload, 5)::bigint; end if;
  if v_send is null and coalesce(p_context, '') <> '' then select q.id into v_send from wholesale_v2.v2_estalon_sends q where q.msg_ids @> array[p_context]; end if;
  if v_send is not null then
    select * into s from wholesale_v2.v2_estalon_sends q where q.id = v_send; select * into r from wholesale_v2.v2_estalon_receivers q where q.id = s.receiver_id and q.app = 'whatsapp' and q.address = v_from;
    if r.id is null then return jsonb_build_object('taken', p_payload ~ '^EST:'); end if;      -- somebody else's button: ours, and nothing happens
  else
    if exists (select 1 from leadpool.wa_thread t where regexp_replace(coalesce(t.phone_e164, ''), '\D', '', 'g') = v_from) then return '{"taken":false}'; end if;
    select q.* into r from wholesale_v2.v2_estalon_receivers q join wholesale_v2.v2_estalon_sends z on z.receiver_id = q.id and z.sent_at > now() - interval '3 days' where q.app = 'whatsapp' and q.address = v_from order by z.sent_at desc limit 1;
    if r.id is null then return '{"taken":false}'; end if;
  end if;
  if v_word ~ '^(stop|unsubscribe|توقف|أوقف|اوقف|وقف)[.! ]*$' then
    update wholesale_v2.v2_estalon_receivers set state = 'blocked', is_on = false, updated_at = now() where app = 'whatsapp' and address = v_from; return jsonb_build_object('taken', true, 'to', v_from, 'say', case r.lang when 'ar' then 'تم، لن تصلك رسائل أخرى من Estalon هنا. تستطيع تشغيلها من جديد في Estalon، الرسائل.' else 'Done, no more messages from Estalon here. You can switch them on again in Estalon, Messages.' end);
  end if;
  update wholesale_v2.v2_estalon_receivers set last_in_at = now(), updated_at = now() where app = 'whatsapp' and address = v_from;
  if p_payload ~ '^EST:' or v_word ~ '^(1|photos?|send|yes|ok|صور|الصور|ابعت|أرسل|نعم)' then
    if wholesale_v2._est_msg_wants(case when p_payload ~ '^EST:' then v_send end, r) then return '{"taken":true}'; end if;
    return '{"taken":true}';
  end if;
  return jsonb_build_object('taken', true, 'to', v_from, 'say', case r.lang when 'ar' then 'صورك تصل إلى هنا. لتغيير صورة، افتح Estalon.' else 'Your photos arrive here. To change one, open Estalon.' end);
end $$;
/* What became of one of our messages. free: WhatsApp did not charge for it. */
create or replace function wholesale_v2.est_wa_status(p_id text, p_status text, p_code text, p_free boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare s wholesale_v2.v2_estalon_sends; r wholesale_v2.v2_estalon_receivers;
begin
  select * into s from wholesale_v2.v2_estalon_sends q where q.msg_ids @> array[p_id] for update;
  if s.id is null then return false; end if;
  select * into r from wholesale_v2.v2_estalon_receivers q where q.id = s.receiver_id;
  if p_status = 'sent' and p_free then update wholesale_v2.v2_estalon_sends set usd = greatest(0, usd - wholesale_v2._est_msg_rate('whatsapp', case when part = 'notice' then 'utility' else 'service' end, r.address)) where id = s.id; end if;
  if p_status = 'failed' and s.part = 'notice' and s.state = 'sent' then      -- taken by WhatsApp, and not delivered after all: one more of the three tries
    update wholesale_v2.v2_estalon_sends set state = case when tries >= 3 then 'failed' else 'waiting' end, why = case when p_code = '131026' then 'no_whatsapp' else 'lost' end, note = p_code, step_begun = 0, step_done = 0, next_at = now() + interval '15 minutes' where id = s.id;
    if p_code in ('131026', '131050') then update wholesale_v2.v2_estalon_sends set state = 'failed' where id = s.id; end if;
    if p_code = '131050' then update wholesale_v2.v2_estalon_receivers set state = 'blocked', is_on = false where id = r.id; end if;
    update wholesale_v2.v2_estalon_out set status = 'waiting' where id = s.out_id and exists (select 1 from wholesale_v2.v2_estalon_sends z where z.id = s.id and z.state = 'waiting');
    update wholesale_v2.v2_estalon_out set status = 'failed' where id = s.out_id and exists (select 1 from wholesale_v2.v2_estalon_sends z where z.id = s.id and z.state = 'failed');
  end if;
  return true;
end $$;

/* WeChat: he scanned a code and follows. Then "1" brings the photos. */
create or replace function wholesale_v2.est_wx_follow(p_code text, p_openid text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c wholesale_v2.v2_estalon_connects;
begin
  update wholesale_v2.v2_estalon_connects q set used_at = now() where q.code_hash = wholesale_v2._est_msg_hash(p_code) and q.app = 'wechat' and q.used_at is null and q.expires_at > now() returning * into c;
  if c.code_hash is null or not wholesale_v2._est_connected(c.wid) then return '{"ok":false}'; end if;
  insert into wholesale_v2.v2_estalon_receivers (wid, app, name, address, may_approve, user_id, last_in_at, left_in_window, is_default)
  values (c.wid, 'wechat', '', p_openid, c.may_approve, c.user_id, now(), 5, not exists (select 1 from wholesale_v2.v2_estalon_receivers q where q.wid = c.wid and q.app = 'wechat' and q.is_default))
  on conflict on constraint v2_estalon_receivers_once do update set state = 'ok', is_on = true, last_in_at = now(), left_in_window = 5, updated_at = now();
  update wholesale_v2.v2_estalon_prefs f set apps = array(select distinct u from unnest(f.apps || array['wechat']) u), updated_at = now() where f.wid = c.wid;
  return jsonb_build_object('ok', true, 'company', wholesale_v2._est_msg_name(c.wid));
end $$;
create or replace function wholesale_v2.est_wx_in(p_openid text, p_text text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r wholesale_v2.v2_estalon_receivers; v boolean := false;
begin
  update wholesale_v2.v2_estalon_receivers set last_in_at = now(), left_in_window = 5, updated_at = now() where app = 'wechat' and address = p_openid and state = 'ok';
  if btrim(coalesce(p_text, '')) !~ '^[1１]' then return '{"photos":false}'; end if;
  for r in select * from wholesale_v2.v2_estalon_receivers q where q.app = 'wechat' and q.address = p_openid and q.state = 'ok' and q.is_on order by q.id loop exit when v; v := wholesale_v2._est_msg_wants(null, r); end loop;
  return jsonb_build_object('photos', v);
end $$;

-- ---------------------------------------------------------------------------------------------------------------- the Messages page
create or replace function wholesale_v2._est_msg_page(p_wid text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not coalesce(f.connected, false) then '{"on":false}'::jsonb else jsonb_build_object('on', true, 'company', wholesale_v2._est_msg_name(p_wid),
    'apps', (select jsonb_agg(jsonb_build_object('app', a.app, 'ready', a.state = 'ready', 'on', a.app = any (f.apps)) order by array_position(array['whatsapp', 'telegram', 'wechat'], a.app)) from wholesale_v2.v2_estalon_apps a),
    'receivers', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'app', r.app, 'name', r.name, 'address', case when r.app = 'whatsapp' then r.address else '' end, 'group', r.kind = 'group', 'on', r.is_on, 'main', r.is_default, 'approve', r.may_approve, 'lang', r.lang, 'blocked', r.state = 'blocked') order by r.app, r.is_default desc, r.id), '[]') from wholesale_v2.v2_estalon_receivers r where r.wid = p_wid),
    'send_when', f.send_when, 'quiet', case when f.quiet_from is null or f.quiet_to is null then null else jsonb_build_object('from', to_char(f.quiet_from, 'HH24:MI'), 'to', to_char(f.quiet_to, 'HH24:MI')) end,
    'log', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'at', coalesce(s.sent_at, s.created_at), 'app', s.app, 'to', coalesce(nullif(r.name, ''), case when s.app = 'whatsapp' then '+' || r.address else '' end), 'what', s.what, 'photos_part', s.part = 'photos' and s.app <> 'telegram',
                 'n', jsonb_array_length(s.photos), 'codes', (select coalesce(jsonb_agg(distinct i.code), '[]') from aistudio.auto_items i where i.id in (select (v ->> 'i')::bigint from jsonb_array_elements(s.photos) v)),
                 'state', case when s.state = 'waiting' and s.tries > 0 then 'again' else s.state end, 'why', s.why, 'at_next', case when s.state = 'waiting' and s.next_at > now() then s.next_at end, 'test_only', r.address like 'stand-in%') order by s.id desc), '[]')
              from (select * from wholesale_v2.v2_estalon_sends q where q.wid = p_wid order by q.id desc limit 20) s join wholesale_v2.v2_estalon_receivers r on r.id = s.receiver_id)) end
    from (select 1) one left join wholesale_v2.v2_estalon_prefs f on f.wid = p_wid $$;

/* Everything he can do there. Answers { ok, page } or { ok: false, why }. */
create or replace function wholesale_v2._est_msg_do(p_wid text, p_user uuid, p_do text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f wholesale_v2.v2_estalon_prefs; r wholesale_v2.v2_estalon_receivers; v text; v_id bigint; v_code text; v_job bigint; v_photos jsonb; extra jsonb := '{}'; d jsonb := coalesce(p_data, '{}'); q1 time; q2 time;
begin
  select * into f from wholesale_v2.v2_estalon_prefs x where x.wid = p_wid for update;
  if not coalesce(f.connected, false) then return '{"ok":false,"why":"off"}'; end if;
  if d ? 'id' and (d ->> 'id') ~ '^\d{1,18}$' then v_id := (d ->> 'id')::bigint; end if;
  if p_do = 'switch' then
    v := d ->> 'app'; if not coalesce(v in ('whatsapp', 'telegram', 'wechat'), false) then return '{"ok":false,"why":"no"}'; end if;
    if (d ->> 'on')::boolean and not exists (select 1 from wholesale_v2.v2_estalon_apps a where a.app = v and a.state = 'ready') then return '{"ok":false,"why":"soon"}'; end if;
    update wholesale_v2.v2_estalon_prefs set apps = case when (d ->> 'on')::boolean then array(select distinct u from unnest(apps || array[v]) u) else array_remove(apps, v) end, updated_at = now() where wid = p_wid;
  elsif p_do = 'when' then
    if not coalesce(d ->> 'when' in ('batch', 'product', 'approved'), false) then return '{"ok":false,"why":"no"}'; end if;
    update wholesale_v2.v2_estalon_prefs set send_when = d ->> 'when', updated_at = now() where wid = p_wid;
  elsif p_do = 'quiet' then
    if d ->> 'from' is null then q1 := null; q2 := null; elsif d ->> 'from' ~ '^([01]\d|2[0-3]):[0-5]\d$' and d ->> 'to' ~ '^([01]\d|2[0-3]):[0-5]\d$' then q1 := (d ->> 'from')::time; q2 := (d ->> 'to')::time; else return '{"ok":false,"why":"time"}'; end if;
    update wholesale_v2.v2_estalon_prefs set quiet_from = q1, quiet_to = q2, updated_at = now() where wid = p_wid;
    if q1 is null then update wholesale_v2.v2_estalon_sends set next_at = now(), why = null where wid = p_wid and state = 'waiting' and why = 'quiet'; end if;
  elsif p_do = 'add_number' then
    v := regexp_replace(coalesce(d ->> 'phone', ''), '\D', '', 'g');
    if v !~ '^[1-9]\d{9,14}$' then return '{"ok":false,"why":"phone"}'; end if;
    if (select count(*) from wholesale_v2.v2_estalon_receivers x where x.wid = p_wid) >= 40 then return '{"ok":false,"why":"many"}'; end if;
    insert into wholesale_v2.v2_estalon_receivers as x (wid, app, name, address, lang, user_id, is_default)
    values (p_wid, 'whatsapp', left(btrim(coalesce(d ->> 'name', '')), 60), v, case when d ->> 'lang' = 'ar' then 'ar' else 'en' end, p_user, not exists (select 1 from wholesale_v2.v2_estalon_receivers q where q.wid = p_wid and q.app = 'whatsapp' and q.is_default))
    on conflict on constraint v2_estalon_receivers_once do update set name = coalesce(nullif(excluded.name, ''), x.name), is_on = true, state = 'ok', updated_at = now();
    if exists (select 1 from wholesale_v2.v2_estalon_apps a where a.app = 'whatsapp' and a.state = 'ready') then update wholesale_v2.v2_estalon_prefs set apps = array(select distinct u from unnest(apps || array['whatsapp']) u) where wid = p_wid; end if;
  elsif p_do = 'connect' then
    v := d ->> 'app'; if not coalesce(v in ('telegram', 'wechat'), false) or p_user is null then return '{"ok":false,"why":"no"}'; end if;
    if not exists (select 1 from wholesale_v2.v2_estalon_apps a where a.app = v and a.state = 'ready') then return '{"ok":false,"why":"soon"}'; end if;
    if (select count(*) from wholesale_v2.v2_estalon_connects c where c.wid = p_wid and c.created_at > now() - interval '1 hour') >= 30 then return '{"ok":false,"why":"slow"}'; end if;
    v_code := substr(wholesale_v2._est_msg_code(), 1, 40);
    insert into wholesale_v2.v2_estalon_connects (code_hash, wid, app, user_id, may_approve) values (wholesale_v2._est_msg_hash(v_code), p_wid, v, p_user, coalesce((d ->> 'approve')::boolean, false));
    extra := case v when 'telegram' then jsonb_build_object('url', (select 'https://t.me/' || (a.info ->> 'bot') || case when (d ->> 'group')::boolean then '?startgroup=' else '?start=' end || v_code from wholesale_v2.v2_estalon_apps a where a.app = 'telegram')) else jsonb_build_object('scan', v_code) end;
  elsif p_do in ('change', 'remove', 'test') then
    select * into r from wholesale_v2.v2_estalon_receivers x where x.id = v_id and x.wid = p_wid for update;
    if r.id is null then return '{"ok":false,"why":"gone"}'; end if;
    if p_do = 'remove' then delete from wholesale_v2.v2_estalon_receivers where id = r.id;
      update wholesale_v2.v2_estalon_receivers set is_default = true where r.is_default and id = (select min(x.id) from wholesale_v2.v2_estalon_receivers x where x.wid = p_wid and x.app = r.app);
    elsif p_do = 'change' then
      if (d ->> 'on')::boolean and r.state = 'blocked' then return '{"ok":false,"why":"blocked"}'; end if;      -- only he can let us in again: he presses Start, or his number is typed once more
      if (d ->> 'main')::boolean then update wholesale_v2.v2_estalon_receivers set is_default = false where wid = p_wid and app = r.app and is_default; end if;
      update wholesale_v2.v2_estalon_receivers set name = coalesce(nullif(left(btrim(d ->> 'name'), 60), ''), name), is_on = coalesce((d ->> 'on')::boolean, is_on), is_default = coalesce((d ->> 'main')::boolean, is_default) or is_default,
        may_approve = case when kind = 'person' and app <> 'whatsapp' then coalesce((d ->> 'approve')::boolean, may_approve) else false end, user_id = case when (d ->> 'approve')::boolean then p_user else user_id end,
        lang = case when d ->> 'lang' in ('en', 'ar') then d ->> 'lang' else lang end, updated_at = now() where id = r.id;
    else
      if not r.is_on or r.state <> 'ok' then return '{"ok":false,"why":"blocked"}'; end if;
      if r.address not like 'stand-in%' and not exists (select 1 from wholesale_v2.v2_estalon_apps a where a.app = r.app and a.state = 'ready') then return '{"ok":false,"why":"soon"}'; end if;
      if (select count(*) from wholesale_v2.v2_estalon_sends s where s.wid = p_wid and s.what = 'test' and s.created_at > now() - interval '10 minutes') >= 5 then return '{"ok":false,"why":"slow"}'; end if;
      select a.id into v_job from aistudio.auto_jobs a where a.wid = p_wid and a.source = 'wholesale' and exists (select 1 from wholesale_v2._est_msg_files(a.id)) order by a.id desc limit 1;
      select coalesce(jsonb_agg(jsonb_build_object('r', z.run, 'i', z.item)), '[]') into v_photos from (select * from wholesale_v2._est_msg_files(v_job) limit 3) z;
      if v_job is null and r.app <> 'telegram' then return '{"ok":false,"why":"no_batch"}'; end if;      -- the approved message names a batch
      insert into wholesale_v2.v2_estalon_sends (part, wid, auto_job, app, receiver_id, what, photos) values (case when r.app = 'telegram' or wholesale_v2._est_msg_window(r) then 'photos' else 'notice' end, p_wid, v_job, r.app, r.id, 'test', v_photos);
      perform wholesale_v2._est_msg_kick();
    end if;
  elsif p_do = 'again' then
    update wholesale_v2.v2_estalon_sends s set state = 'waiting', tries = 0, next_at = now(), why = null, note = null, step_begun = step_done where s.id = v_id and s.wid = p_wid and s.state = 'failed' returning s.id into v_id;
    if not found then return '{"ok":false,"why":"gone"}'; end if;
    perform wholesale_v2._est_msg_mirror(v_id); perform wholesale_v2._est_msg_kick();
  elsif p_do = 'link' then
    select a.id into v_job from aistudio.auto_jobs a where a.id = v_id and a.wid = p_wid and a.source = 'wholesale';
    if v_job is null then return '{"ok":false,"why":"gone"}'; end if;
    v_code := wholesale_v2._est_msg_code();
    insert into wholesale_v2.v2_estalon_batch_links (code_hash, wid, auto_job) values (wholesale_v2._est_msg_hash(v_code), p_wid, v_job);
    return jsonb_build_object('ok', true, 'url', wholesale_v2._est_msg_base() || v_code);
  elsif p_do = 'close_links' then
    update wholesale_v2.v2_estalon_batch_links set closed_at = now() where auto_job = v_id and wid = p_wid and closed_at is null; get diagnostics v_id = row_count;
    return jsonb_build_object('ok', true, 'closed', v_id);
  else return '{"ok":false,"why":"no"}'; end if;
  return jsonb_build_object('ok', true, 'page', wholesale_v2._est_msg_page(p_wid)) || extra;
end $$;

/* The app's two doors: every company through _est_wid(), so nobody reaches another one. */
create or replace function wholesale_v2.v2_estalon_messages() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare w text := wholesale_v2._est_wid();
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return wholesale_v2._est_msg_page(w);
end $$;
create or replace function wholesale_v2.v2_estalon_messages_do(p_do text, p_data jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare w text := wholesale_v2._est_wid();
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return wholesale_v2._est_msg_do(w, auth.uid(), p_do, p_data);
end $$;

-- ---------------------------------------------------------------------------------------------------------------- the page behind the link
create or replace function wholesale_v2._est_msg_link(p_code text) returns wholesale_v2.v2_estalon_batch_links language sql stable security definer set search_path = '' as $$
  select l.* from wholesale_v2.v2_estalon_batch_links l where p_code ~ '^[0-9a-f]{64}$' and l.code_hash = wholesale_v2._est_msg_hash(p_code) and l.closed_at is null and l.expires_at > now() and wholesale_v2._est_connected(l.wid) $$;
/* Anybody with the code sees the photos of this one batch, nothing else. mine: a person of this company is signed in here, so he may also say yes or close it. */
create or replace function wholesale_v2.v2_estalon_batch_page(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l wholesale_v2.v2_estalon_batch_links := wholesale_v2._est_msg_link(p_code); v_mine boolean;
begin
  if l.code_hash is null then return '{"ok":false}'; end if;
  update wholesale_v2.v2_estalon_batch_links set opens = opens + 1 where code_hash = l.code_hash;
  v_mine := auth.uid() is not null and exists (select 1 from wholesale_v2._est_wids() x where x = l.wid);
  return jsonb_build_object('ok', true, 'company', wholesale_v2._est_msg_name(l.wid), 'made', (select a.created_at from aistudio.auto_jobs a where a.id = l.auto_job), 'until', l.expires_at, 'mine', v_mine,
    'waiting', case when v_mine then (select count(*) from wholesale_v2._est_msg_files(l.auto_job) z where z.status = 'review') else 0 end,
    'products', (select coalesce(jsonb_agg(p.j order by p.n), '[]') from (select z.n, jsonb_build_object('code', z.code, 'photos', jsonb_agg(z.url order by z.run)) as j from wholesale_v2._est_msg_files(l.auto_job) z group by z.item, z.n, z.code) p));
end $$;
create or replace function wholesale_v2.v2_estalon_batch_page_do(p_code text, p_do text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l wholesale_v2.v2_estalon_batch_links := wholesale_v2._est_msg_link(p_code); v jsonb;
begin
  if l.code_hash is null then return '{"ok":false,"why":"closed"}'; end if;
  if auth.uid() is null or not exists (select 1 from wholesale_v2._est_wids() x where x = l.wid) then return '{"ok":false,"why":"not_allowed"}'; end if;
  if p_do = 'approve' then
    v := wholesale_v2._est_msg_approve(auth.uid(), l.wid, (select array_agg(z.run) from wholesale_v2._est_msg_files(l.auto_job) z where z.status = 'review'));
    return case when (v ->> 'ok')::boolean then jsonb_build_object('ok', true, 'n', (v ->> 'approved')::integer) else '{"ok":false,"why":"no"}'::jsonb end;
  elsif p_do = 'close' then return wholesale_v2._est_msg_do(l.wid, auth.uid(), 'close_links', jsonb_build_object('id', l.auto_job)); end if;
  return '{"ok":false,"why":"no"}';
end $$;

-- ---------------------------------------------------------------------------------------------------------------- V3: the same page, behind Connections
create or replace function wholesale_api.batch_messages() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me wholesale_core.who := wholesale_core.enter(array['wholesaler']);
begin return wholesale_v2._est_msg_page(me.wid); end $$;
create or replace function wholesale_api.batch_messages_do(p_do text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me wholesale_core.who := wholesale_core.enter(array['wholesaler']);
begin return wholesale_v2._est_msg_do(me.wid, me.user_id, p_do, p_data); end $$;

-- ---------------------------------------------------------------------------------------------------------------- who may ask what
do $$ declare p record; begin
  for p in select f.oid::regprocedure as sig, f.proname as name from pg_proc f join pg_namespace n on n.oid = f.pronamespace
            where n.nspname = 'wholesale_v2' and (f.proname like '\_est\_msg\_%' or f.proname like 'est\_msg\_%' or f.proname like 'est\_tg\_%' or f.proname like 'est\_wa\_%' or f.proname like 'est\_wx\_%' or f.proname in ('v2_estalon_messages', 'v2_estalon_messages_do', 'v2_estalon_batch_page', 'v2_estalon_batch_page_do')) loop
    execute format('revoke all on function %s from public, anon, authenticated', p.sig);
    if p.name like 'est\_%' then execute format('grant execute on function %s to service_role', p.sig); end if;
    if p.name like 'v2\_%' then execute format('grant execute on function %s to authenticated', p.sig); end if;
    if p.name = 'v2_estalon_batch_page' then execute format('grant execute on function %s to anon', p.sig); end if;
  end loop;
end $$;
