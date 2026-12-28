# Finboy (Desk #1200, Dec 28 2026)

A separate test copy of Estalon with a voice that works the screen. Placeholder name. `/estalon/`, which clients use, is not touched.

- Copied from `estalon/` on main, commit b3ef866. Own sign-in (`finboy-auth`), own storage (`finboy-app`), own service worker. Only the test store opens (`FINBOY_STORE` in app.js).
- `live.js`: the talk. Tap the circle once, talk, stop talking; it answers and goes on listening. Tap it to interrupt. Typing works too.
- `screen.js`: reads the real screen as numbered lines, and does the acts (go, tap, type, show, scroll).
  **What only a person may tap is decided here** (`forPerson`): send, approve, delete, publish, save, sign out, the plus that sends a product, the camera and the gallery. Those are lit up instead.
- Server: Supabase function `finboy` (source in hadis-desk, `studio/finboy/`). Ear: Gemini Flash. Talker: Claude Sonnet 5.6. Thinker: Claude Opus 5.6. While the Vault has no
  `studio_claude_key`, Gemini stands in; the switch happens by itself within a minute. Voice: Gemini. Limit: $5 a day.
- Videos: the place `#/videos` (folder `video/`, server function `finboy-video`). Product pictures and an idea become a 360p draft, the person watches it and says what to change, a tap changes it, a tap makes it 1080p. Google only for now (`gemini-omni-1.2-flash`). Every button with a price waits for a person's finger. $10 a day at most.
- Not here yet: pictures seen by the talking brain, other video makers (fal, Seedance), Soniox and ElevenLabs.
