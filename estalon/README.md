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
- Home + batch detail read `v2_estalon_batches` (polls every 12 s while something is making, one request at a time, backing off to 2 min while the server fails).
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
- Rules: no approve while a change is open · an approved or delivered image can still be edited (Desk #1196, at the end) · max 10 changes per image (Desk #1272, was 5) · Drive/Social deliver per
  image (its own Drive link), never the whole product folder.

## Draw over the image + sending fix (Dec 14 2026, Desk #844 follow-up) — migration `159_estalon_drawing.sql`
- **Ask for a change → Draw on the image**: full-screen, finger draws red marks (white edge, so they show on any colour), Undo / Clear /
  Done. Sent as the made image with the marks on it (JPEG, long side ≤ 1280) through `v2_estalon_ask_change(run, text, voice, mime, draw)`
  → `desk._file_act(p_draw)` → `desk.file_notes.drawing`. aistudio-lab `auto_redo` gives it to Gemini as the last reference image
  ("the marks show where the change goes; the marks never appear"). Proven on hadi-test run 478: circled shirt only → navy.
  A drawing alone is enough (the instruction becomes "Fix the area marked in red on the image.").
- **Bug fixed — products stuck on "Sending…"**: `sb.rpc()` returns a thenable without `.catch`; `sb.rpc("v2_estalon_close").catch()` threw
  every time a finished batch was closed, which aborted `send()` before any newer batch, forever. Now a try/await, and each batch in
  `send()` is guarded so one broken batch can never block the others. Phones re-send stuck products on the next open.

## A website that fills itself — Orca (Desk #860, Dec 16 2026) — migration `161_estalon_orca_live_shopify.sql`
- Orca's place is wid `orca` (hidden, not a shop). Its logins are ordinary store logins (`<name>@oggiwholesale.app`), never in this repo.
- `aistudio.auto_settings.auto_live` (row `wh:orca`) = hands-free: for website batches the system approves every made image and the product
  goes live on Orca's Shopify with the price, sizes, colours, stock and menu from Orca's own system. Social / WhatsApp / Drive batches and
  Orca uploads on the Desk still wait for a person.
- **Orca approves first** (Desk #912, Dec 16 2026, migration `166_estalon_orca_approves_first.sql`): `auto_settings.approve_first = true`. The system's own
  approval is refused (trigger `hold_auto_approve` on desk.job_files); images wait "to review" in the app; the product is sent to the website only
  when ALL its images are approved (`aistudio._publish_when_approved`, plus a 5-minute sweep). Everything else of 161 stays. Undo: set it to false.
- `v2_estalon_shop()` tells the app `live`, the website's name, and per product `live` / `hidden` + why / `problem` (seen the moment it is added).
- Stays hidden, with the reason: code not in Orca's system · no sizes · no price · no stock · the code is another kind of item than the photos.
  Tried again by itself for 14 days (`aistudio-lab/live.ts` liveTick).
- **Category = the website's menu** (migration 162): Men / Women / Kids must be picked; Clothing / Shoes / Accessories is optional (not picked = from
  Orca's own category). Kept in `details.gender` / `details.dept`; orca-shop and orca-media turn them into the tags the menus are made of.
- **Photos on a phone: "Camera" and "Gallery" are two buttons** (Dec 16 2026). Android 13+ opens only its gallery for a plain image input;
  only an input with `capture` opens the camera (`openPhotos` in app.js). On a computer it stays one "Add photos" button.
- **Camera stays open for many photos** (`camera.js`, Dec 16 2026): snap, snap, snap, Done, on Android and iPhone. If the phone blocks or has no web
  camera, it offers the phone's own camera (one photo at a time).
- A scanned 12-digit barcode becomes its 7-digit item code (trigger `aistudio._t_live_item`).
- Functions: hadis-desk repo, `studio/aistudio/` (aistudio-lab index.ts + live.ts, orca-shop).

## Join link (Desk #901, Dec 16 2026) — migration `164_store_join_link.sql`
- Owner: Wholesalers > **Send a join link** (`js/views/owner-join-link.js`): store name + items a month → a link, shown once.
- Wholesaler: `/estalon/#/join/<code>` (`renderJoin`): picks username + password → store, Estalon account and monthly limit are made together, signed in.
- One use, 7 days, can be cancelled; only a hash is stored. It can only make a new store, never change an existing login.

## Change password (Desk #901, Dec 16 2026)
- `/estalon/#/password` or `/estalon/#/password/<username>` (also a button on the sign-in page): username + current password + new password (8+).
  Plain Supabase Auth, no database change. Someone else signed in on the same phone stays signed in.

## A fixed set of images per product — SpeedX (Desk #907, Dec 16 2026) — migration `165_estalon_fixed_set.sql`
- `aistudio.auto_settings.fixed_set` = every product of that store gets the store's own `task`, whatever the app sends. The app shows the set
  instead of tick boxes (`v2_estalon_shop().fixed`). Orca's website already worked this way (`auto_live`).
- Orca (`STYLE_ORCA_v4_web`) and SpeedX (`STYLE_SPEEDX_v1`) share one set: `main` (product on light grey), `worn` (the hero), 3 x `closeup`, then
  `colour` per other colour. Shoes: one right shoe standing on the floor, outer side, toe to the right. Clothes float in 3D.

## Several mood boards, one picked per batch (Desk #914, Dec 16 2026) — migrations `167_estalon_mood_boards_per_batch.sql`, `168_estalon_board_study.sql`, `169_estalon_board_links_retry.sql`
- A store makes as many mood boards as it wants (`desk.sg_directions`), each with an optional rule (`use_for`: Shoes, Pants, or typed). There is no "active" one:
  exactly one is **Main** (`is_main`; `active` is only a mirror of it) and every new batch starts with it. The old "used for a place" tag is retired.
- New batch, step 1: where it goes + **Which mood board?** (Main already picked). On the product screen it can change until the first product is sent.
  If a board's rule fits the product (its section or the info typed), the app offers it; it never switches by itself.
- The board is sent as `p_item.board` with the first product. `aistudio.auto_jobs` keeps `direction_id` + `board` = a **copy** of the look. Editing, deleting or
  changing Main never touches a batch that exists. Another store's board is refused (`bad_board`). No board = Main at that moment (trigger `job_board`, all sources).
- **A board changes the hero only** (slot `worn` / `hero`): `aistudio._board_text`. Grey product images, the shoe on the ground, colours and close-ups follow the
  store's style guide. Orca's website batches get the board text too (before: no style text at all); with Main they stay exactly as they were.
- **Photos, Pinterest links and voice notes are studied.** The image maker reads only text, so the edge function `estalon-boards` (hadis-desk repo,
  `studio/aistudio/estalon-boards`) looks at them with Gemini and writes `sg_directions.look`. Links pasted in the name or in a note count too. Every photo / link shows
  Used, We're studying this, or Not used + why (Instagram, TikTok and private boards can't be opened). A public Pinterest board is read whole from its one link, up to about 75 pins (page + widget feed + rss put together, Desk #964); a bigger one says how many of its photos were read. A link pasted inside a sentence (Pinterest's Share button) is cleaned by the database (`185_...sql`, Desk #960). Pinterest sometimes refuses a good link for a moment: the study asks 4 times, keeps the photos it already knew (`sg_notes.study_urls`), and the sweep tries a refused link again every 30 minutes, 3 times at most.
  A batch made during a study waits for it, at most 10 minutes (`wait_for_board`). A stuck study restarts by itself (`estalon-board-sweep`, every 5 min).

## Missing colours (Desk #929, Dec 17 2026) — `colours.js`, `colours.css`, migration `170_estalon_missing_colours.sql`
- `#/colours` lists the products with a colour that has no image; `#/colours/<code>` is one product. The store's back end opens the same page with
  `?from=shop` (Orca: a field on the product in Shopify admin, written by the `orca-media` function; wholesalers: `js/components/missing-colours.js`
  on the product view).
- Tick or name colours, optionally point at a photo of each one. The request becomes its own batch, reviewed and tracked like any other.
- The new image starts from the lightest image of the set (painted over a dark colour, the old colour shows). A wrong logo on that image comes along, so redo that image first.
- The product form has the same box ("No photo of a colour? Name it"): those are made in the same batch, after the colours that do have photos.
- Tapping an image that is there already fixes its colour name. Free, nothing is made again.

## Own categories, choosing the images, talking, fast pictures (Desk #949, Dec 18 2026) — migrations `180` to `183`
- **Own categories** — `categories.js`, `182_estalon_own_categories.sql`. `wholesale_v2.v2_store_categories`, one tree per store, 5 levels at most. Every store starts with
  Men / Women / Kids (a website store also Clothing / Shoes / Accessories in each); those can't be renamed or removed. "+ New" on the product form, or `#/categories`.
  The item is sent with `cat`; the server works out `cat_path`, `category` ("Kids · Boys · Shorts"), gender, dept and the website tags (`cat_tags`). Removing one keeps the products that use it.
- **As many heroes and close-ups as the store wants** — `setOf` / `stepper` in `app.js`, `181_estalon_choose_the_set.sql`. Sent as `item.set = {hero, closeups}`; 40 of one kind is the
  ceiling, against a slipped finger. Gemini is told that the store's numbers win over its guide. The images of the colours are never chosen: one per colour in the photos, plus the
  colours written on the form and, for a website store, the ones in its own system (`180_estalon_system_colours_first.sql`, read BEFORE Gemini plans). Never the same colour twice.
- **Cost per product, for a credit system later** — view `aistudio.item_usage`: what was asked for, what was made, what was redone and the real dollars. Nothing is charged or shown.
- **Talk instead** — `voice.js` + edge function `estalon-voice` (hadis-desk repo). Gemini writes what was said, in any language, as clear English in the text box; the person can change it.
  Nothing of the recording is stored. Every recorder uses `record()`: the raw microphone at 96 kb/s. Never use a plain `getUserMedia({audio: true})`: a phone treats that as a call and ruins the voice.
- **Mood boards made of words** are studied too, and again when the words change (`183_...sql`). Instagram links can't be opened: the app says to add a screenshot.
- **Fast pictures** — `pics.js`. Lists and tiles load the small copies (`_s/240|800|1400`, migration 178); a big preview shows the 800 px copy, then the full file. Downloads and sending use the full file.

## Delete an image (Desk #965, Dec 18 2026) — migration `188_estalon_delete_an_image.sql`
- **Delete** on the open image, or **Select → Delete N** for many. No confirm box: the message has **Undo**. The image leaves the batch at once, is never sent to the website /
  WhatsApp / Drive, and waits under **Deleted images** at the end of the batch, where **Put back** returns it to "To review".
- `v2_estalon_delete(runs)` / `v2_estalon_restore(runs)`. Deleted = `desk.job_files.status 'removed'` with `decided_by '… (Estalon app)'`, the state every screen already leaves out (the Desk too).
- A store that approves first (Orca): a deleted image no longer holds its product back. Deleting the last one waiting sends the approved rest live.
- Not possible: an image already delivered or on its way, or one being redone right now (wait for the new version). A deleted image still counts in the cost: it was made.
- Known: if every image of one Orca product is deleted, the Desk task may list that code as "not live: not checked yet".

## Companies (Desk #1079, Dec 24 2026) — `companies.js`, `companies.css`, migration `195_estalon_companies.sql`
- **First screen after signing in: "Which company?"** The name at the top of the home screen opens it again. A login with one company is not asked. A page refresh keeps the company; closing
  the app or signing out asks again. Links from a store's own back end (`?from=shop`) open the login's own store at once.
- A company = a store id (`wid`). `v2_estalon_groups` + `v2_estalon_group_stores` tie the companies of one client together; a login is in the group of its own store, so an employee who joins with
  any store's link of that group is in it by himself. `v2_estalon_admins` = main clients: only they can **Add a company** (`v2_estalon_company_add`). A store in no group: its first login is the main client.
  `v2_estalon_groups.admin_seat_wid` = the next owner link used for that store makes a main client (Khalil, store `sq`), once.
- **The company goes along with every request** (header `x-estalon-company`, `sb.rpc` in app.js and `rpc` in style.js) and is never stored on the login. The server checks it in `_est_wid()`: not in
  the group = `not_your_company`, never another company instead. Anything new that belongs to a store must call `_est_wid()`, not `v2_my_wid()`.
- Only Estalon listens to the header. `v2_my_wid()` (orders, shops, prices, every table rule of the wholesale app) stays on the login's own store.
- Batches still on the phone keep their own company (`draft.wid`): photos and products are sent there whatever is on the screen. What a product asks for is settled when it is sent off (`p.asks`).
- An answer that arrives after someone moved to another company is thrown away (`co !== S.co`). Keep that check in every new loader.
- **All companies** (`S.co === "all"`): every company's batches together, each with its name. Opening a batch opens its company; Back returns to all. New batch: asks which company.
- Own mood boards: `v2_desk_links.style_company` (Square Kids, Square Retail, DESIC). Monthly limit: `v2_desk_links.cap_key`, a company made in the app shares its client's limit.
- DESIC is a company of Orca with its own settings row (`wh:desic`): house look, never Orca's Shopify.
- Not there yet: renaming or removing a company in the app.

## Upload photos into a mood board (Desk #1092, Dec 24 2026) — `style.js`, `style.css`, no migration
- **New mood board** has **Upload photos**: pick up to 60, remove any, then Create makes the board and uploads them. Inside a board the same button is the first thing under "Add to this board"
  (before, a small "Photos" button that nobody found, and nothing at all when making a new board).
- Photos go to `v2-product-img/<wid>/_style/d<board>/` and are saved with `sg_note`, three at a time. `estalon-boards` studies them like it studies links: the store's own photos first, 100 at most.
- The company is fixed when the upload starts (`rpc(fn, args, co)`), so switching company meanwhile can't send a photo to the wrong one.

## The three Squares have separate style guides (Desk #1103, Dec 24 2026) — migration `196_each_square_its_own_style_guide.sql`
- Written guide: Wholesale `STYLE_SQUARE_v3`, Retail `STYLE_SQUARE_RETAIL_v1`, Kids `STYLE_SQUARE_KIDS_v1` (`aistudio.docs`). They started word for word the same; a change to one never reaches the others.
  When Hadi asks for a change "for Square", ask which one or make it in all three on purpose.
- Rulebook on the Desk: "Square" (= Wholesale), "Square Retail", "Square Kids". `desk.profile_client_for` takes the exact name first; `desk.profile_for_job` goes by the job's own line.
- Mood boards: a request made on the Desk now uses its own company's boards (`aistudio._board_company`); before, Kids and Retail got Wholesale's.
- Still shared: the rulebook of the image maker (`RULEBOOK_v3_nb3`, `_app`: how it works, for every client) and Square's monthly limit.
- Check: `checks/check_squares_are_apart.sql`. Undo: `checks/undo/196_undo.sql`.

## Links of what is published (Desk #1106, Dec 24 2026) — `links.js`, `links.css`, migration `199_estalon_published_links.sql`
- `wholesale_v2.v2_estalon_links`: one row per link. **Website: by itself**: the moment a product is live (trigger `shop_link` on `aistudio.shopify_products`), with the shop's own domain,
  never the myshopify address. A product that is hidden again keeps its row, marked not live. For every store with `auto_live` + a Shopify shop, not only Orca.
- **Social media: pasted by a person.** Estalon does not post to Instagram / Facebook / TikTok; it saves those images to Drive. Whoever posts them taps **Add post link**. The place is read from the address.
  Posting by itself later = insert a row with source 'auto' (then widen the unique index `v2_estalon_links_auto`, it is one per product today).
- Shown: **Links** on the home screen (`#/links`: search, filters, copy one / all, download the list), as **Copy link** and **Open** under the code of each product of a batch (posts keep their own rows under its images), and as a line on the batch's Desk task.
- Check: `checks/check_estalon_links_and_body.py`. Undo: `checks/undo/199_undo.sql`.

## Several places for one batch (Desk #1140, Dec 26 2026) — `app.js`, `review.js`, no migration here
- **Only for a store that connected** (`v2_estalon_dest_info().connected`). Everyone else keeps the one choice, screen and wording unchanged.
- "Where is this batch going?" is then a list of ticks. What was ticked last time (`last_places`) is ticked already. Telegram and WeChat are offered only when the server names them in `messages`.
- The app sends `places` with every product, and still `dest` (the first one ticked), so an older server understands it. A batch comes back with `places`; read it with `placesOf(b)`, never `b.channel` alone.
- My store and Google Drive need only the approval. WhatsApp keeps its Send button. "Delivered" on a photo means every place has it.
- The price stays one optional field.

## Posting to Instagram, Facebook and TikTok (Desk #1142, Dec 26 2026) — `social.js`, `social.css`, migration `210_estalon_social.sql`
- Posting only. **Social media** on the home screen: accounts, what needs you, what goes out, what went out. **Post to social media** under a product: pick photos or a video, words, how it looks, where, now / later / ask first.
- Hidden until `v2_estalon_prefs.connected` is true for the company. `v2_social_settings.route`: `service` (PostZen, everybody), `meta` (accounts OGGI manages), `practice` (test stores: the whole way, nothing is posted).
- The photo is the one from before the item code was printed on it, never cropped, 1080 x 1440 (stories 1080 x 1920). Meta's page still says 4:5 is the tallest: if Instagram refuses 3:4, a 4:5 copy goes out by itself.
- Nothing goes out that nobody approved (checked again at the last moment), and nothing goes out twice (one row per post and account, and the networks are asked before a repeat).
- TikTok gets a draft: he chooses in TikTok who sees it, and posts it there.
- Every post is on the Desk's approval page too (`desk.feed_posts`, `est-…`): approving, a change and moving it there count here. The link of a post saves itself in `v2_estalon_links` (that index is now one website link per product, and any number of post links).
- Server: `estalon-social` in hadis-desk, `studio/aistudio/`. Checks: `check_estalon_social.sql` (rules), `check_estalon_social_screens.mjs` (screens), and the posting test in hadis-desk. Undo: `checks/undo/210_undo.sql`.
- English only, like the rest of Estalon.

## Messages: "your batch is ready" (Desk #1141, Dec 26 2026)

A finished batch sends one message to every receiver of the company, on WhatsApp, Telegram or WeChat, with a link to a page that opens without signing in.
Nothing goes out unless `v2_estalon_prefs.connected` is on for the company. Square, Orca and Turbo keep the older sender.

- `messages.js` / `messages.css`: the page `#/messages` (apps, who gets it, when, quiet hours, a test, the last 20) and the tile on Home.
- `phone.js`: the country and number fields. The country code is chosen, never typed.
- `batch.html` / `batch.js` / `batch.css`: the page behind `/b/<64 letters and digits>`. `worker.js` serves it. No outside files, so it also opens in China.
- `zip.js`: "Download all" as one zip, without a library from another site (the security header of this site forbids those).
- Database: migrations 211 to 213. The sender is the function `estalon-messages`; its source, its tests and the way back are in `oggi-wholesale-v3` (`supabase/functions/estalon-messages`, `db/e2`, `tests/db/messages*.test.ts`).
- The Telegram key is read from the Vault as `estalon_telegram_token`. Without it Telegram shows "Coming soon".

## Edit an approved image (Desk #1196, Dec 28 2026) — `review.js`, `review.css`, migration `216_estalon_edit_approved_images.sql`
- **Edit images** in the row under every product's code, beside **Copy link** and **Open** (and **Edit** on the open image): tap the image, then draw, write or record. Same sheet and same limit as "Ask for a change": 5 per image.
- The version people have now is written down in `v2_estalon_edits` and **stays live until the new one is approved**. The app gets it as `m.old = { run, url, live }` while the edit is open.
- Approved = replaced, in the same place: Orca through `dropOldPhotos` (aistudio-lab), DESIC through the set `estalon-shopify` sends, our own storefront through `estalon_swap` (now in every
  store; before, a store that was not connected got the new photo next to the old one).
- A product that is live on Orca's website doesn't wait for its other images: each new version goes up the moment it is approved. A new product still waits for all of them.
- **Keep the old one** (`v2_estalon_keep_old(run)`): the edit came out worse. The approved version from before the edit is back, nothing is sent again, and the edited one is not under "Deleted images".
- WhatsApp and Drive can't swap a file that was sent: the new version goes out as a new photo.
- `on_its_way`: no edit during the seconds an image is being sent.
- DESIC only: a product edited in several images goes to Shopify once none of its images are waiting (it is sent as one set).
- Order when going live: the migration first, then the app. Checks: `check_estalon_edit_approved.sql` (live rows, everything undone), `check_estalon_edit_approved_screens.py`. Undo: `checks/undo/216_undo.sql`.

## The control console (Desk #1279, Dec 30 2026) — `console.html`, `console.js`, `console.css`, migration `218_estalon_console.sql`
- `/estalon/console`, for Hadi only. He signs in with his **Desk** name and password. The door is `wholesale_v2.v2_estalon_console_people`, not the owner role: machine and demo logins are owners too.
- One database function, `public.estalon_console(token, do, data)`: `list`, `client`, `create`, `limit`, `login_add`, `login_password`, `login_off` / `login_on`, `login_main`, `company_add`, `rename`, `code`, `pause`, `resume`.
  The `_con_*` functions behind it are closed to everyone.
- A **client** = what a monthly limit belongs to (`aistudio._company_of`): Orca = Orca + DESIC, Square = its three companies.
- A new client is "Estalon only" (hidden, not a shop, like Orca) or "Estalon + online store". Raising a limit starts what was waiting, as on the Desk.
- A client that only lives on the Desk (Turbo): **Give them Estalon** makes the login on the same limit, style guide and company.
- Pause = every login of the client is closed (`auth.users.banned_until`) and signed out; Resume opens exactly those. A token already handed out lives for up to an hour. Nothing is ever deleted here.
- History also shows what the client hid or archived in Estalon (Desk #1281).
- Passwords are shown once, never stored in the page or written in the log. Every change is in `v2_audit_log` (`target_type = 'estalon_client'`) and under History.
- Orca, Square and Turbo can't be renamed here: other places find them by name.
- `sw.js` keeps only the app's own page for offline; before, any other page under `/estalon/` could be kept as if it were the app.
- Checks: `check_estalon_console.sql` (every action on the live rows, all undone), `check_estalon_console_screens.py`. Undo: `checks/undo/218_undo.sql`.

## Hide or archive an item (Desk #1281, Dec 30 2026) — `review.js`, `review.css`, migration `219_estalon_hide_or_archive.sql`, edge function `estalon-item`
- **Remove** beside every item of a batch, for everybody of the company. It happens at once, nobody has to approve it; every step is on the batch's Desk task and in the console's History.
  - **Hide**: off the website / store, stays in its batch with **Show again**. Works on the CODE: the website has one product per code. Not offered for a batch that only goes to WhatsApp / Drive / Social.
  - **Archive**: out of the batch too, waits under **Archived items** at the end of the home page with **Put back**. Works on the item of one batch, or of all batches with that code. The website product stays while another batch still holds the code.
- `v2_estalon_item_off(item, mode, all)` / `v2_estalon_item_on(items)`; ledger `wholesale_v2.v2_estalon_off`. Nothing is erased.
- Website: `aistudio.site_off` + `estalon-item`: Shopify product set to ARCHIVED under another web address (the code can be made again), and back to exactly what it was. Its row leaves `shopify_products` meanwhile, so
  the stock check, retries and photo order can't bring it back. Tried again every 5 minutes (`estalon-off-sweep`). Our own storefront: `v2_products.archived`.
- Trigger `a_off_stop` on `auto_publish`: nothing of a hidden or archived item goes out. What was approved meanwhile is lined up when it is shown again.
- Refused, with the reason: images still being made, or on their way to the website this minute.
- Images that never went out leave the review list with the archive and come back "to review" with Put back. An item that waited for the monthly limit doesn't count while archived.
- Checks: `check_estalon_hide_archive.sql` (live rows, everything undone), `check_estalon_hide_archive_screens.py`. Undo: `checks/undo/219_undo.sql`. Replaces the never-live migration 191 (Desk #972).

## Edit an item, codes without a matrix, more places for the hero (Desk #1295, Dec 31 2026) — `edit.js`, migrations `220`, `220a`
- **Edit** on every item (code, category, additional info), and **Fix the code** when something is wrong with it. `v2_estalon_item_edit(item, {code, cat, note, sure})`.
- Orca: a code its system doesn't know stops before any image is made (`auto_items.status 'failed'`, `error 'code_not_found'`). Fixing the code queues it again; so does Orca adding the code (`code_sweep`, every 10 min, 14 days).
- An item with images keeps them: the new code is printed (`code_job`), each image keeps its approval (`details.recode`, trigger `recode_keep`), the page under the old code comes down and a new one is made. Other items that really have the old code are sent again within about 5 minutes. A wholesale store's own products: the code is changed in the store.
- No matrix in Orca's system = one thing to buy, no size or colour choice (`orca-shop` `plainOf`). Orca sends **no stock number** for these, so the website can't sell out by itself. Not live when one code is on several items or colours (`_plain_code_why`).
- Hero places: `aistudio.hero_scenes` x `hero_times`, the one used longest ago first (`_hero_scene`), only for `STYLE_ORCA_v5_web` and only when the batch has no mood board of its own.
