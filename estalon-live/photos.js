// Estalon Live · the person's own photos during a call (Desk #928).
// The panels of this test page are a drawing, and a drawing cannot open the phone's photo picker. So a real, invisible file button lies
// exactly over the drawn "Your photos" card, only while that card is on screen. Photos go to the private test storage, three at a time.
import { server, sleep } from "./live.js";

export class Photos {
  constructor({ code, note, back }) {
    Object.assign(this, { code, note, list: [], busy: 0, told: 0 });
    const el = this.el = document.createElement("label"), input = this.input = document.createElement("input"); el.id = "pick"; el.hidden = true;
    Object.assign(input, { type: "file", multiple: true, accept: "image/*" }); input.setAttribute("aria-label", "Add your photos");
    input.onchange = () => { back(); this.add([...input.files]); input.value = ""; }; input.oncancel = back;
    el.append(input); document.body.append(el);
  }
  get up() { return this.list.filter((p) => p.state === "up").length; }
  get failed() { return this.list.filter((p) => p.state === "failed").length; }
  words() { const n = this.list.length; return !n ? "Tap to add" : this.failed ? `${this.failed} did not upload` : this.up < n ? `${this.up} of ${n} uploaded` : `${n} uploaded`; }
  /** Puts the button on the card. `at` is in the drawing's own measure; the drawing is fitted inside its element. */
  place(at, canvas) {
    this.el.hidden = !at; if (!at) return;
    const b = canvas.getBoundingClientRect(), k = Math.min(b.width / canvas.width, b.height / canvas.height), x = b.left + (b.width - canvas.width * k) / 2, y = b.top + (b.height - canvas.height * k) / 2;
    Object.assign(this.el.style, { left: `${x + at.x * k}px`, top: `${y + at.y * k}px`, width: `${at.w * k}px`, height: `${at.h * k}px` });
  }
  add(files) {
    for (const p of this.list) if (p.state === "failed") p.state = "waiting";          // adding again also retries what did not go up
    for (const file of files) { if (file.type && !file.type.startsWith("image/")) continue; const img = new Image(); img.src = URL.createObjectURL(file); this.list.push({ file, img, state: "waiting" }); }
    this.next();
  }
  next() {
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
  remove() { this.el.remove(); for (const p of this.list) URL.revokeObjectURL(p.img.src); }
}
