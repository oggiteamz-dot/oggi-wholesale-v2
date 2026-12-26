-- The way back of db/e2: "your batch is ready" on WhatsApp, Telegram and WeChat. First the soft way, which is enough: nothing is sent any more, and
-- the page and the links are gone for everybody.
update wholesale_v2.v2_estalon_prefs set connected = false;
select cron.unschedule('estalon-messages');

-- The whole way, only if it must go for good. The ear of the Lead Pool (leadpool-whatsapp) goes on by itself without est_wa_in and est_wa_status.
/*
drop function if exists wholesale_api.batch_messages(), wholesale_api.batch_messages_do(text, jsonb);
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'wholesale_v2'::regnamespace
             and (p.proname like '\_est\_msg\_%' or p.proname like 'est\_msg\_%' or p.proname like 'est\_tg\_%' or p.proname like 'est\_wa\_%' or p.proname like 'est\_wx\_%'
                  or p.proname in ('v2_estalon_messages', 'v2_estalon_messages_do', 'v2_estalon_batch_page', 'v2_estalon_batch_page_do')) loop
    execute format('drop function if exists %s cascade', f);
  end loop;
end $$;
drop table if exists wholesale_v2.v2_estalon_sends, wholesale_v2.v2_estalon_batch_links, wholesale_v2.v2_estalon_connects, wholesale_v2.v2_estalon_receivers, wholesale_v2.v2_estalon_rates, wholesale_v2.v2_estalon_apps;
alter table wholesale_v2.v2_estalon_prefs drop column if exists apps;
delete from vault.secrets where name in ('estalon_messages_key', 'estalon_telegram_secret', 'estalon_telegram_token');
*/
