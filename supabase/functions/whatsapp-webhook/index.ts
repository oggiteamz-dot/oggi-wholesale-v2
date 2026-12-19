/* =====================================================================
   whatsapp-webhook — RETIRED 28 Sep 2026.
   ---------------------------------------------------------------------
   This was the Wholesale v2 (Batch 12) inbound WhatsApp logger. It shared
   the project-wide WHATSAPP_VERIFY_TOKEN with the Lead Pool, so once that
   secret exists it could pass Meta's handshake and swallow the Lead Pool's
   traffic if Meta were pointed here by mistake. No wholesaler had ever
   configured it (0 rows in v2_integration_settings for whatsapp).
   The real WhatsApp webhook is `leadpool-whatsapp`. The original source is
   kept in the Lead Pool repo: supabase/functions/_retired/.
   ===================================================================== */
Deno.serve(() => new Response(
  "Retired. OGGI's WhatsApp webhook is /functions/v1/leadpool-whatsapp.",
  { status: 410, headers: { "Content-Type": "text/plain" } }));
