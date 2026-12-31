-- Undo for 220 + 220a. First push the app without estalon/edit.js, and put orca-shop version 7 back (or no-matrix items stay hidden with an error).
-- The hero style alone: update aistudio.auto_settings set style_doc = 'STYLE_ORCA_v4_web' where style_doc = 'STYLE_ORCA_v5_web';
do $c$ begin if exists (select 1 from aistudio.auto_items where details ? 'recode') then raise exception 'images are being printed with a new code, wait a minute'; end if; end $c$;
update aistudio.auto_settings set style_doc = 'STYLE_ORCA_v4_web' where style_doc = 'STYLE_ORCA_v5_web';
select cron.unschedule('estalon-code-sweep');
drop trigger code_gate on aistudio.auto_items; drop trigger wait_for_code on aistudio.auto_items; drop trigger code_answer on orcashop.items; drop trigger recode_keep on aistudio.runs;
do $m$ declare f text; begin
  f := replace(pg_get_functiondef('aistudio._t_plan_style()'::regprocedure), $q$ ||
        case when aistudio._board_text(bd) = '' and new.plan_meta->>'style' = 'STYLE_ORCA_v5_web' then aistudio._hero_scene((new.plan_meta->>'auto_item')::bigint) else '' end);$q$, ');');
  if f like '%_hero_scene%' then raise exception '220 undo: _t_plan_style looks different'; end if;
  execute f;
  execute replace(pg_get_functiondef('wholesale_v2.v2_estalon_shop()'::regprocedure), $q$ and coalesce(o.data->'data'->>'matrix', '') <> 'false' then$q$, ' then');
end $m$;
drop function wholesale_v2.v2_estalon_item_edit(bigint, jsonb), aistudio._t_code_gate(), aistudio._t_wait_for_code(), aistudio._t_code_answer(), aistudio._t_recode_keep(), aistudio.code_sweep(), aistudio._code_fail(text, bigint),
  aistudio._code_look(text), aistudio._code_checked(bigint), aistudio._plain_code_why(text, text), aistudio._hero_scene(bigint);
drop table aistudio.hero_used, aistudio.hero_scenes, aistudio.hero_times;
