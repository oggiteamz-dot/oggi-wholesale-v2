-- Undo for 219 (Desk #1281). Bring everything back first: this forgets what was hidden. Then push the app without the Remove button.
do $c$ begin if exists (select 1 from wholesale_v2.v2_estalon_off where undone_at is null) or exists (select 1 from aistudio.site_off where state in ('off_todo', 'off', 'on_todo')) then raise exception 'bring the hidden and archived items back first'; end if; end $c$;
select cron.unschedule('estalon-off-sweep');
do $m$ declare d text; begin
  d := pg_get_functiondef('wholesale_v2.v2_estalon_batches(integer)'::regprocedure);
  d := replace(replace(replace(d, ' and not wholesale_v2._off_archived(i.id))) as b', ')) as b'), $q$ 'off', wholesale_v2._off_hidden(w, i.code),$q$, ''), $q$ 'archived', wholesale_v2._off_list(w),$q$, '');
  d := replace(d, $q$
         and (not exists (select 1 from aistudio.auto_items z where z.auto_job = a.id) or exists (select 1 from aistudio.auto_items z where z.auto_job = a.id and not wholesale_v2._off_archived(z.id)))$q$, '');
  if d like '%_off_%' then raise exception '219 undo: v2_estalon_batches looks different'; end if;
  execute d;
  d := replace(pg_get_functiondef('wholesale_v2.v2_estalon_colours(text)'::regprocedure), ' and not wholesale_v2._off_archived(i.id)', '');
  if d like '%_off_%' then raise exception '219 undo: v2_estalon_colours looks different'; end if;
  execute d;
end $m$;
drop trigger a_off_stop on aistudio.auto_publish;
drop function wholesale_v2.v2_estalon_item_off(bigint, text, boolean), wholesale_v2.v2_estalon_item_on(bigint[]), wholesale_v2._off_list(text), wholesale_v2._off_note(bigint, text, text, text, text, text),
  aistudio._code_on(text, text), aistudio._code_off(text, text, text, boolean), aistudio._site_make_again(bigint), aistudio._off_kick(), aistudio._t_off_stop(),
  wholesale_v2._off_hidden(text, text), wholesale_v2._off_archived(bigint), wholesale_v2._off_key(text);
drop table wholesale_v2.v2_estalon_off, aistudio.site_off;
