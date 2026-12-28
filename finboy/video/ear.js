// The ear of the page: the microphone stays open while a video plays. It notices when a person begins to speak, remembers the exact
// second of the video at that moment, and hands over the sentence when they stop. The sound of the video itself is not a sentence.
const RATE = 16000;

export class Ear {
  /** @param o {began(), said(wav base64), level(0..1), loud(): is the video making sound right now} */
  constructor(o) { this.o = o; this.pre = []; this.bits = []; this.noise = 0.004; this.high = 0; this.quiet = 0; this.on = false; this.muted = false; }
  async open() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    const ctx = this.ctx = new AudioContext(); await ctx.resume(); await ctx.audioWorklet.addModule(new URL("./mic-worklet.js", import.meta.url));
    this.mic = new AudioWorkletNode(ctx, "mic", { numberOfOutputs: 0 }); this.mic.port.onmessage = ({ data }) => this.heard(data.pcm, data.level);
    ctx.createMediaStreamSource(this.stream).connect(this.mic);
  }
  close() { this.stream?.getTracks().forEach((t) => t.stop()); this.ctx?.close().catch(() => {}); this.stream = null; }
  mute(x) { this.muted = x; if (x) this.drop(); this.stream?.getAudioTracks().forEach((t) => (t.enabled = !x)); }
  drop() { this.on = false; this.bits = []; this.high = 0; }
  heard(pcm, level) {
    if (this.muted) return;
    const i16 = new Int16Array(pcm.buffer ?? pcm), ms = i16.length / RATE * 1000, line = Math.max(0.012, this.noise * 3.2) * (this.o.loud() ? 1.8 : 1);
    this.o.level?.(Math.min(1, level * 9));
    if (!this.on) {
      this.pre.push(i16); let n = this.pre.reduce((a, x) => a + x.length, 0); while (n > RATE * 0.6) n -= this.pre.shift().length;   // the first syllable is never lost
      if (level > line) { this.high += ms; if (this.high > 140) { this.on = true; this.quiet = 0; this.long = 0; this.voiced = this.high; this.peak = level; this.bits = this.pre; this.pre = []; this.o.began(); } }
      else { this.high = Math.max(0, this.high - ms); this.noise = this.noise * 0.985 + Math.min(level, 0.03) * 0.015; }
      return;
    }
    this.bits.push(i16); this.long += ms; this.peak = Math.max(this.peak * 0.998, level); if (level > Math.max(line * 0.7, this.peak * 0.16)) { this.quiet = 0; this.voiced += ms; } else this.quiet += ms;
    if (this.quiet > 950 || this.long > 28000) { const b = this.bits, real = this.voiced > 260; this.drop(); if (real) this.o.said(wav(b)); else this.o.nothing?.(); }
  }
}
/** One recording from a button that is held down. */
export async function hold() { let ok; const done = new Promise((r) => (ok = r)), bits = [], e = new Ear({ began() {}, said() {}, loud: () => false }); e.heard = (pcm) => bits.push(new Int16Array(pcm.buffer ?? pcm)); await e.open(); return { stop() { e.close(); ok(bits.reduce((a, x) => a + x.length, 0) > RATE * 0.4 ? wav(bits) : null); return done; } }; }
function wav(list) {
  const n = list.reduce((a, x) => a + x.length, 0), b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  const out = new Int16Array(b, 44); let at = 0; for (const x of list) { out.set(x, at); at += x.length; }
  const u = new Uint8Array(b); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s);
}
