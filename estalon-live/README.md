# Estalon Live (Estalon Creators, Desk #928)

The new Estalon for designers and social media people: a voice call that opens and closes the right panel as the talk moves.
**Completely separate from the Estalon that clients use today** (`/estalon/`): its own Worker and address (`estalon-live`), its own server
function (`estalon-live`), its own database schema (`estalon_live`) and its own private storage (`estalon-live`). It never writes to the live one.

Phase 0 = five proof tests, on the Hadi Test Store only. This page is a throwaway test page, not the design.

- `live.js` the call: microphone, live session, change of session, recorder. `test.js` the tests and the picture.
- The phone talks straight to the voice service with a key that lives for minutes. The server makes it (`do: "token"`).
- **This repo is public.** The instructions, the tools and the keys are in the server function (source: the private `hadis-desk` repo,
  `studio/estalon-live/`). Never copy them here.
- The page opens with a private test link (`/#code=...`). The code is never in this repo.
- The call microphone has echo cancelling ON. The voice-note recorder of the other Estalon keeps it OFF on purpose. Do not merge them.
