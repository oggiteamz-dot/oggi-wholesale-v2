// Estalon Live · pictures made inside the call (Desk #928). The voice can only PUT THE CARD on the screen: what it understood, the photos, the price.
// Only a finger on the button sends the order to the server. The finished picture opens as a panel of its own, whole, never cut.
import { server, sleep } from "./live.js";
import { small } from "./photos.js";

const el = (tag, o = {}, ...kids) => { const e = Object.assign(document.createElement(tag), o); e.append(...kids); return e; };
export const money = (usd) => (usd < 1 ? `${Math.max(1, Math.round(usd * 100))}¢` : `$${usd.toFixed(2)}`);

/** The engine's frame nearest to a photo's own shape. */
const near = (img) => ["1:1", "3:4", "4:5", "9:16", "16:9", "4:3"].map((s) => { const [w, h] = s.split(":"); return [Math.abs(Math.log(w / h / (img.naturalWidth / img.naturalHeight))), s]; }).sort((a, b) => a[0] - b[0])[0][1];

export class Pictures {
  /** @param o {code, photo: (id) => {img, name} | null, open, close, paint, tell, see, paid, context: () => {decisions, style}} */
  constructor(o) { Object.assign(this, o); this.list = []; this.card = null; this.prices = { picture: .08, change: .07 }; this.call = crypto.randomUUID(); }
  get(id) { return this.list[Number(String(id).slice(8)) - 1]; }
  get busy() { return this.list.filter((p) => p.state === "making").length; }

  // ---------- the card ----------
  /** A new card takes the place of an old one. Nothing has started yet, and the voice is told so in plain words. */
  propose(a) {
    const photos = [], no = []; for (const x of a.photos ?? []) { const p = this.photo(x.photo); if (p?.name) photos.push({ id: p.id, name: p.name, use: x.use ?? "", img: p.img }); else no.push(x.photo); }
    if (no.length) return `The card was not shown: ${no.join(", ")} is not there or not uploaded yet. Use only photos that are there.`;
    if (!a.idea?.trim()) return "The card was not shown: the idea is empty.";
    this.card = { ...a, photos, price: this.prices.picture, at: performance.now(), tap: crypto.randomUUID() }; this.open("approve"); this.paint("approve");
    return `The card is on the screen: what you understood, ${photos.length} photo${photos.length === 1 ? "" : "s"}, the price (about ${Math.round(this.card.price * 100)} cents) and the button. NOTHING has started. Only their tap on the button starts it.`;
  }
  /** A change to one picture (or one of their photos): the same card, with that picture on it, marks included. The result is a new picture, the old one stays. */
  change(a) {
    const b = this.photo(a.picture); if (!b) return `The card was not shown: there is no finished ${a.picture}. ${this.list.length ? `There are: ${this.list.map((p) => `${p.id} (${p.state})`).join(", ")}.` : "No picture was made yet."}`;
    if (!a.change?.trim()) return "The card was not shown: say what should change.";
    const marked = a.use_marks !== false && this.pen.has(b.id), from = this.get(b.id), refs = (from?.c.photos ?? []).filter((p) => p.id !== b.id), more = (a.photos ?? []).map((x) => ({ ...this.photo(x.photo), use: x.use ?? "" })).filter((p) => p.name);
    const photos = [...more.map(({ id, name, use, img }) => ({ id, name, use, img })), ...refs.filter((p) => !more.some((m) => m.id === p.id))].slice(0, 6);
    const face = Object.assign(new Image(), { src: marked ? `data:image/jpeg;base64,${this.pen.copy(b.id, b.img, 500)}` : b.img.src });
    this.card = { kind: "change", label: "Change the picture", read_back: a.read_back, idea: a.change, shape: from?.c.shape ?? near(b.img), base: b, marked, where: marked ? this.pen.where(b.id) : "", photos, show: [{ id: b.id, img: face }], price: this.prices.change, at: performance.now(), tap: crypto.randomUUID() }; this.open("approve"); this.paint("approve");
    return `The card is on the screen: the change to ${b.id}${marked ? " at the place they marked" : ""}, the price (about ${Math.round(this.card.price * 100)} cents) and the button. NOTHING has started. Only their tap on the button starts it.`;
  }
  drop() { this.card = null; }
  drawCard(body, size) {
    const c = this.card; if (!c) return body.replaceChildren(); const price = money(c.price);
    if (size.small) return body.replaceChildren(el("b", { className: "big", textContent: price }), el("span", { className: "word", textContent: "Open" }));
    if (body.card === c && body.firstChild) return this.fitCard(body);
    body.card = c; const go = el("button", { className: "go", type: "button" }, el("b", { textContent: c.label ?? "Make the picture" }), el("span", { textContent: `about ${price}` })), not = el("button", { className: "not", type: "button", textContent: "Not now" });
    go.onclick = () => { if (performance.now() - c.at < 500 || this.card !== c) return; this.go(c); };                       // a card that jumped under a moving finger is not an approval
    not.onclick = () => { if (this.card !== c) return; this.drop(); this.close("approve"); this.tell("the person tapped Not now; the card is gone and nothing was started"); };
    body.replaceChildren(el("div", { className: "ask" }, el("p", { className: "read", textContent: c.read_back || c.idea, dir: "auto" }), el("div", { className: c.show ? "with one" : "with" }, ...(c.show ?? c.photos).map((p) => el("img", { src: p.img.src, alt: p.id, draggable: false })), ...(c.show ? [] : [el("i", { textContent: c.shape ?? "3:4" })]))), el("div", { className: "yes" }, go, not)); this.fitCard(body);
  }
  /** The button is always whole. The words get smaller first, then the photos step aside. */
  fitCard(body) { const a = body.querySelector(".ask"), read = a?.firstChild; if (!a) return; a.lastChild.hidden = false; read.style.fontSize = ""; const over = () => a.scrollHeight > a.clientHeight + 1; if (over()) read.style.fontSize = "15px"; if (over()) a.lastChild.hidden = true; if (over()) read.style.fontSize = "13px"; }

  // ---------- making ----------
  async go(c) {
    this.drop(); this.close("approve"); this.pen.stop(); const n = this.list.length + 1, id = `picture ${n}`, p = { n, id, c, state: "making", step: "planning", since: performance.now() }; this.list.push(p); this.open(id, c.base?.id); this.paint(id);
    const { decisions, style } = this.context();
    try {
      let mark; if (c.marked) { const { url } = await server(this.code, { do: "keep", name: "marked.jpg" }), body = new Blob([Uint8Array.from(atob(this.pen.copy(c.base.id, c.base.img, 1536)), (x) => x.charCodeAt(0))], { type: "image/jpeg" }), up = await fetch(url, { method: "PUT", headers: { "content-type": "image/jpeg" }, body }); if (!up.ok) throw new Error("the drawing did not go up"); mark = new URL(url).pathname.split("/").pop(); this.pen.clear(c.base.id); }
      const order = { do: "picture", kind: c.kind ?? "new", base: c.base?.name, mark, where: c.where, tap: c.tap, call: this.call, n, quoted: c.price, ask: { idea: c.idea, read_back: c.read_back, shape: c.shape, photos: c.photos.map(({ id, name, use }) => ({ id, name, use })), decisions, style } }; let r; for (let go = 1; !r; go++) try { r = await server(this.code, order); } catch (e) { if (go > 2 || !/fetch|network/i.test(String(e.message))) throw e; await sleep(1200 * go); }    // the same tap can never start two
      p.key = r.id; this.tell(`the person tapped the button: ${id} is being made now, ${c.base ? `it is ${c.base.id} with the change, ` : ""}it takes about half a minute. It is not ready yet; you will be told`); await this.follow(p);
    } catch (e) { this.lost(p, e.message === "too_many_today" ? "today's limit for test pictures is reached" : String(e.message || e)); }
  }
  async follow(p) {
    let miss = 0; for (;;) {
      await sleep(p.step === "drawing" ? 1200 : 1800); let s; try { s = (await server(this.code, { do: "pictures", ids: [p.key] })).pictures[0]; miss = 0; } catch (e) { if (++miss > 8) throw e; continue; }
      if (!s) throw new Error("the order is not there"); p.step = s.status; this.paint(p.id);
      if (s.status === "failed") { if (s.usd) this.paid(s.usd); return this.lost(p, s.why); }
      if (s.status === "done") return this.ready(p, s);
    }
  }
  async ready(p, s) {
    const img = Object.assign(new Image(), { crossOrigin: "anonymous", src: s.url }); await img.decode();
    Object.assign(p, { img, url: s.url, name: s.name, usd: s.usd, seconds: s.seconds, state: "ready", small: await small(img).catch(() => null) }); this.paid(s.usd); this.paint(p.id); this.open(p.id);
    this.see(`${p.id} is ready and on the screen, in front of the person. It took ${Math.round(s.seconds)} seconds. Here it is. Say in one short sentence what you honestly see; if something they asked for is wrong or missing, say that first.`, p.small ? [{ id: p.id, data: p.small }] : [], true);
  }
  lost(p, why) { console.error("picture", why); p.state = "failed"; p.why = why; this.paint(p.id); this.tell(`${p.id} did not work, there is no picture (${String(why).slice(0, 120)}). Say so plainly and offer to try again`); }

  draw(body, p, size) {
    if (!p) return; if (p.state === "ready") { if (body.firstChild?.src !== p.img.src) body.replaceChildren(el("img", { src: p.img.src, alt: p.c.read_back || "", draggable: false })); body.classList.remove("wait"); this.pen.dress(p.id, body, p.img, size); return; }
    const t = Math.round((performance.now() - p.since) / 1000), words = p.state === "failed" ? "This one did not work" : p.step === "drawing" ? "Taking the picture" : "Planning the shot"; body.classList.toggle("wait", p.state !== "failed");
    body.replaceChildren(el("div", { className: "making" }, el("b", { textContent: p.state === "failed" ? "!" : `${t}s` }), ...(size.small ? [] : [el("span", { textContent: words })])));
  }
  /** Every picture in words, for the log. */
  about() { return this.list.map((p) => `${p.id}: ${{ ready: "made and shown", making: "is being made right now, not ready", failed: "did not work, there is no picture" }[p.state]}. ${p.c.base ? `It is ${p.c.base.id} with this change: ` : "It was asked as: "}${p.c.idea}`).join("\n"); }
  async settled(max) { const t = performance.now(); while (this.busy && performance.now() - t < max) await sleep(200); }
}
