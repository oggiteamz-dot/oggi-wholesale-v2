-- 151 — "Try it as a buyer" for DEMO stores only (12 Dec 2026, Desk #778 follow-up).
--
-- Hadi, 12 Dec: "Remove the require login function. Just let me test out the actual app."
-- He is showing investors the buyer's view of the demo store (demo-square, seeds/
-- demo_square_investor_store.sql). A real store keeps its sign-in: its prices are
-- private to approved buyers. So the login is NOT removed for anyone else — a store
-- is opened without a password only when it is listed in v2_demo_stores, and then
-- only as that store's one demo buyer account.
--
-- #/try/<wid> calls v2_demo_buyer_session(<wid>) and adopts the same session a
-- password sign-in would have written (js/views/try-demo.js).

create table if not exists wholesale_v2.v2_demo_stores (
  wid        text primary key references wholesale_v2.v2_wholesalers(wid) on delete cascade,
  account_id uuid not null references wholesale_v2.v2_portal_accounts(id) on delete cascade,
  note       text,
  created_at timestamptz not null default now()
);
-- read and written only through functions (149a's lesson)
alter table wholesale_v2.v2_demo_stores enable row level security;
revoke all on wholesale_v2.v2_demo_stores from anon, authenticated;

create or replace function wholesale_v2.v2_demo_buyer_session(p_wid text)
returns table (ok boolean, account_id uuid, client_id uuid, wid text, wholesaler_name text,
               shop_name text, discount_pct numeric, actor_label text, main_slug text)
language sql
security definer
set search_path = wholesale_v2
stable
as $$
  select true, a.id, a.client_id, a.wid, w.name, c.shop_name, c.discount_pct, a.actor_label,
         (select s.slug from wholesale_v2.v2_storefronts s where s.wid = a.wid and s.is_main and s.active limit 1)
  from wholesale_v2.v2_demo_stores d
  join wholesale_v2.v2_portal_accounts a on a.id = d.account_id and a.wid = d.wid and a.role = 'buyer' and a.active
  join wholesale_v2.v2_wholesalers w on w.wid = a.wid and w.active
  left join wholesale_v2.v2_clients c on c.id = a.client_id
  where d.wid = p_wid
$$;
revoke all on function wholesale_v2.v2_demo_buyer_session(text) from public;
grant execute on function wholesale_v2.v2_demo_buyer_session(text) to anon, authenticated;

-- the investor demo store (its buyer account was made on 12 Dec, username "investor")
insert into wholesale_v2.v2_demo_stores (wid, account_id, note)
select a.wid, a.id, 'Investor demo — open without a password'
from wholesale_v2.v2_portal_accounts a
where a.wid = 'demo-square' and a.role = 'buyer' and lower(a.username) = 'investor'
on conflict (wid) do nothing;
