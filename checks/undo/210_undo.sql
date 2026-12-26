-- Undo of 210 (Estalon posts to Instagram, Facebook and TikTok). Takes the feature away; links of posts stay in the list as pasted ones.
select cron.unschedule('estalon-social');
drop trigger if exists soc_feed on desk.feed_posts;
drop trigger if exists soc_feed_gone on desk.feed_posts;
drop policy if exists estalon_social_video on storage.objects;
update wholesale_v2.v2_estalon_links l set source = 'hand' where source = 'auto' and place <> 'website' and not exists (select 1 from wholesale_v2.v2_estalon_links h where h.wid = l.wid and h.code = l.code and h.url = l.url and h.source = 'hand');
delete from wholesale_v2.v2_estalon_links where source = 'auto' and place <> 'website';
create unique index if not exists v2_estalon_links_auto on wholesale_v2.v2_estalon_links (wid, code) where source = 'auto';
-- now run the block "aistudio._link_auto" of 199_estalon_published_links.sql again, and only then:
-- drop index wholesale_v2.v2_estalon_links_site, wholesale_v2.v2_estalon_links_post;
delete from vault.secrets where id in (select secret from wholesale_v2.v2_social_accounts where secret is not null);
drop table if exists wholesale_v2.v2_social_sends, wholesale_v2.v2_social_posts, wholesale_v2.v2_social_media, wholesale_v2.v2_social_connects, wholesale_v2.v2_social_accounts, wholesale_v2.v2_social_settings, wholesale_v2.v2_social_uses cascade;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'wholesale_v2' and (p.proname like '\_soc\_%' or p.proname like 'v2\_social\_%' or p.proname = '_t_soc_feed') loop
    execute format('drop function if exists %s cascade', f.s);
  end loop;
end $$;
-- the bucket estalon-social is left: its pictures may be in posts that are out
