// Estalon Live · the side log, the phone's half (Desk #928, Hadi's design, Dec 20 2026). After every exchange the new sentences go to the server, which
// files them by subject. The voice never reads the whole call: a new session gets the log, and a subject that was put away comes back when it is mentioned.
import { server } from "./live.js";

export class SideLog {
  /** @param o {code, name, record: () => [{who, text, at}], things: () => [{key, text, state}], change, paid, back: (text) => void, trouble} */
  constructor(o) { this.o = { things: () => [], change() {}, paid() {}, back() {}, trouble() {}, ...o }; this.call = crypto.randomUUID(); this.sent = 0; this.cards = []; this.rules = []; this.tokens = 0; this.open = new Set(); this.usd = 0; }
  get who() { return { side: this.o.name, call: this.call }; }
  /** What was said up to the last answer of Estalon goes out; a sentence of the person that has no answer yet waits for it. */
  feed(all = false) {
    const r = this.o.record(); let to = all ? r.length : r.findLastIndex((x) => x.who === "estalon") + 1; const things = JSON.stringify(this.o.things()); if (to <= this.sent) { if (things === this.told) return; to = this.sent; }
    for (let i = this.sent; i < to; i++) r[i].sealed = true; this.want = to; this.run();
  }
  async run() {
    if (this.busy) return; this.busy = true;
    while (this.want != null) {
      const to = this.want, from = this.sent, list = this.o.things(); this.want = null;
      try {
        const r = await server(this.o.code, { do: "side", ...this.who, lines: this.o.record().slice(from, to).map((x, k) => ({ i: from + k, who: x.who, text: x.text, at: x.at })), things: list });
        this.sent = to; this.told = JSON.stringify(list); this.cards = r.cards; this.rules = r.rules; this.tokens = r.tokens; this.fails = 0; if (r.usd) { this.usd += r.usd; this.o.paid(r.usd); }
        for (const b of r.back ?? []) if (!this.open.has(b.id)) { this.open.add(b.id); this.o.back(b.text); } this.o.change();
      } catch (e) { this.o.trouble(String(e.message || e)); this.fails = (this.fails || 0) + 1; break; }                          // nothing is lost: the same sentences go out again with the next ones
    }
    this.busy = false; if (this.want != null && !this.fails) this.run();
  }
  async idle(max) { const t = performance.now(); while ((this.busy || this.want != null) && !this.fails && performance.now() - t < max) await new Promise((ok) => setTimeout(ok, 40)); }
  async subject(which) { const r = await server(this.o.code, { do: "subject", ...this.who, which: String(which ?? "") }); if (r.id) { this.open.add(r.id); this.cards = r.cards; this.o.change(); } return r.text; }
  async find(words) { return (await server(this.o.code, { do: "find", ...this.who, words: String(words ?? "") })).text; }
  /** A new session starts with the log as it is now. */
  fresh(log) { if (log) { this.cards = log.cards; this.rules = log.rules; this.tokens = log.tokens; } this.open = new Set(this.cards.filter((c) => c.on).map((c) => c.id)); this.o.change(); }
}
