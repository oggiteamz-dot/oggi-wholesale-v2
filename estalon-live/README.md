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
- `photos.js` the real photo box: one tap on "Add" opens the phone's picker, and the photos go to the private storage.
  Estalon is told how many photos arrived. It does not look at the pictures yet (Phase 1).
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
- Sessions are changed on purpose when they carry about 8,000 tokens (`&tokens=` changes it), and at 12 minutes at the latest, because the
  voice service ends a session at 15. Hadi's choice, Dec 18: by size, not by time. Higher = more of the exact words kept, and a higher cost per minute.
- To fix in the running log: each new log must keep the earlier decisions, not only list the new ones.
- The web viewer needs a paid hosted browser near Lebanon that shops accept, or a screenshot or link instead. It stays in Phase 3.

## Screens

`screens/` is the clickable design of the call: the 14 Phase 1 panels and two problem states. Plain files, sample data, nothing is sent
anywhere. Open `/estalon-live/screens/`. `data.js` holds the words and the order, `panels.js` the panels, `screens.js` the behaviour.

## Before this ever goes to the main branch

The branch holds small edits to two shared files, the root `worker.js` and `sw.js`. They only let the preview address run the call. They
must not be merged: once this app has its own Worker, put both back. If this folder reaches main, add `estalon-live/` to the root `.assetsignore`.
