-- Who may call what (Wholesale V3 · C0, migration 192). Fails when any function of wholesale_v2 is open to somebody who is not on the list,
-- or is closed to somebody who is. Run it on the live database after every change:  it reads only.
-- Proven red on 19 Dec 2026: before 192 it named 177 functions open to a signed-out visitor.
do $check$
declare bad text;
  signed_out text[] := array[
    'v2_access_link_facts', 'v2_access_link_join', 'v2_access_link_password', 'v2_best_seller_ids', 'v2_buy_it_again',
    'v2_buyer_account', 'v2_buyer_account_update', 'v2_buyer_catalog_packs', 'v2_buyer_catalog_products',
    'v2_buyer_catalog_read', 'v2_buyer_catalog_tiers', 'v2_buyer_catalogs', 'v2_buyer_discount_pct', 'v2_buyer_list_prices',
    'v2_buyer_login', 'v2_buyer_pack', 'v2_buyer_price_overrides', 'v2_buyer_product_fabrics', 'v2_buyer_product_media',
    'v2_buyer_reopen_order', 'v2_buyer_store_read', 'v2_catalog_by_token', 'v2_catalog_packs', 'v2_catalog_products_by_token',
    'v2_catalog_read', 'v2_catalog_tiers', 'v2_client_overrides_list', 'v2_demo_buyer_session', 'v2_desk_accept',
    'v2_desk_complete', 'v2_desk_note', 'v2_desk_pick', 'v2_desk_return', 'v2_directory_list', 'v2_directory_request_access',
    'v2_finance_aging', 'v2_finance_order', 'v2_finance_order_head', 'v2_finance_queue', 'v2_first_party_wid',
    'v2_get_buyer_orders', 'v2_home_storefront', 'v2_invite_by_token', 'v2_marketplace_feed', 'v2_marketplace_login',
    'v2_marketplace_search', 'v2_money_received_for_order', 'v2_my_access_requests', 'v2_offers_for', 'v2_order_by_token',
    'v2_order_sheet', 'v2_popular_now', 'v2_public_default_location', 'v2_public_wholesaler',
    'v2_ranking_parameters_published', 'v2_record_money_received', 'v2_redeem_buyer_invite', 'v2_redeem_share_link',
    'v2_release_reservation', 'v2_remove_client_override', 'v2_reserve_stock', 'v2_sales_act_as', 'v2_sales_clients',
    'v2_sales_create_client', 'v2_sales_log_visit', 'v2_sales_login', 'v2_sales_orders', 'v2_sales_price_list',
    'v2_sales_rights', 'v2_sales_set_client_discount', 'v2_sales_submit_order', 'v2_sales_visits', 'v2_search_products',
    'v2_session_account', 'v2_session_logout', 'v2_session_stores', 'v2_session_waiting', 'v2_set_client_override',
    'v2_set_marketplace_password', 'v2_share_link_peek', 'v2_sign_in', 'v2_similar_products', 'v2_staff_login',
    'v2_staff_session', 'v2_store_closed', 'v2_store_link_facts', 'v2_store_link_join', 'v2_store_link_peek',
    'v2_store_preview', 'v2_store_signup_link', 'v2_storefront_by_host', 'v2_storefront_facts', 'v2_storefront_for_signup',
    'v2_storefront_for_token', 'v2_storefront_goods', 'v2_storefront_layout', 'v2_storefront_preview',
    'v2_storefront_product_ids', 'v2_storefront_siblings', 'v2_submit_order', 'v2_submit_signup_request',
    'v2_token_discount_pct', 'v2_voice_ticket', 'v2_warehouse_order', 'v2_warehouse_order_head', 'v2_warehouse_queue',
    'v2_voice_open', 'v2_voice_allowed'];
  signed_in text[] := signed_out || array[      -- the list above, and these
    'v2_apply_ratio', 'v2_approve_signup_request', 'v2_archive_location', 'v2_assemble_kit', 'v2_assign_internal_barcodes',
    'v2_ban_client', 'v2_bulk_price_preview', 'v2_bulk_update_prices', 'v2_cancel_subscription', 'v2_catalog_stock_state',
    'v2_create_client', 'v2_create_invite', 'v2_create_location', 'v2_create_portal_account', 'v2_create_share_link',
    'v2_create_staff_account', 'v2_create_wholesaler', 'v2_decline_signup_request', 'v2_decrement_stock', 'v2_desk_send',
    'v2_dispatch_integration_event', 'v2_estalon_add_item', 'v2_estalon_ask_change', 'v2_estalon_batches',
    'v2_estalon_cat_add', 'v2_estalon_cat_remove', 'v2_estalon_cat_rename', 'v2_estalon_cats', 'v2_estalon_change',
    '_est_wids', 'v2_estalon_companies', 'v2_estalon_company_add',      -- 195: answers only for the person asking
    'v2_estalon_links', 'v2_estalon_link_add', 'v2_estalon_link_remove',      -- 199: the asking company only
    'v2_estalon_keep_old',      -- 216: the asking company only
    'v2_estalon_item_off', 'v2_estalon_item_on',      -- 219: the asking company only
    'v2_estalon_close', 'v2_estalon_colours', 'v2_estalon_delete', 'v2_estalon_deliver', 'v2_estalon_dest_info',
    'v2_estalon_request_colours', 'v2_estalon_restore', 'v2_estalon_review', 'v2_estalon_set_colour', 'v2_estalon_shop',
    'v2_estalon_voice_start', 'v2_extend_subscription', 'v2_generation_pricing_get', 'v2_group_price_apply',
    'v2_group_price_preview', 'v2_has_integration_secret', 'v2_inventory_signals', 'v2_inventory_valuation', 'v2_is_owner',
    'v2_issue_buyer_invite', 'v2_issue_buyer_invites_bulk', 'v2_login_details', 'v2_movement_ledger', 'v2_my_best_seller_ids',
    'v2_my_client_tiers', 'v2_my_desk_link', 'v2_my_generation_charges', 'v2_my_photo_requests', 'v2_my_plan', 'v2_my_role',
    'v2_my_share_links', 'v2_my_storefronts', 'v2_my_tiers', 'v2_my_wid', 'v2_normalise_channel', 'v2_open_my_desk',
    'v2_overdue_access_requests', 'v2_owner_billing_list', 'v2_owner_client_list', 'v2_owner_plans_overview',
    'v2_owner_product_series', 'v2_owner_sales_series', 'v2_owner_submit_order', 'v2_owner_top_clients',
    'v2_owner_top_products', 'v2_owner_wholesaler_summary', 'v2_pending_access_requests', 'v2_photo_decide', 'v2_photo_note',
    'v2_photo_request', 'v2_photo_thread', 'v2_photo_voice', 'v2_plans_list', 'v2_product_storefronts',
    'v2_ranking_config_as_of', 'v2_ranking_config_list', 'v2_ranking_config_set', 'v2_ranking_history_list',
    'v2_ranking_history_verify', 'v2_ratio_usage', 'v2_receive_product', 'v2_receive_stock', 'v2_recent_price_batches',
    'v2_redeem_invite', 'v2_rename_location', 'v2_reset_client_password', 'v2_resolve_barcode', 'v2_revert_price_batch',
    'v2_revoke_buyer_invite', 'v2_revoke_share_link', 'v2_role_links', 'v2_rotate_order_token', 'v2_save_generation_pricing',
    'v2_save_plan', 'v2_save_storefront', 'v2_save_tier', 'v2_scan_pick_item', 'v2_search_visibility_mirror',
    'v2_search_visibility_queries', 'v2_seats', 'v2_set_best_seller', 'v2_set_client_buyer_kind', 'v2_set_client_tier',
    'v2_set_default_location', 'v2_set_desk_routing', 'v2_set_fulfil_note', 'v2_set_integration_secret', 'v2_set_login',
    'v2_set_main_storefront', 'v2_set_product_storefronts', 'v2_set_sales_rights', 'v2_set_seats', 'v2_set_staff_active',
    'v2_set_store_access', 'v2_set_storefront_active', 'v2_set_storefront_button', 'v2_set_storefront_hero',
    'v2_set_storefront_layout', 'v2_set_storefront_products', 'v2_set_wholesaler_brands', 'v2_set_wholesaler_plan',
    'v2_set_wholesaler_price', 'v2_shop_key', 'v2_start_order_pick', 'v2_store_access', 'v2_store_link_cancel',
    'v2_store_link_make', 'v2_store_links_list', 'v2_store_owners', 'v2_store_preview_session', 'v2_store_readiness',
    'v2_storefront_picks', 'v2_team_sales_rights', 'v2_transfer_stock', 'v2_unban_client', 'v2_undo_pick_item',
    'v2_wa_audience', 'v2_wa_log_share', 'v2_wa_my_settings', 'v2_wa_preset_delete', 'v2_wa_preset_save', 'v2_wa_presets_list',
    'v2_wa_save_settings'];
begin
  select string_agg(format('%s %s', x.who, x.sig), E'\n' order by 1) into bad from (
    select 'OPEN to a signed-out visitor:' as who, p.oid::regprocedure::text as sig from pg_proc p
     where p.pronamespace = 'wholesale_v2'::regnamespace and has_function_privilege('anon', p.oid, 'execute') and p.proname <> all (signed_out)
    union all select 'OPEN to every signed-in account:', p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'wholesale_v2'::regnamespace and has_function_privilege('authenticated', p.oid, 'execute') and p.proname <> all (signed_in)
    union all select 'CLOSED to a signed-out visitor who needs it:', p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'wholesale_v2'::regnamespace and not has_function_privilege('anon', p.oid, 'execute') and p.proname = any (signed_out)
    union all select 'CLOSED to a signed-in account that needs it:', p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'wholesale_v2'::regnamespace and not has_function_privilege('authenticated', p.oid, 'execute') and p.proname = any (signed_in)) x;
  if bad is not null then raise exception E'the allow list does not match:\n%', bad; end if;
  raise notice 'ok: % functions open to a signed-out visitor, % to a signed-in account, nothing else', array_length(signed_out, 1), array_length(signed_in, 1);
end $check$;
