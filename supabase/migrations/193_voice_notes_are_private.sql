-- 193 — VOICE NOTES ARE PRIVATE   (Wholesale V3 · C0, Desk #997, 19 Dec 2026)
-- Run after the app that asks the voice-note function for an address is live (js/components/voice-note.js).
-- Recording is unchanged: a ticket from v2_voice_ticket, one upload, 6 MB, sound only. Listening goes through the voice-note function.
-- Undo: update storage.buckets set public = true where id = 'v2-order-voice';
update storage.buckets set public = false where id = 'v2-order-voice';
