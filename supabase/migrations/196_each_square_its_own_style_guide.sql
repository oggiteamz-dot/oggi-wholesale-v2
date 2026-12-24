-- 196 — THE THREE SQUARES NO LONGER SHARE A STYLE GUIDE   (Desk #1103, Dec 24 2026)
-- Hadi: "I want them disconnected. Keep them all the same style guide, but disconnected from each other. Any update does not update them in any way anymore."
-- Before: Square Wholesale, Square Retail and Square Kids all read STYLE_SQUARE_v3 and one rulebook ("Square") on the Desk, and a Kids or Retail request
-- made on the Desk used Wholesale's mood board.
-- After:  each has its own written guide (aistudio.docs), its own rulebook (desk.client_profiles + profile_items) and its own mood boards. The words are copied
-- as they are today, so nothing looks different until somebody changes one of them.
--   Wholesale: STYLE_SQUARE_v3         rulebook "Square"         boards: company square (a request that only says "Square" lands here, as before)
--   Retail:    STYLE_SQUARE_RETAIL_v1  rulebook "Square Retail"  boards: company wh-square-retail
--   Kids:      STYLE_SQUARE_KIDS_v1    rulebook "Square Kids"    boards: company wh-square-kids
-- Still shared on purpose: RULEBOOK_v3_nb3(_app), how the image maker works for EVERY client (not a look), and Square's monthly limit.
-- Undo: checks/undo/196_undo.sql

-- 1 · the written guides
insert into aistudio.docs (name, body, updated_at)
select n, d.body, now() from aistudio.docs d cross join unnest(array['STYLE_SQUARE_RETAIL_v1', 'STYLE_SQUARE_KIDS_v1']) n
 where d.name = 'STYLE_SQUARE_v3' on conflict (name) do nothing;
update aistudio.auto_settings set style_doc = 'STYLE_SQUARE_RETAIL_v1', profile_client = 'Square Retail', updated_at = now(),
  note = note || ' · Dec 24 2026 (Desk #1103): own guide STYLE_SQUARE_RETAIL_v1, no longer shared with Wholesale or Kids.'
 where client in ('Square Retail', 'wh:square-retail') and style_doc = 'STYLE_SQUARE_v3';
update aistudio.auto_settings set style_doc = 'STYLE_SQUARE_KIDS_v1', profile_client = 'Square Kids', updated_at = now(),
  note = note || ' · Dec 24 2026 (Desk #1103): own guide STYLE_SQUARE_KIDS_v1, no longer shared with Wholesale or Retail.'
 where client in ('Square Kids', 'wh:square-kids') and style_doc = 'STYLE_SQUARE_v3';

-- 2 · the rulebooks on the Desk (every active rule, same order, same dates)
do $mig$
declare c text; o int := 0;
begin
  foreach c in array array['Square Retail', 'Square Kids'] loop
    o := o + 1;
    if exists (select 1 from desk.client_profiles where client = c) then continue; end if;
    insert into desk.client_profiles (client, labels, contact, summary, ai_budget, sort, updated_at, updated_by, owner_only)
    select c, case c when 'Square Retail' then array['Square Retail', 'Square 79', 'Square79'] else array['Square Kids', 'Square_Kids', 'SquareKids'] end,
           contact, 'THIS IS ' || upper(c) || '''S OWN RULEBOOK (Dec 24 2026). It started as a copy of Square''s; a change here touches no other Square, and theirs never touch this one. ' || summary,
           ai_budget, sort + o, now(), 'Claude', owner_only
      from desk.client_profiles where client = 'Square';
    insert into desk.profile_items (client, section, title, body, image_url, link_url, source, sort, active, added_at, added_by, updated_at, tag)
    select c, section, title, body, image_url, link_url, source, sort, true, added_at, added_by, updated_at, tag
      from desk.profile_items where client = 'Square' and active order by id;
  end loop;
end $mig$;
update desk.client_profiles set labels = array['Square Wholesale', 'Square China', 'Square Lebanon'], updated_at = now(), updated_by = 'Claude',
  summary = 'THIS IS SQUARE WHOLESALE''S RULEBOOK (since Dec 24 2026). Square Retail and Square Kids have their own; a change here does not reach them. ' || summary
 where client = 'Square' and summary not like 'THIS IS SQUARE WHOLESALE%';
-- the one rule that tied Retail to Wholesale's guide in words
update desk.profile_items set title = 'SQUARE RETAIL · men only, its own style guide (Hadi, Nov 23 + Dec 24) — read first', updated_at = now(),
  body = replace(body, 'Square Retail work follows exactly the same style guide as Square Wholesale: the STYLE GUIDE',
                       'Square Retail has its own style guide since Dec 24 2026 (a copy of Wholesale''s from that day, no longer linked to it): the STYLE GUIDE')
 where client in ('Square', 'Square Retail', 'Square Kids') and title like 'SQUARE RETAIL · same style guide as Wholesale%';

-- 3 · which rulebook and which boards a request gets. The exact name wins now ("Square Kids" used to be read as "Square")
create or replace function desk.profile_client_for(p_label text)
 returns text language sql stable set search_path to 'desk', 'pg_temp'
as $function$
  select p.client from desk.client_profiles p, lateral (select lower(btrim(coalesce(p_label, ''))) l) x
   where x.l = lower(p.client) or x.l = any (select lower(y) from unnest(p.labels) y) or x.l like lower(p.client) || ' %'
   order by (x.l = lower(p.client) or x.l = any (select lower(y) from unnest(p.labels) y)) desc, length(p.client) desc, p.sort limit 1
$function$;

create or replace function desk.profile_for_job(p_job bigint)
 returns jsonb language plpgsql security definer set search_path to 'desk', 'pg_temp'
as $function$
declare j desk.jobs; c text;
begin
  select * into j from desk.jobs where id = p_job;
  if j.id is null then raise exception 'unknown job %', p_job; end if;
  c := coalesce(desk.profile_client_for((select b.name from desk.brands b where b.id = desk._send_brand(p_job) or b.name = j.brand limit 1)),      -- 196: the exact line first
                desk.profile_client_for(j.owner_label));
  return jsonb_build_object('job', p_job, 'label', j.owner_label) || desk.profile_for(coalesce(c, j.owner_label));
end $function$;

create or replace function desk.style_guide_for_job(p_job bigint)
 returns jsonb language sql security definer set search_path to 'desk', 'pg_temp'
as $function$
  select desk.style_guide_for(c.id) from desk.jobs j join desk.companies c
      on c.id = coalesce((select l.style_company from wholesale_v2.v2_desk_links l where l.brand = desk._send_brand(j.id) and l.style_company is not null limit 1),
                         desk._company_for(j.owner_label)) where j.id = p_job
$function$;

create or replace function aistudio._board_company(p_wid text, p_client text)
 returns text language sql stable security definer set search_path to 'aistudio', 'desk', 'pg_temp'
as $function$
  select coalesce((select coalesce(l.style_company, l.company) from wholesale_v2.v2_desk_links l where l.wid = coalesce(p_wid, case when p_client like 'wh:%' then substr(p_client, 4) end)),
                  (select l.style_company from wholesale_v2.v2_desk_links l join desk.brands b on b.id = l.brand      -- 196: photos sent on the Desk
                    where lower(b.name) = lower(p_client) and l.style_company is not null limit 1),
                  aistudio._company_of(p_client))
$function$;

-- the Desk's "Style Guide" button on a client: Square Kids opens Square Kids
do $mig$
declare d text := pg_get_functiondef('public.sg_client_open(text,text,boolean)'::regprocedure); a text := 'co := desk._company_for(nm);';
begin
  if position('196' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'sg_client_open changed, look again'; end if;
  execute replace(d, a, 'select id into co from desk.companies where lower(name) = lower(nm) limit 1;      -- 196: the exact name first
  if co is null then co := desk._company_for(nm); end if;');
end $mig$;
