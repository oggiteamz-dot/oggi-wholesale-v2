-- 218 (Desk #1279): the Estalon console, every action on the live rows, then everything is undone (the last line always raises).
-- Good = the error message ends with "bad: (none)".
do $t$
declare h uuid; o uuid; t text := 'check-' || gen_random_uuid(); t2 text := 'check-' || gen_random_uuid(); r jsonb; bad text := ''; note text := ''; x text; k record; cap0 int; lid text; n0 int;
begin
  select desk_user into h from wholesale_v2.v2_estalon_console_people;
  select id into o from desk.users where role = 'owner' and id <> h and disabled_at is null limit 1;
  insert into desk.sessions (token, user_id) values (t, h), (t2, o);
  -- the door
  for k in select * from (values (null::text, 'signed_out'), ('nope', 'signed_out'), (t2, 'not_allowed')) v(tok, want) loop
    begin perform public.estalon_console(k.tok, 'list'); bad := bad || ' door:' || k.want; exception when others then if sqlerrm <> k.want then bad := bad || ' door:' || sqlerrm; end if; end; end loop;
  if has_function_privilege('anon', 'wholesale_v2._con_client(text)', 'execute') or has_function_privilege('authenticated', 'wholesale_v2._con_login(text,text,text,text)', 'execute')
     or has_table_privilege('anon', 'wholesale_v2.v2_estalon_console_people', 'select') then bad := bad || ' inner-functions-open'; end if;
  -- the list agrees with the Desk's own numbers
  r := public.estalon_console(t, 'list');
  for k in select c->>'client' client, (c->>'cap')::int cap, (c->>'used')::int used, (c->>'held')::int held from jsonb_array_elements(r->'clients') c loop
    if (aistudio.cap_status(k.client)->>'used')::int <> k.used or (aistudio.cap_status(k.client)->>'cap')::int <> k.cap or (aistudio.cap_status(k.client)->>'held')::int <> k.held then bad := bad || ' numbers:' || k.client; end if; end loop;
  note := note || jsonb_array_length(r->'clients') || ' clients; ';
  select (c->>'usd') into x from jsonb_array_elements(r->'clients') c where c->>'client' = 'orca';
  if x::numeric <> aistudio.company_spend('orca') then bad := bad || ' spend ' || x || ' vs ' || aistudio.company_spend('orca'); end if;
  -- a new client, Estalon only
  r := public.estalon_console(t, 'create', '{"name":"Zz Check Co","person":"Zz Person","username":"zz-check","password":"abcd2345","items":30}');
  if r->>'client' <> 'wh:zz-check' or (select active from wholesale_v2.v2_wholesalers where wid = 'zz-check') or not wholesale_v2.v2_has_module('zz-check', 'desk') then bad := bad || ' create'; end if;
  if not exists (select 1 from auth.users where email = 'zz-check@oggiwholesale.app' and encrypted_password = extensions.crypt('abcd2345', encrypted_password)) then bad := bad || ' create-login'; end if;
  for k in select * from (values ('{"name":"Zz Check Co","username":"zz-other","password":"abcd2345","items":1}', 'name_taken'), ('{"name":"Zz B","username":"zz-check","password":"abcd2345","items":1}', 'username_taken'),
     ('{"name":"Zz B","username":"orca","password":"abcd2345","items":1}', 'username_taken'), ('{"name":"Zz B","username":"zz b","password":"abcd2345","items":1}', 'bad_username'),
     ('{"name":"Zz B","username":"zz-b","password":"short","items":1}', 'bad_password'), ('{"name":"Zz B","username":"zz-b","password":"abcd2345","items":-4}', 'bad_limit'), ('{"client":"orca","username":"zz-b","password":"abcd2345","items":1}', 'has_app')) v(j, want) loop
    begin perform public.estalon_console(t, 'create', k.j::jsonb); bad := bad || ' create-allowed:' || k.want; exception when others then if sqlerrm <> k.want then bad := bad || ' create ' || k.want || ' got ' || sqlerrm; end if; end; end loop;
  -- limit, code, rename
  r := public.estalon_console(t, 'limit', '{"client":"wh:zz-check","items":75}'); if (r->>'cap')::int <> 75 or r->>'limit_by' <> 'Hadi Hamza' then bad := bad || ' limit'; end if;
  r := public.estalon_console(t, 'code', '{"client":"wh:zz-check","wid":"zz-check","on":false}'); if (r#>>'{stores,0,code}')::boolean then bad := bad || ' code'; end if;
  r := public.estalon_console(t, 'rename', '{"client":"wh:zz-check","name":"Zz New Name"}'); if r->>'name' <> 'Zz New Name' then bad := bad || ' rename'; end if;
  begin perform public.estalon_console(t, 'rename', '{"client":"orca","name":"Nope"}'); bad := bad || ' renamed-orca'; exception when others then if sqlerrm <> 'fixed_name' then bad := bad || ' rename ' || sqlerrm; end if; end;
  -- logins
  r := public.estalon_console(t, 'login_add', '{"client":"wh:zz-check","wid":"zz-check","name":"Second","username":"zz-second","password":"abcd2345"}');
  select p->>'id' into lid from jsonb_array_elements(r->'people') p where p->>'username' = 'zz-second'; if lid is null then bad := bad || ' login_add'; end if;
  begin perform public.estalon_console(t, 'login_add', '{"client":"wh:zz-check","wid":"orca","name":"X","username":"zz-third","password":"abcd2345"}'); bad := bad || ' login-in-other-client'; exception when others then if sqlerrm <> 'no_company' then bad := bad || ' ' || sqlerrm; end if; end;
  begin perform public.estalon_console(t, 'login_off', jsonb_build_object('client', 'wh:zz-check', 'login', (select id from wholesale_v2.v2_user_profiles where wid = 'orca' limit 1))); bad := bad || ' login-of-other-client'; exception when others then if sqlerrm <> 'no_login' then bad := bad || ' ' || sqlerrm; end if; end;
  perform public.estalon_console(t, 'login_password', jsonb_build_object('client', 'wh:zz-check', 'login', lid, 'password', 'newpass99'));
  if not exists (select 1 from auth.users where id::text = lid and encrypted_password = extensions.crypt('newpass99', encrypted_password)) then bad := bad || ' login_password'; end if;
  r := public.estalon_console(t, 'login_off', jsonb_build_object('client', 'wh:zz-check', 'login', lid));
  -- pause closes the open one; resume leaves the one that was off
  r := public.estalon_console(t, 'pause', '{"client":"wh:zz-check"}'); if not (r->>'paused')::boolean or exists (select 1 from jsonb_array_elements(r->'people') p where not (p->>'off')::boolean) then bad := bad || ' pause'; end if;
  r := public.estalon_console(t, 'resume', '{"client":"wh:zz-check"}'); if (select count(*) from jsonb_array_elements(r->'people') p where (p->>'off')::boolean) <> 1 or (r->>'paused')::boolean then bad := bad || ' resume'; end if;
  -- companies share the limit; the first login becomes a main client
  r := public.estalon_console(t, 'company_add', '{"client":"wh:zz-check","name":"Zz Kids"}'); if jsonb_array_length(r->'stores') <> 2 or (r->>'cap')::int <> 75 then bad := bad || ' company_add'; end if;
  select p->>'id' into lid from jsonb_array_elements(r->'people') p where not (p->>'main')::boolean;      -- both were made in the same instant here, so either can be the first
  r := public.estalon_console(t, 'login_main', jsonb_build_object('client', 'wh:zz-check', 'login', lid, 'on', true)); if (select count(*) from jsonb_array_elements(r->'people') p where (p->>'main')::boolean) <> 2 then bad := bad || ' login_main'; end if;
  r := public.estalon_console(t, 'company_add', '{"client":"square","name":"Zz Square Shoes"}'); if jsonb_array_length(r->'stores') <> 4 then bad := bad || ' company_add-square'; end if;
  -- the Estalon app for a client that lives on the Desk only
  select monthly_items into cap0 from aistudio.caps where company = 'turbo';
  if not exists (select 1 from wholesale_v2._con_wids('turbo')) then
    r := public.estalon_console(t, 'create', '{"client":"turbo","person":"Zz","username":"zz-turbo","password":"abcd2345","items":12}');
    r := public.estalon_console(t, 'client', '{"client":"turbo"}');
    if (r->>'cap')::int <> 12 or jsonb_array_length(r->'stores') <> 1 or (select style_doc from aistudio.auto_settings where client = 'wh:zz-turbo') <> 'STYLE_TURBO_v1' then bad := bad || ' turbo'; end if;
    if exists (select 1 from desk.companies where id = 'wh-zz-turbo') then bad := bad || ' turbo-left-a-company'; end if;
  end if;
  -- written down, and never a password
  select count(*) into n0 from wholesale_v2.v2_audit_log where target_type = 'estalon_client' and target_id = 'wh:zz-check'; note := note || n0 || ' log rows; ';
  if n0 < 10 or exists (select 1 from wholesale_v2.v2_audit_log where target_type = 'estalon_client' and details::text ~ '(abcd2345|newpass99)') then bad := bad || ' log'; end if;
  r := public.estalon_console(t, 'client', '{"client":"orca"}'); note := note || 'orca ' || (r->>'used') || '/' || (r->>'cap') || ' months ' || (r->>'months');
  raise exception 'UNDONE %  bad: %', note, coalesce(nullif(bad, ''), '(none)');
end $t$;
