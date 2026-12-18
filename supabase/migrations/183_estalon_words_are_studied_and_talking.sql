-- 183 — Gemini studies every mood board by itself, words too; and people can talk instead of type (Desk #949, Dec 18 2026)
-- Hadi: "whenever they create a new direction or they even add to the mood board, I don't want you to do the analysis of it. I want Gemini to take that
-- info and analyze it itself" and "a lot of people have ideas that they don't know how to write. Just give them the ability to talk".
-- Photos, Pinterest links and voice notes were studied already (170, edge function estalon-boards). New: a board made of words only (its description,
-- a written note), and again whenever its words change. Talking: edge function estalon-voice (hadis-desk studio/aistudio/estalon-voice).
create or replace function desk._t_sg_note_study() returns trigger language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
begin
  if new.direction_id is null then return null; end if;
  if tg_op = 'INSERT' then perform desk._sg_study(new.direction_id);
  elsif new.deleted and not old.deleted then perform desk._sg_study(new.direction_id); end if;
  return null;
end $$;
create or replace function desk._t_sg_dir_study() returns trigger language plpgsql security definer set search_path to 'desk', 'pg_temp' as $$
declare a text := length(btrim(regexp_replace(coalesce(new.note, ''), 'https?://\S+', '', 'g')))::text; b text;
begin
  if new.is_default or new.deleted_at is not null then return null; end if;
  if tg_op = 'INSERT' then
    if a::int > 2 then perform desk._sg_study(new.id); end if;
  elsif new.note is distinct from old.note or new.use_for is distinct from old.use_for then
    if a::int > 2 or btrim(coalesce(new.look, '')) <> '' then perform desk._sg_study(new.id); end if;
  end if;
  return null;
end $$;
drop trigger if exists sg_dir_study on desk.sg_directions;
create trigger sg_dir_study after insert or update of note, use_for on desk.sg_directions for each row execute function desk._t_sg_dir_study();

-- talking instead of typing: who is asking, and how many times today (edge function estalon-voice)
create table if not exists wholesale_v2.v2_estalon_voice_uses (wid text not null, day date not null default current_date, n int not null default 0, primary key (wid, day));
alter table wholesale_v2.v2_estalon_voice_uses enable row level security;
revoke all on wholesale_v2.v2_estalon_voice_uses from public, anon, authenticated;
create or replace function wholesale_v2.v2_estalon_voice_start() returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := _cats_wid(); k int;
begin
  if not v2_has_module(w, 'desk') then raise exception 'plan_no_desk'; end if;
  insert into v2_estalon_voice_uses as u (wid, n) values (w, 1) on conflict (wid, day) do update set n = u.n + 1 returning n into k;
  if k > 300 then raise exception 'too_many_today'; end if;
  return jsonb_build_object('wid', w, 'n', k);
end $$;
revoke all on function wholesale_v2.v2_estalon_voice_start() from public, anon;
grant execute on function wholesale_v2.v2_estalon_voice_start() to authenticated;
