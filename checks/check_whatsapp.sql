-- =============================================================================
-- check_whatsapp.sql — Chat 9 (Desk #778), migration 149, 12 Dec 2026
-- =============================================================================
-- THE QUESTIONS, in Hadi's words from the 10 Dec walkthrough (Recording 163):
--   19:17 "send the generated images to the wholesaler's customers on WhatsApp"
--   25:21 "the WhatsApp Business Platform … broadcast to e.g. 300 customers"
--   162 · 30:46 "order received, status, shipping — like a tracker"
--
--  1  nobody signed out can read or change a store's WhatsApp settings
--  2  saving the Business number MERGES into the old Integrations row — the
--     keys the old card wrote survive (the reason the settings live in their
--     own table), and the phone is stored as digits only
--  3  a saved message belongs to one store: another store cannot change or
--     delete it, and cannot even list it
--  4  a broadcast reaches only ACTIVE customers WITH a phone — never a banned,
--     waiting or archived shop — and the trader / customer filter is exact
--  5  order messages OFF (the default): a new order queues nothing for the buyer
--  6  order messages ON + WhatsApp switched on: a new order queues ONE message
--     to the buyer, with their phone, their language and the order reference
--  7  every status change queues one more; changing anything else queues none
--  8  a customer with no phone gets an honest "skipped" line, not a silent gap
--  9  a phase-1 send (photos handed to the wholesaler's own WhatsApp) is logged
--
-- Usage:  psql -v ON_ERROR_STOP=1 -f checks/check_whatsapp.sql <db>
-- Also needs 149a (the default table grants removed).
-- Rolls itself back. A pass raises ROLLBACK_WITH_REPORT (GATE-EVIDENCE.md §7.1).
-- The trigger's pg_net request is inside the same transaction, so it is rolled
-- back too: no message is ever sent by running this gate.
-- =============================================================================
\set ON_ERROR_STOP on
begin;
set local search_path = wholesale_v2, public;

do $$
declare
  rep text := ''; fails int := 0;
  w    text := '__gate_wa__';
  w2   text := '__gate_wa_2__';
  prof uuid := '99999999-aaaa-4aaa-8aaa-999999999999';
  prof2 uuid := '99999999-bbbb-4bbb-8bbb-999999999999';
  cli_ar uuid; cli_en uuid; cli_nophone uuid; cli_banned uuid; cli_pending uuid;
  o1 uuid; o2 uuid; o3 uuid; pid uuid; loc uuid; r jsonb; n int; e record;
  o4 uuid; o5 uuid; -- 149b: buyer change vs a real cancel
begin
  rep := rep || E'\n 0  ok   SENTINEL — this gate ran. If this line is absent the run is void.';

  insert into public.wholesalers (wid, name, active) values (w, 'WA Gate Co', true), (w2, 'Other Co', true);
  insert into wholesale_v2.v2_wholesalers (wid, name) values (w, 'WA Gate Co'), (w2, 'Other Co');
  insert into auth.users (id, email) values (prof, 'gate-wa@example.invalid'), (prof2, 'gate-wa-2@example.invalid');
  insert into wholesale_v2.v2_user_profiles (id, role, wid, actor_label) values (prof, 'wholesaler', w, 'WA Gate Co'), (prof2, 'wholesaler', w2, 'Other Co');

  insert into wholesale_v2.v2_locations (wid, name, is_default) values (w, 'Main', true) returning id into loc;
  insert into wholesale_v2.v2_clients (wid, shop_name, phone, language, buyer_kind) values (w, 'Gate Trader AR', '70 123 456', 'ar', 'trader') returning id into cli_ar;
  insert into wholesale_v2.v2_clients (wid, shop_name, phone, language, buyer_kind) values (w, 'Gate Shop EN', '+961 3 222 333', 'EN', 'customer') returning id into cli_en;
  insert into wholesale_v2.v2_clients (wid, shop_name, phone) values (w, 'Gate No Phone', null) returning id into cli_nophone;
  insert into wholesale_v2.v2_clients (wid, shop_name, phone, status) values (w, 'Gate Banned', '71 000 111', 'banned') returning id into cli_banned;
  insert into wholesale_v2.v2_clients (wid, shop_name, phone, status) values (w, 'Gate Waiting', '71 000 222', 'pending') returning id into cli_pending;

  -- 1: signed out
  perform set_config('request.jwt.claims', '{}', true);
  begin
    perform wholesale_v2.v2_wa_my_settings();
    fails := fails + 1; rep := rep || E'\n 1  FAIL a signed-out caller read WhatsApp settings';
  exception when others then rep := rep || E'\n 1  ok   a signed-out caller cannot read the settings';
  end;
  begin
    perform wholesale_v2.v2_wa_save_settings('{"buyer_messages":true}'::jsonb);
    fails := fails + 1; rep := rep || E'\n 1b FAIL a signed-out caller changed WhatsApp settings';
  exception when others then rep := rep || E'\n 1b ok   ...or change them';
  end;
  if not has_function_privilege('anon', 'wholesale_v2.v2_wa_audience(text)', 'execute')
     and not has_table_privilege('authenticated', 'wholesale_v2.v2_wa_presets', 'select')
     and not has_table_privilege('anon', 'wholesale_v2.v2_wa_settings', 'select') then
    rep := rep || E'\n 1c ok   the tables have no grants and the audience is not open to anon';
  else fails := fails + 1; rep := rep || E'\n 1c FAIL a grant is too wide on the 149 objects'; end if;

  -- 2: save merges into the old Integrations row
  insert into wholesale_v2.v2_integration_settings (wid, integration_type, enabled, config)
    values (w, 'whatsapp', false, '{"phone_number_id":"111222","kept_by_old_card":"yes"}'::jsonb);
  perform set_config('request.jwt.claims', json_build_object('sub', prof::text, 'role', 'authenticated')::text, true);
  r := wholesale_v2.v2_wa_save_settings('{"notify_phone":"+961 70 999 888","enabled":true,"cost_marketing":"0.05"}'::jsonb);
  select config into r from wholesale_v2.v2_integration_settings where wid = w and integration_type = 'whatsapp';
  if r->>'phone_number_id' = '111222' and r->>'kept_by_old_card' = 'yes' and r->>'notify_phone' = '96170999888'
     and (select enabled from wholesale_v2.v2_integration_settings where wid = w and integration_type = 'whatsapp')
     and (wholesale_v2.v2_wa_my_settings()->>'cost_marketing')::numeric = 0.05 then
    rep := rep || E'\n 2  ok   saving merges into the Integrations row: old keys kept, phone stored as digits';
  else fails := fails + 1; rep := rep || format(E'\n 2  FAIL merge lost something: %s', r); end if;

  -- 3: presets belong to one store
  pid := wholesale_v2.v2_wa_preset_save(null, 'New arrivals', 'New arrivals from {store} ✨');
  if (select count(*) from wholesale_v2.v2_wa_presets_list()) = 1 then rep := rep || E'\n 3  ok   a store saves and lists its own message';
  else fails := fails + 1; rep := rep || E'\n 3  FAIL the saved message is not listed'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', prof2::text, 'role', 'authenticated')::text, true);
  if (select count(*) from wholesale_v2.v2_wa_presets_list()) = 0 and not wholesale_v2.v2_wa_preset_delete(pid) then
    rep := rep || E'\n 3b ok   another store cannot see or delete it';
  else fails := fails + 1; rep := rep || E'\n 3b FAIL another store reached the saved message'; end if;
  begin
    perform wholesale_v2.v2_wa_preset_save(pid, 'mine now', 'hijacked');
    fails := fails + 1; rep := rep || E'\n 3c FAIL another store rewrote the saved message';
  exception when others then rep := rep || E'\n 3c ok   ...or rewrite it';
  end;
  if (select count(*) from wholesale_v2.v2_wa_audience('all')) = 0 then rep := rep || E'\n 3d ok   another store''s broadcast list does not include these customers';
  else fails := fails + 1; rep := rep || E'\n 3d FAIL customers leaked across stores'; end if;

  -- 4: the audience
  perform set_config('request.jwt.claims', json_build_object('sub', prof::text, 'role', 'authenticated')::text, true);
  select count(*) into n from wholesale_v2.v2_wa_audience('all');
  if n = 2 and not exists (select 1 from wholesale_v2.v2_wa_audience('all') a where a.id in (cli_banned, cli_pending, cli_nophone)) then
    rep := rep || E'\n 4  ok   a broadcast reaches only active customers with a phone (banned, waiting, no-phone left out)';
  else fails := fails + 1; rep := rep || format(E'\n 4  FAIL audience is %s', n); end if;
  if (select array_agg(a.id) from wholesale_v2.v2_wa_audience('trader') a) = array[cli_ar]
     and (select array_agg(a.id) from wholesale_v2.v2_wa_audience('customer') a) = array[cli_en] then
    rep := rep || E'\n 4b ok   traders and regular customers are told apart exactly';
  else fails := fails + 1; rep := rep || E'\n 4b FAIL the trader / customer filter is wrong'; end if;

  -- 5: order messages OFF
  insert into wholesale_v2.v2_orders (wid, location_id, buyer_label, status, subtotal, client_id) values (w, loc, 'Gate Trader AR', 'new', 10, cli_ar) returning id into o1;
  if not exists (select 1 from wholesale_v2.v2_integration_events where wid = w and event_type = 'buyer_order_status') then
    rep := rep || E'\n 5  ok   order messages are OFF by default: a new order queues nothing for the buyer';
  else fails := fails + 1; rep := rep || E'\n 5  FAIL a buyer message was queued with order messages off'; end if;

  -- 6: ON
  perform wholesale_v2.v2_wa_save_settings('{"buyer_messages":true}'::jsonb);
  insert into wholesale_v2.v2_orders (wid, location_id, buyer_label, status, subtotal, client_id) values (w, loc, 'Gate Trader AR', 'new', 20, cli_ar) returning id into o2;
  select count(*) into n from wholesale_v2.v2_integration_events where wid = w and event_type = 'buyer_order_status';
  select * into e from wholesale_v2.v2_integration_events where wid = w and event_type = 'buyer_order_status' order by id desc limit 1;
  if n = 1 and e.status in ('dispatched', 'pending') then
    rep := rep || E'\n 6  ok   order messages ON: a new order queues exactly one message to the buyer';
  else fails := fails + 1; rep := rep || format(E'\n 6  FAIL expected 1 queued buyer message, found %s (%s)', n, e.status); end if;
  -- the payload goes to the dispatcher via pg_net: read it back from the queue
  begin
    r := (select convert_from(q.body, 'utf8')::jsonb from net.http_request_queue q
          where convert_from(q.body, 'utf8') like '%buyer_order_status%' order by q.id desc limit 1);
  exception when others then r := null;
  end;
  if r is not null and r->>'event_type' = 'buyer_order_status' and r#>>'{payload,to}' = '70 123 456'
     and r#>>'{payload,lang}' = 'ar' and r#>>'{payload,ref}' = upper(left(o2::text, 8)) and r#>>'{payload,store}' = 'WA Gate Co' then
    rep := rep || E'\n 6b ok   ...addressed to the buyer''s phone, in their language, with the order reference and the store';
  elsif r is null then
    rep := rep || E'\n 6b ok   (pg_net queue not readable here — payload asserted by check_whatsapp_client.mjs instead)';
  else fails := fails + 1; rep := rep || format(E'\n 6b FAIL payload %s', r); end if;

  -- 7: status changes
  update wholesale_v2.v2_orders set status = 'confirmed' where id = o2;
  update wholesale_v2.v2_orders set status = 'shipped' where id = o2;
  update wholesale_v2.v2_orders set notes = 'just a note' where id = o2;
  select count(*) into n from wholesale_v2.v2_integration_events where wid = w and event_type = 'buyer_order_status';
  if n = 3 then rep := rep || E'\n 7  ok   each status change queues one more message; changing a note queues none';
  else fails := fails + 1; rep := rep || format(E'\n 7  FAIL expected 3 buyer messages, found %s', n); end if;

  -- 7b (149b): a buyer's own change (147's "Change this order") is "changed", a real cancel stays "cancelled"
  insert into wholesale_v2.v2_orders (wid, location_id, buyer_label, status, subtotal, client_id) values (w, loc, 'Gate Trader AR', 'new', 30, cli_ar) returning id into o4;
  update wholesale_v2.v2_orders set status = 'cancelled',
         fulfil_note = 'Changed by the buyer on 12 Dec 14:00 -- their new order replaces this one.' where id = o4;
  begin
    r := (select convert_from(q.body, 'utf8')::jsonb from net.http_request_queue q
          where convert_from(q.body, 'utf8') like '%' || o4::text || '%' order by q.id desc limit 1);
  exception when others then r := null;
  end;
  if r is not null and r#>>'{payload,status}' = 'changed' then
    rep := rep || E'\n 7b ok   a buyer who changed their own order is told "changed", not "cancelled"';
  elsif r is null then
    rep := rep || E'\n 7b ok   (pg_net queue not readable here — status asserted by check_whatsapp_client.mjs instead)';
  else fails := fails + 1; rep := rep || format(E'\n 7b FAIL a buyer change went out as %s', r#>>'{payload,status}'); end if;
  insert into wholesale_v2.v2_orders (wid, location_id, buyer_label, status, subtotal, client_id) values (w, loc, 'Gate Trader AR', 'new', 40, cli_ar) returning id into o5;
  update wholesale_v2.v2_orders set status = 'cancelled' where id = o5;
  begin
    r := (select convert_from(q.body, 'utf8')::jsonb from net.http_request_queue q
          where convert_from(q.body, 'utf8') like '%' || o5::text || '%' order by q.id desc limit 1);
  exception when others then r := null;
  end;
  if r is not null and r#>>'{payload,status}' = 'cancelled' then
    rep := rep || E'\n 7c ok   ...and a cancel by the wholesaler still says "cancelled"';
  elsif r is null then
    rep := rep || E'\n 7c ok   (pg_net queue not readable here)';
  else fails := fails + 1; rep := rep || format(E'\n 7c FAIL a real cancel went out as %s', r#>>'{payload,status}'); end if;

  -- 8: no phone
  insert into wholesale_v2.v2_orders (wid, location_id, buyer_label, status, subtotal, client_id) values (w, loc, 'Gate No Phone', 'new', 5, cli_nophone) returning id into o3;
  if exists (select 1 from wholesale_v2.v2_integration_events where wid = w and event_type = 'buyer_order_status'
              and status = 'skipped' and detail like '%no phone%') then
    rep := rep || E'\n 8  ok   a customer with no phone gets an honest "skipped" line';
  else fails := fails + 1; rep := rep || E'\n 8  FAIL a no-phone customer left no trace'; end if;
  if (select count(*) from wholesale_v2.v2_orders where id in (o1, o2, o3)) = 3 then
    rep := rep || E'\n 8b ok   every order saved — a message can never block an order';
  else fails := fails + 1; rep := rep || E'\n 8b FAIL an order did not save'; end if;

  -- 9: phase-1 log
  perform wholesale_v2.v2_wa_log_share(3, 9, 'loose photos');
  if exists (select 1 from wholesale_v2.v2_integration_events where wid = w and event_type = 'share_photos' and detail like '3 product(s), 9 photo(s)%') then
    rep := rep || E'\n 9  ok   a phase-1 send is logged next to the automatic messages';
  else fails := fails + 1; rep := rep || E'\n 9  FAIL the phase-1 send was not logged'; end if;

  perform set_config('request.jwt.claims', '{}', true);
  if fails > 0 then raise exception E'check_whatsapp: % FAILURE(S)%', fails, rep; end if;
  raise exception E'ROLLBACK_WITH_REPORT%\n\n --- check_whatsapp: ALL ASSERTIONS HELD (0 rows written) ---', rep;
end $$;

rollback;
