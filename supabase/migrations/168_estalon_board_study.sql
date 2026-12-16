-- 168 — The study of a mood board runs in its own small function, estalon-boards (Desk #914, Dec 16 2026)
-- Code: hadis-desk repo, studio/aistudio/estalon-boards/index.ts. aistudio-lab (the image maker) is not changed.

create or replace function aistudio._kick_board(p_dir bigint) returns void
language plpgsql security definer set search_path to 'aistudio', 'public', 'pg_temp' as $$
begin
  perform net.http_post(url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/estalon-boards?hook=study&board=' || p_dir || '&s=' ||
    (select decrypted_secret from vault.decrypted_secrets where name = 'studio_hook_secret'), body := '{}'::jsonb, timeout_milliseconds := 5000);
end $$;

do $mig$
declare d text; a text := $a$aistudio._kick('hook=board_study&board=' || p_dir)$a$;
begin
  d := pg_get_functiondef('desk._sg_study(bigint)'::regprocedure);
  if strpos(d, a) = 0 then raise exception '168: _sg_study is not as expected'; end if;
  execute replace(d, a, 'aistudio._kick_board(p_dir)');
end $mig$;

-- a product whose board is still being studied waits in the queue (aistudio-lab takes a product by moving it from queued to photos).
-- At most 10 minutes: after that it is made with what the board says now.
create or replace function aistudio._t_wait_for_board() returns trigger
language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
begin
  if new.created_at > now() - interval '10 minutes' and exists (
      select 1 from aistudio.auto_jobs a join desk.sg_directions d on d.id = a.direction_id
       where a.id = new.auto_job and coalesce((a.board->>'pending')::boolean, false) and d.study_state in ('queued', 'running') and d.deleted_at is null) then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists wait_for_board on aistudio.auto_items;
create trigger wait_for_board before update of status on aistudio.auto_items for each row
  when (new.status = 'photos' and old.status = 'queued') execute function aistudio._t_wait_for_board();

-- the study is finished: start what waited for it
create or replace function aistudio._board_ready(p_dir bigint) returns int
language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare x bigint; n int := 0;
begin
  for x in select i.id from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
            where a.direction_id = p_dir and i.status = 'queued' and a.status <> 'held' order by i.id loop
    perform aistudio._kick('hook=auto_item&item=' || x);
    n := n + 1;
  end loop;
  return n;
end $$;

-- every 5 minutes: a study that got cut off starts again
create or replace function aistudio.board_sweep() returns int
language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare x bigint; n int := 0;
begin
  for x in update desk.sg_directions set study_state = 'queued', study_at = now(), study_tries = study_tries + 1
            where deleted_at is null and study_tries < 5 and ((study_state = 'running' and study_at < now() - interval '7 minutes') or (study_state = 'queued' and study_at < now() - interval '1 minute'))
            returning id loop
    perform aistudio._kick_board(x);
    n := n + 1;
  end loop;
  update desk.sg_directions set study_state = 'failed', study_error = 'The study didn''t work this time. Try again.'
   where study_state in ('queued', 'running') and study_tries >= 5 and study_at < now() - interval '7 minutes';
  return n;
end $$;
select cron.schedule('estalon-board-sweep', '*/5 * * * *', 'select aistudio.board_sweep()');

revoke all on function aistudio._kick_board(bigint), aistudio._t_wait_for_board(), aistudio._board_ready(bigint), aistudio.board_sweep() from public, anon, authenticated;
