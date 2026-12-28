// Finds the exact seconds where the picture cuts. Tiny copies of ten frames a second are compared; a cut is a jump that stands out from its neighbours.
// The AI that describes the shots is told these seconds, because on its own it is up to a second off.
export async function cuts(url, tell) {
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.crossOrigin = "anonymous"; v.preload = "auto"; v.src = url;
  await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error("This video can't be opened here")); v.load(); setTimeout(() => no(new Error("The video took too long to open")), 30000); });
  const L = v.duration, step = L > 90 ? 0.2 : 0.1, W = 24, H = 42, c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d", { willReadFrequently: true });
  const d = [], ts = []; let was = null;
  for (let t = 0; t < L - 0.02; t += step) {
    await new Promise((ok) => { v.onseeked = ok; v.currentTime = Math.min(t + 0.001, L - 0.01); setTimeout(ok, 1500); });
    g.drawImage(v, 0, 0, W, H); const p = g.getImageData(0, 0, W, H).data; let s = 0; if (was) for (let i = 0; i < p.length; i += 4) s += Math.abs(p[i] - was[i]) + Math.abs(p[i + 1] - was[i + 1]) + Math.abs(p[i + 2] - was[i + 2]);
    d.push(s / (W * H * 3)); ts.push(t); was = p; tell?.(t / L);
  }
  v.removeAttribute("src"); v.load();
  return { length: L, cuts: pick(d, ts, step) };
}
export function pick(d, ts, step) {
  const out = []; for (let i = 1; i < d.length; i++) { const near = [...d.slice(Math.max(0, i - 5), i), ...d.slice(i + 1, i + 6)].sort((a, b) => a - b), m = near[near.length >> 1] || 0; if (d[i] > 14 && d[i] > 2.2 * m + 4 && d[i] >= Math.max(d[i - 1], d[i + 1] ?? 0)) out.push(+(ts[i] - step / 2).toFixed(2)); }
  return out;
}
