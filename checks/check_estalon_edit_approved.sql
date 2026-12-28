-- Editing an approved image in Estalon (Desk #1196, migration 216). Real rows, real functions, everything undone at the end: the last line always
-- raises, with "ALL GOOD" or the first thing that is wrong. No image is made, nothing is sent (the calls out leave only when a transaction is kept).
do $check$
declare out text := ''; u uuid; r1 record; r2 record; res jsonb; img jsonb; nf bigint; nr bigint; nr2 bigint; url text; before jsonb; after jsonb; pid uuid; pos_old int; pos_new int;
begin
  -- 1. our own storefront, a store that is not connected: a delivered image
  select ru.id run, f.id file, i.id item, i.code, a.wid, a.desk_job, q.result->>'product_id' product into r1
    from aistudio.auto_publish q join aistudio.runs ru on ru.id = q.run_id join aistudio.auto_items i on i.id = ru.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
    join desk.job_files f on f.id = ru.job_file_id join wholesale_v2.v2_products p on p.id = (q.result->>'product_id')::uuid
   where a.wid = 'zahedtest' and q.status = 'done' and q.target = 'storefront' and f.status = 'approved' and p.gallery::text like '%-' || ru.id || '.%' order by ru.id desc limit 1;
  if r1.run is null then raise exception 'no test image'; end if;
  pid := r1.product::uuid;
  select id into u from wholesale_v2.v2_user_profiles where wid = r1.wid and role = 'wholesaler' limit 1;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true); perform set_config('request.headers', '{}', true);
  select gallery into before from wholesale_v2.v2_products where id = pid;
  res := wholesale_v2.v2_estalon_ask_change(r1.run, 'make the background lighter');
  if wholesale_v2._est_state(r1.file, 'store') <> 'redoing' then raise exception 'WRONG: not redoing'; end if;
  if (select gallery from wholesale_v2.v2_products where id = pid) <> before then raise exception 'WRONG: the store changed before the approval'; end if;
  -- the new version arrives, the way aistudio-lab files it
  nf := desk.file_new_version(r1.file, 'drive-test-' || clock_timestamp()::text, 'test', '', 'Estalon');
  insert into aistudio.runs (test, item, slot, model_id, prompt, inputs, aspect_ratio, image_size, prompter, plan_id, auto_item, redo_of_file, status, job_file_id, pub_path)
    select test, item, slot, model_id, prompt, inputs, aspect_ratio, image_size, prompter, plan_id, auto_item, r1.file, 'done', nf, 'https://x/new.jpg' from aistudio.runs where id = r1.run returning id into nr;
  select m into img from jsonb_array_elements(wholesale_v2.v2_estalon_batches(100)->'batches') b, jsonb_array_elements(b->'items') i, jsonb_array_elements(i->'images') m where (m->>'run')::bigint = nr;
  if img->'old'->>'run' is distinct from r1.run::text or not (img->'old'->>'live')::boolean or img->>'state' <> 'review' then raise exception 'WRONG: the app does not hear about the old one: %', img; end if;
  perform wholesale_v2.v2_estalon_review(array[nr]);
  if not exists (select 1 from aistudio.auto_publish where run_id = nr and status = 'queued') then raise exception 'WRONG: the new one is not on its way to the store'; end if;
  begin perform wholesale_v2.v2_estalon_ask_change(nr, 'again'); raise exception 'WRONG: changed while it is going out';
  exception when others then if sqlerrm <> 'on_its_way' then raise; end if; end;
  url := 'https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/v2-product-img/zahedtest/x/main-' || nr || '.jpg';
  res := wholesale_v2.v2_auto_attach_image(r1.wid, r1.code, url, 'main', '{}', '{}');
  select gallery into after from wholesale_v2.v2_products where id = pid;
  select n into pos_old from jsonb_array_elements(before) with ordinality g(g, n) where g::text like '%-' || r1.run || '.%';
  select n into pos_new from jsonb_array_elements(after) with ordinality g(g, n) where g::text like '%-' || nr || '.%';
  if jsonb_array_length(after) <> jsonb_array_length(before) or pos_new is distinct from pos_old or after::text like '%-' || r1.run || '.%' then raise exception 'WRONG: not swapped: % | % | %', res, pos_old, pos_new; end if;
  if exists (select 1 from wholesale_v2.v2_product_variants v where v.product_id = pid and (v.image_url like '%-' || r1.run || '.%' or v.extra_attrs::text like '%-' || r1.run || '.%')) then raise exception 'WRONG: a colour still shows the old photo'; end if;
  out := out || 'storefront swap ok; ';

  -- 2. keep the old one
  update aistudio.auto_publish set status = 'done' where run_id = nr;
  perform wholesale_v2.v2_estalon_ask_change(nr, 'darker');
  begin perform wholesale_v2.v2_estalon_keep_old(nr); raise exception 'WRONG: kept while it is being made';
  exception when others then if sqlerrm <> 'redoing' then raise; end if; end;
  nf := desk.file_new_version((select job_file_id from aistudio.runs where id = nr), 'drive-test-' || clock_timestamp()::text, 'test', '', 'Estalon');
  insert into aistudio.runs (test, item, slot, model_id, prompt, inputs, aspect_ratio, image_size, auto_item, redo_of_file, status, job_file_id, pub_path)
    select test, item, slot, model_id, prompt, inputs, aspect_ratio, image_size, auto_item, job_file_id, 'done', nf, 'https://x/new2.jpg' from aistudio.runs where id = nr returning id into nr2;
  res := wholesale_v2.v2_estalon_keep_old(nr2);
  if (res->>'run')::bigint <> nr or wholesale_v2._est_state((select job_file_id from aistudio.runs where id = nr), 'store') <> 'delivered' then raise exception 'WRONG: the old one is not back: %', res; end if;
  if (select count(*) from aistudio.auto_publish where run_id = nr) <> 1 or exists (select 1 from aistudio.auto_publish where run_id = nr2) then raise exception 'WRONG: something was sent again'; end if;
  if (select count(*) from desk.job_files where coalesce(first_id, id) = (select coalesce(first_id, id) from desk.job_files where id = nf) and status not in ('replaced', 'removed')) <> 1 then raise exception 'WRONG: the image is there twice'; end if;
  begin perform wholesale_v2.v2_estalon_keep_old(nr); raise exception 'WRONG: nothing to keep, but it did';
  exception when others then if sqlerrm <> 'old_version' then raise; end if; end;
  out := out || 'keep old ok; ';

  -- 3. Orca approves first: two live images edited, the first one approved goes live without waiting for the second
  select array_agg(z.run order by z.run) runs, array_agg(z.file order by z.run) files, z.item into r2 from (
    select ru.id run, f.id file, ru.auto_item item, row_number() over (partition by ru.auto_item order by ru.id) k from aistudio.auto_publish q join aistudio.runs ru on ru.id = q.run_id
      join desk.job_files f on f.id = ru.job_file_id join aistudio.auto_jobs a on a.id = q.auto_job
     where a.wid = 'orca' and q.status = 'done' and q.target = 'shopify' and f.status = 'approved' and ru.slot = 'colour'
       and (select count(*) from desk.file_notes n join desk.job_files g on g.id = n.file_id where coalesce(g.first_id, g.id) = coalesce(f.first_id, f.id)) = 0) z
    where z.k <= 2 group by z.item having count(*) = 2 order by z.item desc limit 1;
  -- another company's image: refused
  begin perform wholesale_v2.v2_estalon_ask_change(r2.runs[1], 'x'); raise exception 'WRONG: another company could edit it';
  exception when others then if sqlerrm <> 'not_found' then raise; end if; end;
  select id into u from wholesale_v2.v2_user_profiles where wid = 'orca' and role = 'wholesaler' limit 1;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform wholesale_v2.v2_estalon_ask_change(r2.runs[1], 'fix the collar'); perform wholesale_v2.v2_estalon_ask_change(r2.runs[2], 'fix the zip');
  update aistudio.runs set colour = 'TEAL' where id = r2.runs[1];
  nf := desk.file_new_version(r2.files[1], 'drive-test-' || clock_timestamp()::text, 'test', '', 'Estalon');
  insert into aistudio.runs (test, item, slot, model_id, prompt, inputs, aspect_ratio, image_size, auto_item, redo_of_file, status, job_file_id, pub_path)
    select test, item, slot, model_id, prompt, inputs, aspect_ratio, image_size, auto_item, r2.files[1], 'done', nf, 'https://x/o.jpg' from aistudio.runs where id = r2.runs[1] returning id into nr;
  if exists (select 1 from aistudio.auto_publish where run_id = nr) then raise exception 'WRONG: sent before the approval'; end if;
  perform wholesale_v2.v2_estalon_review(array[nr]);
  if not exists (select 1 from aistudio.auto_publish where run_id = nr and status = 'queued' and target = 'shopify') then raise exception 'WRONG: a live product waits for its other image'; end if;
  if (select colour from aistudio.runs where id = nr) is distinct from 'TEAL' then raise exception 'WRONG: the new version lost its colour'; end if;
  out := out || 'orca goes live at once ok; ';

  -- 4. a product that was never sent still waits for all its images
  update aistudio.auto_publish q set status = 'failed' from aistudio.runs r where r.id = q.run_id and r.auto_item = r2.item and q.run_id <> nr;
  delete from aistudio.auto_publish where run_id = nr;
  if aistudio._publish_when_approved(r2.item) <> 0 then raise exception 'WRONG: a new product went out before all its images were approved'; end if;
  out := out || 'first time still waits for all ok; ';
  raise exception 'ALL GOOD, everything undone: %', out;
end $check$;
