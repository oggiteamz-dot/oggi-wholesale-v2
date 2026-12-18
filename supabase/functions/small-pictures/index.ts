// small-pictures — one small, sharp copy of every product picture, made once (Desk #944, 18 Dec 2026; migration 178).
//
// The automatic route saves 2 MB JPEGs. A tile on a phone needs 800 px of that: about 40 KB. So every picture in
// v2-product-img gets three WebP copies, 240 (thumbnails), 800 (tiles) and 1400 (item page), kept beside it as
//     _s/<width>/<path of the original>.webp
// js/lib/pics.js builds that address from the original's; a copy that is not there yet falls back to the original.
//
// Made here and saved, NOT resized on the fly: Supabase charges for on-the-fly resizing per picture per month.
// The original is never altered. If it was saved with "no-cache" it is saved again, byte for byte, with a year.
//
// It takes no instructions from the caller: it asks the database what is missing and makes that. So a stranger calling
// it can only finish work that was waiting anyway.
import decodeJpeg, { init as initJpeg } from "npm:@jsquash/jpeg@1.6.0/decode.js";
import decodePng, { init as initPng } from "npm:@jsquash/png@3.1.1/decode.js";
import decodeWebp, { init as initWebpDec } from "npm:@jsquash/webp@1.5.0/decode.js";
import encodeWebp, { init as initWebpEnc } from "npm:@jsquash/webp@1.5.0/encode.js";
import resize, { initResize } from "npm:@jsquash/resize@2.1.1";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BUCKET = "v2-product-img";
const SIZES = [1400, 800, 240];
const QUALITY: Record<number, number> = { 1400: 82, 800: 82, 240: 80 };
const YEAR = "max-age=31536000";
const auth = { Authorization: `Bearer ${KEY}`, apikey: KEY };

const cdn = (p: string) => fetch(`https://cdn.jsdelivr.net/npm/${p}`).then((r) => { if (!r.ok) throw new Error(`${p} ${r.status}`); return r.arrayBuffer(); }).then((b) => WebAssembly.compile(b));
const once: Record<string, Promise<unknown>> = {};
const ready = (k: string, f: () => Promise<unknown>) => (once[k] ||= f().catch((e) => { delete once[k]; throw e; }));
const load = {
  jpeg: () => ready("j", async () => initJpeg(await cdn("@jsquash/jpeg@1.6.0/codec/dec/mozjpeg_dec.wasm"))),
  png: () => ready("p", async () => initPng(await cdn("@jsquash/png@3.1.1/codec/pkg/squoosh_png_bg.wasm"))),
  webp: () => ready("w", async () => initWebpDec(await cdn("@jsquash/webp@1.5.0/codec/dec/webp_dec.wasm"))),
  out: () => ready("o", async () => initWebpEnc(await cdn("@jsquash/webp@1.5.0/codec/enc/webp_enc_simd.wasm"))),
  size: () => ready("s", async () => initResize(await cdn("@jsquash/resize@2.1.1/lib/resize/pkg/squoosh_resize_bg.wasm"))),
};

const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");
const rpc = async (fn: string, args: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: "POST", headers: { ...auth, "content-type": "application/json", "content-profile": "wholesale_v2" }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn} ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
};
const put = async (path: string, body: ArrayBuffer | Uint8Array, mime: string) => {
  const r = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${enc(path)}`, { method: "POST", headers: { ...auth, "content-type": mime, "cache-control": YEAR, "x-upsert": "true" }, body });
  if (!r.ok) throw new Error(`save ${path} ${r.status} ${await r.text()}`);
  await r.body?.cancel();
};

async function make(job: { path: string; mime: string; cache: string }) {
  const r = await fetch(`${URL_}/storage/v1/object/${BUCKET}/${enc(job.path)}`, { headers: auth });
  if (!r.ok) throw new Error(`read ${r.status}`);
  const bytes = await r.arrayBuffer();
  const u = new Uint8Array(bytes);
  // what the file IS, not what it says it is
  const kind = u[0] === 0xff && u[1] === 0xd8 ? "jpeg" : u[0] === 0x89 && u[1] === 0x50 ? "png" : u[0] === 0x52 && u[8] === 0x57 ? "webp" : "";
  if (!kind) throw new Error("not a jpeg, png or webp");
  await Promise.all([load[kind as "jpeg"](), load.out(), load.size()]);
  const full = kind === "jpeg" ? await decodeJpeg(bytes.slice(0), { preserveOrientation: true }) : kind === "png" ? await decodePng(bytes.slice(0)) : await decodeWebp(bytes.slice(0));
  if (!full) throw new Error("could not be read");
  let from = full as ImageData;
  for (const w of SIZES) {
    // each size is made from the one before it, which is four times less work and looks the same; never made bigger
    if (w < from.width) from = await resize(from, { width: w, height: Math.max(1, Math.round(full.height * w / full.width)), method: "lanczos3", linearRGB: false, premultiply: kind !== "jpeg" });
    await put(`_s/${w}/${job.path}.webp`, await encodeWebp(from, { quality: QUALITY[w], method: 2 }), "image/webp");
  }
  if (/no-cache/.test(job.cache || "")) await put(job.path, bytes, job.mime);
}

Deno.serve(async () => {
  const done: unknown[] = [];
  let jobs: { path: string; mime: string; cache: string; gone: boolean }[] = [];
  try { jobs = (await rpc("v2__small_pictures_claim", { p_n: 1 })) || []; } catch (e) { return Response.json({ ok: false, error: String(e) }, { status: 500 }); }
  for (const job of jobs) {
    let error: string | null = null;
    const t = Date.now();
    try {
      if (job.gone) {
        const r = await fetch(`${URL_}/storage/v1/object/${BUCKET}`, { method: "DELETE", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ prefixes: SIZES.map((w) => `_s/${w}/${job.path}.webp`) }) });
        if (!r.ok) throw new Error(`delete ${r.status}`);
        await r.body?.cancel();
      } else await make(job);
    } catch (e) { error = String((e as Error)?.message || e).slice(0, 300); }
    await rpc("v2__small_pictures_done", { p_path: job.path, p_error: error });
    done.push({ path: job.path, error, ms: Date.now() - t });
  }
  return Response.json({ ok: true, done });
});
