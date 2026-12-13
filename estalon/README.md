# Estalon — the wholesaler image app (Desk #832, Dec 14 2026)

Live at `/estalon/` on the Wholesale v2 site (same sign-in as the store: storage key `oggi-v2-auth`).

One job: **Create new batch → add products → images are made automatically.**

- Product card: up to 14 photos (Nano Banana Pro/3 takes 14 reference images), code, Men/Women/Kids, colours, sizes,
  additional info, and five image kinds: Hero, Multicolour, Close-ups, Creative, Each colour.
- Photos upload the moment they are picked (XHR to storage `v2-product-img/<wid>/_requests/<product>/<photo>`).
- Tapping **+** sends that product to `wholesale_v2.v2_estalon_add_item` straight away; the first product of a batch
  creates the Desk task. Estalon (aistudio-lab: Gemini plans, Nano Banana 3 makes) starts on it at once.
- Anything not yet sent (drafts + photo blobs) lives in IndexedDB and resumes on reopen.
- **Save & exit** only closes the batch (`v2_estalon_close`, a note on the Desk task).
- Home + batch detail read `v2_estalon_batches` (polls every 5 s while something is making).
- Own service worker (`/estalon/sw.js`, scope `/estalon/`); the root `sw.js` skips `/estalon/` so it never caches this page as its index.

Backend: `supabase/migrations/155_estalon_app.sql`. Rulebook for these batches: `RULEBOOK_v3_nb3_app`
(v3 + `creative` and `colour` = each colour on its own). Square (`wh:sq`) uses Square's style guide.
