// Takes the microphone (any sample rate) and hands out 16 kHz mono PCM in 40 ms pieces, which is what the live voice listens to.
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / 16000; this.pos = 0; this.sum = 0; this.n = 0; this.out = new Int16Array(640); this.k = 0; this.sq = 0; }
  process(inputs) {
    const ch = inputs[0][0], len = ch ? ch.length : 128;
    for (let i = 0; i < len; i++) {
      this.sum += ch ? ch[i] : 0; this.n++; this.pos++;
      if (this.pos >= this.step) {            // average the samples that fall into one 16 kHz sample (a small low-pass)
        this.pos -= this.step; const v = Math.max(-1, Math.min(1, this.sum / this.n)); this.sum = 0; this.n = 0;
        this.out[this.k++] = v * 32767; this.sq += v * v;
        if (this.k === 640) { const b = this.out.slice().buffer; this.port.postMessage({ pcm: b, level: Math.sqrt(this.sq / 640) }, [b]); this.k = 0; this.sq = 0; }
      }
    }
    return true;
  }
}
registerProcessor("mic", Mic);
