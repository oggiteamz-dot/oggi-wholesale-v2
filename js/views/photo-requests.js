// OGGI Wholesale v2 — PRODUCT PHOTOS (Estalon). 10 Dec 2026, Desk #754.
//
// Hadi, 9 Dec 2026: "the wholesaler can take images of their product and request generation. They put in the
// information that they want, the codes, and other stuff like that, and they fill up the store."
//
// /wholesaler/photos
//   1. NEW REQUEST — one card per product: photos (camera or gallery, uploading the moment they are picked),
//      code, name, colours, sizes, price, a note, and which kinds of image. One tap sends it.
//   2. MY REQUESTS — every request with its products. While Estalon works, a live count; when the images are
//      ready, each one can be approved (it goes onto the store, on the product with that code — a new code makes a
//      new product) or sent back with a note (it is redone automatically as a new version).
//
// The work itself happens on the server (Supabase edge function aistudio-lab + wholesale_v2.v2_photo_request):
// Gemini reads the photos and writes the plan, Nano Banana 3 makes each image, the OGGI team sees the same task on
// its Desk. No nav entry: the wholesaler navigation is capped at nine by Hadi's own rule, so this is reached from a
// card at the top of the Dashboard and from Inventory › Products.
import { supabase, sbCall } from "../lib/supabase-client.js";
import { devAuth } from "../lib/dev-auth.js";
import { esc, pageHeader } from "../lib/utils.js";
import { emptyState } from "../components/empty-state.js";
import { toast } from "../components/toast.js";
// 148 (Chat 8, Desk #778): the Desk's voice notes, notes thread and "Open my Desk" (inserted lines only)
import { decorateImageCard, deskButton, fromDeskBadge } from "../components/photo-review-extras.js";
// Chat 9 (Desk #778): "Send on WhatsApp" for the approved images (inserted lines only)
import { waButtonForImages } from "./whatsapp.js";
import { planGate, quoteLine } from "./plans.js";   // 150 (Chat 10)

const BUCKET = "v2-product-img";
const MAX_EDGE = 2400;          // sharper than the catalogue's 1600: the AI reads labels and stitching from these
const QUALITY = 0.9;
const MAX_BYTES = 5 * 1024 * 1024;
const STYLES = [
  ["hero", "Hero on a model", "One creative photo of the item worn, in a real place"],
  ["closeup", "Close-ups", "The fabric, buttons, labels and print up close"],
  ["colours", "All colours", "Every colour together in one image"],
  ["creative", "Creative", "One bolder campaign-style image"],
];
const DEFAULT_STYLES = ["hero", "closeup", "colours"];

// ---------------------------------------------------------------- photo upload
async function shrink(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bmp) return file;
  const k = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise((ok) => c.toBlob((b) => ok(b || file), "image/jpeg", QUALITY));
}

async function uploadPhoto(wid, reqKey, file) {
  const blob = await shrink(file);
  if (blob.size > MAX_BYTES) return { ok: false, error: "That photo is over 5 MB even after resizing." };
  const path = `${wid}/_requests/${reqKey}/${crypto.randomUUID()}.jpg`;
  const { error } = await sbCall(supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false }));
  if (error) return { ok: false, error: error.message || "Upload failed" };
  return { ok: true, path, url: supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl };
}

const splitList = (s) => String(s || "").split(/[,\n،\-–\/]+/).map((x) => x.trim()).filter(Boolean);

// ---------------------------------------------------------------- styles
function injectStyles() {
  if (document.getElementById("pr-styles")) return;
  const st = document.createElement("style");
  st.id = "pr-styles";
  st.textContent = `
  .pr-tabs{display:flex;gap:8px;margin:0 0 16px}
  .pr-tab{border:1px solid var(--border,#e4e4e7);background:var(--surface,#fff);border-radius:999px;padding:8px 16px;font-weight:600;cursor:pointer;min-height:40px}
  .pr-tab[aria-selected=true]{background:var(--accent-600,#16a34a);border-color:transparent;color:#fff}
  .pr-item{padding:16px;margin-bottom:14px;border-radius:16px}
  .pr-item h4{margin:0 0 10px;display:flex;justify-content:space-between;align-items:center}
  .pr-photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(86px,1fr));gap:8px;margin:8px 0 12px}
  .pr-ph{position:relative;aspect-ratio:3/4;border-radius:10px;overflow:hidden;background:var(--surface-2,#f4f4f5)}
  .pr-ph img{width:100%;height:100%;object-fit:cover;display:block}
  .pr-ph .pr-st{position:absolute;inset:auto 4px 4px 4px;font-size:11px;background:rgba(0,0,0,.6);color:#fff;border-radius:6px;padding:2px 6px;text-align:center}
  .pr-ph button{position:absolute;top:4px;right:4px;border:0;border-radius:999px;width:26px;height:26px;background:rgba(0,0,0,.55);color:#fff;cursor:pointer}
  .pr-add{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
  .pr-add label{cursor:pointer}
  .pr-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px}
  .pr-styles{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
  .pr-chip{display:flex;gap:6px;align-items:center;border:1px solid var(--border,#e4e4e7);border-radius:999px;padding:6px 12px;cursor:pointer;min-height:38px}
  .pr-chip input{accent-color:var(--accent-600,#16a34a)}
  .pr-foot{position:sticky;bottom:0;padding:12px 0;background:linear-gradient(transparent,var(--bg,#fff) 30%);display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}
  .pr-req{padding:16px;border-radius:16px;margin-bottom:14px}
  .pr-req-head{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px}
  .pr-badge{display:inline-block;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;background:var(--surface-2,#f4f4f5)}
  .pr-badge.ok{background:#dcfce7;color:#166534}.pr-badge.wait{background:#fef9c3;color:#854d0e}.pr-badge.bad{background:#fee2e2;color:#991b1b}
  .pr-out{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;margin-top:10px}
  .pr-img{border:1px solid var(--border,#e4e4e7);border-radius:14px;overflow:hidden;background:var(--surface,#fff)}
  .pr-img img{width:100%;aspect-ratio:3/4;object-fit:cover;display:block;cursor:zoom-in}
  .pr-img .pr-act{display:flex;gap:6px;padding:8px;flex-wrap:wrap;align-items:center}
  .pr-img .pr-act .btn{flex:1;min-height:40px}
  .pr-img textarea{width:100%;min-height:70px;margin:0 8px 8px;width:calc(100% - 16px)}
  .pr-making{display:flex;align-items:center;gap:8px;color:var(--muted,#71717a);font-size:14px}
  .pr-dot{width:10px;height:10px;border-radius:50%;background:var(--accent-500,#22c55e);animation:prp 1.2s infinite ease-in-out}
  @keyframes prp{0%,100%{opacity:.25;transform:scale(.8)}50%{opacity:1;transform:scale(1)}}
  .pr-zoom{position:fixed;inset:0;background:rgba(0,0,0,.85);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px}
  .pr-zoom img{max-width:100%;max-height:100%;border-radius:8px}
  `;
  document.head.appendChild(st);
}

// ---------------------------------------------------------------- new request
function newItem() {
  return { key: crypto.randomUUID(), photos: [], code: "", name: "", colours: "", sizes: "", price: "", note: "", styles: [...DEFAULT_STYLES] };
}

function renderNew(box, state, wid, onSent) {
  box.innerHTML = "";
  const intro = document.createElement("p");
  intro.className = "muted";
  intro.textContent = "Add each product with a few clear phone photos (front, back, labels and every colour). Estalon makes studio-quality images, you approve them, and they go straight onto your store.";
  box.appendChild(intro);

  state.items.forEach((it, idx) => box.appendChild(itemCard(it, idx, state, wid, () => renderNew(box, state, wid, onSent))));

  const foot = document.createElement("div");
  foot.className = "pr-foot";
  const addBtn = document.createElement("button");
  addBtn.className = "btn";
  addBtn.textContent = "+ Add another product";
  addBtn.onclick = () => { state.items.push(newItem()); renderNew(box, state, wid, onSent); };
  const send = document.createElement("button");
  send.className = "btn btn-primary";
  const count = state.items.reduce((n, it) => n + Math.max(1, it.styles.length), 0);
  send.textContent = `Make ${count} image${count === 1 ? "" : "s"} for ${state.items.length} product${state.items.length === 1 ? "" : "s"}`;
  send.onclick = async () => {
    const busy = state.items.some((it) => it.photos.some((p) => p.state === "uploading"));
    if (busy) return toast("Photos are still uploading — one moment.", { type: "warning" });
    for (const [i, it] of state.items.entries()) {
      if (!it.code.trim()) return toast(`Product ${i + 1}: type its code.`, { type: "error" });
      if (!it.photos.some((p) => p.state === "done")) return toast(`Product ${i + 1}: add at least one photo.`, { type: "error" });
      if (!it.styles.length) return toast(`Product ${i + 1}: pick at least one kind of image.`, { type: "error" });
    }
    send.disabled = true;
    send.textContent = "Sending…";
    const items = state.items.map((it) => ({
      code: it.code.trim(), name: it.name.trim(), colours: splitList(it.colours), sizes: splitList(it.sizes),
      price: it.price, note: it.note.trim(), styles: it.styles,
      photos: it.photos.filter((p) => p.state === "done").map((p) => p.path),
    }));
    const { data, error } = await sbCall(supabase.rpc("v2_photo_request", { p_items: items, p_note: state.note || "" }));
    if (error || !data?.ok) {
      send.disabled = false;
      send.textContent = "Try again";
      return toast(friendly(error?.message), { type: "error", duration: 5000 });
    }
    // Desk #754 (Dec 10 2026): monthly image limits. Items over the limit wait instead of being made.
    if (Number(data.waiting) > 0) {
      toast(Number(data.started) > 0
        ? `Sent. ${data.started} started now; ${data.waiting} will start when your monthly limit allows.`
        : "Sent. You have reached this month's image limit, so these will start when the OGGI team raises it or next month.",
        { type: "info", duration: 8000 });
      state.items = [newItem()];
      onSent();
      return;
    }
    toast("Sent. Estalon is making your images now.", { type: "success" });
    state.items = [newItem()];
    onSent();
  };
  foot.append(addBtn, send);
  foot.appendChild(quoteLine(state.items));   // 150 (Chat 10): the price, before sending
  box.appendChild(foot);
}

function friendly(msg = "") {
  if (/plan_no_desk/.test(msg)) return "AI product photos are not in your plan. Open My plan to ask OGGI to upgrade.";   // 150 (Chat 10)
  if (/too_many_requests_today/.test(msg)) return "That is the most requests for today. Put more products in one request tomorrow.";
  if (/not_signed_in/.test(msg)) return "Sign in as the wholesaler to send a request.";
  if (/bad_photo_path/.test(msg)) return "A photo did not upload properly. Remove it and add it again.";
  if (/has no code/.test(msg)) return "Every product needs its code.";
  return msg || "It could not be sent. Check your connection and try again.";
}

function itemCard(it, idx, state, wid, rerender) {
  const card = document.createElement("div");
  card.className = "card pr-item";
  const head = document.createElement("h4");
  head.innerHTML = `<span>Product ${idx + 1}${it.code ? " · " + esc(it.code) : ""}</span>`;
  if (state.items.length > 1) {
    const rm = document.createElement("button");
    rm.className = "btn btn-ghost";
    rm.textContent = "Remove";
    rm.onclick = () => { state.items.splice(idx, 1); rerender(); };
    head.appendChild(rm);
  }
  card.appendChild(head);

  // photos
  const grid = document.createElement("div");
  grid.className = "pr-photos";
  const drawPhotos = () => {
    grid.innerHTML = "";
    it.photos.forEach((p, i) => {
      const d = document.createElement("div");
      d.className = "pr-ph";
      d.innerHTML = `<img src="${esc(p.preview)}" alt="Photo ${i + 1}"><span class="pr-st">${p.state === "done" ? "✓" : p.state === "error" ? "Failed" : "Uploading…"}</span>`;
      const x = document.createElement("button");
      x.setAttribute("aria-label", "Remove photo");
      x.textContent = "×";
      x.onclick = () => { it.photos.splice(i, 1); drawPhotos(); };
      d.appendChild(x);
      grid.appendChild(d);
    });
  };
  drawPhotos();
  // Chat 8 fix (12 Dec 2026): ticking a kind of image redraws this card while photos are still uploading, and the
  // upload then updated the OLD (detached) grid — the photo said "Uploading…" forever though it had arrived.
  // Keep the visible grid in step with the photos' real state while the card is on screen.
  const shown = () => it.photos.map((p) => p.state).join();
  let drawn = shown();
  const keepInStep = setInterval(() => {
    if (!document.body.contains(grid)) return clearInterval(keepInStep);
    if (shown() !== drawn) { drawn = shown(); drawPhotos(); }
  }, 1000);
  const add = document.createElement("div");
  add.className = "pr-add";
  const pick = (capture) => {
    const lab = document.createElement("label");
    lab.className = "btn";
    lab.textContent = capture ? "📷 Take photos" : "🖼 Choose from gallery";
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "image/*";
    inp.multiple = !capture;
    if (capture) inp.setAttribute("capture", "environment");
    inp.hidden = true;
    inp.onchange = () => {
      for (const f of inp.files || []) {
        const p = { preview: URL.createObjectURL(f), state: "uploading", path: null };
        it.photos.push(p);
        uploadPhoto(wid, it.key, f).then((r) => {
          p.state = r.ok ? "done" : "error";
          p.path = r.path || null;
          if (!r.ok) toast(r.error, { type: "error" });
          drawPhotos();
        });
      }
      inp.value = "";
      drawPhotos();
    };
    lab.appendChild(inp);
    return lab;
  };
  add.append(pick(true), pick(false));
  card.append(grid, add);

  // details
  const f = document.createElement("div");
  f.className = "pr-grid";
  const field = (key, label, ph, type = "text") => {
    const w = document.createElement("div");
    w.innerHTML = `<label class="pf-label">${label}</label>`;
    const i = document.createElement("input");
    i.className = "input";
    i.type = type;
    i.placeholder = ph;
    i.value = it[key];
    if (type === "number") { i.min = "0"; i.step = "0.01"; i.inputMode = "decimal"; }
    i.oninput = () => { it[key] = i.value; if (key === "code") head.firstChild.textContent = `Product ${idx + 1}${i.value ? " · " + i.value : ""}`; };
    w.appendChild(i);
    return w;
  };
  f.append(field("code", "Code *", "e.g. SQ 45109"), field("name", "Name", "e.g. Linen shirt relaxed fit"),
    field("colours", "Colours", "white, black, sky blue"), field("sizes", "Sizes", "M, L, XL, 2XL"),
    field("price", "Wholesale price", "0.00", "number"));
  const nw = document.createElement("div");
  nw.style.gridColumn = "1 / -1";
  nw.innerHTML = `<label class="pf-label">Anything else? <span class="pf-optional">optional</span></label>`;
  const nt = document.createElement("textarea");
  nt.className = "input";
  nt.rows = 2;
  nt.placeholder = "Fit, fabric, the mood you want, what to show…";
  nt.value = it.note;
  nt.oninput = () => { it.note = nt.value; };
  nw.appendChild(nt);
  f.appendChild(nw);
  card.appendChild(f);

  // kinds of image
  const sw = document.createElement("div");
  sw.className = "pr-styles";
  for (const [k, label, hint] of STYLES) {
    const c = document.createElement("label");
    c.className = "pr-chip";
    c.title = hint;
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = it.styles.includes(k);
    cb.onchange = () => {
      it.styles = STYLES.map((s) => s[0]).filter((s) => (s === k ? cb.checked : it.styles.includes(s)));
      rerender();
    };
    c.append(cb, document.createTextNode(label));
    sw.appendChild(c);
  }
  card.appendChild(sw);
  return card;
}

// ---------------------------------------------------------------- my requests
const SLOT = { hero: "Hero", closeup: "Close-ups", colours: "All colours", creative: "Creative" };

async function renderMine(box) {
  box.innerHTML = `<p class="muted">Loading…</p>`;
  const { data, error } = await sbCall(supabase.rpc("v2_my_photo_requests"));
  box.innerHTML = "";
  if (error) { box.appendChild(emptyState({ icon: "⚠️", title: "Could not load your requests", body: esc(error.message || "") })); return false; }
  const reqs = data || [];
  if (!reqs.length) { box.appendChild(emptyState({ icon: "📸", title: "No requests yet", body: "Send your first products from the New request tab." })); return false; }
  let busy = false;
  for (const r of reqs) {
    const card = document.createElement("div");
    card.className = "card pr-req";
    const when = new Date(r.created_at).toLocaleString();
    const making = r.items.reduce((n, i) => n + Number(i.making || 0), 0);
    const pending = ["starting", "generating"].includes(r.status) || making > 0;
    busy = busy || pending;
    card.innerHTML = `<div class="pr-req-head"><strong>Request · ${esc(when)}</strong>
      <span class="pr-badge ${pending ? "wait" : r.status === "failed" ? "bad" : "ok"}">${pending ? "Making your images" : r.status === "failed" ? "Needs the OGGI team" : "Ready to approve"}</span></div>`;
    // Desk #754: items waiting for the monthly limit get their own label instead of "Ready to approve"
    const heldN = r.items.filter((i) => i.status === "held").length;
    if (heldN && !pending) {
      const hb = card.querySelector(".pr-badge");
      if (hb) { hb.className = "pr-badge wait"; hb.textContent = heldN === r.items.length ? "Waiting for your monthly limit" : `${heldN} waiting for your monthly limit`; }
    }
    if (r.source === "desk") card.querySelector(".pr-req-head strong")?.appendChild(fromDeskBadge());
    for (const it of r.items) {
      const sec = document.createElement("div");
      sec.style.marginTop = "12px";
      const name = [it.code, it.details?.name].filter(Boolean).join(" · ");
      sec.innerHTML = `<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${esc(name)}</strong>
        ${Number(it.making) > 0 || ["queued", "photos", "planning"].includes(it.status)
          ? `<span class="pr-making"><span class="pr-dot"></span>${it.status === "planning" || it.status === "photos" || it.status === "queued" ? "Reading your photos and planning…" : `${it.images.length} ready, ${it.making} on the way…`}</span>`
          : it.status === "failed" ? `<span class="pr-badge bad">The OGGI team will finish this one</span>` : ""}</div>`;
      if (it.status === "held") {
        const hw = document.createElement("div");
        hw.className = "pr-making";
        hw.textContent = "Waiting: this month's image limit is reached. It starts by itself when the limit is raised or next month.";
        sec.appendChild(hw);
      }
      const out = document.createElement("div");
      out.className = "pr-out";
      for (const im of it.images) out.appendChild(imageCard(im, () => renderMine(box)));
      out.querySelectorAll(":scope > .pr-img").forEach((c, k) => decorateImageCard(c, it.images[k], () => renderMine(box)));
      sec.appendChild(out);
      { const okImgs = it.images.filter((im) => im.published || im.file_status === "approved").map((im) => im.url);   // Chat 9
        if (okImgs.length) sec.appendChild(waButtonForImages({ code: it.code || "", name: it.details?.name || "", price: Number(it.details?.price) || null, images: okImgs })); }
      card.appendChild(sec);
    }
    box.appendChild(card);
  }
  return busy;
}

function imageCard(im, refresh) {
  const c = document.createElement("div");
  c.className = "pr-img";
  const img = document.createElement("img");
  img.src = im.url;
  img.alt = SLOT[im.slot] || im.slot;
  img.loading = "lazy";
  img.onclick = () => {
    const z = document.createElement("div");
    z.className = "pr-zoom";
    z.innerHTML = `<img src="${esc(im.url)}" alt="">`;
    z.onclick = () => z.remove();
    document.body.appendChild(z);
  };
  c.appendChild(img);
  const act = document.createElement("div");
  act.className = "pr-act";
  const label = `${SLOT[im.slot] || im.slot}${im.version > 1 ? ` · v${im.version}` : ""}`;
  if (im.published) {
    act.innerHTML = `<span>${esc(label)}</span><span class="pr-badge ok">On your store ✓</span>`;
  } else if (im.file_status === "approved") {
    act.innerHTML = `<span>${esc(label)}</span><span class="pr-badge ok">Approved · going on your store…</span>`;
  } else if (im.change_open) {
    act.innerHTML = `<span>${esc(label)}</span><span class="pr-badge wait">Being redone…</span>`;
  } else {
    const t = document.createElement("span");
    t.textContent = label;
    t.style.width = "100%";
    const ok = document.createElement("button");
    ok.className = "btn btn-primary";
    ok.textContent = "Approve";
    ok.onclick = async () => {
      ok.disabled = true;
      const { error } = await sbCall(supabase.rpc("v2_photo_decide", { p_run: im.run, p_act: "approve", p_note: "" }));
      if (error) { ok.disabled = false; return toast(error.message, { type: "error" }); }
      toast("Approved — it is going onto your store.", { type: "success" });
      refresh();
    };
    const ch = document.createElement("button");
    ch.className = "btn";
    ch.textContent = "Change it";
    ch.onclick = () => {
      if (c.querySelector("textarea")) return;
      const ta = document.createElement("textarea");
      ta.className = "input";
      ta.placeholder = "What should change? e.g. make the background white, show the back label";
      const go = document.createElement("button");
      go.className = "btn btn-primary";
      go.textContent = "Redo with this note";
      go.style.margin = "0 8px 8px";
      go.onclick = async () => {
        if (!ta.value.trim()) return toast("Write what to change.", { type: "warning" });
        go.disabled = true;
        const { error } = await sbCall(supabase.rpc("v2_photo_decide", { p_run: im.run, p_act: "change", p_note: ta.value.trim() }));
        if (error) { go.disabled = false; return toast(error.message, { type: "error" }); }
        toast("Sent back — the new version will appear here.", { type: "success" });
        refresh();
      };
      c.append(ta, go);
      ta.focus();
    };
    act.append(t, ok, ch);
  }
  c.appendChild(act);
  return c;
}

// ---------------------------------------------------------------- the screen
async function photosView(outlet, params = {}) {
  injectStyles();
  const session = devAuth.getSession();
  const wid = session?.wid;
  outlet.appendChild(pageHeader("Product photos", "Snap your products, get studio-quality images, approve them, and they fill your store."));
  outlet.appendChild(deskButton());   // 148: one account with the Desk (nothing shows for a store without one)
  if (!wid) { outlet.appendChild(emptyState({ icon: "🔒", title: "Sign in as a wholesaler", body: "Product photos are made for a wholesaler's own store." })); return; }
  planGate(outlet, "desk").catch(() => {});   // 150 (Chat 10): a plan without the Desk says so, with one tap to ask OGGI
  const tabs = document.createElement("div");
  tabs.className = "pr-tabs";
  tabs.setAttribute("role", "tablist");
  const box = document.createElement("div");
  const state = { items: [newItem()], note: "" };
  let timer = null;
  const show = async (which) => {
    clearTimeout(timer);
    for (const b of tabs.children) b.setAttribute("aria-selected", String(b.dataset.tab === which));
    if (which === "new") return renderNew(box, state, wid, () => show("mine"));
    const busy = await renderMine(box);
    // while Estalon works, look again every 20 seconds (only while this screen is open)
    if (busy && document.body.contains(box)) timer = setTimeout(() => document.body.contains(box) && show("mine"), 20000);
  };
  for (const [k, label] of [["new", "New request"], ["mine", "My requests"]]) {
    const b = document.createElement("button");
    b.className = "pr-tab";
    b.dataset.tab = k;
    b.setAttribute("role", "tab");
    b.textContent = label;
    b.onclick = () => show(k);
    tabs.appendChild(b);
  }
  outlet.append(tabs, box);
  show(params.tab === "mine" ? "mine" : "new");
}

// A card for the top of the wholesaler Dashboard: the way in, plus the wholesaler's own storefront link.
export async function photosDashboardCard() {
  injectStyles();
  const card = document.createElement("div");
  card.className = "card";
  card.style.cssText = "padding:16px;border-radius:16px;margin-bottom:16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap;justify-content:space-between";
  card.innerHTML = `<div style="flex:1;min-width:220px"><strong style="font-size:17px">📸 Product photos by Estalon</strong>
    <p class="muted" style="margin:4px 0 0">Snap your products, we make studio-quality images, you approve, and they fill your store.</p></div>`;
  const btns = document.createElement("div");
  btns.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
  btns.innerHTML = `<a class="btn btn-primary" href="#/wholesaler/photos">New request</a><a class="btn" href="#/wholesaler/photos/mine">My requests</a>`;
  card.appendChild(btns);
  btns.appendChild(deskButton());   // 148: "Open my Desk"
  // the storefront: the default catalogue's own link
  try {
    const wid = devAuth.getSession()?.wid;
    const { data } = await sbCall(supabase.from("v2_catalogs").select("share_token, name").eq("wid", wid).eq("is_default", true).eq("active", true).maybeSingle());
    if (data?.share_token) {
      const url = `${location.origin}${location.pathname}#/c/${data.share_token}`;
      const row = document.createElement("div");
      row.style.cssText = "flex-basis:100%;display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-top:1px solid var(--border,#e4e4e7);padding-top:12px";
      row.innerHTML = `<span><strong>Your storefront:</strong> <a href="${esc(url)}" target="_blank" rel="noopener">${esc(data.name || "Open")}</a></span>`;
      const copy = document.createElement("button");
      copy.className = "btn";
      copy.textContent = "Copy link";
      copy.onclick = async () => {
        try {
          if (navigator.share) await navigator.share({ title: data.name || "Our store", url });
          else { await navigator.clipboard.writeText(url); toast("Link copied", { type: "success" }); }
        } catch { /* cancelled */ }
      };
      row.appendChild(copy);
      card.appendChild(row);
    }
  } catch { /* the card still works without the link */ }
  return card;
}

export function registerPhotoRequestRoutes(router) {
  router.register("/wholesaler/photos", (outlet) => photosView(outlet));
  router.register("/wholesaler/photos/mine", (outlet) => photosView(outlet, { tab: "mine" }));
}
