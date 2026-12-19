-- 160 — Estalon: the website panel reads either sign-in   (RECOVERED 19 Dec 2026 by C0, Desk #997)
--
-- This file was missing from the repo. It was run by hand between 14 and 16 December and left no row in the migration history.
-- What is left of it in the live database is one line of v2_estalon_shop(), marked "-- 160": when the caller has no store of their own,
-- ask wholesale_v2._est_wid() if such a function exists. That function does not exist on the live database today, so the line does nothing;
-- it is kept because it is live. v2_estalon_shop() itself is made by 161 and changed by 165 and 166. Read in number order this file therefore
-- does nothing the first time, and puts the line in when it is run again after 166. Safe to run any number of times.
do $fix$
declare d text; a text := $a$  if w is null then raise exception 'not_signed_in'; end if;$a$;
begin
  if to_regprocedure('wholesale_v2.v2_estalon_shop()') is null then return; end if;
  d := pg_get_functiondef('wholesale_v2.v2_estalon_shop()'::regprocedure);
  if position('-- 160' in d) > 0 or position(a in d) = 0 then return; end if;
  execute overlay(d placing $b$  if w is null and to_regprocedure('wholesale_v2._est_wid()') is not null then execute 'select wholesale_v2._est_wid()' into w; end if;   -- 160
$b$ || a from position(a in d) for length(a));
end $fix$;
