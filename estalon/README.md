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

## Per-image review (Desk #844, Dec 14 2026) — `review.js`, `review.css`, migration `158_estalon_review.sql`
- Batch screen = an Instagram-profile grid; every image shows its state: To review · Approved · Sending · Delivered · Change asked · Redoing.
- Tap an image → full-screen reviewer (light): swipe, **Approve**, **Ask for a change** (written note and/or voice note, max 2 min),
  **Originals** toggle (the store's own photos beside the made image; remembered on the phone).
- **Select** mode approves many at once; **Approve all N** approves every image waiting for review (with a confirm sheet).
- Approving is optimistic: the tile turns green at once, the server is told right after (put back if it refuses).
- Store batches: an approved image goes into the store at once (trigger `aistudio._t_file`). WhatsApp / Drive / Social batches: approving only
  marks; **Send N approved to WhatsApp** / **Save N approved to Drive** delivers only approved, never-delivered images.
- RPCs: `v2_estalon_review(runs)`, `v2_estalon_change(run, text, voice_b64, mime)` (→ `desk._file_act` as the store's Desk user, side client →
  `aistudio._t_note` → aistudio-lab `auto_redo` → `desk.file_new_version`), `v2_estalon_deliver(batch, runs)` (ledger
  `v2_estalon_deliveries` + checks of `desk.send_requests` / `desk.wa_sends` = never twice). `v2_estalon_batches` returns each image's
  `state`, `v`, `note`, `changes_left`, `drive`, and each item's `photos`.
- Rules: no approve while a change is open · no change after delivery (store: after approval) · max 5 changes per image · Drive/Social deliver per
  image (its own Drive link), never the whole product folder.
