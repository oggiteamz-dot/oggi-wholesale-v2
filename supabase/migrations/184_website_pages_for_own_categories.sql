-- 184 — A website store's own categories get their page and their place in the menu (Desk #949, Dec 18 2026)
-- Filled by the edge function orca-media (ensureCats) the first time a live product uses a category made in Estalon (182). note = why it isn't there yet.
create table if not exists aistudio.shop_categories (
  shop text not null, tag text not null, title text not null, collection_id text, in_menu boolean not null default false, note text, created_at timestamptz not null default now(), primary key (shop, tag));
alter table aistudio.shop_categories enable row level security;
revoke all on aistudio.shop_categories from public, anon, authenticated;
