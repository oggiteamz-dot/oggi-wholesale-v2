-- 189 — AN ITEM WITHOUT A PRICE SAYS SO   (Desk #963, 18 Dec 2026)
-- One item with no price stopped the whole order with 'null value in column "unit_price"'. Now the buyer is told which item,
-- and a salesperson can put the price on the order himself. And a password the owner typed is the password: the customer is
-- no longer sent to "choose your own" before seeing the store (they still can, in My account).
create function pg_temp.swap(s text, a text, b text) returns text language plpgsql as $f$
begin if position(a in s) = 0 then raise exception 'not found: %', left(a, 90); end if;
  return overlay(s placing b from position(a in s) for length(a)); end $f$;
do $do$
declare s text;
begin
  s := pg_get_functiondef('wholesale_v2.v2_submit_order'::regproc);
  s := pg_temp.swap(s, E'p_client_id, v_line.agg_qty, p_catalog_id);\n', E'p_client_id, v_line.agg_qty, p_catalog_id);\n'
    || E'    if v_unit_price is null then      -- 188\n'
    || E'      if current_setting(''wholesale.floor_sale'', true) = ''on'' and exists (select 1 from jsonb_array_elements(p_lines) l where (l->>''variant_id'')::uuid = v_line.variant_id and nullif(l->>''sale_price'', '''') is not null) then\n'
    || E'        v_unit_price := 0;      -- the price agreed on the floor is written by _submit_for_client\n'
    || E'      else\n'
    || E'        raise exception ''"%" has no price yet. %'', (select name from v2_products where id = v_line.product_id),\n'
    || E'          case when current_setting(''wholesale.floor_sale'', true) = ''on'' then ''Put a price on it, or remove it, then send the order again.'' else ''Remove it from the cart, or ask the store for its price.'' end;\n'
    || E'      end if;\n    end if;\n');
  execute s;
  s := pg_get_functiondef('wholesale_v2._submit_for_client'::regproc);
  s := pg_temp.swap(s, 'set list_price = r.unit_price, unit_price = v_new', 'set list_price = nullif(r.unit_price, 0), unit_price = v_new');
  execute s;
  s := pg_get_functiondef('wholesale_v2.v2_create_client'::regproc);
  s := pg_temp.swap(s, 'v_client_id, btrim(p_owner_name), true)', 'v_client_id, btrim(p_owner_name), v_generated)');
  execute s;
end $do$;
notify pgrst, 'reload schema';
