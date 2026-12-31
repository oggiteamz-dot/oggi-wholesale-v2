-- 220a: two packshots of the same colour are one colour. An image whose colour can't be read counts as another one (safe side: stays hidden).
create or replace function aistudio._plain_code_why(p_shop text, p_code text) returns text
 language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $function$
  with it as (select i.id from auto_items i join auto_jobs a on a.id = i.auto_job join auto_settings s on s.client = a.client
               where i.code = p_code and s.shopify_shop = p_shop and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store' and not wholesale_v2._off_archived(i.id)
                 and exists (select 1 from runs r join desk.job_files f on f.id = r.job_file_id where r.auto_item = i.id and f.status not in ('replaced', 'removed'))),
  c as (select count(distinct lower(coalesce(r.colour, substring(r.prompt from '^Image 1 is the exact [^.]*? in ([^.]+?),? seen'), 'image ' || r.id))) n
          from runs r join desk.job_files f on f.id = r.job_file_id where r.auto_item in (select id from it) and r.slot in ('main', 'colour') and f.status not in ('replaced', 'removed'))
  select case when (select count(*) from it) > 1 then 'the same code is on ' || (select count(*) from it) || ' items here, and Orca''s system has no colours to tell them apart'
              when (select n from c) > 1 then 'the images show ' || (select n from c) || ' colours, Orca''s system has none for this code' end $function$;
