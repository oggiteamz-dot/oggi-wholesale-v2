-- 178 — Pictures open fast (Desk #944, 18 Dec 2026)
--
-- Every tile showed the full original file, 2 MB each from the automatic route. Now every product picture gets three
-- small WebP copies, made once by the edge function small-pictures and kept under _s/<width>/<path>.webp in the same
-- bucket. This keeps the list of what was made, and of what is missing.
--
-- Nothing is put on storage.objects (no trigger): a mistake there would stop every upload in the project.

create table if not exists wholesale_v2.v2_small_pictures (
  path       text primary key,
  etag       text,
  tries      integer not null default 0,
  claimed_at timestamptz,
  done_at    timestamptz,
  error      text
);
alter table wholesale_v2.v2_small_pictures enable row level security;
revoke all on wholesale_v2.v2_small_pictures from public, anon, authenticated;

-- What still needs copies: new pictures, pictures replaced under the same name, and ones that failed (up to 5 times).
create or replace function wholesale_v2.v2__small_pictures_waiting()
 returns table(path text, etag text, mime text, cache text, gone boolean)
 language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  (select o.name, o.metadata ->> 'eTag', o.metadata ->> 'mimetype', o.metadata ->> 'cacheControl', false
     from storage.objects o left join v2_small_pictures s on s.path = o.name
    where o.bucket_id = 'v2-product-img' and o.name not like '\_s/%' and o.name not like '%/\_requests/%'
      and o.metadata ->> 'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
      and (o.metadata ->> 'size')::bigint between 1 and 15000000
      and (s.path is null or s.etag is distinct from o.metadata ->> 'eTag'
           or (s.done_at is null and s.tries < 5 and s.claimed_at < now() - interval '2 minutes'))
    order by o.created_at desc)
  union all
  (select s.path, s.etag, null, null, true from v2_small_pictures s
    where (s.claimed_at is null or s.claimed_at < now() - interval '2 minutes')
      and not exists (select 1 from storage.objects o where o.bucket_id = 'v2-product-img' and o.name = s.path))
$$;

create or replace function wholesale_v2.v2__small_pictures_claim(p_n integer default 1)
 returns table(path text, mime text, cache text, gone boolean)
 language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(hashtext('v2_small_pictures'));   -- two callers never take the same picture
  return query
  with w as (select * from v2__small_pictures_waiting() limit greatest(1, least(coalesce(p_n, 1), 5))),
  t as (insert into v2_small_pictures as s (path, etag, tries, claimed_at, done_at, error)
        select w.path, w.etag, 1, now(), null, null from w
        on conflict (path) do update set claimed_at = now(), done_at = null, error = null, etag = excluded.etag,
          tries = case when s.etag is distinct from excluded.etag then 1 else s.tries + 1 end
        returning s.path)
  select w.path, w.mime, w.cache, w.gone from w;
end $$;

create or replace function wholesale_v2.v2__small_pictures_done(p_path text, p_error text default null)
 returns void language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
begin
  if p_error is null and not exists (select 1 from storage.objects o where o.bucket_id = 'v2-product-img' and o.name = p_path) then
    delete from v2_small_pictures where path = p_path; return;
  end if;
  update v2_small_pictures set done_at = case when p_error is null then now() end, error = p_error where path = p_path;
end $$;

create or replace function wholesale_v2.v2__small_pictures_tick(p_max integer default 12)
 returns integer language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare n integer;
begin
  select count(*) into n from (select 1 from v2__small_pictures_waiting() limit greatest(1, least(p_max, 40))) x;
  for i in 1..n loop
    perform net.http_post(url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/small-pictures',
                          body := '{}'::jsonb, headers := '{"content-type":"application/json"}'::jsonb, timeout_milliseconds := 60000);
  end loop;
  return n;
end $$;

revoke all on function wholesale_v2.v2__small_pictures_waiting(), wholesale_v2.v2__small_pictures_claim(integer),
  wholesale_v2.v2__small_pictures_done(text, text), wholesale_v2.v2__small_pictures_tick(integer) from public, anon, authenticated;
grant execute on function wholesale_v2.v2__small_pictures_claim(integer), wholesale_v2.v2__small_pictures_done(text, text) to service_role;

-- NOT AUTOMATIC YET: nothing calls v2__small_pictures_tick() by itself. A timed job for new pictures is waiting for Hadi's
-- decision (Desk #944). Until then a new picture shows its original file.
