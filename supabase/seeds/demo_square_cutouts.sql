-- Demo store (demo-square): each colour's see-through cut-out, 13 Dec 2026 (Desk #778, Hadi's Moow video).
-- The files live in the app itself: design/previews/square-storefront/img-cut/<code>_<colour>.webp — made from the
-- demo's own photos (tools/make_cutouts.py with tools/cutouts-demo-square.json), garment only, transparent background.
-- Three trousers were only ever photographed on a SEATED model (DT 1707 Army, DT 1708 Gray, DT 1727 Light Army): for
-- those, Nano Banana Pro on Higgsfield (Unlimited) made an upright packshot from the real photo first, and the cut-out
-- was taken from that. DT 1732 Navy keeps its real seated cut-out (two AI attempts kept the pose).
-- Sets extra_attrs.cutoutUrl on every live variant of the 15 demo products. Safe to re-run.
with codes(name, code) as (values
  ('Back Print Oversized Tee','sq33924'),
  ('Brushstroke Graphic Tee','bs73153'),
  ('Classic Chinos','dt1732'),
  ('Drawstring Trousers','dt1708'),
  ('Embossed Oversized Tee','sq33937'),
  ('Everyday Drawstring Trousers','sq1706'),
  ('Graphic Collar Tee','sq73201'),
  ('Heavyweight Oversized Tee','sq33922'),
  ('Linen Pocket Shirt','dt49096'),
  ('Linen Popover Shirt','dt49092'),
  ('Raised Logo Tee','bs73151'),
  ('Relaxed Drawstring Trousers','dt1727'),
  ('Signature Oversized Tee','sq33923'),
  ('Slim Chinos','dt1710'),
  ('Tapered Drawstring Trousers','dt1707')
)
update wholesale_v2.v2_product_variants v
   set extra_attrs = v.extra_attrs || jsonb_build_object('cutoutUrl',
       'https://oggi-wholesale-v2.oggi-teamz.workers.dev/design/previews/square-storefront/img-cut/' || c.code || '_' || replace(lower(v.extra_attrs->>'color'), ' ', '-') || '.webp')
  from wholesale_v2.v2_products p
  join codes c on c.name = p.name
 where v.product_id = p.id
   and p.wid = 'demo-square'
   and not v.archived;
