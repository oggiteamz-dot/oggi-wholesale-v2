// Estalon Live: serves the files of this folder and sets the safety headers. No keys and no private text here: they live in the
// Supabase function "estalon-live". The page may talk to our own server and, with a short-lived key, straight to the voice service.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' https: data: blob:",   // the search panel shows pictures from any site
  "media-src 'self' https://olaipgdckbgjediddloj.supabase.co blob:",
  "font-src 'self'",
  "connect-src 'self' https://olaipgdckbgjediddloj.supabase.co wss://generativelanguage.googleapis.com",
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'",
].join("; ");

export default {
  async fetch(request, env) {
    const r = await env.ASSETS.fetch(request), out = new Response(r.body, r);
    out.headers.set("Content-Security-Policy", CSP);
    out.headers.set("X-Content-Type-Options", "nosniff");
    out.headers.set("Referrer-Policy", "no-referrer");
    out.headers.set("Permissions-Policy", "geolocation=(), camera=(self), microphone=(self)");
    return out;
  },
};
