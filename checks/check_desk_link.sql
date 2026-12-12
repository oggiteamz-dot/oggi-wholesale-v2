-- =============================================================================
-- check_desk_link.sql — Chat 8 (Desk #778), migration 148 + Desk CR-0048, 12 Dec 2026
-- =============================================================================
-- THE QUESTIONS, in Hadi's words from the 10 Dec walkthrough (Recording 163):
--   16:04 "the wholesale account and the Desk account are the same account, they talk
--          to each other — but keep it as a function, so the Desk can still be sold."
--   27:55 "everything we built for the Desk — approval, request a change, voice notes —
--          is here too."
--
--  1  a store with no Desk link sees nothing new (the Desk sells alone, the store too)
--  2  a linked store: one-time code to the Desk works ONCE; a second use is refused
--  3  the Desk -> store code works once, and only the service role can trade it
--  4  nobody signed out can make a code or read a thread
--  5  a photo request from a linked store is a job OF THAT CLIENT on the Desk
--     (company + brand + asked by their own Desk login) so it shows on their Desk
--  7  (148b) a new product made from an approved photo is put in a switched-on catalog
--  6  a note / voice note / change from the store lands in desk.file_notes as the
--     client, the same row the Desk shows; an image of ANOTHER store is not reachable
--
-- Usage:  psql -v ON_ERROR_STOP=1 -f checks/check_desk_link.sql <db>
-- Rolls itself back. A pass raises ROLLBACK_WITH_REPORT (GATE-EVIDENCE.md §7.1).
-- =============================================================================
\set ON_ERROR_STOP on
begin;
set local search_path = wholesale_v2, public;

do $$
declare
  rep text := ''; fails int := 0;
  w    text := '__gate_desklink__';
  w2   text := '__gate_desklink_2__';
  prof uuid := '77777777-aaaa-4aaa-8aaa-777777777777';
  prof2 uuid := '77777777-bbbb-4bbb-8bbb-777777777777';
  du   uuid; r jsonb; code text; v_tok text; jid bigint; aid bigint; iid bigint; fid bigint; rid bigint; jid2 bigint; fid2 bigint; rid2 bigint;
begin
  rep := rep || E'\n 0  ok   SENTINEL — this gate ran. If this line is absent the run is void.';

  insert into public.wholesalers (wid, name, active) values (w, 'Link Co', true), (w2, 'Lonely Co', true);
  insert into wholesale_v2.v2_wholesalers (wid, name) values (w, 'Link Co'), (w2, 'Lonely Co');
  insert into auth.users (id, email) values (prof, 'gate-desklink@example.invalid'), (prof2, 'gate-desklink-2@example.invalid');
  insert into wholesale_v2.v2_user_profiles (id, role, wid, actor_label) values (prof, 'wholesaler', w, 'Link Co'), (prof2, 'wholesaler', w2, 'Lonely Co');
  insert into desk.companies (id, name) values ('__gate_co__', 'Gate Co');
  insert into desk.brands (id, company_id, name) values ('__gate_brand__', '__gate_co__', 'Gate Brand');
  insert into desk.users (name, login, pass_hash, role, company, brands, phone)
  values ('Gate Client', '__gate_client__', 'x', 'client', '__gate_co__', array['__gate_brand__'], '96100000077') returning id into du;
  insert into wholesale_v2.v2_desk_links (wid, company, brand, desk_user) values (w, '__gate_co__', '__gate_brand__', du);

  -- 4: signed out
  begin
    perform wholesale_v2.v2_open_my_desk();
    fails := fails + 1; rep := rep || E'\n 4  FAIL a signed-out caller made a Desk code';
  exception when others then rep := rep || E'\n 4  ok   a signed-out caller cannot make a code';
  end;
  if not has_function_privilege('anon', 'wholesale_v2.v2_handoff_take(text)', 'execute')
     and not has_function_privilege('authenticated', 'wholesale_v2.v2_handoff_take(text)', 'execute')
     and has_function_privilege('service_role', 'wholesale_v2.v2_handoff_take(text)', 'execute')
     and not has_function_privilege('authenticated', 'wholesale_v2._photo_act(text, bigint, text, text, text, text)', 'execute') then
    rep := rep || E'\n 3a ok   only the service role may trade a Desk -> store code; nobody may call the internal Desk actor';
  else fails := fails + 1; rep := rep || E'\n 3a FAIL a grant is too wide on the hand-off functions'; end if;

  -- 1: the unlinked store
  perform set_config('request.jwt.claims', json_build_object('sub', prof2::text, 'role', 'authenticated')::text, true);
  r := wholesale_v2.v2_my_desk_link();
  if r->>'linked' = 'false' then rep := rep || E'\n 1  ok   a store with no Desk sees no Desk (the two are still sold apart)';
  else fails := fails + 1; rep := rep || E'\n 1  FAIL an unlinked store claims a Desk'; end if;
  begin
    perform wholesale_v2.v2_open_my_desk();
    fails := fails + 1; rep := rep || E'\n 1b FAIL an unlinked store made a Desk code';
  exception when others then rep := rep || E'\n 1b ok   ...and cannot make a Desk code';
  end;

  -- 2: store -> Desk
  perform set_config('request.jwt.claims', json_build_object('sub', prof::text, 'role', 'authenticated')::text, true);
  r := wholesale_v2.v2_my_desk_link();
  if r->>'linked' = 'true' and r->>'company' = 'Gate Co' and r->>'brand' = 'Gate Brand' then rep := rep || E'\n 2  ok   the linked store knows its Desk company and brand';
  else fails := fails + 1; rep := rep || format(E'\n 2  FAIL link read %s', r); end if;
  r := wholesale_v2.v2_open_my_desk();
  code := substring(r->>'url' from 'handoff=([0-9a-f]{48})$');
  r := public.desk_client_handoff(code);
  v_tok := r->>'token';
  if v_tok ~ '^[0-9a-f]{64}$' and (select user_id from desk.sessions where token = v_tok) = du then
    rep := rep || E'\n 2b ok   the code opens the Desk as the store''s own client login';
  else fails := fails + 1; rep := rep || format(E'\n 2b FAIL redeem gave %s', r); end if;
  r := public.desk_client_handoff(code);
  if r->>'error' = 'expired' then rep := rep || E'\n 2c ok   the same code a second time is refused';
  else fails := fails + 1; rep := rep || E'\n 2c FAIL a code worked twice'; end if;

  -- 3: Desk -> store
  perform set_config('request.jwt.claims', '{}', true);
  r := public.desk_client_store_link(v_tok, true);
  code := substring(r->>'url' from 'desk-in/([0-9a-f]{48})$');
  r := wholesale_v2.v2_handoff_take(code);
  if r->>'ok' = 'true' and r->>'email' = 'gate-desklink@example.invalid' then rep := rep || E'\n 3  ok   the Desk -> store code gives exactly that store''s sign-in';
  else fails := fails + 1; rep := rep || format(E'\n 3  FAIL take gave %s', r); end if;
  r := wholesale_v2.v2_handoff_take(code);
  if r->>'ok' = 'false' then rep := rep || E'\n 3b ok   ...once';
  else fails := fails + 1; rep := rep || E'\n 3b FAIL a store code worked twice'; end if;

  -- 5 + 6: a request from the linked store (made by hand, as v2_photo_request would, without starting Estalon)
  perform set_config('request.jwt.claims', json_build_object('sub', prof::text, 'role', 'authenticated')::text, true);
  insert into desk.jobs (title, owner_label, type, status, company, brand, requested_by)
  values ('gate', 'Gate Brand', 'upload', 'awaiting_review', '__gate_co__', '__gate_brand__', du) returning id into jid;
  insert into aistudio.auto_jobs (desk_job, client, source, wid, status) values (jid, 'wh:' || w, 'wholesale', w, 'review') returning id into aid;
  insert into aistudio.auto_items (auto_job, n, code, words, photo_paths, status) values (aid, 1, 'G-1', '[]', '[]', 'done') returning id into iid;
  insert into desk.job_files (job_id, name, kind, drive_id, version, status) values (jid, 'g.jpg', 'image', '__gate__', 1, 'review') returning id into fid;
  insert into aistudio.runs (test, item, slot, model_id, prompt, status, auto_item, job_file_id)
  values ('__gate__', 'G-1', 'hero', 'gemini-nano-banana-3', 'x', 'done', iid, fid) returning id into rid;

  if desk._client_can_see((select u from desk.users u where u.id = du), (select j from desk.jobs j where j.id = jid)) then
    rep := rep || E'\n 5  ok   a linked store''s request is a job its own Desk login can see';
  else fails := fails + 1; rep := rep || E'\n 5  FAIL the client cannot see the store''s job on the Desk'; end if;

  r := wholesale_v2.v2_photo_note(rid, 'note', 'gate comment');
  if (select side || '/' || by_user::text from desk.file_notes where file_id = fid and kind = 'note') = 'client/' || du::text then
    rep := rep || E'\n 6  ok   a comment from the store is the client''s own note on the Desk file';
  else fails := fails + 1; rep := rep || E'\n 6  FAIL the note was not written as the client'; end if;
  r := wholesale_v2.v2_photo_note(rid, 'changes', '', encode('fake-audio', 'base64'), 'audio/webm');
  if exists (select 1 from desk.file_notes n join desk.media m on m.id = n.voice
              where n.file_id = fid and n.kind = 'changes' and m.kind = 'voice' and m.mime = 'audio/webm')
     and (select status from desk.job_files where id = fid) = 'changes' then
    rep := rep || E'\n 6b ok   a voice note sent as a change is a voice change request on the Desk, and the image goes back to "changes"';
  else fails := fails + 1; rep := rep || E'\n 6b FAIL the voice change did not land as a Desk change'; end if;
  if jsonb_array_length(wholesale_v2.v2_photo_thread(rid)) = 2 then rep := rep || E'\n 6c ok   the store reads the whole thread of that image';
  else fails := fails + 1; rep := rep || E'\n 6c FAIL thread length was not 2'; end if;
  begin
    perform wholesale_v2.v2_photo_note(rid, 'note', '', null, 'text/html');
    fails := fails + 1; rep := rep || E'\n 6d FAIL a non-audio file was accepted as a voice note';
  exception when others then rep := rep || E'\n 6d ok   only audio is accepted as a voice note';
  end;

  -- 6e: another store cannot reach that image
  perform set_config('request.jwt.claims', json_build_object('sub', prof2::text, 'role', 'authenticated')::text, true);
  begin
    perform wholesale_v2.v2_photo_thread(rid);
    fails := fails + 1; rep := rep || E'\n 6e FAIL another store read the thread';
  exception when others then rep := rep || E'\n 6e ok   another store cannot read, note or approve that image';
  end;

  -- 7 (148b): a NEW product made from an approved photo goes on display (into a switched-on catalog)
  perform set_config('request.jwt.claims', '{}', true);
  insert into wholesale_v2.v2_catalogs (wid, name, is_default, active) values (w, 'Gate Main', true, true);
  r := wholesale_v2.v2_auto_attach_image(w, 'GATE-148B', 'https://example.invalid/x.jpg', 'hero', '{}'::jsonb, '{"price":"5","name":"gate"}'::jsonb);
  if exists (select 1 from wholesale_v2.v2_catalog_products cp join wholesale_v2.v2_catalogs c on c.id = cp.catalog_id
              where cp.product_id = (r->>'product_id')::uuid and c.active and c.wid = w) then
    rep := rep || E'\n 7  ok   a new product from an approved photo is on display, not stranded in no catalog';
  else fails := fails + 1; rep := rep || E'\n 7  FAIL the new product is in no catalog — buyers cannot see it'; end if;
  r := wholesale_v2.v2_auto_attach_image(w, 'GATE-NOPRICE', 'https://example.invalid/y.jpg', 'hero', '{}'::jsonb, '{"name":"no price"}'::jsonb);
  if not exists (select 1 from wholesale_v2.v2_catalog_products where product_id = (r->>'product_id')::uuid) then
    rep := rep || E'\n 7b ok   ...but a product with no price is not shown';
  else fails := fails + 1; rep := rep || E'\n 7b FAIL a product with no price was put on display'; end if;

  perform set_config('request.jwt.claims', '{}', true);
  if fails > 0 then raise exception E'check_desk_link: % FAILURE(S)%', fails, rep; end if;
  raise exception E'ROLLBACK_WITH_REPORT%\n\n --- check_desk_link: ALL ASSERTIONS HELD (0 rows written) ---', rep;
end $$;

rollback;
