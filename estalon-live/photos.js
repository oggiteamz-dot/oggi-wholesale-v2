// Estalon Live · the person's own photos during a call (Desk #928). The "Add" tile holds a real file button, so one tap opens the phone's photo
// picker. Photos go to the private test storage, three at a time. Where they are shown is up to the panel (see talk() in test.js).
import { server, sleep } from "./live.js";
import { tiles } from "./space.js";

export class Photos {
  constructor({ code, see, back, change, look, paid, facts }) {
    Object.assign(this, { code, see, change, look, paid, facts, list: [], busy: 0, told: 0 });
    const el = this.el = document.createElement("label"), input = document.createElement("input"); el.className = "add"; el.innerHTML = "<b>+</b><span>Add</span>";
    Object.assign(input, { type: "file", multiple: true, accept: "image/*" }); input.setAttribute("aria-label", "Add your photos");
    input.onchange = () => { back(); this.add([...input.files]); input.value = ""; }; input.oncancel = back; el.append(input);
  }
  get up() { return this.list.filter((p) => p.state === "up").length; }
  get failed() { return this.list.filter((p) => p.state === "failed").length; }
  words() { const n = this.list.length; return !n ? "Tap to add" : this.failed ? `${this.failed} did not upload` : this.up < n ? `${this.up} of ${n} uploaded` : `${n} uploaded`; }
  /** Shows as many photos as fit, and always the Add tile. */
  draw(body, size) {
    let box = body.querySelector(".tiles"); if (!box) { body.innerHTML = '<p class="say"></p><div class="tiles"></div>'; box = body.lastChild; box.append(this.el); }
    body.classList.toggle("only", !!(size.small || size.low)); if (size.small || size.low) size = { ...size, h: size.h + 8 };                           // very small: no words, just the tiles
    const say = body.firstChild; say.textContent = this.words(); say.classList.toggle("bad", !!this.failed);
    const n = this.list.length, room = tiles(box, n + 1, { w: size.w, h: size.h - say.offsetHeight - 8 }, size.small ? 5 : 8), shown = room >= n + 1 ? n : Math.max(0, room - 1);
    const want = this.list.slice(0, shown); for (const i of [...box.querySelectorAll("img")]) if (!want.some((p) => p.img === i)) i.remove();
    want.forEach((p) => { p.img.className = p.state === "up" ? "" : "wait"; p.img.alt = `Photo ${this.list.indexOf(p) + 1}. Tap to open it`; p.img.draggable = false; p.img.onclick = () => this.look(this.list.indexOf(p) + 1); if (p.img.parentNode !== box) box.insertBefore(p.img, this.el); });
    this.el.firstChild.textContent = n > shown ? (shown ? `+${n - shown}` : n) : "+";
  }
  add(files) {
    for (const p of this.list) if (p.state === "failed") p.state = "waiting";          // adding again also retries what did not go up
    for (const file of files) { if (file.type && !file.type.startsWith("image/")) continue; const img = new Image(); img.src = URL.createObjectURL(file); this.list.push({ file, img, state: "waiting" }); }
    this.next();
  }
  next() {
    this.change();
    while (this.busy < 3) { const p = this.list.find((x) => x.state === "waiting"); if (!p) break; p.state = "going"; this.busy++; this.send(p).finally(() => { this.busy--; this.next(); }); }
    if (!this.busy && this.list.length && (this.up !== this.told || this.failed)) {      // one note when a batch is finished, not one per photo
      const added = this.list.map((p, i) => ({ p, id: `photo ${i + 1}` })).filter(({ p }) => p.state === "up" && !p.told); this.told = this.up; for (const { p } of added) p.told = true; this.tellSeen(added);
    }
  }
  /** The voice gets to see the new ones, and a few exact words on each are written down for the rest of the call. */
  async tellSeen(added) {
    const ok = added.filter(({ p }) => p.small), blind = added.filter(({ p }) => !p.small).map((x) => x.id), n = added.length;
    const pics = ok.length > 2 ? await sheets(ok.slice(0, 18)) : ok.map(({ p, id }) => ({ id, data: p.small }));
    this.see(`the person added ${n} photo${n === 1 ? "" : "s"}${n ? ` (${added[0].id}${n > 1 ? ` to ${added.at(-1).id}` : ""})` : ""}; ${this.up} uploaded in total${this.failed ? `, ${this.failed} did not upload` : ""}.${blind.length ? ` This phone cannot show ${blind.join(", ")}, so nobody can see it here.` : ""}${ok.length > 2 ? " Here they are together on numbered sheets; look_at shows one sharp." : ok.length ? " Here they are." : ""}`, pics, n > 0);
    for (let i = 0; i < ok.length; i += 6) try { const part = ok.slice(i, i + 6), { looks, usd } = await server(this.code, { do: "look", photos: part.map(({ p, id }) => ({ id, data: p.small })) }); for (const { p, id } of part) p.look = looks[id] || ""; if (ok.length > 2) this.facts?.(part.map(({ p, id }) => `${id}: ${p.look}`).join("\n")); this.paid?.(usd); } catch (e) { console.warn("look", e); }
  }
  /** What is in every photo, in words, for the log. */
  about(most = 400) { return this.list.map((p, i) => p.state === "up" ? `photo ${i + 1}: ${p.look?.slice(0, most) || "(uploaded; call look_at to see it)"}` : "").filter(Boolean).join("\n"); }
  async send(p) {
    p.small ??= await small(p.img).catch(() => null);
    for (let go = 1; go <= 3; go++) try {
      const { url } = await server(this.code, { do: "keep", name: `photo-${p.file.name || "camera.jpg"}`.slice(-80) });
      const r = await fetch(url, { method: "PUT", headers: { "content-type": p.file.type || "image/jpeg" }, body: p.file });
      if (!r.ok) throw new Error(`upload ${r.status}`); p.state = "up"; p.name = new URL(url).pathname.split("/").pop(); return;
    } catch (e) { console.warn("photo", go, e); if (go < 3) await sleep(800 * go); }
    p.state = "failed";
  }
  async settled(max) { const t = performance.now(); while (this.busy && performance.now() - t < max) await sleep(100); }
  remove() { for (const p of this.list) URL.revokeObjectURL(p.img.src); }
}

/** A copy small enough to look at quickly: 1024 px on the long side, as plain base64. */
export async function small(img, most = 1024) {
  await (img.decode?.() ?? Promise.resolve()); const k = Math.min(1, most / Math.max(img.naturalWidth, img.naturalHeight)); if (!(k > 0)) throw new Error("no picture");
  const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", .85).split(",")[1];
}

/** Several photos on one numbered sheet, six at most. One sheet weighs as much as one photo, and everything the voice has seen is paid again at every turn. */
export async function sheets(list) {
  const out = []; for (let i = 0; i < list.length; i += 6) {
    const part = list.slice(i, i + 6), cols = part.length < 4 ? part.length : part.length === 4 ? 2 : 3, rows = Math.ceil(part.length / cols), W = 1536 / cols, H = Math.round(W * 1.2), c = Object.assign(document.createElement("canvas"), { width: 1536, height: H * rows }), g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    part.forEach(({ p, id }, n) => { const x = (n % cols) * W, y = Math.floor(n / cols) * H, w = p.img.naturalWidth, h = p.img.naturalHeight, k = Math.min((W - 12) / w, (H - 12) / h); g.drawImage(p.img, x + (W - w * k) / 2, y + (H - h * k) / 2, w * k, h * k); g.fillStyle = "#0b0b0c"; g.fillRect(x + 12, y + 12, 150, 50); g.fillStyle = "#fff"; g.font = "700 32px sans-serif"; g.fillText(id, x + 24, y + 48); });
    out.push({ id: `sheet with ${part[0].id} to ${part.at(-1).id}`, data: c.toDataURL("image/jpeg", .86).split(",")[1], has: part.map((q) => q.id) });
  } return out;
}
