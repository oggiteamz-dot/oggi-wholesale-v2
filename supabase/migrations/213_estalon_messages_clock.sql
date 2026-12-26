-- 213 — Estalon messages: prices, who may ask, and the clock (Desk #1141). From db/e2/e2-03_clock.sql in oggi-wholesale-v3.
-- E2: the key between the database and the server function, today's prices, and the clock. Last, so that nothing runs before it is whole.
do $$ begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'estalon_messages_key') then perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'estalon_messages_key', 'estalon-messages: the database and the clock prove who they are'); end if;
  if not exists (select 1 from vault.decrypted_secrets where name = 'estalon_telegram_secret') then perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'estalon_telegram_secret', 'estalon-messages: Telegram proves who it is'); end if;
end $$;
/* Meta's rate card, "Rest of Middle East" (Bahrain, Jordan, Lebanon, Yemen), the same on 2026-10-01 and 2027-01-01. '' is only a careful guess for the others until they are needed. */
insert into wholesale_v2.v2_estalon_rates (app, kind, country, usd, from_day, source) values
  ('whatsapp', 'utility', '961', 0.0091, '2026-10-01', 'Meta rate card, Rest of Middle East'), ('whatsapp', 'service', '961', 0.0091, '2026-10-01', 'Meta rate card; the first 1,000 a month are free'),
  ('whatsapp', 'utility', '', 0.0091, '2026-10-01', 'not looked up, taken from Lebanon'), ('whatsapp', 'service', '', 0.0091, '2026-10-01', 'not looked up, taken from Lebanon') on conflict do nothing;
do $$ begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then perform cron.schedule('estalon-messages', '* * * * *', 'select wholesale_v2._est_msg_tick()'); end if;
end $$;
