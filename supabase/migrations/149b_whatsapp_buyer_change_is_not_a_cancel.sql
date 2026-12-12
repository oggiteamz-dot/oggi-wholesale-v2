-- =============================================================================
-- 149b — WhatsApp order messages: a buyer's own change is "changed", not "cancelled"
-- Chat 9, Desk #778, 12 Dec 2026.
--
-- Chat 7 (migration 147) lets a buyer take an unconfirmed order back into the cart:
-- the old order is set to 'cancelled' with the note "Changed by the buyer on …"
-- and the buyer re-sends it as a new order. Chat 7 asked Chat 9 that order
-- messages say "changed" there. The audit row (buyer_reopened_order) is written
-- AFTER the status update, so the trigger reads the note that the same update
-- writes. Only this function is replaced; the trigger, tables and grants of 149
-- are untouched. integration-dispatch (v6) and the order card know "changed".
-- =============================================================================

set search_path = wholesale_v2, public;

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
    -- Chat 7's "Change this order" cancels the old order with this note: the buyer
    -- changed it themselves, so they are told "changed", never "cancelled".
    'status',        case when new.status = 'cancelled'
                           and coalesce(new.fulfil_note, '') like '%Changed by the buyer on%'
                           and coalesce(old.fulfil_note, '') not like '%Changed by the buyer on%'
                          then 'changed' else new.status end,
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
