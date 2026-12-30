-- 219 (Desk #1281, Hadi, Dec 30 2026): the client hides or archives one product in Estalon. Replaces migration 191 (Desk #972), which never went live:
-- it would have overwritten aistudio._site_kick, which 215 now uses for DESIC.
--   hidden   = off the website, still in its batch. By code: the website has one product per code, whatever batch it came from.
--   archived = out of its batch too, and off the website unless another batch still holds the code. By product of a batch.
-- Nothing is erased. Shopify: the edge function estalon-item (deployed Dec 18) archives the product under another address and puts it back.
-- Our own storefront: the product is archived here. Undo: checks/undo/219_undo.sql

create table aistudio.site_off (      -- read by estalon-item: off_todo -> off, on_todo -> on
  id bigint generated always as identity primary key, items bigint[] not null, wid text not null, target text not null check (target in ('shopify', 'storefront')), shop text, code text not null,
  product_id text not null, kept jsonb not null default '{}', state text not null check (state in ('off_todo', 'off', 'on_todo', 'on', 'replaced')),
  tries int not null default 0, error text, by_name text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table wholesale_v2.v2_estalon_off (
  id bigint generated always as identity primary key, wid text not null, code text not null, item bigint not null, mode text not null check (mode in ('hidden', 'archived')),
  kept jsonb not null default '{}', by_name text not null, at timestamptz not null default now(), undone_at timestamptz, undone_by text);
create unique index v2_estalon_off_hidden on wholesale_v2.v2_estalon_off (wid, code) where mode = 'hidden' and undone_at is null;
create unique index v2_estalon_off_archived on wholesale_v2.v2_estalon_off (item) where mode = 'archived' and undone_at is null;
alter table aistudio.site_off enable row level security;
alter table wholesale_v2.v2_estalon_off enable row level security;
revoke all on aistudio.site_off, wholesale_v2.v2_estalon_off from public, anon, authenticated;

create function wholesale_v2._off_key(p_code text) returns text language sql immutable set search_path to '' as $f$ select upper(btrim(coalesce(p_code, ''))) $f$;
create function wholesale_v2._off_archived(p_item bigint) returns boolean language sql stable security definer set search_path to '' as $f$
  select exists (select 1 from wholesale_v2.v2_estalon_off o where o.item = p_item and o.mode = 'archived' and o.undone_at is null) $f$;
create function wholesale_v2._off_hidden(p_wid text, p_code text) returns boolean language sql stable security definer set search_path to '' as $f$
  select exists (select 1 from wholesale_v2.v2_estalon_off o where o.wid = p_wid and o.code = wholesale_v2._off_key(p_code) and o.mode = 'hidden' and o.undone_at is null) $f$;

-- nothing of a hidden or archived product may go out. Skipped, not refused: when it is shown again its approved images are lined up again.
create function aistudio._t_off_stop() returns trigger language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $f$
declare x record;
begin
  select i.id, i.code, coalesce(a.wid, h.wid) wid into x from runs r join auto_items i on i.id = r.auto_item join auto_jobs a on a.id = i.auto_job
    left join auto_settings s on s.client = a.client left join shops h on h.shop = s.shopify_shop where r.id = new.run_id;
  if x.id is not null and (wholesale_v2._off_archived(x.id) or wholesale_v2._off_hidden(x.wid, x.code)) then return null; end if;
  return new;
end $f$;
create trigger a_off_stop before insert on aistudio.auto_publish for each row execute function aistudio._t_off_stop();

create function aistudio._off_kick() returns void language plpgsql security definer set search_path to 'aistudio', 'public', 'pg_temp' as $f$
begin
  if not exists (select 1 from aistudio.site_off where state in ('off_todo', 'on_todo') and tries < 30) then return; end if;
  perform net.http_post(url := 'https://olaipgdckbgjediddloj.supabase.co/functions/v1/estalon-item?s=' ||
    (select decrypted_secret from vault.decrypted_secrets where name = 'studio_hook_secret'), body := '{}'::jsonb, timeout_milliseconds := 5000);
end $f$;

-- estalon-item calls this when the product was erased in Shopify in the meantime: its approved images make it again
create function aistudio._site_make_again(p_id bigint) returns int language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $f$
declare o aistudio.site_off; n int;
begin
  select * into o from aistudio.site_off where id = p_id;
  if o.id is null or o.target <> 'shopify' then return 0; end if;
  delete from aistudio.shopify_products where shop = o.shop and code = o.code and product_id = o.product_id;
  update aistudio.auto_publish q set status = 'queued', result = null, error = null, done_at = null from aistudio.runs r join desk.job_files f on f.id = r.job_file_id and f.status = 'approved'
   where q.run_id = r.id and q.target = 'shopify' and q.status = 'done' and r.auto_item = any (o.items) and not wholesale_v2._off_archived(r.auto_item);
  get diagnostics n = row_count;
  if n > 0 then perform aistudio._kick('hook=auto_publish'); end if;
  return n;
end $f$;

create function aistudio._code_off(p_wid text, p_code text, p_by text, p_free boolean) returns boolean      -- p_free = the code may be used again for a new product
language plpgsql security definer set search_path to 'aistudio', 'wholesale_v2', 'pg_temp' as $f$
declare k text := _off_key(p_code); ids bigint[]; st auto_settings; sp shopify_products; p record; did boolean := false;
begin
  select array_agg(i.id) into ids from auto_items i join auto_jobs a on a.id = i.auto_job where a.wid = p_wid and a.source = 'wholesale' and _off_key(i.code) = k;
  if exists (select 1 from auto_publish q join runs r on r.id = q.run_id where r.auto_item = any (ids) and q.status in ('running', 'site_running')) then raise exception 'sending_now'; end if;
  delete from auto_publish q using runs r where r.id = q.run_id and r.auto_item = any (ids) and q.status in ('queued', 'site_queued', 'waiting_store', 'failed', 'site_failed');
  select * into st from auto_settings where client = 'wh:' || p_wid;
  if st.publish_to = 'shopify' and st.shopify_shop is not null then
    for sp in select * from shopify_products where shop = st.shopify_shop and _off_key(code) = k for update loop
      if sp.product_id = 'pending' then raise exception 'sending_now'; end if;
      continue when sp.product_id not like 'gid:%';
      insert into site_off (items, wid, target, shop, code, product_id, kept, state, by_name) values (ids, p_wid, 'shopify', sp.shop, sp.code, sp.product_id, jsonb_build_object('row', to_jsonb(sp)), 'off_todo', p_by);
      delete from shopify_products where shop = sp.shop and code = sp.code;      -- so no stock check, retry or photo order touches it
      update v2_estalon_links set live = false, updated_at = now() where wid = p_wid and code = sp.code and source = 'auto' and place = 'website' and live;
      did := true;
    end loop;
    if did then perform _off_kick(); end if;
  else
    for p in select x.id, x.source_ref, x.archived from v2_products x where x.wid = p_wid and _off_key(x.source_ref) = k and (not x.archived or p_free) for update loop
      insert into site_off (items, wid, target, code, product_id, kept, state, by_name)
      values (coalesce(ids, '{}'), p_wid, 'storefront', p.source_ref, p.id::text, jsonb_build_object('archived', p.archived, 'source_ref', p.source_ref), 'off', p_by);
      update v2_products set archived = true, source_ref = case when p_free then null else source_ref end, updated_at = now() where id = p.id;
      did := true;
    end loop;
  end if;
  return did;
end $f$;

create function aistudio._code_on(p_wid text, p_code text) returns boolean
language plpgsql security definer set search_path to 'aistudio', 'wholesale_v2', 'desk', 'pg_temp' as $f$
declare k text := _off_key(p_code); o site_off; st auto_settings; row_ shopify_products; did boolean := false; x bigint; n int;
begin
  for o in select * from site_off s where s.wid = p_wid and _off_key(s.code) = k and s.state in ('off_todo', 'off') order by s.id desc for update loop
    if o.target = 'shopify' then
      row_ := jsonb_populate_record(null::shopify_products, o.kept->'row');
      insert into shopify_products select row_.* on conflict do nothing;
      if found then update site_off set state = 'on_todo', tries = 0, error = null, updated_at = now() where id = o.id; did := true;
      else update site_off set state = 'replaced', updated_at = now() where id = o.id; end if;      -- the code was made again since: that one stays
    elsif exists (select 1 from v2_products q where q.wid = p_wid and q.id::text <> o.product_id and _off_key(q.source_ref) = k and not q.archived) then
      update site_off set state = 'replaced', updated_at = now() where id = o.id;
    else
      update v2_products p set archived = p.archived and coalesce((o.kept->>'archived')::boolean, false), source_ref = o.kept->>'source_ref', updated_at = now() where p.id::text = o.product_id and p.wid = p_wid;
      update site_off set state = 'on', updated_at = now() where id = o.id; did := true;
    end if;
  end loop;
  if did then perform _off_kick(); end if;
  -- images that were approved in the meantime
  select * into st from auto_settings where client = 'wh:' || p_wid;
  if st.approve_first then
    for x in select i.id from auto_items i join auto_jobs a on a.id = i.auto_job where a.wid = p_wid and a.source = 'wholesale' and coalesce(a.channel, 'store') = 'store' and _off_key(i.code) = k and not _off_archived(i.id) loop
      perform _publish_when_approved(x); end loop;
  else
    insert into auto_publish (job_file_id, run_id, auto_job, target)
    select f.id, max(r.id), a.id, case when st.publish_to = 'shopify' then 'shopify' else 'storefront' end from auto_items i join auto_jobs a on a.id = i.auto_job join runs r on r.auto_item = i.id join job_files f on f.id = r.job_file_id
     where a.wid = p_wid and a.source = 'wholesale' and _off_key(i.code) = k and not _off_archived(i.id) and f.status = 'approved' and 'store' = any (_est_places(a.id))
       and not exists (select 1 from auto_publish q where q.job_file_id = f.id) group by f.id, a.id on conflict do nothing;
    get diagnostics n = row_count;
    if n > 0 then perform _kick('hook=auto_publish'); end if;
  end if;
  return did;
end $f$;

create function wholesale_v2._off_note(p_job bigint, p_by text, p_what text, p_wid text, p_code text, p_do text) returns void
language sql security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  insert into desk.history (job_id, by_name, kind, note) values (p_job, p_by, 'update', p_what);
  insert into v2_audit_log (actor_label, action, target_type, target_id, details)      -- shown under History in the console (218)
  values (p_by, 'console_' || p_do, 'estalon_client', aistudio._company_of('wh:' || p_wid), jsonb_build_object('code', p_code, 'by', p_by)) $f$;

-- what the app calls. p_all = this code in every batch of the company
create function wholesale_v2.v2_estalon_item_off(p_item bigint, p_mode text, p_all boolean default false) returns jsonb
language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
declare w text := _est_wid(); it record; x record; who text; site boolean := false; others int; done_ids bigint[] := '{}'; pend bigint[]; gone jsonb; left_ int;
begin
  if w is null or coalesce(v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if p_mode not in ('hidden', 'archived') then raise exception 'bad_mode'; end if;
  select i.id, i.code, a.id job, a.desk_job into it from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where i.id = p_item and a.wid = w and a.source = 'wholesale';
  if it.id is null then raise exception 'no_item'; end if;
  perform pg_advisory_xact_lock(hashtext('estalon-off:' || w), hashtext(_off_key(it.code)));
  who := coalesce((select nullif(btrim(p.actor_label), '') from v2_user_profiles p where p.id = auth.uid()), 'Estalon app');

  if p_mode = 'hidden' then
    if not ('store' = any (_est_places(it.job))) then raise exception 'nothing_to_hide'; end if;
    if _off_archived(it.id) then raise exception 'no_item'; end if;
    if _off_hidden(w, it.code) then return jsonb_build_object('ok', true, 'items', jsonb_build_array(it.id), 'site', 'off'); end if;
    insert into v2_estalon_off (wid, code, item, mode, by_name) values (w, _off_key(it.code), it.id, 'hidden', who);
    site := aistudio._code_off(w, it.code, who, false);
    perform _off_note(it.desk_job, who, it.code || ' is hidden from the website, asked in the Estalon app. It can be shown again there.', w, it.code, 'item_hidden');
    return jsonb_build_object('ok', true, 'items', jsonb_build_array(it.id), 'site', case when site then 'off' else 'none' end);
  end if;

  for x in select i.id, i.code, i.status, a.id job, a.desk_job from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
            where a.wid = w and a.source = 'wholesale' and (i.id = it.id or (p_all and _off_key(i.code) = _off_key(it.code))) and not _off_archived(i.id) order by i.id for update of i loop
    perform pg_advisory_xact_lock(hashtext('estalon-approve-first'), x.id::int);      -- not while it is being handed over
    if x.status in ('queued', 'photos', 'planning') or exists (select 1 from aistudio.runs r where r.auto_item = x.id and r.status in ('queued', 'running'))
       or exists (select 1 from aistudio.runs r join desk.job_files f on f.id = r.job_file_id where r.auto_item = x.id and f.status = 'changes' and _est_state(f.id, 'store') = 'redoing') then raise exception 'still_making'; end if;
    if exists (select 1 from aistudio.runs r where r.auto_item = x.id and r.job_file_id is not null and _est_on_its_way(r.job_file_id)) then raise exception 'sending_now'; end if;
    insert into v2_estalon_off (wid, code, item, mode, by_name, kept) values (w, _off_key(x.code), x.id, 'archived', who, jsonb_build_object('status', x.status));
    -- what never went out leaves the review list, like "Delete" on an image; "Put back" brings it back to review
    select array_agg(r.id) into pend from aistudio.runs r join desk.job_files f on f.id = r.job_file_id where r.auto_item = x.id and f.status in ('review', 'changes', 'approved') and not _est_is_out(f.id);
    if pend is not null then
      gone := v2_estalon_delete(pend);
      update v2_estalon_off set kept = kept || jsonb_build_object('runs', gone->'runs') where item = x.id and mode = 'archived' and undone_at is null;
    end if;
    if x.status = 'held' then      -- it was waiting for the monthly limit: it must not start by itself, and it does not count
      update aistudio.auto_items set status = 'archived' where id = x.id;
      update aistudio.auto_items set counted_month = null where id = x.id;
    end if;
    done_ids := done_ids || x.id;
    perform _off_note(x.desk_job, who, x.code || ' is archived, asked in the Estalon app: out of the batch. It can be put back there.', w, x.code, 'item_archived');
    select count(*) into left_ from aistudio.auto_items i where i.auto_job = x.job and not _off_archived(i.id);
    if left_ = 0 then
      update desk.jobs set status = 'done', waiting_for = '', worked_by = null, summary = 'Every product of this batch was archived in the Estalon app.', summary_at = now(), updated_at = now() where id = x.desk_job;
    elsif x.status = 'held' and not exists (select 1 from aistudio.auto_items i where i.auto_job = x.job and i.status = 'held') then
      update desk.jobs set status = case when status = 'waiting_on_hadi' then 'awaiting_review' else status end, waiting_for = '', updated_at = now() where id = x.desk_job;
    end if;
  end loop;

  select count(*) into others from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
   where a.wid = w and a.source = 'wholesale' and _off_key(i.code) = _off_key(it.code) and not _off_archived(i.id) and 'store' = any (_est_places(a.id))
     and exists (select 1 from aistudio.auto_publish q join aistudio.runs r on r.id = q.run_id where r.auto_item = i.id);
  if others > 0 then return jsonb_build_object('ok', true, 'items', to_jsonb(done_ids), 'site', case when _off_hidden(w, it.code) then 'off' else 'kept' end); end if;
  if array_length(done_ids, 1) > 0 then
    if _off_hidden(w, it.code) then      -- it was hidden already: the archive takes over, and the code is free for a new product
      update v2_estalon_off set undone_at = now(), undone_by = 'archived' where wid = w and code = _off_key(it.code) and mode = 'hidden' and undone_at is null;
      update v2_products p set source_ref = null from aistudio.site_off s where s.wid = w and s.target = 'storefront' and s.state = 'off' and _off_key(s.code) = _off_key(it.code) and p.id::text = s.product_id;
      site := true;
    else
      site := exists (select 1 from aistudio.auto_publish q join aistudio.runs r on r.id = q.run_id where r.auto_item = any (done_ids) and q.status = 'done') and aistudio._code_off(w, it.code, who, true);
    end if;
  end if;
  return jsonb_build_object('ok', true, 'items', to_jsonb(done_ids), 'site', case when site then 'off' else 'none' end);
end $f$;

-- show a hidden product again / put archived ones back
create function wholesale_v2.v2_estalon_item_on(p_items bigint[]) returns jsonb
language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
declare w text := _est_wid(); x record; o v2_estalon_off; who text; site boolean := false; n int := 0; b boolean; runs_ bigint[];
begin
  if w is null or coalesce(v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  if coalesce(array_length(p_items, 1), 0) > 100 then raise exception 'too_many'; end if;
  who := coalesce((select nullif(btrim(p.actor_label), '') from v2_user_profiles p where p.id = auth.uid()), 'Estalon app');
  for x in select i.id, i.code, a.id job, a.desk_job from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
            where i.id = any (coalesce(p_items, '{}')) and a.wid = w and a.source = 'wholesale' order by i.id loop
    perform pg_advisory_xact_lock(hashtext('estalon-off:' || w), hashtext(_off_key(x.code)));
    update v2_estalon_off set undone_at = now(), undone_by = who where item = x.id and mode = 'archived' and undone_at is null returning * into o;
    if o.id is null then
      update v2_estalon_off set undone_at = now(), undone_by = who where wid = w and code = _off_key(x.code) and mode = 'hidden' and undone_at is null returning * into o;
      continue when o.id is null;
    end if;
    n := n + 1;
    if o.mode = 'archived' then
      if o.kept->>'status' = 'held' then
        update aistudio.auto_items set status = 'held' where id = x.id;
        perform aistudio._cap_plan_wholesale(x.job);
      end if;
      select array_agg(v::bigint) into runs_ from jsonb_array_elements_text(case when jsonb_typeof(o.kept->'runs') = 'array' then o.kept->'runs' else '[]' end) v;
      if runs_ is not null then perform v2_estalon_restore(runs_); end if;
    end if;
    b := not _off_hidden(w, x.code) and aistudio._code_on(w, x.code);
    site := site or b;
    perform _off_note(x.desk_job, who, x.code || case when o.mode = 'hidden' then ' is shown again.' else ' is back in its batch.' end || case when b then ' It goes back onto the website.' else '' end, w, x.code, case when o.mode = 'hidden' then 'item_shown' else 'item_back' end);
  end loop;
  return jsonb_build_object('ok', true, 'back', n, 'site', case when site then 'on' else 'none' end);
end $f$;

create function wholesale_v2._off_list(p_wid text) returns jsonb language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'code', q.code, 'at', q.at, 'by', q.by_name, 'url', q.url, 'photo', q.photo) order by q.at desc), '[]') from (
    select i.id, i.code, o.at, o.by_name,
      (select r.pub_path from aistudio.runs r where r.auto_item = i.id and r.pub_path is not null order by array_position(array['main', 'hero', 'worn', 'colour'], r.slot) nulls last, r.id desc limit 1) url,
      (select 'https://olaipgdckbgjediddloj.supabase.co/storage/v1/object/public/v2-product-img/' || substr(p, 5) from jsonb_array_elements_text(i.photo_paths) p where p like 'pub:%' limit 1) photo
      from v2_estalon_off o join aistudio.auto_items i on i.id = o.item where o.wid = p_wid and o.mode = 'archived' and o.undone_at is null order by o.at desc limit 100) q $f$;

-- the lists learn it. Taken from the live functions; anything unexpected stops the migration
do $m$
declare p record; d text;
begin
  for p in select * from (values
    ('wholesale_v2.v2_estalon_batches(integer)', 'from aistudio.auto_items i where i.auto_job = a.id)) as b', 'from aistudio.auto_items i where i.auto_job = a.id and not wholesale_v2._off_archived(i.id))) as b'),
    ('wholesale_v2.v2_estalon_batches(integer)', $q$'id', i.id, 'n', i.n, 'code', i.code,$q$, $q$'id', i.id, 'n', i.n, 'code', i.code, 'off', wholesale_v2._off_hidden(w, i.code),$q$),
    ('wholesale_v2.v2_estalon_batches(integer)', $q$where a.wid = w and a.source = 'wholesale' and a.created_at > now() - interval '120 days'$q$,
      $q$where a.wid = w and a.source = 'wholesale' and a.created_at > now() - interval '120 days'
         and (not exists (select 1 from aistudio.auto_items z where z.auto_job = a.id) or exists (select 1 from aistudio.auto_items z where z.auto_job = a.id and not wholesale_v2._off_archived(z.id)))$q$),
    ('wholesale_v2.v2_estalon_batches(integer)', $q$'cap', aistudio.cap_status(co),$q$, $q$'cap', aistudio.cap_status(co), 'archived', wholesale_v2._off_list(w),$q$),
    ('wholesale_v2.v2_estalon_colours(text)', $q$where i.status = 'generating' and (a.wid = w$q$, $q$where i.status = 'generating' and not wholesale_v2._off_archived(i.id) and (a.wid = w$q$)) v(fn, a, b) loop
    d := pg_get_functiondef(p.fn::regprocedure);
    if (length(d) - length(replace(d, p.a, ''))) / length(p.a) <> 1 then raise exception '219: % is not what this migration expects', p.fn; end if;
    execute replace(d, p.a, p.b);
  end loop;
end $m$;

revoke execute on function wholesale_v2._off_key(text), wholesale_v2._off_archived(bigint), wholesale_v2._off_hidden(text, text), wholesale_v2._off_note(bigint, text, text, text, text, text), wholesale_v2._off_list(text),
  aistudio._t_off_stop(), aistudio._off_kick(), aistudio._site_make_again(bigint), aistudio._code_off(text, text, text, boolean), aistudio._code_on(text, text),
  wholesale_v2.v2_estalon_item_off(bigint, text, boolean), wholesale_v2.v2_estalon_item_on(bigint[]) from public, anon, authenticated;
grant execute on function wholesale_v2.v2_estalon_item_off(bigint, text, boolean), wholesale_v2.v2_estalon_item_on(bigint[]) to authenticated;
select cron.schedule('estalon-off-sweep', '*/5 * * * *', 'select aistudio._off_kick()');
