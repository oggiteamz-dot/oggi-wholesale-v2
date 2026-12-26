// Estalon — many photos in one zip, made on the phone (Desk #1141). Nothing is packed smaller: a photo is that already. One photo at a time goes through
// the memory; the finished parts are kept by the browser, so 200 photos work on a phone too.
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const le = (list) => { const size = list.reduce((a, [, n]) => a + n, 0), v = new DataView(new ArrayBuffer(size)); let at = 0; for (const [x, n] of list) { if (n === 2) v.setUint16(at, x, true); else v.setUint32(at, x, true); at += n; } return v.buffer; };

/** files: [{ url, name }]. each(done, all) after every photo. A photo that does not come is left out and counted. */
export async function zipOf(files, each = () => {}) {
  const parts = [], list = [], used = new Set(); let at = 0, lost = 0, done = 0;
  const d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), day = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const get = async (f) => { for (let i = 0; i < 3; i++) { try { const r = await fetch(f.url); if (r.ok) return await r.blob(); } catch { /* again */ } await new Promise((ok) => setTimeout(ok, 700 * (i + 1))); } return null; };
  const waiting = files.slice(0, 3).map(get);      // three on their way, packed in their order
  for (let i = 0; i < files.length; i++) {
    if (i + 3 < files.length) waiting.push(waiting[i].then(() => get(files[i + 3])));
    const blob = await waiting[i]; waiting[i] = null; each(++done, files.length);
    if (!blob) { lost++; continue; }
    let name = files[i].name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-"), n = 2;
    while (used.has(name.toLowerCase())) name = files[i].name.replace(/(\.\w+)?$/, (x) => ` (${n})${x}`), n++;
    used.add(name.toLowerCase());
    const bytes = new TextEncoder().encode(name), sum = crc(new Uint8Array(await blob.arrayBuffer())), head = [[20, 2], [0x800, 2], [0, 2], [time, 2], [day, 2], [sum, 4], [blob.size, 4], [blob.size, 4], [bytes.length, 2], [0, 2]];
    parts.push(le([[0x04034b50, 4], ...head]), bytes, blob);
    list.push(le([[0x02014b50, 4], [20, 2], ...head, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), bytes);
    at += 30 + bytes.length + blob.size;
  }
  const size = list.reduce((a, x) => a + x.byteLength, 0), count = files.length - lost;
  return { lost, blob: new Blob([...parts, ...list, le([[0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [size, 4], [at, 4], [0, 2]])], { type: "application/zip" }) };
}
export function save(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
