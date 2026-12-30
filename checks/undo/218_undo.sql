-- Undo for 218 (Desk #1279). Clients, logins and limits made in the console stay. Resume every paused client first: this forgets who was paused.
do $c$ begin if exists (select 1 from wholesale_v2.v2_estalon_paused) then raise exception 'resume the paused clients first'; end if; end $c$;
drop function public.estalon_console(text, text, jsonb);
drop function wholesale_v2._con_login(text, text, text, text), wholesale_v2._con_client(text), wholesale_v2._con_list(), wholesale_v2._con_log(text, text, text, jsonb), wholesale_v2._con_name(text), wholesale_v2._con_wids(text);
drop table wholesale_v2.v2_estalon_paused, wholesale_v2.v2_estalon_console_people;
