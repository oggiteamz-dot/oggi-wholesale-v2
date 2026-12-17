-- 172 — Approved images no longer freeze on the way to a wholesale store (Desk #936, Dec 17 2026)
-- SpeedX approved 83 images in one tap: every image started its own sender in the same second, the function ran out of memory
-- and 79 images stayed 'running' for ever. Now: one sender per approval, at most 2 at once, stuck storefront images go again,
-- and an image that still cannot be sent puts a note on its Desk job.

alter table aistudio.auto_publish add column if not exists claimed_at timestamptz;
alter table aistudio.auto_publish add column if not exists tries integer not null default 0;
alter table aistudio.auto_publish add column if not exists alerted_at timestamptz;

create or replace function aistudio._t_publish_claim() returns trigger
 language plpgsql set search_path to 'aistudio', 'pg_temp' as $f$
begin
  if new.status = 'running' and old.status is distinct from 'running' then
    new.claimed_at := now(); new.tries := coalesce(old.tries, 0) + 1;
  end if;
  return new;
end $f$;
drop trigger if exists publish_claim on aistudio.auto_publish;
create trigger publish_claim before update of status on aistudio.auto_publish for each row execute function aistudio._t_publish_claim();

create or replace function aistudio._kick(p_query text)
 returns void language plpgsql security definer set search_path to 'aistudio', 'public', 'pg_temp' as $f$
declare s text;
begin
  if p_query = 'hook=auto_publish' then      -- 172: one sender works through the whole queue; what is left goes with the 5-minute sweep
    if coalesce(current_setting('aistudio.publish_kicked', true), '') = txid_current()::text then return; end if;
    perform set_config('aistudio.publish_kicked', txid_current()::text, true);
    if (select count(*) from aistudio.auto_publish where status = 'running' and claimed_at > now() - interval '2 minutes') >= 2 then return; end if;
  end if;
  select decrypted_secret into s from vault.decrypted_secrets where name = 'studio_hook_secret';
  perform net.http_post(
    url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/aistudio-lab?s=' || s || '&' || p_query,
    body := '{}'::jsonb, timeout_milliseconds := 5000);
end $f$;

-- storefront only: sending one again replaces the same photo. On Shopify it would add the photo twice, so those are left alone.
create or replace function aistudio.publish_unstick() returns integer
 language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $f$
declare n int; x record;
begin
  update aistudio.auto_publish
     set status = case when tries < 5 then 'queued' else 'failed' end,
         error = case when tries < 5 then null else 'stuck: gave up after 5 tries' end
   where target = 'storefront' and status = 'running' and coalesce(claimed_at, created_at) < now() - interval '3 minutes';
  get diagnostics n = row_count;
  update aistudio.auto_publish set status = 'queued', error = null
   where target = 'storefront' and status = 'failed' and tries < 3 and created_at > now() - interval '1 day';
  for x in with a as (update aistudio.auto_publish set alerted_at = now()
                       where target = 'storefront' and status = 'failed' and tries >= 3 and alerted_at is null returning auto_job, error)
           select j.desk_job, count(*) c, max(a.error) err from a join aistudio.auto_jobs j on j.id = a.auto_job where j.desk_job is not null group by 1 loop
    update desk.jobs set status = 'blocked', waiting_for = 'Claude: ' || x.c || ' approved image(s) could not be put into the store', updated_at = now() where id = x.desk_job;
    insert into desk.history (job_id, by_name, kind, status, note)
    values (x.desk_job, 'Estalon', 'status', 'blocked', x.c || ' approved image(s) could not be put into the store after several tries: ' || left(coalesce(x.err, ''), 200));
  end loop;
  return n;
end $f$;
revoke all on function aistudio.publish_unstick() from public, anon, authenticated;

do $m$
declare d text; n text;
begin
  select pg_get_functiondef('aistudio.auto_sweep()'::regprocedure) into d;
  n := replace(d, $a$  perform aistudio._kick('hook=auto_tick');$a$, $b$  perform aistudio.publish_unstick();      -- 172
  perform aistudio._kick('hook=auto_tick');$b$);
  if n = d then raise exception 'auto_sweep: anchor not found'; end if;
  execute n;
  -- two photos of one new product at the same moment: the second waits instead of making the product twice
  select pg_get_functiondef('wholesale_v2.v2_auto_attach_image(text,text,text,text,jsonb,jsonb)'::regprocedure) into d;
  n := replace(d, $a$  if key = '' then raise exception 'no product code'; end if;$a$, $b$  if key = '' then raise exception 'no product code'; end if;
  perform pg_advisory_xact_lock(hashtext('v2-attach-image'), hashtext(p_wid || '/' || key));      -- 172$b$);
  if n = d then raise exception 'attach: anchor not found'; end if;
  execute n;
end $m$;
