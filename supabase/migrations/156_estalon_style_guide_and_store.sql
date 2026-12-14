-- 156 — Estalon: Style Guide tab + images straight into the wholesale store (Dec 14 2026)
-- Applied live as migration "estalon_style_guide_and_store_link".
--
-- 1. Every wholesaler gets a Desk client company + Desk client user the first time it is needed (Square already had one).
-- 2-3. The Desk's own style-guide functions (public.sg_*) accept the Estalon app: token 'estalon' + the store's sign-in.
--      Same items, picks, directions and notes as the Desk — it IS the Desk's style guide.
-- 4. Estalon's brain reads the store's live picks / active direction for every new wholesale item (trigger on aistudio.plans).
-- 5. v2_estalon_add_item: optional price, category from Men/Women/Kids, Desk company made on first use.
-- 6. v2_estalon_approve: "Add to my store" — approves the images on the Desk; the existing trigger aistudio._t_file then
--    publishes them into the store (auto_publish -> v2_auto_attach_image: matched by item code, or a new product).
-- 7. v2_estalon_batches: each image says whether it is in the store yet.
-- Mood-board photos a store adds live in its own folder of the public bucket (<wid>/_style/...), same storage rule as product photos.

create or replace function wholesale_v2._ensure_desk_link(p_wid text)
returns wholesale_v2.v2_desk_links language plpgsql security definer
set search_path to 'wholesale_v2', 'desk', 'extensions', 'pg_temp' as $$
declare lk wholesale_v2.v2_desk_links; wbrand text; wphone text; cid text; duid uuid;
begin
  select * into lk from wholesale_v2.v2_desk_links where wid = p_wid;
  if lk.wid is not null and lk.company is not null and lk.desk_user is not null then return lk; end if;
  select coalesce(nullif(v.brand, ''), v.name, v.wid), v.contact_phone into wbrand, wphone from wholesale_v2.v2_wholesalers v where v.wid = p_wid;
  if wbrand is null then raise exception 'unknown_store'; end if;
  perform pg_advisory_xact_lock(hashtext('estalon-desk-link:' || p_wid));
  select * into lk from wholesale_v2.v2_desk_links where wid = p_wid;
  cid := coalesce(lk.company, 'wh-' || regexp_replace(lower(p_wid), '[^a-z0-9-]', '-', 'g'));
  insert into desk.companies (id, name) values (cid, wbrand) on conflict (id) do nothing;
  duid := lk.desk_user;
  if duid is null then
    select u.id into duid from desk.users u where u.login = 'estalon-' || p_wid;
    if duid is null then
      insert into desk.users (name, login, pass_hash, role, company, phone, lang)
      values (wbrand || ' (Estalon app)', 'estalon-' || p_wid, extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')),
              'client', cid, coalesce(nullif(btrim(wphone), ''), 'estalon-app'), 'en')
      returning id into duid;
    end if;
  end if;
  insert into wholesale_v2.v2_desk_links (wid, company, brand, desk_user) values (p_wid, cid, lk.brand, duid)
  on conflict (wid) do update set company = coalesce(v2_desk_links.company, excluded.company),
                                  desk_user = coalesce(v2_desk_links.desk_user, excluded.desk_user);
  select * into lk from wholesale_v2.v2_desk_links where wid = p_wid;
  return lk;
end $$;
revoke all on function wholesale_v2._ensure_desk_link(text) from public, anon, authenticated;

create or replace function wholesale_v2._sg_identity()
returns table (out_user uuid, out_name text, out_company text) language plpgsql security definer
set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := wholesale_v2.v2_my_wid(); lk wholesale_v2.v2_desk_links;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'signed_out'; end if;
  lk := wholesale_v2._ensure_desk_link(w);
  return query select lk.desk_user,
    coalesce((select coalesce(nullif(v.brand, ''), v.name) from wholesale_v2.v2_wholesalers v where v.wid = w), w), lk.company;
end $$;
revoke all on function wholesale_v2._sg_identity() from public, anon, authenticated;

create or replace function desk._sg_who(p_token text, p_company text default null::text)
returns table (user_id uuid, name text, company text, is_team boolean) language plpgsql security definer
set search_path to 'desk', 'extensions', 'pg_temp' as $function$
declare u desk.users;
begin
  if p_token = 'estalon' then
    return query select x.out_user, x.out_name, x.out_company, false from wholesale_v2._sg_identity() x;
    return;
  end if;
  select u2.* into u from desk.sessions s join desk.users u2 on u2.id = s.user_id
   where s.token = coalesce(p_token,'') and s.expires_at > now();
  if u.id is null or u.disabled_at is not null then raise exception 'signed_out'; end if;
  if u.role = 'client' then
    if u.company is null or coalesce(u.upload_only,false) then raise exception 'not_allowed'; end if;
    return query select u.id, u.name, u.company, false;
  elsif u.role in ('owner','member') then
    if p_company is null or not exists (select 1 from desk.companies c where c.id = p_company) then raise exception 'pick_client'; end if;
    return query select u.id, u.name, p_company, true;
  else raise exception 'not_allowed'; end if;
end $function$;

create or replace function aistudio.live_style_text(p_wid text)
returns text language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare co text; act desk.sg_directions; out text := ''; s text; yes text; no text; ny int; nn int; nt text;
begin
  select company into co from wholesale_v2.v2_desk_links where wid = p_wid;
  if co is null then return ''; end if;
  select * into act from desk.sg_directions where company = co and active limit 1;
  if act.id is not null and not act.is_default then
    out := out || E'\nACTIVE VISUAL DIRECTION (made by the client — the primary guide while it is on): ' || act.name ||
           case when coalesce(btrim(act.note), '') <> '' then ' — ' || act.note else '' end;
    select string_agg('- ' || coalesce(nullif(btrim(n.text), ''), '') || coalesce(' ' || coalesce(n.transcript, ''), '') ||
             case when n.link is not null then ' (reference: ' || n.link || ')' else '' end, E'\n' order by n.at)
      into nt from (select * from desk.sg_notes where direction_id = act.id and not deleted order by at desc limit 25) n;
    if nt is not null then out := out || E'\nDirection notes and references:\n' || nt; end if;
  end if;
  foreach s in array array['mood', 'poses', 'faces', 'multicolour'] loop
    select count(*) filter (where v.vote = 1), count(*) filter (where v.vote = -1),
           left(string_agg(distinct case when v.vote = 1 then coalesce(nullif(i.label, ''), i.grp) ||
                case when s = 'poses' and i.meta ? 'how' then ' (' || (i.meta->>'how') || ')' else '' end ||
                case when s <> 'faces' and coalesce(i.grp, '') <> '' and coalesce(i.label, '') <> '' then ' [' || i.grp || ']' else '' end end, '; '), 1800),
           left(string_agg(distinct case when v.vote = -1 then coalesce(nullif(i.label, ''), i.grp) end, '; '), 600)
      into ny, nn, yes, no
      from desk.sg_votes v join desk.sg_items i on i.id = v.item_id join desk.sg_sets st on st.id = i.set_id
     where v.company = co and st.section = s;
    if coalesce(ny, 0) + coalesce(nn, 0) > 0 then
      out := out || E'\n' || upper(s) || case when s = 'faces' then ' (LOOK ONLY — never copy a real face)' else '' end ||
             ' — liked (' || ny || '): ' || coalesce(yes, '-') || '. Avoid (' || nn || '): ' || coalesce(no, '-') || '.';
    end if;
  end loop;
  if out = '' then return ''; end if;
  return E'\n\nLIVE STYLE GUIDE — what this client picked on its Style Guide tab (Desk / Estalon app). Follow it on top of the style guide; ' ||
         E'where they disagree the client''s picks win, but every product rule still applies.' || out;
end $$;
revoke all on function aistudio.live_style_text(text) from public, anon, authenticated;

create or replace function aistudio._t_plan_style() returns trigger language plpgsql security definer
set search_path to 'aistudio', 'pg_temp' as $$
declare w text; t text;
begin
  if new.plan_meta ? 'auto_item' then
    select coalesce(a.wid, (select s.wid from aistudio.auto_settings s where s.client = a.client)) into w
      from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where i.id = (new.plan_meta->>'auto_item')::bigint;
    if w is not null then
      t := aistudio.live_style_text(w);
      if coalesce(t, '') <> '' then
        new.plan_meta := jsonb_set(new.plan_meta, '{extra}', to_jsonb(coalesce(new.plan_meta->>'extra', '') || t));
      end if;
    end if;
  end if;
  return new;
exception when others then return new;
end $$;
drop trigger if exists plan_live_style on aistudio.plans;
create trigger plan_live_style before insert on aistudio.plans for each row execute function aistudio._t_plan_style();

-- 5. v2_estalon_add_item: as in 155, plus price, category, and _ensure_desk_link. Changed lines:
--      price := nullif(regexp_replace(coalesce(p_item->>'price', ''), '[^0-9.]', '', 'g'), '');
--      perform wholesale_v2._ensure_desk_link(w);              (right after _ensure_wh_settings)
--      details gains 'price', price, 'category', case gender when 'Men' then 'Men' when 'Women' then 'Women' when 'Kids' then 'Kids' end
--    (full live text: select pg_get_functiondef('wholesale_v2.v2_estalon_add_item(text,jsonb,text)'::regprocedure))

create or replace function wholesale_v2.v2_estalon_approve(p_runs bigint[])
returns jsonb language plpgsql security definer set search_path to 'wholesale_v2', 'public', 'pg_temp' as $$
declare w text := wholesale_v2.v2_my_wid(); r record; n int := 0; who text; jobs bigint[] := '{}'; j bigint;
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  who := coalesce((select coalesce(nullif(v.brand, ''), v.name) from wholesale_v2.v2_wholesalers v where v.wid = w), w) || ' (Estalon app)';
  for r in select ru.id as run_id, f.id as file_id, f.status as fstatus, a.desk_job
             from aistudio.runs ru join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
             join desk.job_files f on f.id = ru.job_file_id
            where ru.id = any(coalesce(p_runs, '{}')) and a.wid = w and a.source = 'wholesale' loop
    if r.fstatus in ('approved', 'replaced', 'removed') then continue; end if;
    update desk.job_files set status = 'approved', decided_by = who, decided_side = 'client', decided_at = now() where id = r.file_id;
    n := n + 1;
    if not (r.desk_job = any(jobs)) then jobs := jobs || r.desk_job; end if;
  end loop;
  foreach j in array jobs loop
    insert into desk.history (job_id, by_name, kind, note) values (j, who, 'update', 'Approved images in the Estalon app — they go into the store by themselves.');
    if not exists (select 1 from desk.job_files where job_id = j and status in ('review', 'changes')) then
      update desk.jobs set status = 'done', waiting_for = '', summary = 'The store approved every image in the Estalon app; they were sent into its wholesale store.',
        summary_at = now(), updated_at = now() where id = j and status <> 'done';
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'approved', n);
end $$;
revoke all on function wholesale_v2.v2_estalon_approve(bigint[]) from public, anon;
grant execute on function wholesale_v2.v2_estalon_approve(bigint[]) to authenticated;

-- 7. v2_estalon_batches: as in 155, each image object gains
--      'store', (select p.status from aistudio.auto_publish p where p.run_id = r.id order by p.id desc limit 1)
--    (full live text: select pg_get_functiondef('wholesale_v2.v2_estalon_batches(integer)'::regprocedure))
