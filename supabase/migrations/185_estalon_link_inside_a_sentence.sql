-- 185 · A link pasted inside a sentence (Dec 18 2026, Orca's mood boards 23-28)
--
-- Pinterest's "Share" button copies a whole sentence: "Check out this board I made on Pinterest! https://pin.it/abc".
-- The Style Guide's link box saved that sentence as the link, so estalon-boards could not open it and the board said
-- "None of the photos or links could be opened". Every way in (Estalon, the Desk, the client page) writes desk.sg_notes,
-- so the link is cleaned there, in the trigger that already runs before a note is saved. Nothing else changes.

-- the real address inside whatever was pasted; a Pinterest address without https:// gets it; no address = the text as it was
create or replace function desk._sg_clean_link(p_link text)
 returns text language sql immutable set search_path to 'pg_temp'
as $function$
  select coalesce(
    rtrim((regexp_match(p_link, '(https?://[^\s<>"]+)', 'i'))[1], '.,;:!?)"'''),
    'https://' || rtrim((regexp_match(p_link, '(?:^|\s)((?:[a-z0-9-]+\.)*(?:pin\.it|pinterest\.[a-z.]+)/[^\s<>"]+)', 'i'))[1], '.,;:!?)"'''),
    nullif(btrim(p_link), ''))
$function$;

create or replace function desk._t_sg_note_mark()
 returns trigger language plpgsql set search_path to 'desk', 'pg_temp'
as $function$
begin
  if new.link is not null then new.link := desk._sg_clean_link(new.link); end if;   -- 185
  if new.direction_id is not null and new.study is null and (new.link is not null or new.audio is not null) then new.study := 'waiting'; end if;
  return new;
end $function$;

-- two links pasted in the link box: both are kept (before, the second one was lost inside the sentence)
create or replace function public.sg_note(p_token text, p_item bigint, p_direction bigint, p_text text, p_b64 text default null::text, p_mime text default null::text, p_link text default null::text, p_company text default null::text)
 returns jsonb language plpgsql security definer set search_path to 'desk', 'extensions', 'pg_temp'
as $function$
declare w record; nid bigint; l text; ln text := desk._sg_clean_link(p_link);
begin
  select * into w from desk._sg_who(p_token, p_company);
  if p_item is null and p_direction is null then raise exception 'need_target'; end if;
  if p_item is not null and not exists (select 1 from desk.sg_items i join desk.sg_sets s on s.id = i.set_id where i.id = p_item and (cardinality(s.companies) = 0 or w.company = any(s.companies))) then raise exception 'not_found'; end if;
  if p_direction is not null and not exists (select 1 from desk.sg_directions d where d.id = p_direction and d.company = w.company and d.deleted_at is null) then raise exception 'not_found'; end if;
  if coalesce(btrim(p_text),'') = '' and p_b64 is null and coalesce(btrim(p_link),'') = '' then raise exception 'empty'; end if;
  if p_b64 is not null and length(p_b64) > 14000000 then raise exception 'too_big'; end if;
  insert into desk.sg_notes(company, user_id, by_name, item_id, direction_id, text, audio, mime, link)
  values (w.company, w.user_id, w.name, p_item, p_direction, coalesce(p_text,''), case when p_b64 is null then null else decode(p_b64,'base64') end, p_mime, ln)
  returning id into nid;
  if p_direction is not null then
    for l in select x from desk._sg_links(coalesce(p_text, '') || ' ' || coalesce(p_link, '')) x where x is distinct from ln loop   -- 167, 185
      insert into desk.sg_notes(company, user_id, by_name, direction_id, text, link) values (w.company, w.user_id, w.name, p_direction, '', l);
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'id', nid);
end $function$;

revoke all on function desk._sg_clean_link(text) from public, anon, authenticated;
