// Estalon Live · the person's own photos during a call (Desk #928). The "Add" tile holds a real file button, so one tap opens the phone's photo
// picker. Photos go to the private test storage, three at a time. Where they are shown is up to the panel (see talk() in test.js).
import { server, sleep } from "./live.js";
import { tiles } from "./space.js";

export class Photos {
  constructor({ code, note, back, change, look }) {
    Object.assign(this, { code, note, change, look, list: [], busy: 0, told: 0 });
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
      const added = this.up - this.told; this.told = this.up;
      this.note(`the person added ${added} photo${added === 1 ? "" : "s"}; ${this.up} uploaded in total${this.failed ? `, ${this.failed} did not upload` : ""}. You know the count only, you cannot see the pictures yet`);
    }
  }
  async send(p) {
    for (let go = 1; go <= 3; go++) try {
      const { url } = await server(this.code, { do: "keep", name: `photo-${p.file.name || "camera.jpg"}`.slice(-80) });
      const r = await fetch(url, { method: "PUT", headers: { "content-type": p.file.type || "image/jpeg" }, body: p.file });
      if (!r.ok) throw new Error(`upload ${r.status}`); p.state = "up"; return;
    } catch (e) { console.warn("photo", go, e); if (go < 3) await sleep(800 * go); }
    p.state = "failed";
  }
  async settled(max) { const t = performance.now(); while (this.busy && performance.now() - t < max) await sleep(100); }
  remove() { for (const p of this.list) URL.revokeObjectURL(p.img.src); }
}
