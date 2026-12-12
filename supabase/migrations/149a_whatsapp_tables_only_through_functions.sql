-- =============================================================================
-- 149a — the WhatsApp tables are reached only through the 149 functions
--                                                     Chat 9, Desk #778, 12 Dec 2026
-- =============================================================================
-- Found by checks/check_whatsapp.sql §1c on its first live run: the project's
-- default privileges gave `authenticated` SELECT/INSERT/... on the two new
-- tables. Row level security was already on with no policy, so no row could be
-- read or written through the API — but 146's storefronts keep NO table grants
-- at all, and the wall should be in two places, not one. Applied 12 Dec 2026.
-- =============================================================================
revoke all on table wholesale_v2.v2_wa_settings from anon, authenticated;
revoke all on table wholesale_v2.v2_wa_presets  from anon, authenticated;
