-- 170 — Missing colours (Desk #929, Dec 17 2026)
-- Hadi: "a place where it says missing colours ... put it in Estalon, but also in their back end: they click on the product and request
-- generation, and say we want extra colours ... and everything still gets tracked on Estalon."
--
--   v2_estalon_colours(code)            every colour of a product: has an image / being made / to review / missing
--   v2_estalon_request_colours(...)     makes the missing ones, as its own Estalon batch (so it is reviewed and tracked like any other)
--   v2_estalon_set_colour(run, colour)  "this image we already made IS that colour" (no new image, no cost)
--   details.missing on a new product    colours typed on the product form; they are made in the same batch after its first image
-- A colour image is the product's own image made again in the new colour. The real colour comes from a photo when there is one, else from its name.
-- Additive: nothing existing is removed. Undo: drop the new functions / triggers and restore the four replaced functions from 155, 161, 163 and 167.

alter table aistudio.runs add column if not exists colour text;
comment on column aistudio.runs.colour is 'The colour this image shows, in the store''s own words (Orca: its system''s colour name). Wins over reading it from the prompt. 170';
alter table aistudio.shopify_products add column if not exists colours jsonb;
comment on column aistudio.shopify_products.colours is '{have: {colour: run id}, missing: [colour], at} written by orca-media after it links photos to colours. 170';
create index if not exists runs_auto_item_idx on aistudio.runs (auto_item);

-- an image gets its colour when it is queued: from the plan ("system_colour"), or from the image it replaces (a new try, a new version)
create or replace function aistudio._t_run_colour() returns trigger language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
begin
  if new.colour is null and new.auto_item is not null then
    if new.redo_of_file is not null then
      select r.colour into new.colour from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
       where coalesce(f.first_id, f.id) = (select coalesce(first_id, id) from desk.job_files where id = new.redo_of_file) and r.colour is not null
       order by r.id desc limit 1;
    elsif coalesce(new.attempt, 0) > 0 then
      select r.colour into new.colour from aistudio.runs r
       where r.auto_item = new.auto_item and r.slot = new.slot and r.prompt = new.prompt and r.colour is not null order by r.id desc limit 1;
    elsif new.plan_id is not null and new.slot in ('main', 'colour') then
      select left(nullif(btrim(im->>'system_colour'), ''), 40) into new.colour from aistudio.plans p, jsonb_array_elements(p.plan->'images') im
       where p.id = new.plan_id and im->>'slot' = new.slot and im->>'prompt' = new.prompt and im ? 'system_colour' limit 1;
    end if;
  end if;
  return new;
exception when others then return new;      -- a colour name is never a reason to lose an image
end $$;
drop trigger if exists run_colour on aistudio.runs;
create trigger run_colour before insert on aistudio.runs for each row execute function aistudio._t_run_colour();

-- a store's short colour name -> words an image maker understands ("L.BEIGE" -> "light beige", "BORDO" -> "deep burgundy red")
create or replace function aistudio._colour_words(p text) returns text language plpgsql immutable set search_path to 'pg_temp' as $$
declare s text := lower(btrim(coalesce(p, ''))); part text; out text := ''; pre text;
begin
  foreach part in array regexp_split_to_array(s, '\s*/\s*') loop
    if part = '' then continue; end if;
    if part = 'w' then part := 'white'; elsif part = 'b' then part := 'black'; end if;
    pre := '';
    if part ~ '^[a-z]\..+' then
      pre := case left(part, 1) when 'd' then 'dark ' when 'l' then 'light ' when 'r' then 'royal ' when 'w' then 'white and ' when 'b' then 'black and ' when 'n' then 'suede ' else '' end;
      part := substr(part, 3);
    end if;
    if part ~ '\.n$' then pre := 'suede ' || pre; part := left(part, -2); elsif part ~ '\.l$' then pre := 'smooth leather ' || pre; part := left(part, -2); end if;
    part := case btrim(part) when 'bordo' then 'deep burgundy red' when 'bordeaux' then 'deep burgundy red' when 'havan' then 'tan havana brown' when 'coffee' then 'dark coffee brown'
      when 'motard' then 'mustard yellow' when 'offwhite' then 'off-white' when 'off white' then 'off-white' when 'somo' then 'salmon pink' when 'gray' then 'grey'
      when 'jeans' then 'blue denim' when 'petrole' then 'petrol blue' when 'camel' then 'camel tan' else btrim(part) end;
    out := out || case when out = '' then '' else ' and ' end || pre || part;
  end loop;
  return coalesce(nullif(out, ''), 'the new colour');
end $$;

create or replace function aistudio._light_words() returns text[] language sql immutable set search_path to 'pg_temp' as $$
  select array['white', 'off-white', 'ivory', 'ecru', 'cream', 'light grey', 'light beige', 'beige', 'sand', 'stone'] $$;

-- one image per colour, made from an image that exists already. p_colours: [{"name": "BLACK", "photo": "<path in the app's own bucket>"}]
-- (the engine reads its inputs from the bucket "studio"; "../v2-product-img/" points its address at the app's bucket, so the engine needs no change)
create or replace function aistudio._queue_colours(p_item bigint, p_base bigint, p_test text, p_colours jsonb) returns int
 language plpgsql security definer set search_path to 'aistudio', 'desk', 'pg_temp' as $$
declare b aistudio.runs; it aistudio.auto_items; kind text; c jsonb; nm text; w text; inputs jsonb; pr text; n int := 0; l aistudio.runs; others text;
begin
  select * into b from aistudio.runs where id = p_base;
  select * into it from aistudio.auto_items where id = p_item;
  if b.id is null or it.id is null or b.out_path is null then return 0; end if;
  select coalesce(nullif(pl.plan->'facts'->>'garment_type', ''), 'product') into kind from aistudio.plans pl where pl.id = b.plan_id;
  kind := coalesce(kind, 'product');
  -- A new colour painted over a dark one keeps some of it (tested 17 Dec on 2611307: black, grey and light beige made from the brown image all
  -- stayed brown), and from the white image they come out clean. So the lightest image of the same set is the one to start from, alone: sending the
  -- product image along for the details pulled its colour back in (light beige too dark, blue close to navy) and still misplaced the logo tab.
  -- A detail that is wrong on the light image is therefore wrong on the new colours too: that image is redone first.
  if b.slot in ('main', 'colour') and not (aistudio._colour_words(b.colour) = any (aistudio._light_words())) then
    select r.* into l from aistudio.runs r join desk.job_files f on f.id = r.job_file_id
     where r.auto_item = b.auto_item and r.slot in ('main', 'colour') and r.status = 'done' and r.out_path is not null and f.status not in ('replaced', 'removed')
       and aistudio._colour_words(r.colour) = any (aistudio._light_words())
     order by array_position(aistudio._light_words(), aistudio._colour_words(r.colour)), r.id desc limit 1;
  end if;
  if l.id is null then l := b; end if;
  for c in select * from jsonb_array_elements(coalesce(p_colours, '[]'::jsonb)) loop
    nm := left(btrim(c->>'name'), 40);
    if coalesce(nm, '') = '' then continue; end if;
    w := aistudio._colour_words(nm);
    inputs := jsonb_build_array(jsonb_build_object('path', l.out_path));
    select string_agg(x, ', ') into others from (select distinct aistudio._colour_words(r.colour) x from aistudio.runs r        -- "blue" is not the navy it also comes in
      where r.auto_item = b.auto_item and r.slot in ('main', 'colour') and r.status = 'done' and r.colour is not null) q where x <> w;
    if coalesce(c->>'photo', '') <> '' then inputs := inputs || jsonb_build_object('path', '../v2-product-img/' || (c->>'photo')); end if;
    pr := 'Image 1 is the exact ' || kind || ', a finished product photograph. ' ||
      'Make the same photograph again with ONE change: the ' || kind || ' is now ' || w || '. ' ||
      case when coalesce(c->>'photo', '') <> '' then
        'Image 2 is a phone photo of the real ' || kind || ' in that colour, and it decides the shade: match its hue, how light it is and how grey or muted it is, side by side, and the material if it differs. Correct only a cast the shop light puts on everything in Image 2. ' ||
        'Ignore the place, hands, hangers and folds in Image 2. '
      else 'The shop calls this colour "' || nm || '". Use the natural, most common fabric shade of that name, true to life and evenly dyed. ' end ||
      case when others is null or coalesce(c->>'photo', '') <> '' then '' else 'The same item is also sold in ' || others || ': this one is clearly a different shade. ' end ||
      'The ' || kind || ' is dyed this colour from the start: nothing of its old colour in Image 1 is left, not in the folds, the shadows, the ribs, the inside of the neck or the light edges. ' ||
      case when w ~* '^((very )?(dark|light|mid|medium|deep) )*(black|gr[ae]y|charcoal|white)$' and coalesce(c->>'photo', '') = '' then 'It is a clean neutral shade with no brown, red, blue or yellow tint. ' else '' end ||
      'Everything else stays exactly as in Image 1: the same cut and shape, the same stitching, ribs, seams, texture, print, logos, labels, buttons, hardware and soles in the same places, ' ||
      'the same angle and direction, the same size in the frame, the same light, the same soft shadow and the same background. ' ||
      'Small contrast details such as a logo tab, a label or a white sole keep their own colour. The trims that match the item in Image 1 match the new colour. ' ||
      'A real photograph with true-to-life colour and fabric.';
    insert into aistudio.runs (test, item, slot, model_id, prompt, inputs, aspect_ratio, image_size, prompter, plan_id, auto_item, colour)
    values (p_test, b.item, 'colour', b.model_id, pr, inputs, b.aspect_ratio, b.image_size, 'missing-colours', b.plan_id, p_item, nm);
    n := n + 1;
  end loop;
  return n;
end $$;

-- colours typed on the product form ("we have no photo of these"): made in the same batch, after the colours it does have photos of
-- (after its last one, so the lightest colour can be the one to start from; "main" first for the details)
create or replace function aistudio._t_form_colours() returns trigger language plpgsql security definer set search_path to 'aistudio', 'pg_temp' as $$
declare d jsonb; names jsonb; b bigint;
begin
  if new.auto_item is null or new.redo_of_file is not null then return null; end if;
  if not ((new.job_file_id is not null and old.job_file_id is null) or (new.status = 'failed' and old.status is distinct from 'failed')) then return null; end if;
  select details into d from aistudio.auto_items where id = new.auto_item for update;
  if jsonb_typeof(d->'missing') is distinct from 'array' or jsonb_array_length(d->'missing') = 0 or d ? 'missing_done' then return null; end if;
  if exists (select 1 from aistudio.runs r where r.auto_item = new.auto_item and r.id <> new.id and r.slot in ('main', 'colour') and r.status in ('queued', 'running')) then return null; end if;
  select r.id into b from aistudio.runs r where r.auto_item = new.auto_item and r.job_file_id is not null and r.out_path is not null and r.slot in ('main', 'colour', 'hero', 'worn')
   order by array_position(array['main', 'colour', 'hero', 'worn'], r.slot), r.id limit 1;
  if b is null then return null; end if;
  update aistudio.auto_items set details = details || '{"missing_done": true}'::jsonb where id = new.auto_item;
  -- a colour the photos did show after all is not made twice
  select coalesce(jsonb_agg(jsonb_build_object('name', x)), '[]'::jsonb) into names from jsonb_array_elements_text(d->'missing') x
   where not exists (select 1 from aistudio.runs r where r.auto_item = new.auto_item and lower(r.colour) = lower(btrim(x)));
  perform aistudio._queue_colours(new.auto_item, b, new.test, names);
  return null;
exception when others then return null;      -- an extra colour is never a reason to lose the product
end $$;
drop trigger if exists form_colours on aistudio.runs;
create trigger form_colours after update of job_file_id, status on aistudio.runs for each row execute function aistudio._t_form_colours();

-- extra colours of a product that was already counted are not a new item in the monthly limit
create or replace function aistudio.cap_used(p_company text, p_month date default aistudio._month()) returns integer
 language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $$
  select count(*)::int from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
   where a.source in ('desk', 'wholesale') and aistudio._company_of(a.client) = p_company
     and i.counted_month = p_month and i.status <> 'held' and coalesce(i.details->>'kind', '') <> 'colours'
$$;

-- ---------------------------------------------------------------- what colours does a product have, and which have an image?
-- the images of one code of this store (its Estalon batches, and the photos its team sent through the Desk)
create or replace function wholesale_v2._colour_runs(p_wid text, p_code text)
 returns table (run bigint, slot text, colour text, url text, out_path text, fstatus text, item bigint, batch bigint, channel text, src text)
 language sql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
  select r.id, r.slot, r.colour, r.pub_path, r.out_path, f.status, i.id, a.id, a.channel, a.source
    from aistudio.runs r join aistudio.auto_items i on i.id = r.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
    join desk.job_files f on f.id = r.job_file_id
   where i.code = p_code and f.status not in ('replaced', 'removed') and r.slot in ('main', 'colour', 'hero', 'worn')
     and (a.wid = p_wid or (a.source = 'desk' and aistudio._company_of(a.client) = aistudio._company_of('wh:' || p_wid)))
$$;

create or replace function wholesale_v2._colour_state(p_wid text, p_code text) returns jsonb
 language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare st aistudio.auto_settings; sp aistudio.shopify_products; live boolean; out jsonb; pid uuid;
begin
  select * into st from aistudio.auto_settings where client = 'wh:' || p_wid;
  live := coalesce(st.auto_live, false) and st.shopify_shop is not null;
  if live then select * into sp from aistudio.shopify_products where shop = st.shopify_shop and code = p_code; end if;
  if not live then
    select id into pid from v2_products where wid = p_wid and upper(regexp_replace(coalesce(source_ref, ''), '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'))
     order by archived, created_at desc limit 1;
  end if;
  with names as (
    select v->>'color_name' as c, sum(greatest(coalesce((v->>'available')::numeric, 0), 0)) as stock, min(o) as o
      from orcashop.items x, jsonb_array_elements(coalesce(x.data->'data'->'variants', '[]'::jsonb)) with ordinality t(v, o)
     where live and x.code = p_code and coalesce(v->>'color_name', '') <> '' group by 1
    union all
    select v.extra_attrs->>'color', null, min(extract(epoch from v.created_at))::bigint from v2_product_variants v
     where not live and v.product_id = pid and not v.archived and coalesce(v.extra_attrs->>'color', '') <> '' group by 1
  ), runs as (
    select r.*, row_number() over (partition by lower(r.colour) order by (r.fstatus = 'approved') desc, r.run desc) k from wholesale_v2._colour_runs(p_wid, p_code) r where r.colour is not null
  ), going as (
    select distinct lower(r.colour) c from aistudio.runs r join aistudio.auto_items i on i.id = r.auto_item join aistudio.auto_jobs a on a.id = i.auto_job
     where i.code = p_code and a.wid = p_wid and r.colour is not null and r.status in ('queued', 'running')
  ), all_names as (
    select c, stock, o from names
    union all      -- a colour asked for by hand that the system does not list
    select r.colour, null, 1000000 + r.run from runs r where r.k = 1 and not exists (select 1 from names n where lower(n.c) = lower(r.colour))
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', a.c, 'stock', a.stock, 'url', r.url, 'run', r.run, 'batch', r.batch,
      'state', case when g.c is not null then 'making'
                    when r.fstatus in ('review', 'changes') then 'review'
                    when r.fstatus = 'approved' then 'have'
                    when live and exists (select 1 from jsonb_object_keys(coalesce(sp.colours->'have', '{}'::jsonb)) k where lower(k) = lower(a.c)) then 'have'
                    when not live and exists (select 1 from aistudio.plans pl join aistudio.auto_items i on i.plan_id = pl.id join aistudio.auto_jobs j on j.id = i.auto_job,
                           jsonb_array_elements(coalesce(pl.plan->'facts'->'colourways', '[]'::jsonb)) cw where i.code = p_code and j.wid = p_wid and lower(cw->>'name') = lower(a.c)) then 'have'
                    when not live and not exists (select 1 from wholesale_v2._colour_runs(p_wid, p_code))
                         and exists (select 1 from v2_product_variants v where v.product_id = pid and v.extra_attrs->>'color' = a.c and v.image_url is not null) then 'have'
                    else 'missing' end)) order by a.o)
    into out from all_names a left join runs r on r.k = 1 and lower(r.colour) = lower(a.c) left join going g on g.c = lower(a.c);
  return coalesce(out, '[]'::jsonb);
end $$;

-- the store of the person asking: the store's owner login, or (148) a Desk sign-in that opens this store
create or replace function wholesale_v2._colour_wid() returns text language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := wholesale_v2.v2_my_wid();
begin
  if w is null or coalesce(wholesale_v2.v2_my_role(), '') <> 'wholesaler' then raise exception 'not_signed_in'; end if;
  return w;
end $$;

-- p_code null = the products that still miss a colour image (for the list); a code = that product with everything its screen needs
create or replace function wholesale_v2.v2_estalon_colours(p_code text default null) returns jsonb
 language plpgsql stable security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := wholesale_v2._colour_wid(); st aistudio.auto_settings; live boolean; cd text := btrim(coalesce(p_code, '')); co text;
begin
  select * into st from aistudio.auto_settings where client = 'wh:' || w;
  live := coalesce(st.auto_live, false) and st.shopify_shop is not null;
  co := aistudio._company_of('wh:' || w);
  if cd <> '' then
    return jsonb_build_object('code', cd, 'colours', wholesale_v2._colour_state(w, cd),
      'name', case when live then (select x.data->'data'->>'description' from orcashop.items x where x.code = cd)
                   else (select p.name from v2_products p where p.wid = w and p.source_ref = cd order by p.archived, p.created_at desc limit 1) end,
      'image', (select r.url from wholesale_v2._colour_runs(w, cd) r where r.url is not null order by array_position(array['main','hero','worn','colour'], r.slot), r.run desc limit 1),
      'can', exists (select 1 from wholesale_v2._colour_runs(w, cd) r where r.out_path is not null),
      -- images we made whose colour nobody has named yet: one of them may be a "missing" colour
      'unnamed', (select coalesce(jsonb_agg(jsonb_build_object('run', r.run, 'url', r.url) order by r.run), '[]'::jsonb) from wholesale_v2._colour_runs(w, cd) r
                   where r.colour is null and r.url is not null and r.slot in ('main', 'colour') and r.fstatus in ('approved', 'review')
                     and not (live and exists (select 1 from aistudio.shopify_products p, jsonb_each_text(coalesce(p.colours->'have', '{}'::jsonb)) h
                                                where p.shop = st.shopify_shop and p.code = cd and h.value = r.run::text))),
      -- the store's own photos of this product, to point at the one that shows a colour
      'photos', (select coalesce(jsonb_agg(o.name order by o.created_at), '[]'::jsonb) from storage.objects o
                  where o.bucket_id = 'v2-product-img' and o.name like w || '/_requests/%' and split_part(o.name, '/', 3) in (
                    select i.details->>'key' from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job where a.wid = w and i.code = cd and i.details ? 'key')));
  end if;
  return jsonb_build_object('products', (select coalesce(jsonb_agg(p order by (p->>'last')::bigint desc), '[]'::jsonb) from (
    select jsonb_build_object('code', q.code, 'last', q.last, 'image', (select r.url from wholesale_v2._colour_runs(w, q.code) r where r.url is not null order by array_position(array['main','hero','worn','colour'], r.slot), r.run desc limit 1),
             'missing', (select coalesce(jsonb_agg(c->>'name'), '[]'::jsonb) from jsonb_array_elements(q.s) c where c->>'state' = 'missing'), 'total', jsonb_array_length(q.s)) p
      from (select i.code, max(i.id) as last, wholesale_v2._colour_state(w, i.code) s from aistudio.auto_items i join aistudio.auto_jobs a on a.id = i.auto_job
             where i.status = 'generating' and (a.wid = w or (not live and a.source = 'desk' and aistudio._company_of(a.client) = co)) and a.created_at > now() - interval '120 days'
             group by i.code order by max(i.id) desc limit 80) q
     where exists (select 1 from jsonb_array_elements(q.s) c where c->>'state' = 'missing')) z));
end $$;

-- "make these colours": a batch of its own in Estalon, reviewed and approved like every other batch
-- p_colours: [{"name": "BLACK"}, {"name": "BEIGE", "photo": "<wid>/_requests/<key>/<photo>.jpg"}]   p_from: 'estalon' | 'back end'
create or replace function wholesale_v2.v2_estalon_request_colours(p_code text, p_colours jsonb, p_from text default 'estalon') returns jsonb
 language plpgsql security definer set search_path to 'wholesale_v2', 'public', 'extensions', 'pg_temp' as $$
declare w text := wholesale_v2._colour_wid(); wh record; lk wholesale_v2.v2_desk_links; base record; who text; lbl text; jid bigint; aj aistudio.auto_jobs; iid bigint;
  c jsonb; nm text; ph text; cols jsonb := '[]'::jsonb; names text; n int; cd text := left(btrim(coalesce(p_code, '')), 40); src aistudio.auto_items; st jsonb; o aistudio.auto_jobs; co text;
begin
  if not wholesale_v2.v2_has_module(w, 'desk') then raise exception 'plan_no_desk'; end if;
  if cd = '' then raise exception 'no_code'; end if;
  if jsonb_typeof(p_colours) is distinct from 'array' then raise exception 'no_colours'; end if;
  select wid, coalesce(nullif(brand, ''), name) as brand into wh from v2_wholesalers where wid = w;
  perform aistudio._ensure_wh_settings(w);
  perform wholesale_v2._ensure_desk_link(w);
  perform pg_advisory_xact_lock(hashtext('estalon-colours:' || w || ':' || cd));       -- two taps never make the same colour twice
  co := aistudio._company_of('wh:' || w);
  if coalesce((select monthly_items from aistudio.caps where company = co), 0) = 0 then raise exception 'no_monthly_limit'; end if;
  if (select count(*) from aistudio.auto_jobs where wid = w and source = 'wholesale' and created_at > now() - interval '1 day') >= 80 then raise exception 'too_many_requests_today'; end if;

  st := wholesale_v2._colour_state(w, cd);
  for c in select * from jsonb_array_elements(p_colours) loop
    nm := left(btrim(regexp_replace(coalesce(c->>'name', ''), '[[:cntrl:]"]', ' ', 'g')), 40);
    if nm = '' then continue; end if;
    nm := coalesce((select x->>'name' from jsonb_array_elements(st) x where lower(x->>'name') = lower(nm) limit 1), nm);       -- the system's own spelling
    if exists (select 1 from jsonb_array_elements(cols) x where lower(x->>'name') = lower(nm)) then continue; end if;
    if exists (select 1 from jsonb_array_elements(st) x where lower(x->>'name') = lower(nm) and x->>'state' in ('making', 'review')) then continue; end if;
    ph := nullif(btrim(coalesce(c->>'photo', '')), '');
    if ph is not null and (ph not like w || '/_requests/%' or ph like '%..%') then raise exception 'bad_photo_path'; end if;
    cols := cols || jsonb_strip_nulls(jsonb_build_object('name', nm, 'photo', ph));
  end loop;
  n := jsonb_array_length(cols);
  if n = 0 then raise exception 'no_colours'; end if;
  if n > 12 then raise exception 'too_many_colours'; end if;

  -- the image to start from: the product image first, then any colour, then the hero; approved ones first
  select r.* into base from wholesale_v2._colour_runs(w, cd) r where r.out_path is not null and r.fstatus in ('approved', 'review')
   order by array_position(array['main','colour','hero','worn'], r.slot), (r.fstatus = 'approved') desc, r.run desc limit 1;
  if base.run is null then raise exception 'no_image_yet'; end if;
  select * into src from aistudio.auto_items where id = base.item;
  select * into o from aistudio.auto_jobs where id = base.batch;

  lk := wholesale_v2._desk_link(w);
  who := coalesce((select p.actor_label from v2_user_profiles p where p.id = auth.uid()), (select name from desk.users where id = lk.desk_user), wh.brand);
  lbl := coalesce((select name from desk.brands where id = lk.brand), (select name from desk.companies where id = lk.company), 'Wholesale apps');
  select string_agg(x->>'name', ', ') into names from jsonb_array_elements(cols) x;
  insert into desk.jobs (title, owner_label, type, status, request_text, summary, summary_at, waiting_for, where_text, worked_by, worked_chat, worked_since, worked_at, company, brand, requested_by)
  values ('Estalon colours · ' || wh.brand || ' · ' || cd || ' · ' || n || ' colour' || case when n = 1 then '' else 's' end, lbl, 'upload', 'in_progress',
          'Missing colours of ' || cd || ': ' || names, who || ' asked for ' || n || ' missing colour' || case when n = 1 then '' else 's' end || ' of ' || cd || ': ' || names || '.', now(),
          'Estalon (automatic): making the images', case when p_from = 'back end' then 'Product page › ' else 'Estalon app › ' end || wh.brand, 'Estalon auto', 'aistudio-lab', now(), now(), lk.company, lk.brand, lk.desk_user)
  returning id into jid;
  insert into desk.history (job_id, by_name, kind, status, note) values (jid, who, 'created', 'in_progress', 'Asked for missing colours of ' || cd || ': ' || names || '.');
  insert into aistudio.auto_jobs (desk_job, client, source, wid, status, app_key, channel, dest)
  values (jid, 'wh:' || w, 'wholesale', w, 'generating', 'colours-' || gen_random_uuid(), case when o.source = 'wholesale' then coalesce(o.channel, 'store') else 'store' end, case when o.source = 'wholesale' then o.dest end)
  returning * into aj;
  insert into aistudio.auto_items (auto_job, n, code, words, task, photo_paths, details, status)
  values (aj.id, 1, cd, jsonb_build_array('Item code: ' || cd, 'Missing colours: ' || names), '["colour"]'::jsonb,
          case when base.url like '%/v2-product-img/%' then jsonb_build_array('pub:' || split_part(base.url, '/v2-product-img/', 2)) else '[]'::jsonb end,      -- the picture on its card
          (coalesce(src.details, '{}'::jsonb) - 'missing' - 'missing_done' - 'key' - 'by') || jsonb_build_object('key', gen_random_uuid(), 'app', 'estalon', 'kind', 'colours', 'asked', cols, 'from', p_from, 'styles', '["colour"]'::jsonb, 'by', who), 'generating')
  returning id into iid;
  perform wholesale_v2._record_generation_quote(w, jid, aj.id, 1, cd, n);
  perform aistudio._queue_colours(iid, base.run, 'auto-' || jid, cols);
  perform aistudio._kick('hook=next&test=auto-' || jid);
  return jsonb_build_object('ok', true, 'batch', aj.id, 'desk_job', jid, 'images', n, 'colours', cols);
end $$;

-- "that image is this colour": names an image we already made. Free. On a website store the photo moves under its colour by itself.
create or replace function wholesale_v2.v2_estalon_set_colour(p_run bigint, p_colour text) returns jsonb
 language plpgsql security definer set search_path to 'wholesale_v2', 'pg_temp' as $$
declare w text := wholesale_v2._colour_wid(); cd text; nm text := left(btrim(coalesce(p_colour, '')), 40); st aistudio.auto_settings;
begin
  select i.code into cd from aistudio.runs r join aistudio.auto_items i on i.id = r.auto_item where r.id = p_run;
  if cd is null or not exists (select 1 from wholesale_v2._colour_runs(w, cd) x where x.run = p_run) then raise exception 'not_found'; end if;
  nm := (select x->>'name' from jsonb_array_elements(wholesale_v2._colour_state(w, cd)) x where lower(x->>'name') = lower(nm) limit 1);
  if nm is null then raise exception 'not_found'; end if;
  update aistudio.runs set colour = null where lower(colour) = lower(nm) and id in (select x.run from wholesale_v2._colour_runs(w, cd) x) and id <> p_run;
  update aistudio.runs set colour = nm where id = p_run;
  select * into st from aistudio.auto_settings where client = 'wh:' || w;
  if st.shopify_shop is not null then
    update aistudio.shopify_products set media_sig = null, media_due_at = now(), media_tries = 0 where shop = st.shopify_shop and code = cd and product_id like 'gid:%';
    perform aistudio._kick('hook=auto_tick');
  end if;
  return jsonb_build_object('ok', true, 'colours', wholesale_v2._colour_state(w, cd));
end $$;

revoke all on function aistudio._queue_colours(bigint, bigint, text, jsonb), wholesale_v2._colour_runs(text, text), wholesale_v2._colour_state(text, text), wholesale_v2._colour_wid() from public, anon, authenticated;
revoke all on function wholesale_v2.v2_estalon_colours(text), wholesale_v2.v2_estalon_request_colours(text, jsonb, text), wholesale_v2.v2_estalon_set_colour(bigint, text) from public, anon;
grant execute on function wholesale_v2.v2_estalon_colours(text), wholesale_v2.v2_estalon_request_colours(text, jsonb, text), wholesale_v2.v2_estalon_set_colour(bigint, text) to authenticated;

-- ---------------------------------------------------------------- small edits inside existing functions (each checked: it must match exactly once)
do $do$
declare d text; procedure_name text;
begin
  -- 155: keep the colours typed under "Missing colours" on the product
  d := pg_get_functiondef('wholesale_v2.v2_estalon_add_item(text, jsonb, text)'::regprocedure);
  if d not like '%''missing''%' then
    if (length(d) - length(replace(d, '''styles'', styles, ''app'', ''estalon'', ''price'', price,', ''))) = 0 then raise exception '170: add_item changed'; end if;
    d := replace(d, '''styles'', styles, ''app'', ''estalon'', ''price'', price,',
      '''styles'', styles, ''app'', ''estalon'', ''price'', price,
                             ''missing'', (select coalesce(jsonb_agg(distinct left(btrim(x), 40)), ''[]''::jsonb) from (select x from jsonb_array_elements_text(coalesce(p_item->''missing'', ''[]''::jsonb)) x where btrim(x) <> '''' limit 12) q),');
    execute d;
  end if;
  -- 161/167: the planner of a website store gets the store's own colour names, so photos and colours meet by name
  d := pg_get_functiondef('aistudio._t_plan_style()'::regprocedure);
  if d not like '%_system_colours%' then
    if position('jsonb_build_object(''extra'', ltrim(aistudio._board_text(bd), E''\n''));' in d) = 0 then raise exception '170: _t_plan_style changed'; end if;
    d := replace(d, 'jsonb_build_object(''extra'', ltrim(aistudio._board_text(bd), E''\n''));',
                    'jsonb_build_object(''extra'', ltrim(aistudio._board_text(bd), E''\n'') || aistudio._system_colours((new.plan_meta->>''auto_item'')::bigint));');
    execute d;
  end if;
  -- 163: in a wholesale store, a colour image becomes the photo of that colour's sizes
  d := pg_get_functiondef('wholesale_v2.v2_auto_attach_image(text, text, text, text, jsonb, jsonb)'::regprocedure);
  if d not like '%-- 170%' then
    if position('  update v2_products set updated_at = now() where id = pid;' in d) = 0 then raise exception '170: attach_image changed'; end if;
    d := replace(d, '  update v2_products set updated_at = now() where id = pid;',
      '  if p_slot = ''colour'' then      -- 170
    update v2_product_variants v set image_url = p_url, images = jsonb_build_array(p_url) || (coalesce(v.images, ''[]''::jsonb) - p_url)
      from aistudio.runs r where r.id = nullif(substring(p_url from ''/colour-([0-9]+)\.''), '''')::bigint and r.colour is not null
       and v.product_id = pid and not v.archived and lower(v.extra_attrs->>''color'') = lower(r.colour);
  end if;
  update v2_products set updated_at = now() where id = pid;');
    execute d;
  end if;
end $do$;

create or replace function aistudio._system_colours(p_item bigint) returns text language sql stable security definer set search_path to 'aistudio', 'pg_temp' as $$
  select coalesce((select E'\nTHE STORE''S OWN COLOUR LIST FOR THIS CODE: ' || string_agg(c, ', ') ||
      E'.\nCompare every photo with this list, shade by shade. Two photos with clearly different shades are two colours, also when one is only a close-up.' ||
      ' Each colour of the list that a photo shows gets its own image. In every entry of "images" with slot main or colour add "system_colour": the exact name from the list' ||
      ' that fits the photo best (each name once; leave it out when none fits). Put the names no photo shows in facts.missing and make no image for them.'
     from (select distinct v->>'color_name' c from aistudio.auto_items i join orcashop.items o on o.code = i.code, jsonb_array_elements(coalesce(o.data->'data'->'variants', '[]'::jsonb)) v
            where i.id = p_item and coalesce(v->>'color_name', '') <> '' order by 1) q having count(*) > 0), '')
$$;
revoke all on function aistudio._system_colours(bigint) from public, anon, authenticated;
