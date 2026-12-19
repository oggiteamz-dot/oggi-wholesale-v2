-- THE SHAPE OF wholesale_v2 AS IT WAS LIVE ON 19 DEC 2026: types, tables, month tables, keys, rules, indexes, links, views, triggers,
-- row security and policies, in the order that rebuilds them. With functions_2026-12-19.sql this makes the whole schema in an empty Postgres.
-- Proven the same day: rebuilt with the data in a scratch database, 129 tables and 40,785 rows, no difference (docs/RESTORE.md).
-- Order: types -> v2_normalise_channel and v2_shop_key (tables need them) -> tables -> views -> functions -> data -> the rest.
-- A picture, not a migration. It holds no data.

create type wholesale_v2.v2_client_status as enum ('active', 'pending', 'banned', 'archived');
create sequence if not exists wholesale_v2.v2_search_impressions_id_seq;
create sequence if not exists wholesale_v2.v2_search_misses_id_seq;
create type wholesale_v2.v2_inventory_signal as (variant_id uuid, product_id uuid, product_name text, sku text, color text, size text, on_hand integer, reserved integer, available integer, units_sold integer, velocity_per_day numeric, days_of_cover numeric, lead_time_days_used integer, reorder_point integer, reorder_point_source text, suggested_qty integer, status text, is_breakout boolean, sibling_median_velocity numeric, breakout_ratio numeric, sibling_count integer);
create table wholesale_v2.v2_access_links (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  kind text not null,
  role text not null,
  account_id uuid,
  token text default encode(gen_random_bytes(16), 'hex'::text) not null,
  sets_password boolean default false not null,
  max_uses integer default 1 not null,
  uses integer default 0 not null,
  expires_at timestamp with time zone not null,
  revoked_at timestamp with time zone,
  created_by uuid,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_access_reapply_policy (
  reason_code text not null,
  reappliable boolean default true not null,
  cooldown_days integer default 30 not null,
  requires_note boolean default false not null,
  max_attempts integer default 3 not null,
  buyer_advice text,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_account_handoffs (
  code text not null,
  direction text not null,
  wid text not null,
  desk_user uuid not null,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone
);
create table wholesale_v2.v2_attribute_aliases (
  kind text not null,
  alias_key text not null,
  canonical text not null,
  note text,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_audit_log (
  id bigint generated always as identity not null,
  actor_label text not null,
  action text not null,
  target_type text,
  target_id text,
  details jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_buyer_invites (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  token text default encode(gen_random_bytes(12), 'hex'::text) not null,
  shop_name text,
  phone text,
  note text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone default (now() + '30 days'::interval) not null,
  redeemed_at timestamp with time zone,
  redeemed_client_id uuid,
  redeemed_account_id uuid,
  revoked_at timestamp with time zone,
  revoked_by text
);
create table wholesale_v2.v2_buyer_sessions (
  id uuid default gen_random_uuid() not null,
  person_id uuid not null,
  token_hash text not null,
  created_at timestamp with time zone default now() not null,
  last_seen_at timestamp with time zone default now() not null,
  expires_at timestamp with time zone not null,
  revoked_at timestamp with time zone
);
create table wholesale_v2.v2_catalog_products (
  catalog_id uuid not null,
  product_id uuid not null,
  sort_order integer default 100 not null,
  added_at timestamp with time zone default now() not null,
  highlighted boolean default false not null,
  offer_pct numeric
);
create table wholesale_v2.v2_catalogs (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  name text not null,
  description text,
  is_default boolean default false not null,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  access_tier smallint default 1 not null,
  discount_pct numeric(6,2) default 0 not null,
  discount_mode text default 'combine'::text not null,
  share_token text default encode(gen_random_bytes(12), 'hex'::text) not null,
  is_public boolean default false not null,
  billboard_enabled boolean default false not null,
  billboard_image_url text,
  billboard_product_id uuid,
  billboard_cta text,
  highlight_label text default 'Featured'::text not null,
  billboard_media_type text default 'image'::text not null,
  kind text default 'normal'::text not null,
  offer_pct numeric default 0 not null,
  starts_on date,
  ends_on date,
  offer_combine boolean default false not null,
  storefront_id uuid
);
create table wholesale_v2.v2_categories (
  id uuid default gen_random_uuid() not null,
  name text not null,
  sort_order integer default 100 not null,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_client_bans (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  client_id uuid not null,
  reason_code text not null,
  reason_text text,
  banned_at timestamp with time zone default now() not null,
  banned_by text not null,
  reversed_at timestamp with time zone,
  reversed_by text,
  reversal_note text
);
create table wholesale_v2.v2_client_price_overrides (
  id uuid default gen_random_uuid() not null,
  client_id uuid not null,
  variant_id uuid not null,
  override_price numeric(10,2) not null,
  note text,
  created_by text,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_clients (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  shop_name text not null,
  phone text,
  note text,
  discount_pct numeric(5,2) default 0 not null,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  access_tier smallint default 1 not null,
  status wholesale_v2.v2_client_status default 'active'::wholesale_v2.v2_client_status not null,
  owner_name text,
  sells text[] default '{}'::text[] not null,
  city text,
  area text,
  address text,
  country text,
  phone2 text,
  email text,
  business_type text,
  branches smallint,
  years_in_business smallint,
  instagram text,
  photo_url text,
  language text,
  heard_from text,
  commercial_reg text,
  vat_number text,
  buyer_kind text,
  price_tier smallint
);
create table wholesale_v2.v2_customer_tiers (
  wid text not null,
  tier smallint not null,
  name_en text not null,
  name_ar text not null,
  discount_pct numeric(5,2) default 0 not null,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_cycle_counts (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  variant_id uuid not null,
  location_id uuid not null,
  expected_qty integer not null,
  counted_qty integer not null,
  variance integer not null,
  counted_by text,
  counted_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_demo_stores (
  wid text not null,
  account_id uuid not null,
  note text,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_desk_links (
  wid text not null,
  company text not null,
  brand text,
  desk_user uuid not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_estalon_deliveries (
  file_id bigint not null,
  run_id bigint,
  auto_job bigint not null,
  wid text not null,
  channel text not null,
  request_id bigint,
  by_name text,
  delivered_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_estalon_voice_uses (
  wid text not null,
  day date default CURRENT_DATE not null,
  n integer default 0 not null
);
create table wholesale_v2.v2_generation_charges (
  id bigint generated always as identity not null,
  wid text not null,
  desk_job bigint,
  auto_job bigint,
  item_n integer not null,
  code text default ''::text not null,
  images integer not null,
  price numeric(10,2) not null,
  currency text default '$'::text not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_generation_pricing (
  id boolean default true not null,
  small_max_images integer default 6 not null,
  small_price numeric(10,2) default 4 not null,
  large_max_images integer default 10 not null,
  large_price numeric(10,2) default 6 not null,
  extra_per_image numeric(10,2) default 1 not null,
  currency text default '$'::text not null,
  updated_at timestamp with time zone default now() not null,
  updated_by uuid
);
create table wholesale_v2.v2_integration_events (
  id bigint generated always as identity not null,
  wid text not null,
  integration_type text not null,
  event_type text not null,
  direction text not null,
  status text default 'pending'::text not null,
  http_status integer,
  detail text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_integration_settings (
  wid text not null,
  integration_type text not null,
  enabled boolean default false not null,
  config jsonb default '{"secret_refs": {}}'::jsonb not null,
  connected boolean default false not null,
  connected_at timestamp with time zone,
  last_sync_at timestamp with time zone,
  last_sync_status text,
  last_error text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_inventory_balances (
  variant_id uuid not null,
  location_id uuid not null,
  qty_on_hand integer default 0 not null,
  qty_reserved integer default 0 not null,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_inventory_movements (
  id bigint generated always as identity not null,
  variant_id uuid not null,
  location_id uuid not null,
  movement_type text not null,
  qty_delta integer not null,
  reference_type text,
  reference_id uuid,
  actor_id uuid,
  note text,
  created_at timestamp with time zone default now() not null
) partition by RANGE (created_at);
create table wholesale_v2.v2_inventory_movements_2026_08 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2026-08-01 00:00:00+00') TO ('2026-09-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2026_09 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2026-09-01 00:00:00+00') TO ('2026-10-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2026_10 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2026-10-01 00:00:00+00') TO ('2026-11-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2026_11 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2026-11-01 00:00:00+00') TO ('2026-12-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2026_12 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2026-12-01 00:00:00+00') TO ('2027-01-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_01 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-01-01 00:00:00+00') TO ('2027-02-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_02 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-02-01 00:00:00+00') TO ('2027-03-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_03 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-03-01 00:00:00+00') TO ('2027-04-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_04 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-04-01 00:00:00+00') TO ('2027-05-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_05 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-05-01 00:00:00+00') TO ('2027-06-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_06 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-06-01 00:00:00+00') TO ('2027-07-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_07 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-07-01 00:00:00+00') TO ('2027-08-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_08 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-08-01 00:00:00+00') TO ('2027-09-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_09 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-09-01 00:00:00+00') TO ('2027-10-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_10 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-10-01 00:00:00+00') TO ('2027-11-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_11 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-11-01 00:00:00+00') TO ('2027-12-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2027_12 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2027-12-01 00:00:00+00') TO ('2028-01-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_01 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-01-01 00:00:00+00') TO ('2028-02-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_02 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-02-01 00:00:00+00') TO ('2028-03-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_03 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-03-01 00:00:00+00') TO ('2028-04-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_04 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-04-01 00:00:00+00') TO ('2028-05-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_05 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-05-01 00:00:00+00') TO ('2028-06-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_06 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-06-01 00:00:00+00') TO ('2028-07-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_07 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-07-01 00:00:00+00') TO ('2028-08-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_08 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-08-01 00:00:00+00') TO ('2028-09-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_09 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-09-01 00:00:00+00') TO ('2028-10-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_10 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-10-01 00:00:00+00') TO ('2028-11-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_11 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-11-01 00:00:00+00') TO ('2028-12-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2028_12 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2028-12-01 00:00:00+00') TO ('2029-01-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_01 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-01-01 00:00:00+00') TO ('2029-02-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_02 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-02-01 00:00:00+00') TO ('2029-03-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_03 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-03-01 00:00:00+00') TO ('2029-04-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_04 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-04-01 00:00:00+00') TO ('2029-05-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_05 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-05-01 00:00:00+00') TO ('2029-06-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_06 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-06-01 00:00:00+00') TO ('2029-07-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_07 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-07-01 00:00:00+00') TO ('2029-08-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_08 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-08-01 00:00:00+00') TO ('2029-09-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_09 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-09-01 00:00:00+00') TO ('2029-10-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_10 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-10-01 00:00:00+00') TO ('2029-11-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_11 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-11-01 00:00:00+00') TO ('2029-12-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_2029_12 partition of wholesale_v2.v2_inventory_movements FOR VALUES FROM ('2029-12-01 00:00:00+00') TO ('2030-01-01 00:00:00+00');
create table wholesale_v2.v2_inventory_movements_default partition of wholesale_v2.v2_inventory_movements DEFAULT;
create table wholesale_v2.v2_inventory_settings (
  wid text not null,
  velocity_window_days integer default 90 not null,
  lead_time_days integer default 14 not null,
  cover_target_days integer default 30 not null,
  safety_days integer default 7 not null,
  low_stock_threshold integer default 15 not null,
  breakout_multiple numeric default 1.5 not null,
  breakout_min_siblings integer default 3 not null,
  breakout_min_units integer default 5 not null,
  updated_at timestamp with time zone default now() not null,
  dead_stock_days integer default 90 not null
);
create table wholesale_v2.v2_invites (
  id uuid default gen_random_uuid() not null,
  code text not null,
  role text not null,
  wid text,
  wholesaler_name text,
  created_by uuid,
  used_by uuid,
  used_at timestamp with time zone,
  expires_at timestamp with time zone default (now() + '14 days'::interval) not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_kit_components (
  id uuid default gen_random_uuid() not null,
  kit_id uuid not null,
  component_variant_id uuid not null,
  qty_per_kit integer not null
);
create table wholesale_v2.v2_kit_definitions (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  kit_variant_id uuid not null,
  name text not null,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_locations (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  name text not null,
  is_default boolean default false not null,
  archived boolean default false not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_login_throttle (
  key text not null,
  fails integer default 0 not null,
  window_start timestamp with time zone default now() not null,
  locked_until timestamp with time zone
);
create table wholesale_v2.v2_money_received (
  id uuid default gen_random_uuid() not null,
  order_id uuid not null,
  wid text not null,
  amount numeric(12,2) not null,
  currency text default '$'::text not null,
  method text default 'bank'::text not null,
  received_on date default CURRENT_DATE not null,
  reference text,
  note text,
  recorded_at timestamp with time zone default now() not null,
  recorded_by_staff uuid,
  recorded_by_user uuid
);
create table wholesale_v2.v2_oggi_promoted (
  product_id uuid not null,
  commission_pct numeric(5,2),
  active boolean default true not null,
  note text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_order_desk_assignments (
  id uuid default gen_random_uuid() not null,
  order_id uuid not null,
  wid text not null,
  desk text not null,
  state text default 'sent'::text not null,
  sent_at timestamp with time zone default now() not null,
  sent_by uuid,
  auto boolean default false not null,
  accepted_at timestamp with time zone,
  accepted_by uuid,
  completed_at timestamp with time zone,
  completed_by uuid,
  returned_at timestamp with time zone,
  returned_by uuid,
  return_reason text,
  updated_at timestamp with time zone default now() not null,
  desk_note text
);
create table wholesale_v2.v2_order_desk_routing (
  wid text not null,
  desk text not null,
  auto_send_on text default 'never'::text not null,
  updated_at timestamp with time zone default now() not null,
  updated_by uuid
);
create table wholesale_v2.v2_order_items (
  id bigint generated always as identity not null,
  order_id uuid not null,
  variant_id uuid not null,
  qty integer not null,
  unit_price numeric(12,2) default 0 not null,
  line_total numeric(12,2) default 0 not null,
  pack_id uuid,
  pack_line_id uuid,
  pack_qty integer,
  buyer_note text,
  fulfil_note text,
  buyer_voice text,
  list_price numeric
);
create table wholesale_v2.v2_order_pick_items (
  id uuid default gen_random_uuid() not null,
  order_id uuid not null,
  order_item_id bigint not null,
  variant_id uuid not null,
  expected_qty integer not null,
  picked_qty integer default 0 not null,
  picked_at timestamp with time zone,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_order_routing_failures (
  id bigint generated always as identity not null,
  order_id uuid,
  wid text,
  desk text,
  failed_at timestamp with time zone default now() not null,
  sqlstate text,
  message text
);
create table wholesale_v2.v2_orders (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  buyer_label text not null,
  location_id uuid not null,
  status text default 'new'::text not null,
  subtotal numeric(12,2) default 0 not null,
  notes text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  client_id uuid,
  catalog_id uuid,
  fulfil_note text,
  order_token text default encode(gen_random_bytes(12), 'hex'::text) not null,
  placed_by_account_id uuid,
  placed_by_label text,
  notes_voice text,
  discount_pct numeric default 0 not null
);
create table wholesale_v2.v2_pack_components (
  id uuid default gen_random_uuid() not null,
  pack_id uuid not null,
  variant_id uuid not null,
  qty_per_pack integer not null
);
create table wholesale_v2.v2_pack_definitions (
  id uuid default gen_random_uuid() not null,
  product_id uuid not null,
  wid text not null,
  name text not null,
  color text,
  pack_price numeric(10,2),
  source text default 'manual'::text not null,
  archived boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  ratio_id uuid,
  multiplier integer default 1 not null
);
create table wholesale_v2.v2_people (
  id uuid default gen_random_uuid() not null,
  display_name text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_person_channels (
  id uuid default gen_random_uuid() not null,
  person_id uuid not null,
  kind text not null,
  raw text not null,
  normalised text not null,
  verified_at timestamp with time zone,
  source text,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_person_credentials (
  person_id uuid not null,
  password_hash text not null,
  must_change boolean default false not null,
  adopted_from uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_person_memberships (
  id uuid default gen_random_uuid() not null,
  person_id uuid not null,
  wid text not null,
  client_id uuid,
  account_id uuid,
  role text default 'buyer'::text not null,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  revoked_at timestamp with time zone
);
create table wholesale_v2.v2_plans (
  code text not null,
  name_en text not null,
  name_ar text not null,
  blurb_en text default ''::text not null,
  blurb_ar text default ''::text not null,
  monthly_price numeric(10,2) not null,
  currency text default '$'::text not null,
  unlocks text[] not null,
  sort_order integer default 0 not null,
  active boolean default true not null,
  updated_at timestamp with time zone default now() not null,
  updated_by uuid
);
create table wholesale_v2.v2_portal_accounts (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  role text not null,
  username text not null,
  password_hash text not null,
  client_id uuid,
  actor_label text not null,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  must_change_password boolean default false not null,
  person_id uuid,
  allow_price_changes boolean default true not null,
  max_discount_pct numeric(5,2) default 100 not null
);
create table wholesale_v2.v2_price_changes (
  id bigint generated always as identity not null,
  batch_id uuid not null,
  wid text not null,
  variant_id uuid not null,
  old_price numeric(12,2),
  new_price numeric(12,2),
  pct_delta numeric,
  reason text default 'bulk'::text not null,
  changed_by uuid,
  changed_at timestamp with time zone default now() not null,
  reverted_at timestamp with time zone
);
create table wholesale_v2.v2_pricing_tiers (
  id uuid default gen_random_uuid() not null,
  product_id uuid not null,
  min_qty integer not null,
  unit_price numeric(10,2) not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_product_colour_barcodes (
  id uuid default gen_random_uuid() not null,
  product_id uuid not null,
  color text not null,
  barcode text not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_product_option_values (
  id uuid default gen_random_uuid() not null,
  option_id uuid not null,
  value text not null,
  "position" integer default 0 not null
);
create table wholesale_v2.v2_product_options (
  id uuid default gen_random_uuid() not null,
  product_id uuid not null,
  name text not null,
  "position" integer default 0 not null
);
create table wholesale_v2.v2_product_variant_option_values (
  variant_id uuid not null,
  option_value_id uuid not null
);
create table wholesale_v2.v2_product_variants (
  id uuid default gen_random_uuid() not null,
  product_id uuid not null,
  sku text not null,
  price numeric(12,2),
  cost numeric(12,2),
  compare_at_price numeric(12,2),
  extra_attrs jsonb default '{}'::jsonb not null,
  archived boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  moq_qty integer default 1 not null,
  retail_price numeric(10,2),
  reorder_point integer,
  reorder_qty integer,
  lead_time_days integer,
  barcode text,
  image_url text,
  images jsonb default '[]'::jsonb not null,
  colour_family text,
  size_system text,
  size_rank numeric
);
create table wholesale_v2.v2_products (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  name text not null,
  description text,
  category text,
  archived boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  source_ref text,
  moq_qty integer default 1 not null,
  moq_reorder_qty integer,
  selling_model text default 'open'::text not null,
  ratio_curve jsonb,
  supplier_id uuid,
  barcode text,
  base_unit integer,
  catalog_only boolean default false not null,
  moq_per_colour integer,
  category_key text,
  is_public boolean default false not null,
  material text,
  best_seller boolean default false not null,
  gallery jsonb default '[]'::jsonb not null,
  gallery_removed text[] default '{}'::text[] not null,
  hide_closeups boolean default false not null
);
create table wholesale_v2.v2_ranking_config (
  key text not null,
  int_value integer,
  note text not null,
  updated_at timestamp with time zone default now() not null,
  text_value text
);
create table wholesale_v2.v2_ranking_config_history (
  id bigint generated always as identity not null,
  key text not null,
  op text not null,
  old_int integer,
  new_int integer,
  old_text text,
  new_text text,
  old_note text,
  new_note text,
  reason text,
  actor_id uuid,
  actor_role text not null,
  actor_label text,
  actor_source text not null,
  changed_at timestamp with time zone default now() not null,
  prev_hash text not null,
  row_hash text not null
);
create table wholesale_v2.v2_ranking_model (
  fn_name text not null,
  purpose text not null
);
create table wholesale_v2.v2_ranking_model_snapshot (
  id bigint generated always as identity not null,
  fn_name text not null,
  src_hash text not null,
  src_len integer not null,
  reason text,
  actor_role text not null,
  taken_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_rate_limit_hits (
  key text not null,
  hits integer default 0 not null,
  window_start timestamp with time zone default now() not null
);
create table wholesale_v2.v2_receipt_costs (
  id uuid default gen_random_uuid() not null,
  movement_id bigint,
  variant_id uuid not null,
  qty integer not null,
  freight_cost numeric default 0 not null,
  duty_cost numeric default 0 not null,
  other_cost numeric default 0 not null,
  landed_unit_cost numeric not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_search_impressions (
  id bigint default nextval('wholesale_v2.v2_search_impressions_id_seq'::regclass) not null,
  event_id uuid not null,
  q_normalised text not null,
  wid text not null,
  product_id uuid,
  "position" integer not null,
  slot text not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_search_misses (
  id bigint default nextval('wholesale_v2.v2_search_misses_id_seq'::regclass) not null,
  person_id uuid,
  q_raw text not null,
  q_normalised text not null,
  wids text[],
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_seat_prices (
  code text not null,
  name_en text not null,
  name_ar text not null,
  monthly_price numeric(10,2) not null,
  sort_order integer default 0 not null,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_share_links (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  catalog_id uuid,
  kind text default 'one_time'::text not null,
  max_uses integer,
  uses_count integer default 0 not null,
  invitee_name text,
  invitee_phone text,
  invitee_phone_key text generated always as (wholesale_v2.v2_normalise_channel('phone'::text, invitee_phone)) stored,
  discount_pct numeric(6,2),
  token text default encode(gen_random_bytes(12), 'hex'::text) not null,
  expires_at timestamp with time zone default (now() + '30 days'::interval) not null,
  revoked_at timestamp with time zone,
  revoked_by uuid,
  note text,
  created_by uuid,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  is_store_link boolean default false not null
);
create table wholesale_v2.v2_signup_requests (
  id uuid default gen_random_uuid() not null,
  wid text,
  buyer_name text not null,
  location text,
  volume text,
  sells text,
  status text default 'pending'::text not null,
  reviewed_by text,
  reviewed_at timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  person_id uuid,
  reason_code text,
  reason_text text,
  decided_at timestamp with time zone,
  supersedes uuid,
  attempt integer default 1 not null,
  phone text,
  phone_key text generated always as (wholesale_v2.v2_normalise_channel('phone'::text, phone)) stored,
  share_link_id uuid,
  buyer_kind text,
  username text
);
create table wholesale_v2.v2_size_ratios (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  name text not null,
  sequence_id uuid,
  sizes text[] not null,
  weights integer[] not null,
  note text,
  archived boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_size_sequences (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  name text not null,
  sizes text[] not null,
  archived boolean default false not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_small_pictures (
  path text not null,
  etag text,
  tries integer default 0 not null,
  claimed_at timestamp with time zone,
  done_at timestamp with time zone,
  error text
);
create table wholesale_v2.v2_staff_accounts (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  desk text not null,
  username text not null,
  password_hash text not null,
  actor_label text,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null,
  created_by uuid,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_stock_reservations (
  id bigint generated always as identity not null,
  variant_id uuid not null,
  location_id uuid not null,
  qty integer not null,
  cart_id uuid not null,
  buyer_id uuid,
  expires_at timestamp with time zone not null,
  status text default 'active'::text not null,
  created_at timestamp with time zone default now() not null,
  untracked boolean default false not null
);
create table wholesale_v2.v2_store_categories (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  parent uuid,
  base text,
  name text not null,
  slug text not null,
  sort integer default 100 not null,
  created_at timestamp with time zone default now() not null,
  created_by uuid,
  gone_at timestamp with time zone
);
create table wholesale_v2.v2_store_links (
  id uuid default gen_random_uuid() not null,
  token_hash text not null,
  brand text not null,
  monthly_items integer default 20 not null,
  expires_at timestamp with time zone not null,
  used_at timestamp with time zone,
  used_wid text,
  cancelled_at timestamp with time zone,
  created_by uuid,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_storefront_catalogs (
  storefront_id uuid not null,
  catalog_id uuid not null,
  sort_order integer default 0 not null
);
create table wholesale_v2.v2_storefronts (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  slug text not null,
  name text not null,
  tagline text,
  brand_id uuid,
  is_main boolean default false not null,
  active boolean default true not null,
  sort_order integer default 100 not null,
  hero_url text,
  hero_media_type text default 'image'::text not null,
  hero_cta text,
  hero_product_id uuid,
  show_before_approval boolean default false not null,
  custom_domain text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  layout jsonb default '{}'::jsonb not null
);
create table wholesale_v2.v2_subscription_events (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  action text not null,
  months_added integer,
  amount numeric(12,2),
  currency text,
  paid_until_before date,
  paid_until_after date,
  note text,
  actor_label text,
  actor_id uuid,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_suppliers (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  name text not null,
  contact_name text,
  phone text,
  email text,
  address text,
  country text,
  ref_code text,
  notes text,
  archived boolean default false not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  sells text[] default '{}'::text[] not null,
  brands text[] default '{}'::text[] not null,
  moq text,
  lead_time text,
  payment_terms text,
  currency text,
  website text,
  whatsapp text,
  instagram text,
  catalog_url text,
  rating integer,
  status text default 'active'::text not null,
  last_contacted date
);
create table wholesale_v2.v2_user_profiles (
  id uuid not null,
  role text not null,
  wid text,
  wholesaler_name text,
  actor_label text,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_visit_log (
  id bigint generated always as identity not null,
  wid text not null,
  client_id uuid,
  rep_label text not null,
  note text,
  visited_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_voice_notes (
  path text not null,
  wid text not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_wa_presets (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  title text not null,
  body text not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_wa_settings (
  wid text not null,
  buyer_messages boolean default false not null,
  order_template text,
  order_template_lang text default 'ar'::text not null,
  broadcast_template text,
  broadcast_template_lang text default 'ar'::text not null,
  broadcast_has_image boolean default true not null,
  broadcast_name_param boolean default false not null,
  cost_marketing numeric(8,4) default 0.0392 not null,
  cost_utility numeric(8,4) default 0.0091 not null,
  updated_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_webhook_deliveries (
  id bigint generated always as identity not null,
  endpoint_id uuid not null,
  event_type text not null,
  payload jsonb not null,
  status text default 'pending'::text not null,
  attempt_count integer default 0 not null,
  last_response_code integer,
  created_at timestamp with time zone default now() not null,
  delivered_at timestamp with time zone
);
create table wholesale_v2.v2_webhook_endpoints (
  id uuid default gen_random_uuid() not null,
  wid text,
  url text not null,
  secret text not null,
  event_types text[] default '{}'::text[] not null,
  active boolean default true not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_wholesaler_brands (
  id uuid default gen_random_uuid() not null,
  wid text not null,
  name text not null,
  is_primary boolean default false not null,
  sort_order integer default 100 not null,
  created_at timestamp with time zone default now() not null
);
create table wholesale_v2.v2_wholesaler_categories (
  wid text not null,
  category_id uuid not null
);
create table wholesale_v2.v2_wholesaler_seats (
  wid text not null,
  code text not null,
  qty integer default 0 not null,
  updated_at timestamp with time zone default now() not null,
  updated_by uuid
);
create table wholesale_v2.v2_wholesalers (
  wid text not null,
  brand text,
  name text,
  currency text,
  active boolean default true not null,
  updated_at timestamp with time zone default now() not null,
  order_min_qty integer,
  order_min_value numeric(10,2),
  low_moq_threshold integer default 12 not null,
  trust_message text,
  return_policy text,
  payment_terms text,
  industry text,
  location text,
  contact_phone text,
  contact_email text,
  owner_notes text,
  created_at timestamp with time zone default now() not null,
  created_by uuid,
  paid_until date,
  subscription_status text default 'trial'::text not null,
  price_amount numeric(12,2),
  price_currency text default '$'::text,
  billing_period text,
  cancelled_at timestamp with time zone,
  cancel_reason text,
  card_facts text[] default '{price,available,onHand}'::text[] not null,
  client_fields jsonb default '{}'::jsonb not null,
  access_sla_hours integer default 48 not null,
  discount_pct numeric default 0 not null,
  discount_mode text default 'combine'::text not null,
  is_first_party boolean default false not null,
  access_mode text default 'closed'::text not null,
  show_before_approval boolean default false not null,
  plan_code text default 'desk_website'::text not null
);
alter table wholesale_v2.v2_access_links add constraint v2_access_links_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_access_links add constraint v2_access_links_token_key UNIQUE (token);
alter table wholesale_v2.v2_access_reapply_policy add constraint v2_access_reapply_policy_pkey PRIMARY KEY (reason_code);
alter table wholesale_v2.v2_account_handoffs add constraint v2_account_handoffs_pkey PRIMARY KEY (code);
alter table wholesale_v2.v2_attribute_aliases add constraint v2_attribute_aliases_pkey PRIMARY KEY (kind, alias_key);
alter table wholesale_v2.v2_audit_log add constraint v2_audit_log_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_buyer_invites add constraint v2_buyer_invites_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_buyer_sessions add constraint v2_buyer_sessions_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_catalog_products add constraint v2_catalog_products_pkey PRIMARY KEY (catalog_id, product_id);
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_id_wid_uq UNIQUE (id, wid);
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_categories add constraint v2_categories_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_client_bans add constraint v2_client_bans_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_client_price_overrides add constraint v2_client_price_overrides_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_client_price_overrides add constraint v2_client_price_overrides_client_id_variant_id_key UNIQUE (client_id, variant_id);
alter table wholesale_v2.v2_clients add constraint v2_clients_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_clients add constraint v2_clients_wid_shop_name_key UNIQUE (wid, shop_name);
alter table wholesale_v2.v2_customer_tiers add constraint v2_customer_tiers_pkey PRIMARY KEY (wid, tier);
alter table wholesale_v2.v2_cycle_counts add constraint v2_cycle_counts_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_demo_stores add constraint v2_demo_stores_pkey PRIMARY KEY (wid);
alter table wholesale_v2.v2_desk_links add constraint v2_desk_links_pkey PRIMARY KEY (wid);
alter table wholesale_v2.v2_estalon_deliveries add constraint v2_estalon_deliveries_pkey PRIMARY KEY (file_id);
alter table wholesale_v2.v2_estalon_voice_uses add constraint v2_estalon_voice_uses_pkey PRIMARY KEY (wid, day);
alter table wholesale_v2.v2_generation_charges add constraint v2_generation_charges_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_generation_pricing add constraint v2_generation_pricing_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_integration_events add constraint v2_integration_events_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_integration_settings add constraint v2_integration_settings_pkey PRIMARY KEY (wid, integration_type);
alter table wholesale_v2.v2_inventory_balances add constraint v2_inventory_balances_pkey PRIMARY KEY (variant_id, location_id);
alter table wholesale_v2.v2_inventory_movements add constraint v2_inventory_movements_pkey PRIMARY KEY (id, created_at);
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_pkey PRIMARY KEY (wid);
alter table wholesale_v2.v2_invites add constraint v2_invites_code_key UNIQUE (code);
alter table wholesale_v2.v2_invites add constraint v2_invites_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_kit_components add constraint v2_kit_components_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_kit_definitions add constraint v2_kit_definitions_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_locations add constraint v2_locations_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_login_throttle add constraint v2_login_throttle_pkey PRIMARY KEY (key);
alter table wholesale_v2.v2_money_received add constraint v2_money_received_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_oggi_promoted add constraint v2_oggi_promoted_pkey PRIMARY KEY (product_id);
alter table wholesale_v2.v2_order_desk_assignments add constraint v2_order_desk_assignments_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_order_desk_routing add constraint v2_order_desk_routing_pkey PRIMARY KEY (wid, desk);
alter table wholesale_v2.v2_order_items add constraint v2_order_items_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_order_pick_items add constraint v2_order_pick_items_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_order_routing_failures add constraint v2_order_routing_failures_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_orders add constraint v2_orders_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_pack_components add constraint v2_pack_components_pack_id_variant_id_key UNIQUE (pack_id, variant_id);
alter table wholesale_v2.v2_pack_components add constraint v2_pack_components_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_pack_definitions add constraint v2_pack_definitions_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_people add constraint v2_people_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_person_channels add constraint v2_person_channels_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_person_credentials add constraint v2_person_credentials_pkey PRIMARY KEY (person_id);
alter table wholesale_v2.v2_person_memberships add constraint v2_person_memberships_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_plans add constraint v2_plans_pkey PRIMARY KEY (code);
alter table wholesale_v2.v2_portal_accounts add constraint v2_portal_accounts_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_price_changes add constraint v2_price_changes_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_pricing_tiers add constraint v2_pricing_tiers_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_pricing_tiers add constraint v2_pricing_tiers_product_id_min_qty_key UNIQUE (product_id, min_qty);
alter table wholesale_v2.v2_product_colour_barcodes add constraint v2_product_colour_barcodes_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_product_option_values add constraint v2_product_option_values_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_product_options add constraint v2_product_options_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_product_variant_option_values add constraint v2_product_variant_option_values_pkey PRIMARY KEY (variant_id, option_value_id);
alter table wholesale_v2.v2_product_variants add constraint v2_product_variants_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_product_variants add constraint v2_product_variants_product_id_sku_key UNIQUE (product_id, sku);
alter table wholesale_v2.v2_products add constraint v2_products_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_ranking_config add constraint v2_ranking_config_pkey PRIMARY KEY (key);
alter table wholesale_v2.v2_ranking_config_history add constraint v2_ranking_config_history_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_ranking_model add constraint v2_ranking_model_pkey PRIMARY KEY (fn_name);
alter table wholesale_v2.v2_ranking_model_snapshot add constraint v2_ranking_model_snapshot_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_rate_limit_hits add constraint v2_rate_limit_hits_pkey PRIMARY KEY (key);
alter table wholesale_v2.v2_receipt_costs add constraint v2_receipt_costs_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_search_impressions add constraint v2_search_impressions_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_search_misses add constraint v2_search_misses_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_seat_prices add constraint v2_seat_prices_pkey PRIMARY KEY (code);
alter table wholesale_v2.v2_share_links add constraint v2_share_links_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_signup_requests add constraint v2_signup_requests_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_size_ratios add constraint v2_size_ratios_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_size_ratios add constraint v2_size_ratios_wid_name_key UNIQUE (wid, name);
alter table wholesale_v2.v2_size_sequences add constraint v2_size_sequences_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_size_sequences add constraint v2_size_sequences_wid_name_key UNIQUE (wid, name);
alter table wholesale_v2.v2_small_pictures add constraint v2_small_pictures_pkey PRIMARY KEY (path);
alter table wholesale_v2.v2_staff_accounts add constraint v2_staff_accounts_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_stock_reservations add constraint v2_stock_reservations_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_store_categories add constraint v2_store_categories_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_store_links add constraint v2_store_links_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_store_links add constraint v2_store_links_token_hash_key UNIQUE (token_hash);
alter table wholesale_v2.v2_storefront_catalogs add constraint v2_storefront_catalogs_pkey PRIMARY KEY (storefront_id, catalog_id);
alter table wholesale_v2.v2_storefronts add constraint v2_storefronts_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_subscription_events add constraint v2_subscription_events_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_suppliers add constraint v2_suppliers_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_user_profiles add constraint v2_user_profiles_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_visit_log add constraint v2_visit_log_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_voice_notes add constraint v2_voice_notes_pkey PRIMARY KEY (path);
alter table wholesale_v2.v2_wa_presets add constraint v2_wa_presets_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_wa_settings add constraint v2_wa_settings_pkey PRIMARY KEY (wid);
alter table wholesale_v2.v2_webhook_deliveries add constraint v2_webhook_deliveries_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_webhook_endpoints add constraint v2_webhook_endpoints_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_wholesaler_brands add constraint v2_wholesaler_brands_pkey PRIMARY KEY (id);
alter table wholesale_v2.v2_wholesaler_categories add constraint v2_wholesaler_categories_pkey PRIMARY KEY (wid, category_id);
alter table wholesale_v2.v2_wholesaler_seats add constraint v2_wholesaler_seats_pkey PRIMARY KEY (wid, code);
alter table wholesale_v2.v2_wholesalers add constraint v2_wholesalers_pkey PRIMARY KEY (wid);
alter table wholesale_v2.v2_access_links add constraint v2_access_links_check CHECK (((kind = 'account'::text) = (account_id IS NOT NULL)));
alter table wholesale_v2.v2_access_links add constraint v2_access_links_kind_check CHECK ((kind = ANY (ARRAY['role'::text, 'account'::text])));
alter table wholesale_v2.v2_access_links add constraint v2_access_links_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'sales'::text, 'buyer'::text])));
alter table wholesale_v2.v2_access_reapply_policy add constraint v2_access_reapply_policy_cooldown_days_check CHECK (((cooldown_days >= 0) AND (cooldown_days <= 3650)));
alter table wholesale_v2.v2_access_reapply_policy add constraint v2_access_reapply_policy_max_attempts_check CHECK (((max_attempts >= 1) AND (max_attempts <= 20)));
alter table wholesale_v2.v2_account_handoffs add constraint v2_account_handoffs_direction_check CHECK ((direction = ANY (ARRAY['to_desk'::text, 'to_store'::text])));
alter table wholesale_v2.v2_attribute_aliases add constraint v2_attribute_aliases_kind_check CHECK ((kind = ANY (ARRAY['colour'::text, 'size'::text, 'category'::text])));
alter table wholesale_v2.v2_catalog_products add constraint v2_catalog_products_offer_pct_ck CHECK (((offer_pct IS NULL) OR ((offer_pct >= (0)::numeric) AND (offer_pct <= (100)::numeric))));
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_access_tier_range CHECK (((access_tier >= 1) AND (access_tier <= 5)));
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_billboard_media_known CHECK ((billboard_media_type = ANY (ARRAY['image'::text, 'video'::text])));
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_discount_mode_known CHECK ((discount_mode = ANY (ARRAY['combine'::text, 'catalog_only'::text, 'customer_only'::text])));
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_discount_range CHECK (((discount_pct >= ('-100'::integer)::numeric) AND (discount_pct <= (100)::numeric)));
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_kind_ck CHECK ((kind = ANY (ARRAY['normal'::text, 'offer'::text])));
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_name_not_blank CHECK ((length(TRIM(BOTH FROM name)) > 0));
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_offer_dates_ck CHECK (((starts_on IS NULL) OR (ends_on IS NULL) OR (ends_on >= starts_on)));
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_offer_pct_ck CHECK (((offer_pct >= (0)::numeric) AND (offer_pct <= (100)::numeric)));
alter table wholesale_v2.v2_client_bans add constraint v2_client_bans_other_needs_text CHECK (((reason_code <> 'other'::text) OR ((reason_text IS NOT NULL) AND (length(btrim(reason_text)) > 0))));
alter table wholesale_v2.v2_client_bans add constraint v2_client_bans_reason_code_known CHECK ((reason_code = ANY (ARRAY['non_payment'::text, 'bad_conduct'::text, 'abusive'::text, 'price_leakage'::text, 'duplicate'::text, 'not_a_business'::text, 'other'::text])));
alter table wholesale_v2.v2_client_bans add constraint v2_client_bans_reversal_complete CHECK ((((reversed_at IS NULL) AND (reversed_by IS NULL)) OR ((reversed_at IS NOT NULL) AND (reversed_by IS NOT NULL))));
alter table wholesale_v2.v2_client_price_overrides add constraint v2_client_price_overrides_override_price_check CHECK ((override_price >= (0)::numeric));
alter table wholesale_v2.v2_clients add constraint v2_clients_access_tier_range CHECK (((access_tier >= 1) AND (access_tier <= 5)));
alter table wholesale_v2.v2_clients add constraint v2_clients_branches_sane CHECK (((branches IS NULL) OR ((branches >= 1) AND (branches <= 9999))));
alter table wholesale_v2.v2_clients add constraint v2_clients_buyer_kind CHECK (((buyer_kind IS NULL) OR (buyer_kind = ANY (ARRAY['trader'::text, 'customer'::text]))));
alter table wholesale_v2.v2_clients add constraint v2_clients_discount_range CHECK (((discount_pct >= ('-100'::integer)::numeric) AND (discount_pct <= (100)::numeric)));
alter table wholesale_v2.v2_clients add constraint v2_clients_price_tier_range CHECK (((price_tier IS NULL) OR ((price_tier >= 1) AND (price_tier <= 5))));
alter table wholesale_v2.v2_clients add constraint v2_clients_years_sane CHECK (((years_in_business IS NULL) OR ((years_in_business >= 0) AND (years_in_business <= 200))));
alter table wholesale_v2.v2_customer_tiers add constraint v2_customer_tiers_discount_pct_check CHECK (((discount_pct >= (0)::numeric) AND (discount_pct <= (90)::numeric)));
alter table wholesale_v2.v2_customer_tiers add constraint v2_customer_tiers_name_ar_check CHECK (((length(btrim(name_ar)) >= 1) AND (length(btrim(name_ar)) <= 30)));
alter table wholesale_v2.v2_customer_tiers add constraint v2_customer_tiers_name_en_check CHECK (((length(btrim(name_en)) >= 1) AND (length(btrim(name_en)) <= 30)));
alter table wholesale_v2.v2_customer_tiers add constraint v2_customer_tiers_tier_check CHECK (((tier >= 1) AND (tier <= 5)));
alter table wholesale_v2.v2_estalon_deliveries add constraint v2_estalon_deliveries_channel_check CHECK ((channel = ANY (ARRAY['whatsapp'::text, 'drive'::text, 'social'::text])));
alter table wholesale_v2.v2_generation_charges add constraint v2_generation_charges_images_check CHECK ((images >= 1));
alter table wholesale_v2.v2_generation_charges add constraint v2_generation_charges_price_check CHECK ((price >= (0)::numeric));
alter table wholesale_v2.v2_generation_pricing add constraint v2_generation_pricing_check CHECK ((large_max_images > small_max_images));
alter table wholesale_v2.v2_generation_pricing add constraint v2_generation_pricing_currency_check CHECK (((length(currency) >= 1) AND (length(currency) <= 5)));
alter table wholesale_v2.v2_generation_pricing add constraint v2_generation_pricing_extra_per_image_check CHECK ((extra_per_image >= (0)::numeric));
alter table wholesale_v2.v2_generation_pricing add constraint v2_generation_pricing_id_check CHECK (id);
alter table wholesale_v2.v2_generation_pricing add constraint v2_generation_pricing_large_max_images_check CHECK (((large_max_images >= 1) AND (large_max_images <= 100)));
alter table wholesale_v2.v2_generation_pricing add constraint v2_generation_pricing_large_price_check CHECK ((large_price >= (0)::numeric));
alter table wholesale_v2.v2_generation_pricing add constraint v2_generation_pricing_small_price_check CHECK ((small_price >= (0)::numeric));
alter table wholesale_v2.v2_generation_pricing add constraint v2_generation_pricing_small_max_images_check CHECK (((small_max_images >= 1) AND (small_max_images <= 50)));
alter table wholesale_v2.v2_integration_events add constraint v2_integration_events_direction_check CHECK ((direction = ANY (ARRAY['outbound'::text, 'inbound'::text])));
alter table wholesale_v2.v2_integration_events add constraint v2_integration_events_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'dispatched'::text, 'success'::text, 'failed'::text, 'skipped'::text])));
alter table wholesale_v2.v2_integration_settings add constraint v2_integration_settings_integration_type_check CHECK ((integration_type = ANY (ARRAY['zapier'::text, 'shopify'::text, 'woocommerce'::text, 'whatsapp'::text, 'quickbooks'::text, 'xero'::text])));
alter table wholesale_v2.v2_inventory_movements add constraint v2_inventory_movements_movement_type_check CHECK ((movement_type = ANY (ARRAY['receive'::text, 'sale'::text, 'sale_reversal'::text, 'transfer_out'::text, 'transfer_in'::text, 'adjustment'::text, 'count_correction'::text, 'reserve'::text, 'release'::text])));
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_breakout_min_siblings_check CHECK ((breakout_min_siblings >= 1));
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_breakout_multiple_check CHECK ((breakout_multiple >= (1)::numeric));
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_breakout_min_units_check CHECK ((breakout_min_units >= 1));
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_cover_target_days_check CHECK (((cover_target_days >= 1) AND (cover_target_days <= 730)));
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_dead_stock_days_check CHECK (((dead_stock_days >= 7) AND (dead_stock_days <= 3650)));
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_lead_time_days_check CHECK (((lead_time_days >= 0) AND (lead_time_days <= 365)));
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_low_stock_threshold_check CHECK ((low_stock_threshold >= 0));
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_safety_days_check CHECK (((safety_days >= 0) AND (safety_days <= 365)));
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_velocity_window_days_check CHECK (((velocity_window_days >= 7) AND (velocity_window_days <= 730)));
alter table wholesale_v2.v2_invites add constraint v2_invites_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'wholesaler'::text])));
alter table wholesale_v2.v2_invites add constraint v2_invites_wid_required_for_wholesaler CHECK (((role <> 'wholesaler'::text) OR (wid IS NOT NULL)));
alter table wholesale_v2.v2_kit_components add constraint v2_kit_components_qty_per_kit_check CHECK ((qty_per_kit > 0));
alter table wholesale_v2.v2_money_received add constraint v2_money_received_amount_check CHECK ((amount > (0)::numeric));
alter table wholesale_v2.v2_money_received add constraint v2_money_received_has_one_author CHECK (((recorded_by_staff IS NOT NULL) <> (recorded_by_user IS NOT NULL)));
alter table wholesale_v2.v2_money_received add constraint v2_money_received_method_check CHECK ((method = ANY (ARRAY['cash'::text, 'bank'::text, 'cheque'::text, 'card_offline'::text, 'other'::text])));
alter table wholesale_v2.v2_order_desk_assignments add constraint v2_desk_return_has_a_reason CHECK (((state <> 'returned'::text) OR (COALESCE(TRIM(BOTH FROM return_reason), ''::text) <> ''::text)));
alter table wholesale_v2.v2_order_desk_assignments add constraint v2_order_desk_assignments_state_check CHECK ((state = ANY (ARRAY['sent'::text, 'accepted'::text, 'done'::text, 'returned'::text])));
alter table wholesale_v2.v2_order_desk_assignments add constraint v2_order_desk_assignments_desk_check CHECK ((desk = ANY (ARRAY['warehouse'::text, 'finance'::text])));
alter table wholesale_v2.v2_order_desk_routing add constraint v2_order_desk_routing_auto_send_on_check CHECK ((auto_send_on = ANY (ARRAY['never'::text, 'on_new'::text, 'on_confirmed'::text])));
alter table wholesale_v2.v2_order_desk_routing add constraint v2_order_desk_routing_desk_check CHECK ((desk = ANY (ARRAY['warehouse'::text, 'finance'::text])));
alter table wholesale_v2.v2_order_items add constraint v2_order_items_qty_check CHECK ((qty > 0));
alter table wholesale_v2.v2_order_pick_items add constraint v2_order_pick_items_check CHECK (((picked_qty >= 0) AND (picked_qty <= expected_qty)));
alter table wholesale_v2.v2_order_pick_items add constraint v2_order_pick_items_expected_qty_check CHECK ((expected_qty > 0));
alter table wholesale_v2.v2_orders add constraint v2_orders_status_check CHECK ((status = ANY (ARRAY['new'::text, 'confirmed'::text, 'shipped'::text, 'delivered'::text, 'cancelled'::text])));
alter table wholesale_v2.v2_pack_components add constraint v2_pack_components_qty_per_pack_check CHECK ((qty_per_pack >= 1));
alter table wholesale_v2.v2_pack_definitions add constraint v2_pack_definitions_multiplier_sane CHECK ((multiplier >= 1));
alter table wholesale_v2.v2_pack_definitions add constraint v2_pack_definitions_source_check CHECK ((source = ANY (ARRAY['manual'::text, 'suggested'::text, 'series'::text, 'ratio'::text, 'prepack'::text])));
alter table wholesale_v2.v2_person_channels add constraint v2_person_channels_kind_check CHECK ((kind = ANY (ARRAY['phone'::text, 'email'::text])));
alter table wholesale_v2.v2_person_memberships add constraint v2_person_memberships_role_check CHECK ((role = ANY (ARRAY['buyer'::text, 'sales'::text])));
alter table wholesale_v2.v2_plans add constraint v2_plans_blurb_ar_check CHECK ((length(blurb_ar) <= 300));
alter table wholesale_v2.v2_plans add constraint v2_plans_blurb_en_check CHECK ((length(blurb_en) <= 300));
alter table wholesale_v2.v2_plans add constraint v2_plans_code_check CHECK ((code ~ '^[a-z][a-z_]{1,29}$'::text));
alter table wholesale_v2.v2_plans add constraint v2_plans_currency_check CHECK (((length(currency) >= 1) AND (length(currency) <= 5)));
alter table wholesale_v2.v2_plans add constraint v2_plans_monthly_price_check CHECK (((monthly_price >= (0)::numeric) AND (monthly_price <= (100000)::numeric)));
alter table wholesale_v2.v2_plans add constraint v2_plans_name_ar_check CHECK (((length(btrim(name_ar)) >= 1) AND (length(btrim(name_ar)) <= 60)));
alter table wholesale_v2.v2_plans add constraint v2_plans_name_en_check CHECK (((length(btrim(name_en)) >= 1) AND (length(btrim(name_en)) <= 60)));
alter table wholesale_v2.v2_plans add constraint v2_plans_unlocks_check CHECK ((((cardinality(unlocks) >= 1) AND (cardinality(unlocks) <= 2)) AND (unlocks <@ ARRAY['desk'::text, 'website'::text])));
alter table wholesale_v2.v2_portal_accounts add constraint v2_portal_accounts_max_discount_range CHECK (((max_discount_pct >= (0)::numeric) AND (max_discount_pct <= (100)::numeric)));
alter table wholesale_v2.v2_portal_accounts add constraint v2_portal_accounts_role_check CHECK ((role = ANY (ARRAY['buyer'::text, 'sales'::text])));
alter table wholesale_v2.v2_pricing_tiers add constraint v2_pricing_tiers_min_qty_check CHECK ((min_qty >= 1));
alter table wholesale_v2.v2_pricing_tiers add constraint v2_pricing_tiers_unit_price_check CHECK ((unit_price >= (0)::numeric));
alter table wholesale_v2.v2_product_variants add constraint v2_product_variants_moq_qty_positive CHECK ((moq_qty >= 1));
alter table wholesale_v2.v2_products add constraint v2_products_base_unit_sane CHECK (((base_unit IS NULL) OR (base_unit >= 1)));
alter table wholesale_v2.v2_products add constraint v2_products_moq_per_colour_sane CHECK (((moq_per_colour IS NULL) OR (moq_per_colour >= 1)));
alter table wholesale_v2.v2_products add constraint v2_products_moq_qty_positive CHECK ((moq_qty >= 1));
alter table wholesale_v2.v2_products add constraint v2_products_moq_reorder_positive CHECK (((moq_reorder_qty IS NULL) OR (moq_reorder_qty >= 1)));
alter table wholesale_v2.v2_products add constraint v2_products_selling_model_known CHECK ((selling_model = ANY (ARRAY['open'::text, 'prepack'::text, 'series'::text, 'ratio'::text])));
alter table wholesale_v2.v2_ranking_config_history add constraint v2_rch_app_has_actor CHECK (((actor_source <> 'app'::text) OR (actor_id IS NOT NULL)));
alter table wholesale_v2.v2_ranking_config_history add constraint v2_rch_op_check CHECK ((op = ANY (ARRAY['baseline'::text, 'insert'::text, 'update'::text, 'delete'::text])));
alter table wholesale_v2.v2_ranking_config_history add constraint v2_rch_source_check CHECK ((actor_source = ANY (ARRAY['app'::text, 'database'::text])));
alter table wholesale_v2.v2_receipt_costs add constraint v2_receipt_costs_qty_check CHECK ((qty > 0));
alter table wholesale_v2.v2_search_impressions add constraint v2_search_impressions_slot_check CHECK ((slot = ANY (ARRAY['promoted'::text, 'organic'::text])));
alter table wholesale_v2.v2_seat_prices add constraint v2_seat_prices_code_check CHECK ((code = ANY (ARRAY['extra_sales'::text, 'extra_owner'::text, 'staff'::text])));
alter table wholesale_v2.v2_seat_prices add constraint v2_seat_prices_monthly_price_check CHECK (((monthly_price >= (0)::numeric) AND (monthly_price <= (10000)::numeric)));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_cap_matches_kind CHECK ((((kind = 'capped'::text) AND (max_uses IS NOT NULL) AND (max_uses >= 1)) OR ((kind <> 'capped'::text) AND (max_uses IS NULL))));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_discount_only_on_one_time CHECK (((discount_pct IS NULL) OR (kind = 'one_time'::text)));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_discount_range CHECK (((discount_pct IS NULL) OR ((discount_pct >= ('-100'::integer)::numeric) AND (discount_pct <= (100)::numeric))));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_expiry_window CHECK ((is_store_link OR ((expires_at > created_at) AND (expires_at <= (created_at + '180 days'::interval)))));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_kind CHECK ((kind = ANY (ARRAY['one_time'::text, 'unlimited'::text, 'approval'::text, 'capped'::text])));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_one_time_needs_a_person CHECK (((kind <> 'one_time'::text) OR (wholesale_v2.v2_normalise_channel('phone'::text, invitee_phone) IS NOT NULL)));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_revocation_has_an_actor CHECK (((revoked_at IS NULL) = (revoked_by IS NULL)));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_store_link_shape CHECK (((NOT is_store_link) OR ((kind = ANY (ARRAY['approval'::text, 'unlimited'::text])) AND (invitee_phone IS NULL) AND (discount_pct IS NULL) AND (catalog_id IS NULL) AND (max_uses IS NULL))));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_token_shape CHECK ((token ~ '^[0-9a-f]{24}$'::text));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_uses_not_negative CHECK ((uses_count >= 0));
alter table wholesale_v2.v2_share_links add constraint v2_share_links_uses_within_cap CHECK ((((kind = 'one_time'::text) AND (uses_count <= 1)) OR ((kind = 'capped'::text) AND (uses_count <= max_uses)) OR (kind = ANY (ARRAY['unlimited'::text, 'approval'::text]))));
alter table wholesale_v2.v2_signup_requests add constraint v2_signup_requests_attempt_sane CHECK (((attempt >= 1) AND ((supersedes IS NULL) OR (supersedes <> id))));
alter table wholesale_v2.v2_signup_requests add constraint v2_signup_requests_buyer_kind CHECK (((buyer_kind IS NULL) OR (buyer_kind = ANY (ARRAY['trader'::text, 'customer'::text]))));
alter table wholesale_v2.v2_signup_requests add constraint v2_signup_requests_other_needs_text CHECK (((reason_code IS DISTINCT FROM 'other'::text) OR ((reason_text IS NOT NULL) AND (length(btrim(reason_text)) > 0))));
alter table wholesale_v2.v2_signup_requests add constraint v2_signup_requests_reason_known CHECK (((reason_code IS NULL) OR (reason_code = ANY (ARRAY['not_a_retailer'::text, 'outside_area'::text, 'cannot_verify'::text, 'existing_account'::text, 'not_taking_clients'::text, 'other'::text]))));
alter table wholesale_v2.v2_signup_requests add constraint v2_signup_requests_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));
alter table wholesale_v2.v2_size_ratios add constraint v2_size_ratios_aligned CHECK ((array_length(sizes, 1) = array_length(weights, 1)));
alter table wholesale_v2.v2_size_ratios add constraint v2_size_ratios_not_empty CHECK ((array_length(sizes, 1) >= 1));
alter table wholesale_v2.v2_size_ratios add constraint v2_size_ratios_weights_nonneg CHECK ((0 <= ALL (weights)));
alter table wholesale_v2.v2_size_sequences add constraint v2_size_sequences_not_empty CHECK ((array_length(sizes, 1) >= 1));
alter table wholesale_v2.v2_staff_accounts add constraint v2_staff_accounts_desk_check CHECK ((desk = ANY (ARRAY['warehouse'::text, 'finance'::text])));
alter table wholesale_v2.v2_stock_reservations add constraint v2_stock_reservations_qty_check CHECK ((qty > 0));
alter table wholesale_v2.v2_stock_reservations add constraint v2_stock_reservations_status_check CHECK ((status = ANY (ARRAY['active'::text, 'confirmed'::text, 'released'::text, 'expired'::text])));
alter table wholesale_v2.v2_store_categories add constraint v2_store_categories_base_check CHECK ((base = ANY (ARRAY['men'::text, 'women'::text, 'kids'::text, 'clothing'::text, 'shoes'::text, 'accessories'::text])));
alter table wholesale_v2.v2_store_categories add constraint v2_store_categories_name_check CHECK (((length(name) >= 1) AND (length(name) <= 40)));
alter table wholesale_v2.v2_store_links add constraint v2_store_links_monthly_items_check CHECK (((monthly_items >= 0) AND (monthly_items <= 500)));
alter table wholesale_v2.v2_storefronts add constraint v2_storefronts_domain_shape CHECK (((custom_domain IS NULL) OR (custom_domain ~ '^[a-z0-9]([a-z0-9.-]{0,250}[a-z0-9])?\.[a-z]{2,}$'::text)));
alter table wholesale_v2.v2_storefronts add constraint v2_storefronts_hero_type CHECK ((hero_media_type = ANY (ARRAY['image'::text, 'video'::text])));
alter table wholesale_v2.v2_storefronts add constraint v2_storefronts_layout_size CHECK (((jsonb_typeof(layout) = 'object'::text) AND (octet_length((layout)::text) <= 40000)));
alter table wholesale_v2.v2_storefronts add constraint v2_storefronts_name_len CHECK (((char_length(btrim(name)) >= 1) AND (char_length(btrim(name)) <= 80)));
alter table wholesale_v2.v2_storefronts add constraint v2_storefronts_slug_shape CHECK ((slug ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'::text));
alter table wholesale_v2.v2_subscription_events add constraint v2_subscription_events_action_check CHECK ((action = ANY (ARRAY['extend'::text, 'cancel'::text, 'reactivate'::text, 'price_change'::text, 'terminate'::text, 'plan_change'::text])));
alter table wholesale_v2.v2_suppliers add constraint v2_suppliers_rating_ck CHECK (((rating IS NULL) OR ((rating >= 1) AND (rating <= 5))));
alter table wholesale_v2.v2_suppliers add constraint v2_suppliers_status_ck CHECK ((status = ANY (ARRAY['active'::text, 'trialling'::text, 'dropped'::text])));
alter table wholesale_v2.v2_user_profiles add constraint v2_user_profiles_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'wholesaler'::text])));
alter table wholesale_v2.v2_user_profiles add constraint v2_user_profiles_wid_required_for_wholesaler CHECK (((role <> 'wholesaler'::text) OR (wid IS NOT NULL)));
alter table wholesale_v2.v2_webhook_deliveries add constraint v2_webhook_deliveries_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'delivered'::text, 'failed'::text, 'dead_letter'::text])));
alter table wholesale_v2.v2_wholesaler_seats add constraint v2_wholesaler_seats_qty_check CHECK (((qty >= 0) AND (qty <= 500)));
alter table wholesale_v2.v2_wholesalers add constraint v2_wholesalers_access_mode CHECK ((access_mode = ANY (ARRAY['closed'::text, 'open'::text])));
alter table wholesale_v2.v2_wholesalers add constraint v2_wholesalers_discount_mode_ck CHECK ((discount_mode = ANY (ARRAY['combine'::text, 'catalog_only'::text, 'customer_only'::text])));
alter table wholesale_v2.v2_wholesalers add constraint v2_wholesalers_discount_range CHECK (((discount_pct >= ('-100'::integer)::numeric) AND (discount_pct <= (100)::numeric)));
alter table wholesale_v2.v2_wholesalers add constraint v2_wholesalers_sla_sane CHECK (((access_sla_hours >= 1) AND (access_sla_hours <= 720)));
alter table wholesale_v2.v2_wholesalers add constraint v2_wholesalers_subscription_status_known CHECK ((subscription_status = ANY (ARRAY['trial'::text, 'active'::text, 'expired'::text, 'cancelled'::text])));
CREATE INDEX idx_v2_audit_log_created ON wholesale_v2.v2_audit_log USING btree (created_at DESC);
CREATE INDEX idx_v2_client_bans_client ON wholesale_v2.v2_client_bans USING btree (client_id, banned_at DESC);
CREATE UNIQUE INDEX idx_v2_client_bans_live ON wholesale_v2.v2_client_bans USING btree (wid, client_id) WHERE (reversed_at IS NULL);
CREATE INDEX idx_v2_client_price_overrides_client ON wholesale_v2.v2_client_price_overrides USING btree (client_id);
CREATE INDEX idx_v2_clients_wid ON wholesale_v2.v2_clients USING btree (wid) WHERE active;
CREATE INDEX idx_v2_colour_barcodes_product ON wholesale_v2.v2_product_colour_barcodes USING btree (product_id);
CREATE INDEX idx_v2_deliveries_pending ON wholesale_v2.v2_webhook_deliveries USING btree (status, created_at) WHERE (status = ANY (ARRAY['pending'::text, 'failed'::text]));
CREATE UNIQUE INDEX idx_v2_desk_assignment_once ON wholesale_v2.v2_order_desk_assignments USING btree (order_id, desk);
CREATE INDEX idx_v2_desk_queue ON wholesale_v2.v2_order_desk_assignments USING btree (wid, desk, state, sent_at DESC);
CREATE INDEX idx_v2_locations_wid ON wholesale_v2.v2_locations USING btree (wid) WHERE (NOT archived);
CREATE INDEX idx_v2_money_received_order ON wholesale_v2.v2_money_received USING btree (order_id);
CREATE INDEX idx_v2_money_received_wid ON wholesale_v2.v2_money_received USING btree (wid, received_on DESC);
CREATE INDEX idx_v2_movements_reference ON ONLY wholesale_v2.v2_inventory_movements USING btree (reference_type, reference_id);
CREATE INDEX idx_v2_movements_variant_loc ON ONLY wholesale_v2.v2_inventory_movements USING btree (variant_id, location_id, created_at);
CREATE INDEX idx_v2_option_values_option ON wholesale_v2.v2_product_option_values USING btree (option_id);
CREATE INDEX idx_v2_options_product ON wholesale_v2.v2_product_options USING btree (product_id);
CREATE INDEX idx_v2_order_items_order ON wholesale_v2.v2_order_items USING btree (order_id);
CREATE INDEX idx_v2_order_items_pack_line ON wholesale_v2.v2_order_items USING btree (pack_line_id) WHERE (pack_line_id IS NOT NULL);
CREATE INDEX idx_v2_order_items_variant ON wholesale_v2.v2_order_items USING btree (variant_id);
CREATE INDEX idx_v2_orders_buyer ON wholesale_v2.v2_orders USING btree (wid, buyer_label, created_at DESC);
CREATE INDEX idx_v2_orders_client ON wholesale_v2.v2_orders USING btree (client_id);
CREATE INDEX idx_v2_orders_wid ON wholesale_v2.v2_orders USING btree (wid, created_at DESC);
CREATE INDEX idx_v2_pack_components_pack ON wholesale_v2.v2_pack_components USING btree (pack_id);
CREATE INDEX idx_v2_pack_definitions_product ON wholesale_v2.v2_pack_definitions USING btree (product_id) WHERE (NOT archived);
CREATE UNIQUE INDEX idx_v2_portal_accounts_buyer_username ON wholesale_v2.v2_portal_accounts USING btree (wid, lower(username)) WHERE (role = 'buyer'::text);
CREATE UNIQUE INDEX idx_v2_portal_accounts_sales_username ON wholesale_v2.v2_portal_accounts USING btree (lower(username)) WHERE (role = 'sales'::text);
CREATE INDEX idx_v2_price_changes_batch ON wholesale_v2.v2_price_changes USING btree (batch_id);
CREATE INDEX idx_v2_price_changes_variant ON wholesale_v2.v2_price_changes USING btree (variant_id, changed_at DESC);
CREATE INDEX idx_v2_price_changes_wid_time ON wholesale_v2.v2_price_changes USING btree (wid, changed_at DESC);
CREATE INDEX idx_v2_pricing_tiers_product ON wholesale_v2.v2_pricing_tiers USING btree (product_id, min_qty);
CREATE INDEX idx_v2_products_best_seller ON wholesale_v2.v2_products USING btree (wid) WHERE (best_seller AND (NOT archived));
CREATE INDEX idx_v2_products_source_ref ON wholesale_v2.v2_products USING btree (wid, source_ref);
CREATE INDEX idx_v2_products_stocked ON wholesale_v2.v2_products USING btree (wid) WHERE ((NOT catalog_only) AND (NOT archived));
CREATE INDEX idx_v2_products_supplier ON wholesale_v2.v2_products USING btree (supplier_id);
CREATE INDEX idx_v2_products_wid ON wholesale_v2.v2_products USING btree (wid) WHERE (NOT archived);
CREATE INDEX idx_v2_rch_key_time ON wholesale_v2.v2_ranking_config_history USING btree (key, changed_at DESC);
CREATE INDEX idx_v2_rch_time ON wholesale_v2.v2_ranking_config_history USING btree (changed_at DESC);
CREATE INDEX idx_v2_reservations_active ON wholesale_v2.v2_stock_reservations USING btree (variant_id, location_id) WHERE (status = 'active'::text);
CREATE INDEX idx_v2_reservations_expiry ON wholesale_v2.v2_stock_reservations USING btree (expires_at) WHERE (status = 'active'::text);
CREATE INDEX idx_v2_rms_fn_time ON wholesale_v2.v2_ranking_model_snapshot USING btree (fn_name, taken_at DESC);
CREATE INDEX idx_v2_signup_requests_person_wid ON wholesale_v2.v2_signup_requests USING btree (person_id, wid, created_at DESC);
CREATE INDEX idx_v2_signup_requests_share_link ON wholesale_v2.v2_signup_requests USING btree (share_link_id, created_at DESC) WHERE (share_link_id IS NOT NULL);
CREATE INDEX idx_v2_signup_requests_status ON wholesale_v2.v2_signup_requests USING btree (status, created_at DESC);
CREATE INDEX idx_v2_signup_requests_wid_phonekey ON wholesale_v2.v2_signup_requests USING btree (wid, phone_key, created_at DESC) WHERE (phone_key IS NOT NULL);
CREATE INDEX idx_v2_signup_requests_wid_shopkey ON wholesale_v2.v2_signup_requests USING btree (wid, wholesale_v2.v2_shop_key(buyer_name), created_at DESC);
CREATE INDEX idx_v2_size_ratios_wid ON wholesale_v2.v2_size_ratios USING btree (wid) WHERE (NOT archived);
CREATE INDEX idx_v2_size_sequences_wid ON wholesale_v2.v2_size_sequences USING btree (wid) WHERE (NOT archived);
CREATE UNIQUE INDEX idx_v2_staff_accounts_username ON wholesale_v2.v2_staff_accounts USING btree (wid, lower(username));
CREATE INDEX idx_v2_staff_accounts_wid_desk ON wholesale_v2.v2_staff_accounts USING btree (wid, desk) WHERE active;
CREATE INDEX idx_v2_suppliers_wid ON wholesale_v2.v2_suppliers USING btree (wid) WHERE (NOT archived);
CREATE INDEX idx_v2_variants_extra_attrs ON wholesale_v2.v2_product_variants USING gin (extra_attrs);
CREATE INDEX idx_v2_variants_product ON wholesale_v2.v2_product_variants USING btree (product_id) WHERE (NOT archived);
CREATE INDEX idx_v2_visit_log_wid ON wholesale_v2.v2_visit_log USING btree (wid, visited_at DESC);
CREATE INDEX v2_access_links_account_idx ON wholesale_v2.v2_access_links USING btree (account_id) WHERE (revoked_at IS NULL);
CREATE INDEX v2_access_links_wid_idx ON wholesale_v2.v2_access_links USING btree (wid, kind, role) WHERE (revoked_at IS NULL);
CREATE INDEX v2_account_handoffs_wid ON wholesale_v2.v2_account_handoffs USING btree (wid, created_at);
CREATE UNIQUE INDEX v2_buyer_invites_token_uq ON wholesale_v2.v2_buyer_invites USING btree (token);
CREATE INDEX v2_buyer_invites_wid_idx ON wholesale_v2.v2_buyer_invites USING btree (wid, created_at DESC);
CREATE INDEX v2_buyer_sessions_person_idx ON wholesale_v2.v2_buyer_sessions USING btree (person_id) WHERE (revoked_at IS NULL);
CREATE INDEX v2_catalog_products_by_catalog ON wholesale_v2.v2_catalog_products USING btree (catalog_id, sort_order);
CREATE INDEX v2_catalog_products_by_product ON wholesale_v2.v2_catalog_products USING btree (product_id);
CREATE INDEX v2_catalog_products_highlighted ON wholesale_v2.v2_catalog_products USING btree (catalog_id) WHERE highlighted;
CREATE INDEX v2_catalogs_by_wid ON wholesale_v2.v2_catalogs USING btree (wid, active, name);
CREATE INDEX v2_catalogs_offers_idx ON wholesale_v2.v2_catalogs USING btree (wid) WHERE ((kind = 'offer'::text) AND active);
CREATE UNIQUE INDEX v2_catalogs_one_default ON wholesale_v2.v2_catalogs USING btree (wid) WHERE is_default;
CREATE UNIQUE INDEX v2_catalogs_share_token_uq ON wholesale_v2.v2_catalogs USING btree (share_token);
CREATE UNIQUE INDEX v2_catalogs_storefront_uq ON wholesale_v2.v2_catalogs USING btree (storefront_id) WHERE (storefront_id IS NOT NULL);
CREATE UNIQUE INDEX v2_catalogs_unique_name ON wholesale_v2.v2_catalogs USING btree (wid, lower(name));
CREATE UNIQUE INDEX v2_categories_name_ci ON wholesale_v2.v2_categories USING btree (lower(name));
CREATE INDEX v2_clients_phone_key_idx ON wholesale_v2.v2_clients USING btree (wholesale_v2.v2_normalise_channel('phone'::text, phone)) WHERE (phone IS NOT NULL);
CREATE UNIQUE INDEX v2_colour_barcode_code_uq ON wholesale_v2.v2_product_colour_barcodes USING btree (barcode);
CREATE UNIQUE INDEX v2_colour_barcode_per_colour_uq ON wholesale_v2.v2_product_colour_barcodes USING btree (product_id, lower(color));
CREATE INDEX v2_estalon_deliveries_job ON wholesale_v2.v2_estalon_deliveries USING btree (auto_job);
CREATE INDEX v2_generation_charges_wid_month ON wholesale_v2.v2_generation_charges USING btree (wid, created_at DESC);
CREATE INDEX v2_integration_events_wid_idx ON wholesale_v2.v2_integration_events USING btree (wid, integration_type, created_at DESC);
CREATE UNIQUE INDEX v2_kit_definitions_variant_uq ON wholesale_v2.v2_kit_definitions USING btree (kit_variant_id);
CREATE INDEX v2_locations_by_wid_active ON wholesale_v2.v2_locations USING btree (wid, archived, name);
CREATE UNIQUE INDEX v2_locations_one_default ON wholesale_v2.v2_locations USING btree (wid) WHERE (is_default AND (NOT archived));
CREATE INDEX v2_oggi_promoted_active_idx ON wholesale_v2.v2_oggi_promoted USING btree (active) WHERE active;
CREATE INDEX v2_order_items_order_idx ON wholesale_v2.v2_order_items USING btree (order_id);
CREATE INDEX v2_order_items_variant_idx ON wholesale_v2.v2_order_items USING btree (variant_id);
CREATE UNIQUE INDEX v2_order_pick_items_item_uq ON wholesale_v2.v2_order_pick_items USING btree (order_item_id);
CREATE INDEX v2_order_pick_items_order_idx ON wholesale_v2.v2_order_pick_items USING btree (order_id);
CREATE INDEX v2_order_pick_items_variant_idx ON wholesale_v2.v2_order_pick_items USING btree (order_id, variant_id);
CREATE INDEX v2_orders_by_catalog ON wholesale_v2.v2_orders USING btree (catalog_id) WHERE (catalog_id IS NOT NULL);
CREATE INDEX v2_orders_client_created_idx ON wholesale_v2.v2_orders USING btree (client_id, created_at DESC) WHERE (client_id IS NOT NULL);
CREATE UNIQUE INDEX v2_orders_order_token_uq ON wholesale_v2.v2_orders USING btree (order_token);
CREATE INDEX v2_orders_wid_created_idx ON wholesale_v2.v2_orders USING btree (wid, created_at DESC);
CREATE INDEX v2_person_channels_person_idx ON wholesale_v2.v2_person_channels USING btree (person_id);
CREATE UNIQUE INDEX v2_person_channels_uq ON wholesale_v2.v2_person_channels USING btree (kind, normalised);
CREATE UNIQUE INDEX v2_person_memberships_uq ON wholesale_v2.v2_person_memberships USING btree (person_id, wid, role);
CREATE INDEX v2_person_memberships_wid_idx ON wholesale_v2.v2_person_memberships USING btree (wid) WHERE active;
CREATE INDEX v2_portal_accounts_person_idx ON wholesale_v2.v2_portal_accounts USING btree (person_id);
CREATE INDEX v2_portal_accounts_username_idx ON wholesale_v2.v2_portal_accounts USING btree (lower(username));
CREATE UNIQUE INDEX v2_product_variants_barcode_uq ON wholesale_v2.v2_product_variants USING btree (barcode) WHERE (barcode IS NOT NULL);
CREATE UNIQUE INDEX v2_products_barcode_uq ON wholesale_v2.v2_products USING btree (barcode) WHERE (barcode IS NOT NULL);
CREATE INDEX v2_products_category_key_idx ON wholesale_v2.v2_products USING btree (category_key) WHERE (category_key IS NOT NULL);
CREATE UNIQUE INDEX v2_products_code_per_store_uq ON wholesale_v2.v2_products USING btree (wid, upper(btrim(source_ref))) WHERE (NULLIF(btrim(source_ref), ''::text) IS NOT NULL);
CREATE INDEX v2_products_is_public_idx ON wholesale_v2.v2_products USING btree (is_public) WHERE is_public;
CREATE INDEX v2_search_impressions_event_idx ON wholesale_v2.v2_search_impressions USING btree (event_id);
CREATE INDEX v2_search_impressions_wid_idx ON wholesale_v2.v2_search_impressions USING btree (wid, created_at DESC);
CREATE INDEX v2_search_misses_norm_idx ON wholesale_v2.v2_search_misses USING btree (q_normalised, created_at DESC);
CREATE INDEX v2_share_links_by_phone_key ON wholesale_v2.v2_share_links USING btree (wid, invitee_phone_key) WHERE (invitee_phone_key IS NOT NULL);
CREATE INDEX v2_share_links_by_wid ON wholesale_v2.v2_share_links USING btree (wid, created_at DESC);
CREATE UNIQUE INDEX v2_share_links_one_store_link ON wholesale_v2.v2_share_links USING btree (wid) WHERE (is_store_link AND (revoked_at IS NULL));
CREATE UNIQUE INDEX v2_share_links_token_uq ON wholesale_v2.v2_share_links USING btree (token);
CREATE INDEX v2_signup_requests_person_idx ON wholesale_v2.v2_signup_requests USING btree (person_id, wid) WHERE (status = 'pending'::text);
CREATE UNIQUE INDEX v2_store_categories_one ON wholesale_v2.v2_store_categories USING btree (wid, COALESCE(parent, '00000000-0000-0000-0000-000000000000'::uuid), lower(name)) WHERE (gone_at IS NULL);
CREATE INDEX v2_storefront_catalogs_catalog ON wholesale_v2.v2_storefront_catalogs USING btree (catalog_id);
CREATE UNIQUE INDEX v2_storefronts_domain_unique ON wholesale_v2.v2_storefronts USING btree (custom_domain) WHERE (custom_domain IS NOT NULL);
CREATE UNIQUE INDEX v2_storefronts_one_main ON wholesale_v2.v2_storefronts USING btree (wid) WHERE is_main;
CREATE UNIQUE INDEX v2_storefronts_slug_unique ON wholesale_v2.v2_storefronts USING btree (slug);
CREATE INDEX v2_storefronts_wid ON wholesale_v2.v2_storefronts USING btree (wid);
CREATE INDEX v2_subscription_events_by_wid ON wholesale_v2.v2_subscription_events USING btree (wid, created_at DESC);
CREATE UNIQUE INDEX v2_suppliers_name_uq ON wholesale_v2.v2_suppliers USING btree (wid, lower(name)) WHERE (NOT archived);
CREATE INDEX v2_variants_colour_family_idx ON wholesale_v2.v2_product_variants USING btree (colour_family) WHERE (colour_family IS NOT NULL);
CREATE INDEX v2_wa_presets_wid_idx ON wholesale_v2.v2_wa_presets USING btree (wid);
CREATE INDEX v2_wholesaler_brands_by_wid ON wholesale_v2.v2_wholesaler_brands USING btree (wid, sort_order);
CREATE UNIQUE INDEX v2_wholesaler_brands_one_primary ON wholesale_v2.v2_wholesaler_brands USING btree (wid) WHERE is_primary;
CREATE UNIQUE INDEX v2_wholesaler_brands_unique ON wholesale_v2.v2_wholesaler_brands USING btree (wid, lower(name));
CREATE INDEX v2_wholesaler_categories_by_category ON wholesale_v2.v2_wholesaler_categories USING btree (category_id);
CREATE UNIQUE INDEX v2_wholesalers_one_first_party ON wholesale_v2.v2_wholesalers USING btree ((true)) WHERE is_first_party;
alter table wholesale_v2.v2_access_links add constraint v2_access_links_account_id_fkey FOREIGN KEY (account_id) REFERENCES wholesale_v2.v2_portal_accounts(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_access_links add constraint v2_access_links_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_account_handoffs add constraint v2_account_handoffs_desk_user_fkey FOREIGN KEY (desk_user) REFERENCES desk.users(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_account_handoffs add constraint v2_account_handoffs_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_buyer_invites add constraint v2_buyer_invites_redeemed_account_id_fkey FOREIGN KEY (redeemed_account_id) REFERENCES wholesale_v2.v2_portal_accounts(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_buyer_invites add constraint v2_buyer_invites_redeemed_client_id_fkey FOREIGN KEY (redeemed_client_id) REFERENCES wholesale_v2.v2_clients(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_buyer_invites add constraint v2_buyer_invites_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_buyer_sessions add constraint v2_buyer_sessions_person_id_fkey FOREIGN KEY (person_id) REFERENCES wholesale_v2.v2_people(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_catalog_products add constraint v2_catalog_products_catalog_id_fkey FOREIGN KEY (catalog_id) REFERENCES wholesale_v2.v2_catalogs(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_catalog_products add constraint v2_catalog_products_product_id_fkey FOREIGN KEY (product_id) REFERENCES wholesale_v2.v2_products(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_billboard_product_id_fkey FOREIGN KEY (billboard_product_id) REFERENCES wholesale_v2.v2_products(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_storefront_id_fkey FOREIGN KEY (storefront_id) REFERENCES wholesale_v2.v2_storefronts(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_catalogs add constraint v2_catalogs_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_client_bans add constraint v2_client_bans_client_id_fkey FOREIGN KEY (client_id) REFERENCES wholesale_v2.v2_clients(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_client_bans add constraint v2_client_bans_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_client_price_overrides add constraint v2_client_price_overrides_client_id_fkey FOREIGN KEY (client_id) REFERENCES wholesale_v2.v2_clients(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_client_price_overrides add constraint v2_client_price_overrides_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_clients add constraint v2_clients_wid_fkey FOREIGN KEY (wid) REFERENCES wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_cycle_counts add constraint v2_cycle_counts_location_id_fkey FOREIGN KEY (location_id) REFERENCES wholesale_v2.v2_locations(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_cycle_counts add constraint v2_cycle_counts_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_cycle_counts add constraint v2_cycle_counts_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_demo_stores add constraint v2_demo_stores_account_id_fkey FOREIGN KEY (account_id) REFERENCES wholesale_v2.v2_portal_accounts(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_demo_stores add constraint v2_demo_stores_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_desk_links add constraint v2_desk_links_brand_fkey FOREIGN KEY (brand) REFERENCES desk.brands(id);
alter table wholesale_v2.v2_desk_links add constraint v2_desk_links_company_fkey FOREIGN KEY (company) REFERENCES desk.companies(id);
alter table wholesale_v2.v2_desk_links add constraint v2_desk_links_desk_user_fkey FOREIGN KEY (desk_user) REFERENCES desk.users(id);
alter table wholesale_v2.v2_desk_links add constraint v2_desk_links_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_estalon_deliveries add constraint v2_estalon_deliveries_file_id_fkey FOREIGN KEY (file_id) REFERENCES desk.job_files(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_generation_charges add constraint v2_generation_charges_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_integration_settings add constraint v2_integration_settings_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_inventory_balances add constraint v2_inventory_balances_location_id_fkey FOREIGN KEY (location_id) REFERENCES wholesale_v2.v2_locations(id);
alter table wholesale_v2.v2_inventory_balances add constraint v2_inventory_balances_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id);
alter table wholesale_v2.v2_inventory_movements add constraint v2_inventory_movements_location_id_fkey FOREIGN KEY (location_id) REFERENCES wholesale_v2.v2_locations(id);
alter table wholesale_v2.v2_inventory_movements add constraint v2_inventory_movements_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id);
alter table wholesale_v2.v2_inventory_settings add constraint v2_inventory_settings_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_invites add constraint v2_invites_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table wholesale_v2.v2_invites add constraint v2_invites_used_by_fkey FOREIGN KEY (used_by) REFERENCES auth.users(id);
alter table wholesale_v2.v2_invites add constraint v2_invites_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_kit_components add constraint v2_kit_components_component_variant_id_fkey FOREIGN KEY (component_variant_id) REFERENCES wholesale_v2.v2_product_variants(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_kit_components add constraint v2_kit_components_kit_id_fkey FOREIGN KEY (kit_id) REFERENCES wholesale_v2.v2_kit_definitions(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_kit_definitions add constraint v2_kit_definitions_kit_variant_id_fkey FOREIGN KEY (kit_variant_id) REFERENCES wholesale_v2.v2_product_variants(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_kit_definitions add constraint v2_kit_definitions_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_locations add constraint v2_locations_wid_fkey FOREIGN KEY (wid) REFERENCES wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_money_received add constraint v2_money_received_order_id_fkey FOREIGN KEY (order_id) REFERENCES wholesale_v2.v2_orders(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_money_received add constraint v2_money_received_recorded_by_staff_fkey FOREIGN KEY (recorded_by_staff) REFERENCES wholesale_v2.v2_staff_accounts(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_money_received add constraint v2_money_received_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_oggi_promoted add constraint v2_oggi_promoted_product_id_fkey FOREIGN KEY (product_id) REFERENCES wholesale_v2.v2_products(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_order_desk_assignments add constraint v2_order_desk_assignments_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES wholesale_v2.v2_staff_accounts(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_order_desk_assignments add constraint v2_order_desk_assignments_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_order_desk_assignments add constraint v2_order_desk_assignments_order_id_fkey FOREIGN KEY (order_id) REFERENCES wholesale_v2.v2_orders(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_order_desk_assignments add constraint v2_order_desk_assignments_returned_by_fkey FOREIGN KEY (returned_by) REFERENCES wholesale_v2.v2_staff_accounts(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_order_desk_assignments add constraint v2_order_desk_assignments_completed_by_fkey FOREIGN KEY (completed_by) REFERENCES wholesale_v2.v2_staff_accounts(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_order_desk_routing add constraint v2_order_desk_routing_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_order_items add constraint v2_order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES wholesale_v2.v2_orders(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_order_items add constraint v2_order_items_pack_id_fkey FOREIGN KEY (pack_id) REFERENCES wholesale_v2.v2_pack_definitions(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_order_items add constraint v2_order_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id);
alter table wholesale_v2.v2_order_pick_items add constraint v2_order_pick_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES wholesale_v2.v2_orders(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_order_pick_items add constraint v2_order_pick_items_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES wholesale_v2.v2_order_items(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_order_pick_items add constraint v2_order_pick_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_orders add constraint v2_orders_catalog_id_fkey FOREIGN KEY (catalog_id) REFERENCES wholesale_v2.v2_catalogs(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_orders add constraint v2_orders_client_id_fkey FOREIGN KEY (client_id) REFERENCES wholesale_v2.v2_clients(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_orders add constraint v2_orders_location_id_fkey FOREIGN KEY (location_id) REFERENCES wholesale_v2.v2_locations(id);
alter table wholesale_v2.v2_orders add constraint v2_orders_placed_by_account_id_fkey FOREIGN KEY (placed_by_account_id) REFERENCES wholesale_v2.v2_portal_accounts(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_orders add constraint v2_orders_wid_fkey FOREIGN KEY (wid) REFERENCES wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_pack_components add constraint v2_pack_components_pack_id_fkey FOREIGN KEY (pack_id) REFERENCES wholesale_v2.v2_pack_definitions(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_pack_components add constraint v2_pack_components_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_pack_definitions add constraint v2_pack_definitions_product_id_fkey FOREIGN KEY (product_id) REFERENCES wholesale_v2.v2_products(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_pack_definitions add constraint v2_pack_definitions_ratio_id_fkey FOREIGN KEY (ratio_id) REFERENCES wholesale_v2.v2_size_ratios(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_pack_definitions add constraint v2_pack_definitions_wid_fkey FOREIGN KEY (wid) REFERENCES wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_person_channels add constraint v2_person_channels_person_id_fkey FOREIGN KEY (person_id) REFERENCES wholesale_v2.v2_people(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_person_credentials add constraint v2_person_credentials_adopted_from_fkey FOREIGN KEY (adopted_from) REFERENCES wholesale_v2.v2_portal_accounts(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_person_credentials add constraint v2_person_credentials_person_id_fkey FOREIGN KEY (person_id) REFERENCES wholesale_v2.v2_people(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_person_memberships add constraint v2_person_memberships_account_id_fkey FOREIGN KEY (account_id) REFERENCES wholesale_v2.v2_portal_accounts(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_person_memberships add constraint v2_person_memberships_client_id_fkey FOREIGN KEY (client_id) REFERENCES wholesale_v2.v2_clients(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_person_memberships add constraint v2_person_memberships_person_id_fkey FOREIGN KEY (person_id) REFERENCES wholesale_v2.v2_people(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_person_memberships add constraint v2_person_memberships_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_portal_accounts add constraint v2_portal_accounts_client_id_fkey FOREIGN KEY (client_id) REFERENCES wholesale_v2.v2_clients(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_portal_accounts add constraint v2_portal_accounts_person_id_fkey FOREIGN KEY (person_id) REFERENCES wholesale_v2.v2_people(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_portal_accounts add constraint v2_portal_accounts_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_price_changes add constraint v2_price_changes_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_pricing_tiers add constraint v2_pricing_tiers_product_id_fkey FOREIGN KEY (product_id) REFERENCES wholesale_v2.v2_products(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_product_colour_barcodes add constraint v2_product_colour_barcodes_product_id_fkey FOREIGN KEY (product_id) REFERENCES wholesale_v2.v2_products(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_product_option_values add constraint v2_product_option_values_option_id_fkey FOREIGN KEY (option_id) REFERENCES wholesale_v2.v2_product_options(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_product_options add constraint v2_product_options_product_id_fkey FOREIGN KEY (product_id) REFERENCES wholesale_v2.v2_products(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_product_variant_option_values add constraint v2_product_variant_option_values_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_product_variant_option_values add constraint v2_product_variant_option_values_option_value_id_fkey FOREIGN KEY (option_value_id) REFERENCES wholesale_v2.v2_product_option_values(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_product_variants add constraint v2_product_variants_product_id_fkey FOREIGN KEY (product_id) REFERENCES wholesale_v2.v2_products(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_products add constraint v2_products_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES wholesale_v2.v2_suppliers(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_products add constraint v2_products_wid_fkey FOREIGN KEY (wid) REFERENCES wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_ranking_model_snapshot add constraint v2_ranking_model_snapshot_fn_name_fkey FOREIGN KEY (fn_name) REFERENCES wholesale_v2.v2_ranking_model(fn_name);
alter table wholesale_v2.v2_receipt_costs add constraint v2_receipt_costs_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_search_misses add constraint v2_search_misses_person_id_fkey FOREIGN KEY (person_id) REFERENCES wholesale_v2.v2_people(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_share_links add constraint v2_share_links_catalog_same_store FOREIGN KEY (catalog_id, wid) REFERENCES wholesale_v2.v2_catalogs(id, wid) ON DELETE SET NULL;
alter table wholesale_v2.v2_share_links add constraint v2_share_links_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_signup_requests add constraint v2_signup_requests_person_id_fkey FOREIGN KEY (person_id) REFERENCES wholesale_v2.v2_people(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_signup_requests add constraint v2_signup_requests_share_link_id_fkey FOREIGN KEY (share_link_id) REFERENCES wholesale_v2.v2_share_links(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_signup_requests add constraint v2_signup_requests_supersedes_fk FOREIGN KEY (supersedes) REFERENCES wholesale_v2.v2_signup_requests(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_signup_requests add constraint v2_signup_requests_wid_fkey FOREIGN KEY (wid) REFERENCES wholesalers(wid) ON DELETE SET NULL;
alter table wholesale_v2.v2_size_ratios add constraint v2_size_ratios_sequence_id_fkey FOREIGN KEY (sequence_id) REFERENCES wholesale_v2.v2_size_sequences(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_size_ratios add constraint v2_size_ratios_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_size_sequences add constraint v2_size_sequences_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_staff_accounts add constraint v2_staff_accounts_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_stock_reservations add constraint v2_stock_reservations_location_id_fkey FOREIGN KEY (location_id) REFERENCES wholesale_v2.v2_locations(id);
alter table wholesale_v2.v2_stock_reservations add constraint v2_stock_reservations_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES wholesale_v2.v2_product_variants(id);
alter table wholesale_v2.v2_store_categories add constraint v2_store_categories_parent_fkey FOREIGN KEY (parent) REFERENCES wholesale_v2.v2_store_categories(id);
alter table wholesale_v2.v2_storefront_catalogs add constraint v2_storefront_catalogs_catalog_id_fkey FOREIGN KEY (catalog_id) REFERENCES wholesale_v2.v2_catalogs(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_storefront_catalogs add constraint v2_storefront_catalogs_storefront_id_fkey FOREIGN KEY (storefront_id) REFERENCES wholesale_v2.v2_storefronts(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_storefronts add constraint v2_storefronts_brand_id_fkey FOREIGN KEY (brand_id) REFERENCES wholesale_v2.v2_wholesaler_brands(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_storefronts add constraint v2_storefronts_hero_product_id_fkey FOREIGN KEY (hero_product_id) REFERENCES wholesale_v2.v2_products(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_storefronts add constraint v2_storefronts_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_subscription_events add constraint v2_subscription_events_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_suppliers add constraint v2_suppliers_wid_fkey FOREIGN KEY (wid) REFERENCES wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_user_profiles add constraint v2_user_profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_user_profiles add constraint v2_user_profiles_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_visit_log add constraint v2_visit_log_client_id_fkey FOREIGN KEY (client_id) REFERENCES wholesale_v2.v2_clients(id) ON DELETE SET NULL;
alter table wholesale_v2.v2_visit_log add constraint v2_visit_log_wid_fkey FOREIGN KEY (wid) REFERENCES wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_voice_notes add constraint v2_voice_notes_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_webhook_deliveries add constraint v2_webhook_deliveries_endpoint_id_fkey FOREIGN KEY (endpoint_id) REFERENCES wholesale_v2.v2_webhook_endpoints(id) ON DELETE CASCADE;
alter table wholesale_v2.v2_webhook_endpoints add constraint v2_webhook_endpoints_wid_fkey FOREIGN KEY (wid) REFERENCES wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_wholesaler_brands add constraint v2_wholesaler_brands_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_wholesaler_categories add constraint v2_wholesaler_categories_wid_fkey FOREIGN KEY (wid) REFERENCES wholesale_v2.v2_wholesalers(wid) ON DELETE CASCADE;
alter table wholesale_v2.v2_wholesaler_categories add constraint v2_wholesaler_categories_category_id_fkey FOREIGN KEY (category_id) REFERENCES wholesale_v2.v2_categories(id) ON DELETE RESTRICT;
alter table wholesale_v2.v2_wholesaler_seats add constraint v2_wholesaler_seats_code_fkey FOREIGN KEY (code) REFERENCES wholesale_v2.v2_seat_prices(code);
alter table wholesale_v2.v2_wholesalers add constraint v2_wholesalers_plan_code_fkey FOREIGN KEY (plan_code) REFERENCES wholesale_v2.v2_plans(code) ON UPDATE CASCADE;
alter table wholesale_v2.v2_wholesalers add constraint v2_wholesalers_wid_fkey FOREIGN KEY (wid) REFERENCES wholesalers(wid) ON DELETE CASCADE;
create view wholesale_v2.v2_inventory_balances_live with (security_invoker=true) as  SELECT b.variant_id,
    b.location_id,
    b.qty_on_hand,
    COALESCE(h.qty, 0) AS qty_reserved,
    (b.qty_on_hand - COALESCE(h.qty, 0)) AS qty_available,
    b.updated_at
   FROM (wholesale_v2.v2_inventory_balances b
     LEFT JOIN wholesale_v2.v2_live_holds h ON (((h.variant_id = b.variant_id) AND (h.location_id = b.location_id))));
create view wholesale_v2.v2_inventory_by_variant with (security_invoker=true) as  SELECT b.variant_id,
    sum(b.qty_on_hand) AS total_on_hand,
    sum(COALESCE(h.qty, 0)) AS total_reserved,
    (sum(b.qty_on_hand) - sum(COALESCE(h.qty, 0))) AS total_available,
    jsonb_object_agg(b.location_id, jsonb_build_object('on_hand', b.qty_on_hand, 'reserved', COALESCE(h.qty, 0))) AS by_location
   FROM (wholesale_v2.v2_inventory_balances b
     LEFT JOIN wholesale_v2.v2_live_holds h ON (((h.variant_id = b.variant_id) AND (h.location_id = b.location_id))))
  GROUP BY b.variant_id;
create view wholesale_v2.v2_live_holds  as  SELECT variant_id,
    location_id,
    (sum(qty))::integer AS qty
   FROM wholesale_v2.v2_stock_reservations
  WHERE ((status = 'active'::text) AND (expires_at > now()))
  GROUP BY variant_id, location_id;
create view wholesale_v2.v2_wholesaler_billing  as  SELECT wid,
    brand,
    paid_until,
    subscription_status,
    price_amount,
    price_currency,
    billing_period,
    cancelled_at,
    cancel_reason,
    ((paid_until IS NOT NULL) AND (paid_until >= CURRENT_DATE)) AS is_paid_up,
        CASE
            WHEN (paid_until IS NULL) THEN NULL::integer
            ELSE (paid_until - CURRENT_DATE)
        END AS days_remaining,
        CASE
            WHEN (paid_until IS NULL) THEN 'Never subscribed'::text
            WHEN (paid_until < CURRENT_DATE) THEN 'Expired'::text
            WHEN (subscription_status = 'cancelled'::text) THEN ('Cancelled — access until '::text || to_char((paid_until)::timestamp with time zone, 'DD Mon YYYY'::text))
            WHEN ((paid_until - CURRENT_DATE) <= 7) THEN (('Expiring in '::text || (paid_until - CURRENT_DATE)) || ' days'::text)
            ELSE ('Active until '::text || to_char((paid_until)::timestamp with time zone, 'DD Mon YYYY'::text))
        END AS status_label
   FROM wholesale_v2.v2_wholesalers w;
CREATE TRIGGER product_in_store AFTER INSERT ON wholesale_v2.v2_products FOR EACH ROW EXECUTE FUNCTION wholesale_v2._t_product_in_store();
CREATE TRIGGER trg_v2_audit_access_request AFTER INSERT OR UPDATE ON wholesale_v2.v2_signup_requests FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_audit_access_request();
CREATE TRIGGER trg_v2_audit_buyer_invite AFTER INSERT OR UPDATE ON wholesale_v2.v2_buyer_invites FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_audit_buyer_invite();
CREATE TRIGGER trg_v2_ranking_config_record AFTER INSERT OR DELETE OR UPDATE ON wholesale_v2.v2_ranking_config FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_ranking_config_record();
CREATE TRIGGER trg_v2_rch_chain BEFORE INSERT ON wholesale_v2.v2_ranking_config_history FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_rch_chain();
CREATE TRIGGER trg_v2_rch_no_rewrite BEFORE DELETE OR UPDATE ON wholesale_v2.v2_ranking_config_history FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_rch_no_rewrite();
CREATE TRIGGER trg_v2_rms_no_rewrite BEFORE DELETE OR UPDATE ON wholesale_v2.v2_ranking_model_snapshot FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_rms_no_rewrite();
CREATE TRIGGER trg_v2_route_order_confirmed AFTER UPDATE OF status ON wholesale_v2.v2_orders FOR EACH ROW WHEN (((new.status = 'confirmed'::text) AND (old.status IS DISTINCT FROM 'confirmed'::text))) EXECUTE FUNCTION wholesale_v2.v2_route_order_to_desks();
CREATE TRIGGER trg_v2_route_order_new AFTER INSERT ON wholesale_v2.v2_orders FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_route_order_to_desks();
CREATE TRIGGER trg_v2_share_links_touch BEFORE UPDATE ON wholesale_v2.v2_share_links FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_share_links_touch();
CREATE TRIGGER trg_v2_size_ratio_guard BEFORE INSERT OR UPDATE ON wholesale_v2.v2_size_ratios FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_size_ratio_guard();
CREATE TRIGGER trg_v2_sync_client_active BEFORE INSERT OR UPDATE ON wholesale_v2.v2_clients FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_sync_client_active();
CREATE TRIGGER v2_catalog_products_same_tenant_trg BEFORE INSERT OR UPDATE ON wholesale_v2.v2_catalog_products FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_catalog_products_same_tenant();
CREATE TRIGGER v2_catalogs_touch_trg BEFORE UPDATE ON wholesale_v2.v2_catalogs FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_catalogs_touch();
CREATE TRIGGER v2_inventory_integration_trg AFTER INSERT OR UPDATE ON wholesale_v2.v2_inventory_balances FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_inventory_integration_trigger();
CREATE TRIGGER v2_main_storefront_follows_store AFTER UPDATE OF show_before_approval ON wholesale_v2.v2_wholesalers FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_main_storefront_follows_store();
CREATE TRIGGER v2_membership_carries_answers AFTER INSERT OR UPDATE OF active, client_id ON wholesale_v2.v2_person_memberships FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_membership_carries_answers();
CREATE TRIGGER v2_orders_buyer_whatsapp_trg AFTER INSERT OR UPDATE OF status ON wholesale_v2.v2_orders FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_orders_buyer_whatsapp();
CREATE TRIGGER v2_orders_integration_trg AFTER INSERT OR UPDATE ON wholesale_v2.v2_orders FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_orders_integration_trigger();
CREATE TRIGGER v2_product_normalise BEFORE INSERT OR UPDATE ON wholesale_v2.v2_products FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_product_normalise_tg();
CREATE TRIGGER v2_series_pack_on_product AFTER INSERT OR UPDATE OF selling_model, name, archived ON wholesale_v2.v2_products FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_series_pack_trg();
CREATE TRIGGER v2_series_pack_on_variant AFTER INSERT OR DELETE OR UPDATE OF archived ON wholesale_v2.v2_product_variants FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_series_pack_trg();
CREATE TRIGGER v2_storefront_catalog_same_store BEFORE INSERT OR UPDATE ON wholesale_v2.v2_storefront_catalogs FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_storefront_catalog_same_store();
CREATE TRIGGER v2_variant_normalise BEFORE INSERT OR UPDATE ON wholesale_v2.v2_product_variants FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_variant_normalise_tg();
CREATE TRIGGER v2_wholesaler_default_catalog_trg AFTER INSERT ON wholesale_v2.v2_wholesalers FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_wholesaler_default_catalog();
CREATE TRIGGER v2_wholesaler_gets_main_storefront AFTER INSERT ON wholesale_v2.v2_wholesalers FOR EACH ROW EXECUTE FUNCTION wholesale_v2.v2_wholesaler_gets_main_storefront();
alter table wholesale_v2.v2_access_links enable row level security;
alter table wholesale_v2.v2_access_reapply_policy enable row level security;
alter table wholesale_v2.v2_account_handoffs enable row level security;
alter table wholesale_v2.v2_attribute_aliases enable row level security;
alter table wholesale_v2.v2_audit_log enable row level security;
alter table wholesale_v2.v2_buyer_invites enable row level security;
alter table wholesale_v2.v2_buyer_sessions enable row level security;
alter table wholesale_v2.v2_catalog_products enable row level security;
alter table wholesale_v2.v2_catalogs enable row level security;
alter table wholesale_v2.v2_categories enable row level security;
alter table wholesale_v2.v2_client_bans enable row level security;
alter table wholesale_v2.v2_client_price_overrides enable row level security;
alter table wholesale_v2.v2_clients enable row level security;
alter table wholesale_v2.v2_customer_tiers enable row level security;
alter table wholesale_v2.v2_cycle_counts enable row level security;
alter table wholesale_v2.v2_demo_stores enable row level security;
alter table wholesale_v2.v2_desk_links enable row level security;
alter table wholesale_v2.v2_estalon_deliveries enable row level security;
alter table wholesale_v2.v2_estalon_voice_uses enable row level security;
alter table wholesale_v2.v2_generation_charges enable row level security;
alter table wholesale_v2.v2_generation_pricing enable row level security;
alter table wholesale_v2.v2_integration_events enable row level security;
alter table wholesale_v2.v2_integration_settings enable row level security;
alter table wholesale_v2.v2_inventory_balances enable row level security;
alter table wholesale_v2.v2_inventory_movements enable row level security;
alter table wholesale_v2.v2_inventory_movements_2026_08 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2026_09 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2026_10 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2026_11 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2026_12 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_01 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_02 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_03 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_04 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_05 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_06 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_07 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_08 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_09 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_10 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_11 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2027_12 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_01 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_02 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_03 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_04 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_05 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_06 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_07 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_08 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_09 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_10 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_11 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2028_12 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_01 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_02 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_03 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_04 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_05 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_06 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_07 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_08 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_09 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_10 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_11 enable row level security;
alter table wholesale_v2.v2_inventory_movements_2029_12 enable row level security;
alter table wholesale_v2.v2_inventory_movements_default enable row level security;
alter table wholesale_v2.v2_inventory_settings enable row level security;
alter table wholesale_v2.v2_invites enable row level security;
alter table wholesale_v2.v2_kit_components enable row level security;
alter table wholesale_v2.v2_kit_definitions enable row level security;
alter table wholesale_v2.v2_locations enable row level security;
alter table wholesale_v2.v2_login_throttle enable row level security;
alter table wholesale_v2.v2_money_received enable row level security;
alter table wholesale_v2.v2_oggi_promoted enable row level security;
alter table wholesale_v2.v2_order_desk_assignments enable row level security;
alter table wholesale_v2.v2_order_desk_routing enable row level security;
alter table wholesale_v2.v2_order_items enable row level security;
alter table wholesale_v2.v2_order_pick_items enable row level security;
alter table wholesale_v2.v2_order_routing_failures enable row level security;
alter table wholesale_v2.v2_orders enable row level security;
alter table wholesale_v2.v2_pack_components enable row level security;
alter table wholesale_v2.v2_pack_definitions enable row level security;
alter table wholesale_v2.v2_people enable row level security;
alter table wholesale_v2.v2_person_channels enable row level security;
alter table wholesale_v2.v2_person_credentials enable row level security;
alter table wholesale_v2.v2_person_memberships enable row level security;
alter table wholesale_v2.v2_plans enable row level security;
alter table wholesale_v2.v2_portal_accounts enable row level security;
alter table wholesale_v2.v2_price_changes enable row level security;
alter table wholesale_v2.v2_pricing_tiers enable row level security;
alter table wholesale_v2.v2_product_colour_barcodes enable row level security;
alter table wholesale_v2.v2_product_option_values enable row level security;
alter table wholesale_v2.v2_product_options enable row level security;
alter table wholesale_v2.v2_product_variant_option_values enable row level security;
alter table wholesale_v2.v2_product_variants enable row level security;
alter table wholesale_v2.v2_products enable row level security;
alter table wholesale_v2.v2_ranking_config enable row level security;
alter table wholesale_v2.v2_ranking_config_history enable row level security;
alter table wholesale_v2.v2_ranking_model enable row level security;
alter table wholesale_v2.v2_ranking_model_snapshot enable row level security;
alter table wholesale_v2.v2_rate_limit_hits enable row level security;
alter table wholesale_v2.v2_receipt_costs enable row level security;
alter table wholesale_v2.v2_search_impressions enable row level security;
alter table wholesale_v2.v2_search_misses enable row level security;
alter table wholesale_v2.v2_seat_prices enable row level security;
alter table wholesale_v2.v2_share_links enable row level security;
alter table wholesale_v2.v2_signup_requests enable row level security;
alter table wholesale_v2.v2_size_ratios enable row level security;
alter table wholesale_v2.v2_size_sequences enable row level security;
alter table wholesale_v2.v2_small_pictures enable row level security;
alter table wholesale_v2.v2_staff_accounts enable row level security;
alter table wholesale_v2.v2_stock_reservations enable row level security;
alter table wholesale_v2.v2_store_categories enable row level security;
alter table wholesale_v2.v2_store_links enable row level security;
alter table wholesale_v2.v2_storefront_catalogs enable row level security;
alter table wholesale_v2.v2_storefronts enable row level security;
alter table wholesale_v2.v2_subscription_events enable row level security;
alter table wholesale_v2.v2_suppliers enable row level security;
alter table wholesale_v2.v2_user_profiles enable row level security;
alter table wholesale_v2.v2_visit_log enable row level security;
alter table wholesale_v2.v2_voice_notes enable row level security;
alter table wholesale_v2.v2_wa_presets enable row level security;
alter table wholesale_v2.v2_wa_settings enable row level security;
alter table wholesale_v2.v2_webhook_deliveries enable row level security;
alter table wholesale_v2.v2_webhook_endpoints enable row level security;
alter table wholesale_v2.v2_wholesaler_brands enable row level security;
alter table wholesale_v2.v2_wholesaler_categories enable row level security;
alter table wholesale_v2.v2_wholesaler_seats enable row level security;
alter table wholesale_v2.v2_wholesalers enable row level security;
create policy v2_audit_log_owner_only on wholesale_v2.v2_audit_log as PERMISSIVE for ALL to public using (wholesale_v2.v2_is_owner()) with check (wholesale_v2.v2_is_owner());
create policy v2_buyer_invites_scoped on wholesale_v2.v2_buyer_invites as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_catalog_products_scoped on wholesale_v2.v2_catalog_products as PERMISSIVE for ALL to public using ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_catalogs c
  WHERE ((c.id = v2_catalog_products.catalog_id) AND (wholesale_v2.v2_is_owner() OR (c.wid = wholesale_v2.v2_my_wid())))))) with check ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_catalogs c
  WHERE ((c.id = v2_catalog_products.catalog_id) AND (wholesale_v2.v2_is_owner() OR (c.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_catalogs_scoped on wholesale_v2.v2_catalogs as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_categories_read on wholesale_v2.v2_categories as PERMISSIVE for SELECT to public using (true);
create policy v2_categories_write on wholesale_v2.v2_categories as PERMISSIVE for ALL to public using (wholesale_v2.v2_is_owner()) with check (wholesale_v2.v2_is_owner());
create policy v2_client_bans_scoped on wholesale_v2.v2_client_bans as PERMISSIVE for ALL to public using ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND ((p.role = 'owner'::text) OR ((p.role = 'wholesaler'::text) AND (p.wid = v2_client_bans.wid))))))) with check ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND ((p.role = 'owner'::text) OR ((p.role = 'wholesaler'::text) AND (p.wid = v2_client_bans.wid)))))));
create policy v2_client_price_overrides_delete_scoped on wholesale_v2.v2_client_price_overrides as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_clients c
  WHERE ((c.id = v2_client_price_overrides.client_id) AND (c.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_client_price_overrides_insert_scoped on wholesale_v2.v2_client_price_overrides as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_clients c
  WHERE ((c.id = v2_client_price_overrides.client_id) AND (c.wid = wholesale_v2.v2_my_wid())))) AND (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_variants v
     JOIN wholesale_v2.v2_products p ON ((p.id = v.product_id)))
  WHERE ((v.id = v2_client_price_overrides.variant_id) AND (p.wid = wholesale_v2.v2_my_wid())))))));
create policy v2_client_price_overrides_read_scoped on wholesale_v2.v2_client_price_overrides as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_clients c
  WHERE ((c.id = v2_client_price_overrides.client_id) AND (c.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_client_price_overrides_update_scoped on wholesale_v2.v2_client_price_overrides as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_clients c
  WHERE ((c.id = v2_client_price_overrides.client_id) AND (c.wid = wholesale_v2.v2_my_wid())))))) with check ((wholesale_v2.v2_is_owner() OR ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_clients c
  WHERE ((c.id = v2_client_price_overrides.client_id) AND (c.wid = wholesale_v2.v2_my_wid())))) AND (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_variants v
     JOIN wholesale_v2.v2_products p ON ((p.id = v.product_id)))
  WHERE ((v.id = v2_client_price_overrides.variant_id) AND (p.wid = wholesale_v2.v2_my_wid())))))));
create policy v2_clients_scoped on wholesale_v2.v2_clients as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_cycle_counts_scoped on wholesale_v2.v2_cycle_counts as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_integration_events_scoped on wholesale_v2.v2_integration_events as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_integration_settings_scoped on wholesale_v2.v2_integration_settings as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_inventory_balances_read on wholesale_v2.v2_inventory_balances as PERMISSIVE for SELECT to public using (true);
create policy v2_inventory_movements_read on wholesale_v2.v2_inventory_movements as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_variants v
     JOIN wholesale_v2.v2_products p ON ((p.id = v.product_id)))
  WHERE ((v.id = v2_inventory_movements.variant_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_inventory_settings_read on wholesale_v2.v2_inventory_settings as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_inventory_settings_write on wholesale_v2.v2_inventory_settings as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_invites_owner_read on wholesale_v2.v2_invites as PERMISSIVE for SELECT to public using ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND (p.role = 'owner'::text)))));
create policy v2_kit_components_delete_scoped on wholesale_v2.v2_kit_components as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_kit_definitions d
  WHERE ((d.id = v2_kit_components.kit_id) AND (d.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_kit_components_read on wholesale_v2.v2_kit_components as PERMISSIVE for SELECT to public using (true);
create policy v2_kit_components_update_scoped on wholesale_v2.v2_kit_components as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_kit_definitions d
  WHERE ((d.id = v2_kit_components.kit_id) AND (d.wid = wholesale_v2.v2_my_wid())))))) with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_kit_definitions d
  WHERE ((d.id = v2_kit_components.kit_id) AND (d.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_kit_components_write_scoped on wholesale_v2.v2_kit_components as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_kit_definitions d
  WHERE ((d.id = v2_kit_components.kit_id) AND (d.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_kit_definitions_scoped on wholesale_v2.v2_kit_definitions as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_locations_delete_scoped on wholesale_v2.v2_locations as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_locations_read_scoped on wholesale_v2.v2_locations as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_locations_update_scoped on wholesale_v2.v2_locations as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_locations_write_scoped on wholesale_v2.v2_locations as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_money_received_scoped on wholesale_v2.v2_money_received as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_oggi_promoted_owner on wholesale_v2.v2_oggi_promoted as PERMISSIVE for ALL to public using (wholesale_v2.v2_is_owner()) with check (wholesale_v2.v2_is_owner());
create policy v2_order_desk_assignments_scoped on wholesale_v2.v2_order_desk_assignments as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_order_desk_routing_scoped on wholesale_v2.v2_order_desk_routing as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_order_items_admin_read on wholesale_v2.v2_order_items as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_orders o
  WHERE ((o.id = v2_order_items.order_id) AND (o.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_order_pick_items_scoped on wholesale_v2.v2_order_pick_items as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_orders o
  WHERE ((o.id = v2_order_pick_items.order_id) AND (o.wid = wholesale_v2.v2_my_wid())))))) with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_orders o
  WHERE ((o.id = v2_order_pick_items.order_id) AND (o.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_order_routing_failures_owner on wholesale_v2.v2_order_routing_failures as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_orders_admin_read on wholesale_v2.v2_orders as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_orders_admin_update on wholesale_v2.v2_orders as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_pack_components_delete_scoped on wholesale_v2.v2_pack_components as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_pack_definitions d
  WHERE ((d.id = v2_pack_components.pack_id) AND (d.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_pack_components_read on wholesale_v2.v2_pack_components as PERMISSIVE for SELECT to public using (true);
create policy v2_pack_components_update_scoped on wholesale_v2.v2_pack_components as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_pack_definitions d
  WHERE ((d.id = v2_pack_components.pack_id) AND (d.wid = wholesale_v2.v2_my_wid())))))) with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_pack_definitions d
  WHERE ((d.id = v2_pack_components.pack_id) AND (d.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_pack_components_write_scoped on wholesale_v2.v2_pack_components as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_pack_definitions d
  WHERE ((d.id = v2_pack_components.pack_id) AND (d.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_pack_definitions_delete_scoped on wholesale_v2.v2_pack_definitions as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_pack_definitions_read on wholesale_v2.v2_pack_definitions as PERMISSIVE for SELECT to public using (((auth.uid() IS NULL) OR wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_pack_definitions_update_scoped on wholesale_v2.v2_pack_definitions as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_pack_definitions_write_scoped on wholesale_v2.v2_pack_definitions as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_people_owner_only on wholesale_v2.v2_people as PERMISSIVE for ALL to public using (wholesale_v2.v2_is_owner()) with check (wholesale_v2.v2_is_owner());
create policy v2_person_channels_owner_only on wholesale_v2.v2_person_channels as PERMISSIVE for ALL to public using (wholesale_v2.v2_is_owner()) with check (wholesale_v2.v2_is_owner());
create policy v2_person_memberships_scoped on wholesale_v2.v2_person_memberships as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_portal_accounts_admin_scoped on wholesale_v2.v2_portal_accounts as PERMISSIVE for ALL to public using ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND ((p.role = 'owner'::text) OR ((p.role = 'wholesaler'::text) AND (p.wid = v2_portal_accounts.wid))))))) with check ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND ((p.role = 'owner'::text) OR ((p.role = 'wholesaler'::text) AND (p.wid = v2_portal_accounts.wid)))))));
create policy v2_price_changes_scoped on wholesale_v2.v2_price_changes as PERMISSIVE for ALL to public using ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND ((p.role = 'owner'::text) OR ((p.role = 'wholesaler'::text) AND (p.wid = v2_price_changes.wid))))))) with check ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND ((p.role = 'owner'::text) OR ((p.role = 'wholesaler'::text) AND (p.wid = v2_price_changes.wid)))))));
create policy v2_pricing_tiers_delete_scoped on wholesale_v2.v2_pricing_tiers as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_pricing_tiers.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_pricing_tiers_read on wholesale_v2.v2_pricing_tiers as PERMISSIVE for SELECT to public using (true);
create policy v2_pricing_tiers_update_scoped on wholesale_v2.v2_pricing_tiers as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_pricing_tiers.product_id) AND (p.wid = wholesale_v2.v2_my_wid())))))) with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_pricing_tiers.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_pricing_tiers_write_scoped on wholesale_v2.v2_pricing_tiers as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_pricing_tiers.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_colour_barcodes_delete_scoped on wholesale_v2.v2_product_colour_barcodes as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_colour_barcodes.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_colour_barcodes_insert_scoped on wholesale_v2.v2_product_colour_barcodes as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_colour_barcodes.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_colour_barcodes_read_scoped on wholesale_v2.v2_product_colour_barcodes as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_colour_barcodes.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_colour_barcodes_update_scoped on wholesale_v2.v2_product_colour_barcodes as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_colour_barcodes.product_id) AND (p.wid = wholesale_v2.v2_my_wid())))))) with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_colour_barcodes.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_option_values_delete_scoped on wholesale_v2.v2_product_option_values as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_options o
     JOIN wholesale_v2.v2_products p ON ((p.id = o.product_id)))
  WHERE ((o.id = v2_product_option_values.option_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_option_values_read on wholesale_v2.v2_product_option_values as PERMISSIVE for SELECT to public using (true);
create policy v2_product_option_values_update_scoped on wholesale_v2.v2_product_option_values as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_options o
     JOIN wholesale_v2.v2_products p ON ((p.id = o.product_id)))
  WHERE ((o.id = v2_product_option_values.option_id) AND (p.wid = wholesale_v2.v2_my_wid())))))) with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_options o
     JOIN wholesale_v2.v2_products p ON ((p.id = o.product_id)))
  WHERE ((o.id = v2_product_option_values.option_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_option_values_write_scoped on wholesale_v2.v2_product_option_values as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_options o
     JOIN wholesale_v2.v2_products p ON ((p.id = o.product_id)))
  WHERE ((o.id = v2_product_option_values.option_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_options_delete_scoped on wholesale_v2.v2_product_options as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_options.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_options_read on wholesale_v2.v2_product_options as PERMISSIVE for SELECT to public using (true);
create policy v2_product_options_update_scoped on wholesale_v2.v2_product_options as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_options.product_id) AND (p.wid = wholesale_v2.v2_my_wid())))))) with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_options.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_options_write_scoped on wholesale_v2.v2_product_options as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_options.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_variant_option_values_delete_scoped on wholesale_v2.v2_product_variant_option_values as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_variants v
     JOIN wholesale_v2.v2_products p ON ((p.id = v.product_id)))
  WHERE ((v.id = v2_product_variant_option_values.variant_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_variant_option_values_write_scoped on wholesale_v2.v2_product_variant_option_values as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_variants v
     JOIN wholesale_v2.v2_products p ON ((p.id = v.product_id)))
  WHERE ((v.id = v2_product_variant_option_values.variant_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_variant_option_values_read on wholesale_v2.v2_product_variant_option_values as PERMISSIVE for SELECT to public using (true);
create policy v2_product_variants_delete_scoped on wholesale_v2.v2_product_variants as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_variants.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_variants_read on wholesale_v2.v2_product_variants as PERMISSIVE for SELECT to public using (((auth.uid() IS NULL) OR wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_variants.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_variants_update_scoped on wholesale_v2.v2_product_variants as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_variants.product_id) AND (p.wid = wholesale_v2.v2_my_wid())))))) with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_variants.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_product_variants_write_scoped on wholesale_v2.v2_product_variants as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM wholesale_v2.v2_products p
  WHERE ((p.id = v2_product_variants.product_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_products_delete_scoped on wholesale_v2.v2_products as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_products_read on wholesale_v2.v2_products as PERMISSIVE for SELECT to public using (((auth.uid() IS NULL) OR wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_products_update_scoped on wholesale_v2.v2_products as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_products_write_scoped on wholesale_v2.v2_products as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_receipt_costs_scoped on wholesale_v2.v2_receipt_costs as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_variants v
     JOIN wholesale_v2.v2_products p ON ((p.id = v.product_id)))
  WHERE ((v.id = v2_receipt_costs.variant_id) AND (p.wid = wholesale_v2.v2_my_wid())))))) with check ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_variants v
     JOIN wholesale_v2.v2_products p ON ((p.id = v.product_id)))
  WHERE ((v.id = v2_receipt_costs.variant_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_search_impressions_scoped on wholesale_v2.v2_search_impressions as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_search_misses_owner on wholesale_v2.v2_search_misses as PERMISSIVE for ALL to public using (wholesale_v2.v2_is_owner()) with check (wholesale_v2.v2_is_owner());
create policy v2_signup_requests_scoped on wholesale_v2.v2_signup_requests as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_size_ratios_scoped on wholesale_v2.v2_size_ratios as PERMISSIVE for ALL to public using ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND ((p.role = 'owner'::text) OR ((p.role = 'wholesaler'::text) AND (p.wid = v2_size_ratios.wid))))))) with check ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND ((p.role = 'owner'::text) OR ((p.role = 'wholesaler'::text) AND (p.wid = v2_size_ratios.wid)))))));
create policy v2_size_sequences_scoped on wholesale_v2.v2_size_sequences as PERMISSIVE for ALL to public using ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND ((p.role = 'owner'::text) OR ((p.role = 'wholesaler'::text) AND (p.wid = v2_size_sequences.wid))))))) with check ((EXISTS ( SELECT 1
   FROM wholesale_v2.v2_user_profiles p
  WHERE ((p.id = auth.uid()) AND ((p.role = 'owner'::text) OR ((p.role = 'wholesaler'::text) AND (p.wid = v2_size_sequences.wid)))))));
create policy v2_staff_accounts_admin_scoped on wholesale_v2.v2_staff_accounts as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_stock_reservations_admin_read on wholesale_v2.v2_stock_reservations as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (EXISTS ( SELECT 1
   FROM (wholesale_v2.v2_product_variants v
     JOIN wholesale_v2.v2_products p ON ((p.id = v.product_id)))
  WHERE ((v.id = v2_stock_reservations.variant_id) AND (p.wid = wholesale_v2.v2_my_wid()))))));
create policy v2_subscription_events_owner on wholesale_v2.v2_subscription_events as PERMISSIVE for ALL to public using (wholesale_v2.v2_is_owner()) with check (wholesale_v2.v2_is_owner());
create policy v2_suppliers_delete_scoped on wholesale_v2.v2_suppliers as PERMISSIVE for DELETE to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_suppliers_insert_scoped on wholesale_v2.v2_suppliers as PERMISSIVE for INSERT to public with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_suppliers_read_scoped on wholesale_v2.v2_suppliers as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_suppliers_update_scoped on wholesale_v2.v2_suppliers as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_user_profiles_self_read on wholesale_v2.v2_user_profiles as PERMISSIVE for SELECT to public using ((id = auth.uid()));
create policy v2_visit_log_scoped on wholesale_v2.v2_visit_log as PERMISSIVE for ALL to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_wholesaler_brands_read_scoped on wholesale_v2.v2_wholesaler_brands as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_wholesaler_brands_write on wholesale_v2.v2_wholesaler_brands as PERMISSIVE for ALL to public using (wholesale_v2.v2_is_owner()) with check (wholesale_v2.v2_is_owner());
create policy v2_wholesaler_categories_read on wholesale_v2.v2_wholesaler_categories as PERMISSIVE for SELECT to public using (true);
create policy v2_wholesaler_categories_write on wholesale_v2.v2_wholesaler_categories as PERMISSIVE for ALL to public using (wholesale_v2.v2_is_owner()) with check (wholesale_v2.v2_is_owner());
create policy v2_wholesalers_owner_delete on wholesale_v2.v2_wholesalers as PERMISSIVE for DELETE to public using (wholesale_v2.v2_is_owner());
create policy v2_wholesalers_owner_insert on wholesale_v2.v2_wholesalers as PERMISSIVE for INSERT to public with check (wholesale_v2.v2_is_owner());
create policy v2_wholesalers_read_scoped on wholesale_v2.v2_wholesalers as PERMISSIVE for SELECT to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
create policy v2_wholesalers_write_scoped on wholesale_v2.v2_wholesalers as PERMISSIVE for UPDATE to public using ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid()))) with check ((wholesale_v2.v2_is_owner() OR (wid = wholesale_v2.v2_my_wid())));
