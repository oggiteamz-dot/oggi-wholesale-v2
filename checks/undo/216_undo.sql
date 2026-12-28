-- Undo of 216 (editing an approved image). Put the app back first (the commit before), then run this. Edits that were made stay as they are.
do $mig$
declare d text;
begin
  d := pg_get_functiondef('wholesale_v2.v2_estalon_ask_change(bigint, text, text, text, text)'::regprocedure);
  d := replace(d, $a$  if x.fstatus = 'approved' and wholesale_v2._est_on_its_way(x.file_id) then raise exception 'on_its_way'; end if;      -- 216$a$,
                  $m$  if st in ('delivered', 'sending') then raise exception 'already_delivered'; end if;$m$);
  d := regexp_replace(d, $r$  if x\.fstatus = 'approved' then      -- 216.*?end if;\n$r$, '');
  execute d;
  d := pg_get_functiondef('wholesale_v2.v2_estalon_batches(integer)'::regprocedure);
  d := regexp_replace(d, $r$,\s*'old', case when f\.status in \('review', 'changes'\) then wholesale_v2\._est_old\(f\.id\) end$r$, '');
  execute d;
  d := pg_get_functiondef('aistudio._publish_when_approved(bigint)'::regprocedure);
  d := replace(replace(d, ' again boolean;', ''), 'if not again and exists', 'if exists');
  d := regexp_replace(d, $r$  again := exists[^;]*;\n$r$, '');
  d := regexp_replace(d, $r$  -- 216: already on the website.*?none of its images are waiting\.\n$r$, '');
  d := regexp_replace(d, $r$  -- 216: the new version shows the same colour.*?r\.colour is null;\n$r$, '');
  execute d;
  d := pg_get_functiondef('wholesale_v2.v2_auto_attach_image(text, text, text, text, jsonb, jsonb)'::regprocedure);
  d := replace(d, 'if run is not null and wholesale_core.estalon_swap', 'if con and run is not null and wholesale_core.estalon_swap');
  d := replace(d, ' (216: in every store)', '');
  d := replace(d, '    if con then perform wholesale_core.estalon_attached(pid, run); end if;
    return', '    perform wholesale_core.estalon_attached(pid, run);
    return');
  d := replace(d, '  con := wholesale_v2._est_connected(p_wid);
  run := ', '  con := wholesale_v2._est_connected(p_wid);
  if con then
    run := ');
  d := replace(d, '  if con then      -- 216
', '');
  execute d;
end $mig$;
drop function if exists wholesale_v2.v2_estalon_keep_old(bigint);
drop function if exists wholesale_v2._est_old(bigint);
drop function if exists wholesale_v2._est_on_its_way(bigint);
drop function if exists wholesale_v2._est_is_out(bigint);
-- wholesale_v2.v2_estalon_edits stays (which version was approved before each edit).
