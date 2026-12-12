-- =============================================================================
-- 149 — WhatsApp for the wholesaler                    Chat 9, Desk #778, 12 Dec 2026
-- =============================================================================
-- Brief section H, from the 10 Dec walkthrough (Recording 163 · 19:17–28:00):
--   "Send on WhatsApp after generation: zip or loose photos, a preset message,
--    pick groups or people."
--   "Blasting images from a personal WhatsApp gets numbers banned."
--   "Better route: each wholesaler gets their own WhatsApp Business Platform and
--    broadcasts to e.g. 300 customers in one click."
--   "Automatic order messages: order received, status, shipping — like a tracker."
--
-- WHAT THIS ADDS (nothing existing is changed or dropped):
--
--   v2_wa_settings   one row per store: order messages to buyers on/off, the
--                    Meta-approved template names, and the per-message prices
--                    shown before a broadcast. Kept OUT of
--                    v2_integration_settings.config on purpose: the old
--                    Integrations card saves that column whole
--                    ({phone_number_id, notify_phone}), so any extra key put
--                    there would be wiped the next time someone pressed Save.
--   v2_wa_presets    the store's saved messages ("New arrivals…").
--
--   v2_wa_my_settings / v2_wa_save_settings     read / write the row above
--   v2_wa_presets_list / _save / _delete         saved messages
--   v2_wa_audience(kind)                         who a broadcast can reach
--   v2_wa_log_share(n_items, n_photos, how)      a record of every phase-1 send
--
--   trigger v2_orders_buyer_whatsapp_trg         on a new order and on every
--       status change, when the store switched order messages ON and has a
--       WhatsApp Business number connected, queue a message TO THE BUYER through
--       the same v2_dispatch_integration_event → integration-dispatch path the
--       wholesaler's own new-order note already uses. It can never block an order:
--       any error is swallowed and the order saves exactly as before.
--
-- Tables are reached only through the functions (RLS on, no table grants) — the
-- same wall as 146's storefronts. Every function checks the caller is the store
-- owner's login (v2_my_role() = 'wholesaler'), not a buyer and not a salesperson.
-- =============================================================================

set search_path = wholesale_v2, public;

-- ---------------------------------------------------------------- tables
create table if not exists wholesale_v2.v2_wa_settings (
  wid                       text primary key,
  buyer_messages            boolean      not null default false,
  order_template            text,
  order_template_lang       text         not null default 'ar',
  broadcast_template        text,
  broadcast_template_lang   text         not null default 'ar',
  broadcast_has_image       boolean      not null default true,
  broadcast_name_param      boolean      not null default false,
  -- Meta's per-message rate for Lebanon ("Rest of Middle East"), from 1 Oct 2026.
  -- Editable: Meta changes its rate card every quarter.
  cost_marketing            numeric(8,4) not null default 0.0392,
  cost_utility              numeric(8,4) not null default 0.0091,
  updated_at                timestamptz  not null default now()
);

create table if not exists wholesale_v2.v2_wa_presets (
  id          uuid primary key default gen_random_uuid(),
  wid         text not null,
  title       text not null,
  body        text not null,
  created_at  timestamptz not null default now()
);
create index if not exists v2_wa_presets_wid_idx on wholesale_v2.v2_wa_presets (wid);

alter table wholesale_v2.v2_wa_settings enable row level security;
alter table wholesale_v2.v2_wa_presets  enable row level security;

-- ---------------------------------------------------------------- who is asking
create or replace function wholesale_v2.v2_wa_owner_wid()
returns text
language plpgsql
stable
security definer
set search_path = wholesale_v2, public
as $$
declare w text;
begin
  if coalesce(v2_my_role(), '') <> 'wholesaler' then
    raise exception 'only the store owner can do this' using errcode = '42501';
  end if;
  w := v2_my_wid();
  if w is null then raise exception 'no store on this login' using errcode = '42501'; end if;
  return w;
end $$;
revoke all on function wholesale_v2.v2_wa_owner_wid() from public;

-- ---------------------------------------------------------------- settings
create or replace function wholesale_v2.v2_wa_my_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = wholesale_v2, public
as $$
declare
  w text := v2_wa_owner_wid();
  s v2_wa_settings;
  i v2_integration_settings;
begin
  select * into s from v2_wa_settings where wid = w;
  select * into i from v2_integration_settings where wid = w and integration_type = 'whatsapp';
  return jsonb_build_object(
    'buyer_messages',          coalesce(s.buyer_messages, false),
    'order_template',          coalesce(s.order_template, ''),
    'order_template_lang',     coalesce(s.order_template_lang, 'ar'),
    'broadcast_template',      coalesce(s.broadcast_template, ''),
    'broadcast_template_lang', coalesce(s.broadcast_template_lang, 'ar'),
    'broadcast_has_image',     coalesce(s.broadcast_has_image, true),
    'broadcast_name_param',    coalesce(s.broadcast_name_param, false),
    'cost_marketing',          coalesce(s.cost_marketing, 0.0392),
    'cost_utility',            coalesce(s.cost_utility, 0.0091),
    -- the Business number, from the existing Integrations row
    'enabled',                 coalesce(i.enabled, false),
    'phone_number_id',         coalesce(i.config->>'phone_number_id', ''),
    'notify_phone',            coalesce(i.config->>'notify_phone', ''),
    'has_token',               coalesce(v2_has_integration_secret(w, 'whatsapp', 'access_token'), false),
    'store_name',              (select name from v2_wholesalers where wid = w)
  );
end $$;
revoke all on function wholesale_v2.v2_wa_my_settings() from public;
grant execute on function wholesale_v2.v2_wa_my_settings() to authenticated;

-- Saves only the keys it is given. The Business number keys are MERGED into the
-- existing Integrations row's config, never replace it (same reason as above).
create or replace function wholesale_v2.v2_wa_save_settings(p jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public
as $$
declare
  w text := v2_wa_owner_wid();
  cfg jsonb := '{}'::jsonb;
begin
  insert into v2_wa_settings (wid) values (w) on conflict (wid) do nothing;
  update v2_wa_settings set
    buyer_messages          = coalesce((p->>'buyer_messages')::boolean, buyer_messages),
    order_template          = case when p ? 'order_template' then nullif(trim(p->>'order_template'), '') else order_template end,
    order_template_lang     = coalesce(nullif(trim(p->>'order_template_lang'), ''), order_template_lang),
    broadcast_template      = case when p ? 'broadcast_template' then nullif(trim(p->>'broadcast_template'), '') else broadcast_template end,
    broadcast_template_lang = coalesce(nullif(trim(p->>'broadcast_template_lang'), ''), broadcast_template_lang),
    broadcast_has_image     = coalesce((p->>'broadcast_has_image')::boolean, broadcast_has_image),
    broadcast_name_param    = coalesce((p->>'broadcast_name_param')::boolean, broadcast_name_param),
    cost_marketing          = coalesce(least(greatest((p->>'cost_marketing')::numeric, 0), 5), cost_marketing),
    cost_utility            = coalesce(least(greatest((p->>'cost_utility')::numeric, 0), 5), cost_utility),
    updated_at              = now()
  where wid = w;

  if p ? 'phone_number_id' then cfg := cfg || jsonb_build_object('phone_number_id', regexp_replace(coalesce(p->>'phone_number_id', ''), '\D', '', 'g')); end if;
  if p ? 'notify_phone'    then cfg := cfg || jsonb_build_object('notify_phone',    regexp_replace(coalesce(p->>'notify_phone', ''),    '\D', '', 'g')); end if;
  if cfg <> '{}'::jsonb or p ? 'enabled' then
    insert into v2_integration_settings (wid, integration_type, enabled, config)
      values (w, 'whatsapp', coalesce((p->>'enabled')::boolean, false), cfg)
    on conflict (wid, integration_type) do update set
      config     = coalesce(v2_integration_settings.config, '{}'::jsonb) || excluded.config,
      enabled    = coalesce((p->>'enabled')::boolean, v2_integration_settings.enabled),
      updated_at = now();
  end if;
  return v2_wa_my_settings();
end $$;
revoke all on function wholesale_v2.v2_wa_save_settings(jsonb) from public;
grant execute on function wholesale_v2.v2_wa_save_settings(jsonb) to authenticated;

-- ---------------------------------------------------------------- saved messages
create or replace function wholesale_v2.v2_wa_presets_list()
returns table (id uuid, title text, body text, created_at timestamptz)
language sql
stable
security definer
set search_path = wholesale_v2, public
as $$
  select p.id, p.title, p.body, p.created_at
  from v2_wa_presets p
  where p.wid = v2_wa_owner_wid()
  order by p.created_at desc;
$$;
revoke all on function wholesale_v2.v2_wa_presets_list() from public;
grant execute on function wholesale_v2.v2_wa_presets_list() to authenticated;

create or replace function wholesale_v2.v2_wa_preset_save(p_id uuid, p_title text, p_body text)
returns uuid
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public
as $$
declare w text := v2_wa_owner_wid(); out_id uuid;
begin
  if coalesce(trim(p_body), '') = '' then raise exception 'the message is empty'; end if;
  if length(p_body) > 4000 then raise exception 'the message is too long (WhatsApp allows 4,096 characters)'; end if;
  if p_id is null then
    if (select count(*) from v2_wa_presets where wid = w) >= 50 then raise exception 'you already have 50 saved messages'; end if;
    insert into v2_wa_presets (wid, title, body)
      values (w, left(coalesce(nullif(trim(p_title), ''), left(trim(p_body), 40)), 80), p_body)
      returning id into out_id;
  else
    update v2_wa_presets set title = left(coalesce(nullif(trim(p_title), ''), title), 80), body = p_body
      where id = p_id and wid = w returning id into out_id;
    if out_id is null then raise exception 'that saved message is not yours' using errcode = '42501'; end if;
  end if;
  return out_id;
end $$;
revoke all on function wholesale_v2.v2_wa_preset_save(uuid, text, text) from public;
grant execute on function wholesale_v2.v2_wa_preset_save(uuid, text, text) to authenticated;

create or replace function wholesale_v2.v2_wa_preset_delete(p_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public
as $$
declare w text := v2_wa_owner_wid();
begin
  delete from v2_wa_presets where id = p_id and wid = w;
  return found;
end $$;
revoke all on function wholesale_v2.v2_wa_preset_delete(uuid) from public;
grant execute on function wholesale_v2.v2_wa_preset_delete(uuid) to authenticated;

-- ---------------------------------------------------------------- who a broadcast can reach
-- kind: 'all' | 'trader' | 'customer'. Only ACTIVE customers with a phone:
-- a banned, archived or still-waiting shop never receives a broadcast.
create or replace function wholesale_v2.v2_wa_audience(p_kind text default 'all')
returns table (id uuid, shop_name text, owner_name text, phone text, buyer_kind text, language text)
language sql
stable
security definer
set search_path = wholesale_v2, public
as $$
  select c.id, c.shop_name, c.owner_name, c.phone, c.buyer_kind, lower(coalesce(c.language, ''))
  from v2_clients c
  where c.wid = v2_wa_owner_wid()
    and c.status::text = 'active'
    and coalesce(c.active, true)
    and length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) >= 7
    and (coalesce(p_kind, 'all') = 'all'
         or (p_kind = 'trader'   and c.buyer_kind = 'trader')
         or (p_kind = 'customer' and coalesce(c.buyer_kind, '') <> 'trader'))
  order by c.shop_name;
$$;
revoke all on function wholesale_v2.v2_wa_audience(text) from public;
grant execute on function wholesale_v2.v2_wa_audience(text) to authenticated;

-- ---------------------------------------------------------------- a record of phase-1 sends
-- Phase 1 hands the photos to the wholesaler's OWN WhatsApp on their phone, so
-- the app cannot see who received them. It records what was handed over, so
-- the Integrations activity log shows it next to the automatic messages.
create or replace function wholesale_v2.v2_wa_log_share(p_items int, p_photos int, p_how text)
returns bigint
language plpgsql
volatile
security definer
set search_path = wholesale_v2, public
as $$
declare w text := v2_wa_owner_wid(); out_id bigint;
begin
  insert into v2_integration_events (wid, integration_type, event_type, direction, status, detail)
    values (w, 'whatsapp', 'share_photos', 'outbound', 'success',
            format('%s product(s), %s photo(s) handed to WhatsApp as %s', greatest(p_items, 0), greatest(p_photos, 0), left(coalesce(p_how, ''), 40)))
    returning id into out_id;
  return out_id;
end $$;
revoke all on function wholesale_v2.v2_wa_log_share(int, int, text) from public;
grant execute on function wholesale_v2.v2_wa_log_share(int, int, text) to authenticated;

-- ---------------------------------------------------------------- order messages to the buyer
create or replace function wholesale_v2.v2_orders_buyer_whatsapp()
returns trigger
language plpgsql
security definer
set search_path = wholesale_v2, public
as $$
declare
  s     v2_wa_settings;
  c     v2_clients;
  store text;
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  select * into s from v2_wa_settings where wid = new.wid;
  if not found or not s.buyer_messages then return new; end if;
  if not exists (select 1 from v2_integration_settings
                  where wid = new.wid and integration_type = 'whatsapp' and enabled) then
    return new;
  end if;
  if new.client_id is null then return new; end if;
  select * into c from v2_clients where id = new.client_id;
  if not found or length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) < 7 then
    insert into v2_integration_events (wid, integration_type, event_type, direction, status, detail)
      values (new.wid, 'whatsapp', 'buyer_order_status', 'outbound', 'skipped', 'this customer has no phone number saved');
    return new;
  end if;
  select name into store from v2_wholesalers where wid = new.wid;
  perform v2_dispatch_integration_event(new.wid, 'whatsapp', 'buyer_order_status', jsonb_build_object(
    'order_id',      new.id,
    'ref',           upper(left(new.id::text, 8)),
    'status',        new.status,
    'to',            c.phone,
    'lang',          case when lower(coalesce(c.language, '')) = 'en' then 'en' else 'ar' end,
    'store',         coalesce(store, ''),
    'token',         new.order_token,
    'template',      coalesce(s.order_template, ''),
    'template_lang', coalesce(s.order_template_lang, 'ar')
  ));
  return new;
exception when others then
  -- An order is never refused because a WhatsApp message could not be queued.
  return new;
end $$;
revoke all on function wholesale_v2.v2_orders_buyer_whatsapp() from public;

create trigger v2_orders_buyer_whatsapp_trg
  after insert or update of status on wholesale_v2.v2_orders
  for each row execute function wholesale_v2.v2_orders_buyer_whatsapp();

comment on table wholesale_v2.v2_wa_settings is
  '149 (Chat 9, Desk #778): per-store WhatsApp settings — order messages to buyers, Meta template names, per-message prices.';
comment on table wholesale_v2.v2_wa_presets is
  '149 (Chat 9, Desk #778): saved WhatsApp messages a wholesaler sends with product photos.';
