-- 166 — Orca approves its images before a product goes live (Desk #912, Dec 16 2026)
--
-- Hadi: "Make it approval based as well. So they have to approve it before it goes live."
-- 161 made Orca hands-free: aistudio-lab (live.ts autoLive) approved every image by itself and the product went live.
-- auto_settings.approve_first = true keeps all of that (price, sizes, stock, menus, hidden products tried again) but a person approves:
--   * the system's own approval ("Estalon (automatic)") is refused for such a store, so images stay "to review" in the Estalon app / Desk
--   * a product is sent to the website only when EVERY image of it is approved and nothing is still being made or redone
-- Undo: update aistudio.auto_settings set approve_first = false where client = 'wh:orca';

alter table aistudio.auto_settings add column if not exists approve_first boolean not null default false;
comment on column aistudio.auto_settings.approve_first is 'with auto_live: a person approves every image of a product before it goes to the website (166)';

-- 1. the system may not approve for this store
create or replace function aistudio._t_hold_auto_approve() returns trigger
language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
begin
  if exists (select 1 from aistudio.runs r join aistudio.auto_items i on i.id = r.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
              join aistudio.auto_settings s on s.client = a.client
             where r.job_file_id = new.id and s.approve_first and a.source = 'wholesale') then
    return null;      -- not approved: it stays "to review"
  end if;
  return new;
end $$;
drop trigger if exists hold_auto_approve on desk.job_files;
create trigger hold_auto_approve before update of status on desk.job_files for each row
  when (new.status = 'approved' and old.status is distinct from 'approved' and new.decided_by = 'Estalon (automatic)')
  execute function aistudio._t_hold_auto_approve();

-- 2. a product goes out when all its images are approved (main picture first)
create or replace function aistudio._publish_when_approved(p_item bigint) returns int
language plpgsql security definer set search_path to 'aistudio', 'desk', 'public', 'pg_temp' as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext('estalon-approve-first'), p_item::int);      -- two people approving at the same moment
  if exists (select 1 from aistudio.runs where auto_item = p_item and status in ('queued', 'running')) then return 0; end if;
  if exists (select 1 from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
              where r.auto_item = p_item and f.status in ('review', 'changes')) then return 0; end if;
  insert into aistudio.auto_publish (job_file_id, run_id, auto_job, target)
  select f.id, r.id, i.auto_job, case when s.publish_to = 'shopify' then 'shopify' else 'storefront' end
    from aistudio.runs r join desk.job_files f on f.id = r.job_file_id join aistudio.auto_items i on i.id = r.auto_item
    join aistudio.auto_jobs a on a.id = i.auto_job join aistudio.auto_settings s on s.client = a.client
   where r.auto_item = p_item and f.status = 'approved' and s.approve_first and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store'
     and not exists (select 1 from aistudio.auto_publish q where q.job_file_id = f.id)
   order by array_position(array['main','worn','closeup','colour'], r.slot) nulls last, r.id
  on conflict do nothing;
  get diagnostics n = row_count;
  if n > 0 then perform aistudio._kick('hook=auto_publish'); end if;
  return n;
end $$;
revoke all on function aistudio._publish_when_approved(bigint) from public, anon, authenticated;

do $mig$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('aistudio._t_file()'::regprocedure);
  a := $a$  elsif aj.source = 'wholesale' then$a$;
  b := $b$  elsif aj.source = 'wholesale' and st.approve_first then      -- 166: only when the whole product is approved
    perform aistudio._publish_when_approved(r.auto_item);
    return null;
  elsif aj.source = 'wholesale' then$b$;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '166: _t_file is not as expected'; end if;
  execute replace(d, a, b);

  -- the app is told, so it shows Approve / Ask for a change
  d := pg_get_functiondef('wholesale_v2.v2_estalon_shop()'::regprocedure);
  a := $a$jsonb_build_object('live', true, 'name',$a$;
  b := $b$jsonb_build_object('live', true, 'approve', coalesce(st.approve_first, false), 'name',$b$;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '166: v2_estalon_shop is not as expected'; end if;
  execute replace(d, a, b);
end $mig$;

-- 3. safety net, every 5 minutes: a fully approved product that was not sent yet (for example its last image could not be made)
create or replace function aistudio.approved_sweep() returns int
language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare x bigint; n int := 0;
begin
  for x in select distinct i.id from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
             join aistudio.auto_settings s on s.client = a.client join aistudio.runs r on r.auto_item = i.id
             join desk.job_files f on f.id = r.job_file_id
            where s.approve_first and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store' and a.created_at > now() - interval '60 days'
              and f.status = 'approved' and not exists (select 1 from aistudio.auto_publish q where q.job_file_id = f.id) loop
    n := n + aistudio._publish_when_approved(x);
  end loop;
  return n;
end $$;
revoke all on function aistudio.approved_sweep() from public, anon, authenticated;
select cron.schedule('aistudio-approved-sweep', '*/5 * * * *', 'select aistudio.approved_sweep()');

-- 4. the Desk task says what it is waiting for (aistudio-lab liveJobStatus writes "N of M live" and knows nothing of approvals)
create or replace function aistudio._approve_wait_text(p_job bigint) returns text
language sql stable security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
  select case when count(*) = 0 then null else
    count(*) || ' image' || case when count(*) = 1 then '' else 's' end || ' of ' || count(distinct i.id) || ' product' ||
    case when count(distinct i.id) = 1 then '' else 's' end || ' waiting for approval. A product goes live on the website, with the price, sizes and stock from Orca''s system, once all its images are approved.' end
  from aistudio.auto_jobs a join aistudio.auto_settings s on s.client = a.client and s.approve_first
  join aistudio.auto_items i on i.auto_job = a.id join aistudio.runs r on r.auto_item = i.id
  join desk.job_files f on f.id = r.job_file_id and f.status in ('review', 'changes')
  where a.desk_job = p_job and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store'
$$;
create or replace function aistudio._t_approve_wait_job() returns trigger
language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
declare t text := aistudio._approve_wait_text(new.id);
begin
  if t is not null then
    new.summary := t; new.status := 'awaiting_review';
    new.waiting_for := 'Orca: approve the images in the Estalon app (or ask for a change)';
  end if;
  return new;
end $$;
drop trigger if exists approve_wait_job on desk.jobs;
create trigger approve_wait_job before update of summary on desk.jobs for each row
  when (new.summary like '%live on the website, put there by Estalon%') execute function aistudio._t_approve_wait_job();
create or replace function aistudio._t_approve_wait_history() returns trigger
language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare t text := aistudio._approve_wait_text(new.job_id);
begin
  if t is null then return new; end if;
  if exists (select 1 from desk.history h where h.job_id = new.job_id and h.note = t) then return null; end if;
  new.note := t; new.status := 'awaiting_review';
  return new;
end $$;
drop trigger if exists approve_wait_history on desk.history;
create trigger approve_wait_history before insert on desk.history for each row
  when (new.note like '%live on the website, put there by Estalon%') execute function aistudio._t_approve_wait_history();

update aistudio.auto_settings set approve_first = true, updated_at = now(),
  note = note || ' · Dec 16 2026 (Desk #912): approve_first — Orca approves every image before a product goes live.' where client = 'wh:orca';
