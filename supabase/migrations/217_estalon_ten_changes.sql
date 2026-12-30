-- 217 (Desk #1272, Hadi, Dec 30 2026): one Estalon image can be changed 10 times, was 5. Orca hit the limit on three pictures in one morning.
-- Only the numbers change; both functions are otherwise the live ones. Undo: checks/undo/217_undo.sql
do $m$
declare a text := pg_get_functiondef('wholesale_v2.v2_estalon_ask_change(bigint,text,text,text,text)'::regprocedure);
        b text := pg_get_functiondef('wholesale_v2.v2_estalon_batches(integer)'::regprocedure); a2 text; b2 text;
begin
  a2 := replace(replace(a, 'used >= 5 then', 'used >= 10 then'), '''changes_left'', 4 - used', '''changes_left'', 9 - used');
  b2 := replace(b, '''changes_left'', greatest(0, 5 - (', '''changes_left'', greatest(0, 10 - (');
  if a2 not like '%used >= 10 then%' or a2 not like '%9 - used%' or b2 not like '%greatest(0, 10 - (%' then raise exception '217: the live functions look different, nothing changed'; end if;
  execute a2; execute b2;
end $m$;
