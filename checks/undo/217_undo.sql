-- Undo of 217: back to 5 changes per image
do $m$
declare a text := pg_get_functiondef('wholesale_v2.v2_estalon_ask_change(bigint,text,text,text,text)'::regprocedure);
        b text := pg_get_functiondef('wholesale_v2.v2_estalon_batches(integer)'::regprocedure); a2 text; b2 text;
begin
  a2 := replace(replace(a, 'used >= 10 then', 'used >= 5 then'), '''changes_left'', 9 - used', '''changes_left'', 4 - used');
  b2 := replace(b, '''changes_left'', greatest(0, 10 - (', '''changes_left'', greatest(0, 5 - (');
  if a2 not like '%used >= 5 then%' or a2 not like '%4 - used%' or b2 not like '%greatest(0, 5 - (%' then raise exception '217: the live functions look different, nothing changed'; end if;
  execute a2; execute b2;
end $m$;
