-- 169 — A Pinterest link that was refused for a moment is not lost (Desk #914, Dec 17 2026)
-- Pinterest opened the same public board one minute and refused it the next. estalon-boards now asks up to 4 times and remembers the photos a
-- link gave (study_urls), and the sweep studies a board again when a Pinterest link on it was refused: every 30 minutes, at most 3 times.
alter table desk.sg_notes
  add column if not exists study_urls    text[],
  add column if not exists study_retries int not null default 0;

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
  for x in with again as (
      update desk.sg_notes s set study = 'waiting', study_why = null, study_retries = s.study_retries + 1
        from desk.sg_directions d
       where d.id = s.direction_id and d.deleted_at is null and d.study_state in ('done', 'failed') and d.study_at < now() - interval '30 minutes'
         and not s.deleted and s.study = 'failed' and s.study_retries < 3 and s.link ~* '^https?://([a-z0-9-]+\.)*(pin\.it|pinterest\.[a-z.]+)/'
      returning s.direction_id) select distinct direction_id from again loop
    perform desk._sg_study(x);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function aistudio.board_sweep() from public, anon, authenticated;
