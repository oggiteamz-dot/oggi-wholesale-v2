-- 190 — A PERSON'S OWN PHONE SIGNS THEM IN TOO   (Desk #963, 18 Dec 2026)
-- 186 matched the phone on the SHOP's record. A buyer with several stores signs in with their own number, which lives on
-- the person (v2_person_channels) and is often not the one the wholesaler wrote down. Both are read now.
do $do$
declare s text; a text := E'              or (position(''@'' in v_id) > 0 and lower(btrim(c.email)) = v_id))\n';
begin
  s := pg_get_functiondef('wholesale_v2.v2_sign_in'::regproc);
  if position(a in s) = 0 then raise exception 'not found'; end if;
  s := replace(s, a, E'              or (position(''@'' in v_id) > 0 and lower(btrim(c.email)) = v_id)\n'
    || E'              or pa.person_id in (select ch.person_id from v2_person_channels ch      -- 190\n'
    || E'                                   where (ch.kind = ''phone'' and ch.normalised = v_phone) or (ch.kind = ''email'' and ch.normalised = v_id)))\n');
  execute s;
end $do$;
