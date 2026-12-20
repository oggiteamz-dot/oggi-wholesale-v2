# Estalon Live (Estalon Creators, Desk #928)

The new Estalon for designers and social media people: a voice call that opens and closes the right panel as the talk moves.
**Completely separate from the Estalon that clients use today** (`/estalon/`): its own Worker and address (`estalon-live`), its own server
function (`estalon-live`), its own database schema (`estalon_live`) and its own private storage (`estalon-live`). It never writes to the live one.

Phase 0 = five proof tests, on the Hadi Test Store only. This page is a throwaway test page, not the design.

- `space.js` the screen as a grid of squares (Hadi's design, Dec 19): 6 across on a phone, more on a wide screen. A panel is one square, the whole
  screen, or any block in between; as many as there are squares fit together, all visible, never overlapping. Estalon lays them out by itself,
  uneven and different each time. The person moves and resizes by hand (it snaps) or by voice: `arrange_panel`, `set_screen`, `undo_screen`. Who
  moves has priority, the others make room. Every order is answered with what is really on the screen, so the voice never claims something that
  is not there. Only a full-screen panel, or being asked, makes others barely visible. A crowded screen lets go of what nobody used for 80 s.
  Panels: brief, uploader, style_guide, talk, cost, and every photo by itself ("photo 2"). A new one needs a name in NAMES, a line in KINDS, a
  branch in `draw`, and its name in the server's PANEL text.
- `photos.js` the real photo box: one tap on "Add" opens the phone's picker, and the photos go to the private storage. Estalon looks at them:
  small copies go into the call (three or more as one numbered sheet, to save cost), with a short list of facts for each photo.
- `pictures.js` pictures made inside the call. Estalon reads the order back, a card shows the price, and only the person's tap starts it.
  A spoken "yes" never does. A finished picture is its own panel. A change makes a new picture next to the old one.
- `pen.js` drawing on a picture. Estalon gets the drawing as a place in words and as a marked copy.
- `sidelog.js` the side log (Hadi's design, Dec 20). After every exchange the new sentences go to the server, which files them by subject: one card each,
  with what was decided and what is open. No brain ever reads the whole call; a new session gets the log. A subject nobody mentioned for 20 minutes is
  put away: only its title is read, and it comes back in full when it is mentioned. Rules that always hold, and subjects with work running or waiting
  for a tap, are never put away. The exact sentences are kept and can be looked up. `&log=name` uses another log (tests), otherwise it is `main`.
- `subjects.js` the panel that shows that log: rules, subjects of now, and the titles of those put away.
- `search.js` searching together: the web (a short answer with its sources) and pictures (with the site they are from, tap to choose, one tap with the
  price makes them part of the style). The first search of a call needs one tap. **Pinterest itself cannot be shown inside the app**: it forbids it
  (`X-Frame-Options`), its search gives nothing to a server, and its own search service is closed to new apps. The button opens the real one beside Estalon.
- `links.js` Pinterest, Instagram and YouTube links. Nothing is read before the tap. What was learned can become the style guide.
- "Full screen" covers the whole page, the voice too (✕ or "smaller" goes back). On an iPhone the bars of Safari stay, unless the page was put on the Home Screen.
- `truth.js` after each answer, what Estalon said is checked against what is on the screen. A panel it named but forgot is opened, or it corrects itself.
- `live.js` also watches the line: if sending hangs, or the voice stops in the middle of a sentence, it opens a new line and goes on.
  The first drop is said out loud. From the second one in three minutes it is only written on the screen, and from the third it waits 30 seconds
  between tries, so a weak internet cannot run up a bill.
- In "Talk to Estalon" only the End call button ends the call. Until Dec 18 a tap anywhere on the picture did, so tapping the photo box hung up.
- The cost of a call is written every 20 seconds (kind `part`), then the rest at the end. One call = the sum of its rows.
- `live.js` the call: microphone, live session, change of session, recorder. `test.js` the tests and the picture.
- The phone talks straight to the voice service with a key that lives for minutes. The server makes it (`do: "token"`).
- **This repo is public.** The instructions, the tools and the keys are in the server function (source: the private `hadis-desk` repo,
  `studio/estalon-live/`). Never copy them here.
- The page opens with a private test link (`/#code=...`). The code is never in this repo.
- The call microphone has echo cancelling ON. The voice-note recorder of the other Estalon keeps it OFF on purpose. Do not merge them.

## Phase 0 results, Dec 18 2026

| Test | Result |
| --- | --- |
| 1. Panels open and close while it talks | Passed |
| 2. It does not hear itself or a video | Passed on a virtual phone. Still to run on a real iPhone and Android |
| 3. The session changes mid-call | Passed, two changes in one call |
| 4. Only second 5 to 7 of a video changes | Passed on one clip |
| 5. Zara in a panel, smooth scrolling | Not passed. Zara refused the server browser, and scrolling from the US server was slow |

What this changes for the next phases:

- Estalon's own echo guard (`guard.js`) stays on, on top of the browser's echo cancelling.
- It waits 650 ms of silence before it answers. At 400 ms it cut people off.
- The number of items comes from the uploaded photos, never from what it heard. Any other number is shown on the brief.
- Sessions are changed on purpose when one answer would read about 6,800 tokens (`&tokens=` changes it; until Dec 19 it was 8,000 of talk alone), and at 12 minutes at the latest, because the
  voice service ends a session at 15. Hadi's choice, Dec 18: by size, not by time. Higher = more of the exact words kept, and a higher cost per minute.
- Fixed on Dec 19: each new running log keeps every earlier decision, and a changed one replaces the old one.
- The web viewer needs a paid hosted browser near Lebanon that shops accept, or a screenshot or link instead. It stays in Phase 3.

## Phase 1, first part, Dec 19 2026

Tried in real calls in Chrome on a laptop (silent microphone, typed sentences): seeing the photos, the log across a session change, a picture
with price and tap, a change by circle, a Pinterest board as the style guide. Screen sizes rehearsed: iPhone 390x844, short phone 375x560,
laptop 1440x800. **Not tried on a real iPhone.** A picture in the style of that board too.
Not tried in a real call: the Instagram and YouTube panels. The new line after a hang worked in a real call on a very weak internet (7 new lines in 3 minutes; it asked for what it had missed, and never pretended).

## Dec 20 2026: four fixes, the side log, searching

Tried on the real voice line with Hadi's own sentences from his calls, and on a 15 hour call (280 exchanges, about 90 subjects) played into the log.
The page talks to the server function `estalon-live-next`. The one before it, `estalon-live` (version 14), was not touched; it belongs to the page of Dec 19.

## Screens

`screens/` is the clickable design of the call: the 14 Phase 1 panels and two problem states. Plain files, sample data, nothing is sent
anywhere. Open `/estalon-live/screens/`. `data.js` holds the words and the order, `panels.js` the panels, `screens.js` the behaviour.

## Before this ever goes to the main branch

The branch holds small edits to two shared files, the root `worker.js` and `sw.js`. They only let the preview address run the call. They
must not be merged: once this app has its own Worker, put both back. If this folder reaches main, add `estalon-live/` to the root `.assetsignore`.
