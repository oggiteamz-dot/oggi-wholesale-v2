-- 214 — Estalon messages: which message apps a batch may be sent to (Desk #1141). From db/e2/e2-04_places.sql in oggi-wholesale-v3.
-- Which message apps may be ticked in a new batch, besides WhatsApp: those that work, and that somebody of this company really gets.
create or replace function wholesale_v2._est_message_places(p_wid text) returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(a.app order by a.app), '{}') from wholesale_v2.v2_estalon_apps a
   where a.app in ('telegram', 'wechat') and a.state = 'ready' and wholesale_v2._est_connected(p_wid)
     and exists (select 1 from wholesale_v2.v2_estalon_receivers r where r.wid = p_wid and r.app = a.app and r.is_on and r.state = 'ok') $$;
revoke all on function wholesale_v2._est_message_places(text) from public, anon, authenticated;
