// Echo guard (Phase 0, test 2). The phone's own echo cancelling removes almost everything, but short scraps get through (up to a quarter of
// a second). While the phone is making sound, the microphone is passed on only when somebody really talks over it: sound that lasts.
// The 0.8 second before that moment is kept and sent too, so the first word is never lost.
const FRAME = 40, KEEP = 20, LOOK = 15, NEED = 8, LOUD = 0.0126, TAIL = 1200;   // ms, frames, frames, frames, level (-38 dB), ms. Leaks reached 6 of 15 at worst
export class Guard {
  constructor() { this.past = []; this.openUntil = 0; this.t = 0; }
  /** One 40 ms piece in, the pieces to send out. `playing` = the phone is making sound now. */
  pass(pcm, level, playing) {
    this.t += FRAME; this.past.push({ pcm, level }); if (this.past.length > KEEP) this.past.shift();
    if (!playing && this.t >= this.openUntil - TAIL) { this.was = false; return { send: [pcm] }; }
    if (this.t < this.openUntil) { if (level > LOUD) this.openUntil = this.t + TAIL; return { send: [pcm], over: true }; }
    if (this.past.slice(-LOOK).filter((f) => f.level > LOUD).length >= NEED) { this.openUntil = this.t + TAIL; const send = this.past.map((f) => f.pcm); this.past = []; return { send, over: true, began: true }; }
    return { send: [new ArrayBuffer(pcm.byteLength)] };                     // silence, so the voice knows nobody is speaking
  }
}
