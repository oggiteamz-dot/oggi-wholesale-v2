-- 177, 18 Dec 2026, Desk #942. "See their products first" on a sign-up page opened a bare list with one picture per item.
-- It now opens the store's own storefront (every colour, no prices). This answers which storefront a sign-up link belongs to.
create or replace function wholesale_v2.v2_storefront_for_signup(p_token text)
 returns text language sql stable security definer set search_path to 'wholesale_v2','pg_temp'
as $$
  select v2_home_storefront(l.wid) from v2_share_links l
   where l.token = p_token and length(coalesce(p_token,'')) >= 8 and l.is_store_link and l.revoked_at is null limit 1;
$$;
revoke all on function wholesale_v2.v2_storefront_for_signup(text) from public;
grant execute on function wholesale_v2.v2_storefront_for_signup(text) to anon, authenticated;
