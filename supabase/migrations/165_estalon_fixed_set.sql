-- 165 — Orca + SpeedX: one fixed set of images per product, new style guides (Desk #907, Dec 16 2026)
-- The guides themselves are rows of aistudio.docs: STYLE_ORCA_v4_web and STYLE_SPEEDX_v1.
alter table aistudio.auto_settings add column if not exists fixed_set boolean not null default false;
comment on column aistudio.auto_settings.fixed_set is 'every product of this store gets settings.task, whatever the app asks for (165)';

do $mig$
declare d text; a text; b text;
begin
  -- a fixed-set store: the item always gets the store's own image list
  d := pg_get_functiondef('aistudio._t_live_item()'::regprocedure);
  a := $a$  if not coalesce(st.auto_live, false) then return new; end if;$a$;
  b := $b$  if coalesce(st.fixed_set, false) and not coalesce(st.auto_live, false) then   -- 165
    new.task := st.task;
    new.words := coalesce((select jsonb_agg(x order by o) from jsonb_array_elements_text(coalesce(new.words, '[]'::jsonb)) with ordinality t(x, o)
                            where x not like 'Images asked for: %'), '[]'::jsonb);
    return new;
  end if;
  if not coalesce(st.auto_live, false) then return new; end if;$b$;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '165: _t_live_item is not as expected'; end if;
  execute replace(d, a, b);

  -- the app is told, so it shows the set instead of tick boxes
  d := pg_get_functiondef('wholesale_v2.v2_estalon_shop()'::regprocedure);
  a := $a$then return jsonb_build_object('live', false); end if;$a$;
  b := $b$then return jsonb_build_object('live', false, 'fixed', coalesce(st.fixed_set, false)); end if;$b$;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '165: v2_estalon_shop is not as expected'; end if;
  execute replace(d, a, b);

  -- the number of images (and the price quote) of a fixed-set product: 4 + 1 per colour
  d := pg_get_functiondef('wholesale_v2.v2_estalon_add_item(text,jsonb,text)'::regprocedure);
  a := $a$  words := jsonb_build_array('Item code: ' || code)$a$;
  b := $b$  if exists (select 1 from aistudio.auto_settings s where s.client = 'wh:' || w and s.fixed_set) then   -- 165
    imgs := 4 + greatest(jsonb_array_length(colours), 1);
  end if;
  words := jsonb_build_array('Item code: ' || code)$b$;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '165: v2_estalon_add_item is not as expected'; end if;
  execute replace(d, a, b);

  -- in a wholesale store the product image on grey is always the first picture of the product
  d := pg_get_functiondef('wholesale_v2.v2_auto_attach_image(text,text,text,text,jsonb,jsonb)'::regprocedure);
  a := $a$case when made and p_slot = 'hero' then$a$;
  b := $b$case when p_slot = 'main' or (made and p_slot = 'hero') then$b$;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '165: v2_auto_attach_image (images) is not as expected'; end if;
  d := replace(d, a, b);
  a := $a$or (made and p_slot = 'hero') then p_url$a$;
  b := $b$or p_slot = 'main' or (made and p_slot = 'hero') then p_url$b$;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception '165: v2_auto_attach_image (cover) is not as expected'; end if;
  execute replace(d, a, b);
end $mig$;

-- SpeedX Wholesale: same look and set as Orca
select aistudio._ensure_wh_settings('zahedtest');
update aistudio.auto_settings set style_doc = 'STYLE_SPEEDX_v1', rulebook = 'RULEBOOK_v3_nb3', aspect = '4:5', fixed_set = true,
  task = '["main","worn","closeup","closeup","closeup","colour"]'::jsonb, updated_at = now(),
  note = 'SpeedX Wholesale (Desk #907): same style guide and image set as Orca.' where client = 'wh:zahedtest';
-- Orca: in the Estalon app and from Desk uploads
update aistudio.auto_settings set style_doc = 'STYLE_ORCA_v4_web', task = '["main","worn","closeup","closeup","closeup","colour"]'::jsonb, updated_at = now(),
  note = note || ' · Dec 16 2026 (Desk #907): STYLE_ORCA_v4_web — one shoe on the ground, hero, 3 close-ups.' where client in ('Orca', 'wh:orca');
