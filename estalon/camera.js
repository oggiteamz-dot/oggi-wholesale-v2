// Estalon's own camera (Desk #860, Dec 16 2026): stays open, so many photos can be taken one after another, then Done.
// Same screen on Samsung / Android (Chrome, Samsung Internet) and iPhone / iPad (Safari, home-screen app).
// A phone that refuses or has no web camera gets its own camera app instead (useOwn), one photo at a time.
const IC = {
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M13 2L5 13.5h6L10 22l9-12h-6.5z"/></svg>',
};
export const hasCamera = () => !!(window.isSecureContext && navigator.mediaDevices?.getUserMedia);

let open = null;                // only one camera at a time
export function openCamera({ h, room, onShot, useOwn }) {
  if (open) return;
  let stream = null, starting = null, again = false, busy = false, shots = 0, closed = false, torch = false, thumbUrl = null;

  const video = h("video", { playsinline: true, muted: true, autoplay: true, "aria-label": "Camera" });
  video.muted = true;                                  // iPhone plays inline only when the property is set too
  const msg = h("div", { class: "cam-msg" }, "Opening the camera…");
  const blink = h("div", { class: "cam-blink" });
  const thumb = h("div", { class: "cam-thumb" });
  const count = h("div", { class: "cam-count", role: "status" });
  const light = h("button", { class: "cam-ic", type: "button", "aria-label": "Light", "aria-pressed": "false", html: IC.bolt, hidden: true, onclick: toggleLight });
  const shutter = h("button", { class: "cam-shot", type: "button", "aria-label": "Take photo", disabled: true, onclick: shoot });
  const done = h("button", { class: "cam-done", type: "button", onclick: () => close() }, "Done");
  const box = h("div", { class: "cam", role: "dialog", "aria-modal": "true", "aria-label": "Take photos" },
    h("div", { class: "cam-top" }, h("button", { class: "cam-ic", type: "button", "aria-label": "Close camera", html: IC.x, onclick: () => close() }), count, light),
    h("div", { class: "cam-view" }, video, blink, msg),
    h("div", { class: "cam-bar" }, thumb, shutter, done));

  const paint = () => {
    count.textContent = shots ? `${shots} taken` : "";
    if (room() <= 0) { shutter.disabled = true; say("That's the most photos for one product. Tap Done."); }
  };
  function say(text, ...more) { msg.replaceChildren(...(text ? [h("p", {}, text), ...more] : [])); msg.hidden = !text; }

  async function start() {
    if (closed || stream || starting) return;
    starting = (async () => {
      // uploads are kept at 2048 px on the long side, so this is all the detail that is used
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1920 } } });
      if (closed || document.hidden) { s.getTracks().forEach((t) => t.stop()); again = true; return; }
      stream = s;
      const track = s.getVideoTracks()[0];
      track.addEventListener("ended", () => { if (stream === s) { stop(); if (!document.hidden) start(); } });
      video.srcObject = s;
      await video.play().catch(() => {});
      if (!video.videoWidth) await new Promise((ok) => { video.addEventListener("loadeddata", ok, { once: true }); setTimeout(ok, 4000); });
      if (closed || stream !== s) return;
      light.hidden = !track.getCapabilities?.().torch;
      say(""); shutter.disabled = false; paint();
    })();
    try { await starting; } catch (e) { if (!closed) failed(e); } finally { starting = null; if (again) { again = false; if (!document.hidden) start(); } }
  }
  function stop() {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null; video.srcObject = null; shutter.disabled = true;
    torch = false; light.hidden = true; light.setAttribute("aria-pressed", "false");
  }
  function failed(e) {
    stop();
    const blocked = e?.name === "NotAllowedError" || e?.name === "SecurityError";
    say(blocked ? "Estalon isn't allowed to use the camera. Allow it in the phone's settings, or use the phone's own camera." : "The camera didn't open here. Use the phone's own camera.",
      h("button", { class: "cam-own", type: "button", onclick: () => { close(); useOwn(); } }, "Open phone camera"));
  }
  async function toggleLight() {
    const t = stream?.getVideoTracks()[0];
    if (!t) return;
    try { await t.applyConstraints({ advanced: [{ torch: !torch }] }); torch = !torch; light.setAttribute("aria-pressed", String(torch)); } catch { light.hidden = true; }
  }
  // the frame on the screen at the tap: instant, upright on both phones, same picture as the preview
  async function shoot() {
    if (busy || !stream || room() <= 0 || !video.videoWidth) return;
    busy = true;
    try {
      const c = document.createElement("canvas");
      c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext("2d").drawImage(video, 0, 0);
      blink.classList.remove("go"); void blink.offsetWidth; blink.classList.add("go");
      navigator.vibrate?.(12);
      const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", .95));
      c.width = c.height = 0;                          // iPhone keeps canvas memory until it is emptied
      if (!b) throw new Error("empty photo");
      onShot(new File([b], `photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
      shots++;
      if (thumbUrl) URL.revokeObjectURL(thumbUrl);
      thumbUrl = URL.createObjectURL(b);
      thumb.replaceChildren(h("img", { src: thumbUrl, alt: "Last photo" }));
    } catch { count.textContent = "That one didn't save, try again"; busy = false; return; }
    busy = false;
    paint();
  }
  const onHide = () => { if (document.hidden) stop(); else start(); };     // a call or another app takes the camera: give it back, then reopen
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const onBack = () => close(true);                                        // Android's Back closes the camera, not the app
  function close(fromBack) {
    if (closed) return;
    closed = true; open = null;
    stop();
    document.removeEventListener("visibilitychange", onHide);
    document.removeEventListener("keydown", onKey);
    removeEventListener("popstate", onBack);
    if (fromBack !== true && history.state?.estalonCam) history.back();
    document.documentElement.classList.remove("cam-on");
    if (thumbUrl) URL.revokeObjectURL(thumbUrl);
    box.remove();
  }
  open = close;
  document.addEventListener("visibilitychange", onHide);
  document.addEventListener("keydown", onKey);
  history.pushState({ ...(history.state || {}), estalonCam: true }, "");
  addEventListener("popstate", onBack);
  document.documentElement.classList.add("cam-on");
  document.body.append(box);
  start();
}
