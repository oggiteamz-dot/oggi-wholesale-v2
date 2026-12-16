-- 163 — Estalon: every new store can start, and unfinished products are filed (Desk #901, Dec 16 2026)
--
-- 1. _ensure_desk_link gave every store without a phone number the SAME placeholder ('estalon-app') in
--    desk.users.phone, which is unique. The first such store worked; every store after it failed on its first
--    product. The placeholder is now per store, and it is also used when the store's phone already belongs to
--    another Desk user.
-- 2. v2_auto_attach_image filed a new product in the store's main catalogue only when it had a price. A product
--    without a price (hidden until the wholesaler finishes it) was in no catalogue, so it stayed out of every
--    catalogue after it was finished. It is now filed straight away. Buyers still do not see it: every buyer
--    read skips archived products.
--
-- Patches the live definitions in place and stops if the expected text is not there exactly once.
do $mig$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('wholesale_v2._ensure_desk_link(text)'::regprocedure);
  a := $a$coalesce(nullif(btrim(wphone), ''), 'estalon-app'), 'en')$a$;
  b := $b$case when nullif(btrim(wphone), '') is not null and not exists (select 1 from desk.users x where x.phone = btrim(wphone))
                   then btrim(wphone) else 'estalon-app:' || p_wid end, 'en')$b$;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '163: _ensure_desk_link is not as expected'; end if;
  execute replace(d, a, b);

  d := pg_get_functiondef('wholesale_v2.v2_auto_attach_image(text,text,text,text,jsonb,jsonb)'::regprocedure);
  a := $a$    if price is not null then
      select sc.catalog_id into cat$a$;
  b := $b$    if made then   -- 163: filed even without a price; hidden (archived) until the wholesaler finishes it
      select sc.catalog_id into cat$b$;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '163: v2_auto_attach_image is not as expected'; end if;
  execute replace(d, a, b);
end $mig$;
