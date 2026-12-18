// OGGI Wholesale v2 — pictures that upload while the product is being filled in.        18 Dec 2026, Desk #942
//
// A small queue, two at a time so a phone on mobile data stays usable. The picture object itself carries its state:
//   p.up        "waiting" | "going" | "done" | "failed"
//   p.savedUrl  its address once it is up
// Saving waits only for what is still on its way; what is already up is not sent twice. No DOM in here.

export function createPhotoUploads({ upload = null, discard = null, onChange = () => {}, atOnce = 2 } = {}) {
  const queue = [];
  let going = 0;

  function next() {
    while (going < atOnce && queue.length) {
      const p = queue.shift();
      if (p.dropped) { p.settle?.(); continue; }
      going++;
      p.up = "going"; onChange(p);
      Promise.resolve().then(() => upload(p.file)).catch((e) => ({ ok: false, error: e?.message })).then((r) => {
        going--;
        if (r?.ok && r.url) { p.savedUrl = r.url; p.up = "done"; p.upError = ""; if (p.dropped) discard?.(r.url); }
        else { p.up = "failed"; p.upError = r?.error || "This picture did not go up."; }
        if (!p.dropped) onChange(p);
        p.settle?.();
        next();
      });
    }
  }

  return {
    /** Put one picture on its way (also used for "Try again"). Nothing happens without an uploader: it goes up on save. */
    add(p) {
      if (!upload || !p?.file || p.up === "going" || p.up === "waiting" || p.up === "done") return;
      p.up = "waiting"; p.wait = new Promise((r) => { p.settle = r; });
      queue.push(p); onChange(p); next();
    },
    /** Taken out with ×: forget it, and take it off the server if it had gone up. */
    drop(p) { if (!p || p.dropped || !p.file) return; p.dropped = true; if (p.savedUrl) discard?.(p.savedUrl); },
    /** Before a save: wait for what is still going. Failed ones are tried once more. */
    async settle(photos, say = () => {}) {
      const list = (photos || []).filter((p) => p.file && p.up);
      list.filter((p) => p.up === "failed").forEach((p) => this.add(p));
      for (;;) {
        const left = list.filter((p) => p.up === "going" || p.up === "waiting");
        if (!left.length) return;
        say(`Finishing ${left.length} picture${left.length === 1 ? "" : "s"}…`);
        await Promise.race(left.map((p) => p.wait));
      }
    },
    summary(photos) {
      const mine = (photos || []).filter((p) => p.file && p.up);
      if (!mine.length) return { text: "", state: "" };
      const done = mine.filter((p) => p.up === "done").length, bad = mine.filter((p) => p.up === "failed").length;
      if (done + bad < mine.length) return { text: `Uploading ${done} of ${mine.length} — keep going, no need to wait.`, state: "going" };
      if (bad) return { text: `${bad} picture${bad === 1 ? "" : "s"} did not go up. Tap “Try again”, or just save — it is tried once more.`, state: "failed" };
      return { text: mine.length === 1 ? "The picture is uploaded." : `All ${mine.length} pictures are uploaded.`, state: "done" };
    },
  };
}
