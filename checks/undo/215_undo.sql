-- Undo of 215 (each company its own Shopify store). Quick stop without undoing anything: update aistudio.auto_settings set publish_to = 'none' where client = 'wh:desic';
-- Put the app back first. Products already in the store stay there. The old bodies: 166 (_publish_when_approved), 199 (_link_auto), 170/173 (v2_estalon_set_colour), 165/166 (v2_estalon_shop).
select cron.unschedule('estalon-site-sweep');
update aistudio.auto_settings set publish_to = 'storefront', shopify_shop = null, approve_first = false, fixed_set = false where client = 'wh:desic';
update wholesale_v2.v2_desk_links set default_channel = 'drive' where wid = 'desic';
delete from aistudio.auto_publish where target = 'site';
drop trigger if exists own_shop on aistudio.auto_settings;
drop trigger if exists own_shop_row on aistudio.auto_publish;
drop trigger if exists app_shop_quiet on aistudio.shopify_products;
do $u$
declare d text;
begin
  d := pg_get_functiondef('aistudio._link_auto(text,text,text,boolean,timestamptz)'::regprocedure);
  execute replace(d, '(auto_live or exists (select 1 from shops h where h.shop = p_shop and h.source = ''app''))', 'auto_live');
  d := pg_get_functiondef('wholesale_v2.v2_estalon_set_colour(bigint,text)'::regprocedure);
  execute replace(d, '  if aistudio._site_again(w, cd) then null;      -- 215' || chr(10) || '  elsif st.shopify_shop', '  if st.shopify_shop');
  d := pg_get_functiondef('wholesale_v2.v2_estalon_shop()'::regprocedure);
  execute replace(d, 'jsonb_strip_nulls(jsonb_build_object(''live'', false, ''fixed'', coalesce(st.fixed_set, false), ''site'', wholesale_v2._est_site(w)))', 'jsonb_build_object(''live'', false, ''fixed'', coalesce(st.fixed_set, false))');
  d := pg_get_functiondef('aistudio._shop_for(text)'::regprocedure);
  execute replace(d, 'coalesce((select h.shop from aistudio.shops h where lower(p_label) in (h.wid, ''wh:'' || h.wid, lower(h.vendor))),', 'coalesce((select x.shopify_shop from aistudio.auto_settings x where x.shopify_shop is not null and lower(x.client) = lower(p_label)),');
end $u$;
-- _publish_when_approved: run its text from 166 again. After that: drop function wholesale_v2._est_site(text), aistudio._site_again(text, text), aistudio.site_sweep(), aistudio._site_kick(), aistudio._site_ready(text), aistudio._t_own_shop(), aistudio._t_own_shop_row(), aistudio._t_app_shop_quiet();
-- _shop_for and _publish_when_approved read aistudio.shops, so the table goes last, when both have their old text.
