-- 162 — Estalon: the website section picked in the app (Desk #860, Dec 16 2026)
-- Hadi: "when they click Kids, the system knows to put them into the Kids category" — and the subcategories too.
-- The product form for a website that fills itself (Orca) now has Men / Women / Kids (must be picked) and Clothing / Shoes / Accessories
-- (optional; not picked = worked out from Orca's own category). v2_estalon_add_item keeps the pick in details.dept; orca-shop and orca-media
-- turn both picks into the website's menu tags (women / men / kids + dept-*), and a pick always wins.
do $fix$
declare d text := pg_get_functiondef('wholesale_v2.v2_estalon_add_item(text,jsonb,text)'::regprocedure);
  a text := $a$'category', case gender when 'Men'$a$;
begin
  if position($q$'dept', case$q$ in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'v2_estalon_add_item changed: add the dept line by hand'; end if;
  execute replace(d, a, $b$'dept', case when lower(p_item->>'dept') in ('clothing', 'shoes', 'accessories') then lower(p_item->>'dept') end,
                             $b$ || a);
end $fix$;
