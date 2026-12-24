-- Undo of 199 (published links). Put the app back first. The links that were saved are deleted: copy the table if they matter.
drop trigger if exists shop_link on aistudio.shopify_products;
drop function if exists aistudio._t_shop_link(), aistudio._link_auto(text, text, text, boolean, timestamptz), aistudio._shop_link(text, text);
drop function if exists wholesale_v2.v2_estalon_links(), wholesale_v2.v2_estalon_link_add(text, text), wholesale_v2.v2_estalon_link_remove(bigint);
drop table if exists wholesale_v2.v2_estalon_links;
drop function if exists wholesale_v2._t_link_note();
