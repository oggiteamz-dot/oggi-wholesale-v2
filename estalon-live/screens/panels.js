// What each panel shows. Every function returns plain HTML from the sample data in data.js.
const ic = { x: '<path d="M6 6l12 12M18 6L6 18"/>', mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>', off: '<path d="M4 4l16 16M9 9v2a3 3 0 004.5 2.6M15 10V6a3 3 0 00-5.7-1.3M5 11a7 7 0 0010.5 6M19 11a7 7 0 01-.6 2.8M12 18v3"/>',
  end: '<path d="M3 14c5-5 13-5 18 0l-2.5 3-4-1.5V13a12 12 0 00-5 0v2.5l-4 1.5z"/>', ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', pen: '<path d="M4 20l1-5L16 4l4 4L9 19z"/>', undo: '<path d="M9 7L4 12l5 5M4 12h10a6 6 0 010 12" transform="translate(0 -3)"/>', grid: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>', one: '<rect x="6" y="4" width="12" height="16" rx="2"/>', link: '<path d="M10 14a4 4 0 005.7 0l3-3A4 4 0 0013 5.300l-1 1M14 10a4 4 0 00-5.700 0l-3 3A4 4 0 0011 18.700l1-1"/>', go: '<path d="M9 5l7 7-7 7"/>', send: '<path d="M12 20V5M5.500 11.500L12 5l6.500 6.500"/>' };
const svg = (k, c = "") => `<svg class="ic ${c}" viewBox="0 0 24 24" aria-hidden="true">${ic[k]}</svg>`;
const pic = (k, alt = "", c = "") => `<img class="${c}" src="./img/${k}.jpg" alt="${alt}" draggable="false">`;
const head = (t, sub = "", x = 1) => `<header><div><h2>${t}</h2>${sub ? `<p>${sub}</p>` : ""}</div>${x ? `<button class="round" data-do="close" aria-label="Close">${svg("x")}</button>` : ""}</header>`;
const tap = (label, act, price) => `<button class="tap" data-do="${act}"><span>${label}</span>${price ? `<b>${price}</b>` : ""}</button>`;
const bagImg = () => S.fixed ? "e1" : "f1";
const im = k => k === "f1" ? bagImg() : k;

const BRIEF = [[1, "Client", () => "Hadi Test Store"], [2, "For", () => "The website"], [3, "Products", () => S.up === 3 || S.b > 3 ? "3 new" : S.up ? S.up + " of 3 in" : "Waiting for photos"], [4, "Look", () => S.b > 4 ? TESTS[S.pick][1] : "Website style, a bit warmer"], [5, "Style image", () => "Picked"], [6, "To make", () => "9 images, 3 for each item"], [7, "Status", () => S.done < 9 ? S.done + " of 9 ready" : "9 ready"]];

const PANELS = {
  start: () => `<div class="full start"><button class="orb big" data-go="greet" aria-label="Start talking to Estalon"><i></i></button><h2>Talk to Estalon</h2><p>Tap once. After that, just talk.</p></div>`,

  brief: () => head("Live brief", "It fills in while you talk") + `<div class="body"><dl class="brief">${BRIEF.map(([b, k, f]) => `<div class="${S.b >= b ? "" : "wait"}" ${S.b >= b ? `data-point="${k.toLowerCase()}" tabindex="0" role="button"` : ""}><dt>${k}</dt><dd>${S.b >= b ? f() : "Not yet"}</dd></div>`).join("")}</dl></div>`,

  clients: () => head("Who are we working on?") + `<div class="body list">${CLIENTS.map(c => `<button class="row" ${c.on ? 'data-go="ask"' : `data-toast="${c.name} is a sample. This walk uses Hadi Test Store."`}>${c.img ? pic(im(c.img), "", "av") : `<span class="av">${c.name.split(" ")[1][0]}</span>`}<span><b>${c.name}</b><small>${c.line}</small></span>${svg("go")}</button>`).join("")}</div>`,

  upload: () => head("New products", S.up ? `${S.up} of 3 items in` : "One item at a time") + `<div class="body list">${ITEMS.map((it, i) => {
      const st = S.ups[i];
      if (st == null) return i === S.ups.filter(x => x != null).length ? `<button class="drop" data-do="add">${svg("cam")}<span><b>Add item ${i + 1}</b><small>${i ? "Choose its photos" : "Choose photos or take them now"}</small></span></button>` : "";
      return `<div class="item"><div class="ph">${it.real.map(r => pic(r)).join("")}</div><div class="t"><b>${it.name}</b><small>${it.real.length} photo${it.real.length > 1 ? "s" : ""} · ${st < 100 ? "uploading" : "in"}</small></div>${st < 100 ? `<span class="pc">${st}%</span>` : svg("ok", "good")}<i class="bar"><i data-w="${st}"></i></i></div>`; }).join("")}</div>`,

  links: () => head("Links", S.links === 2 ? "3 used, 1 not used" : "YouTube, Pinterest, Instagram") + `<div class="body list">${S.links ? LINKS.map(l => `<div class="item lk ${S.links === 2 && l.bad ? "bad" : ""}">${l.img ? pic(l.img, "", "sq") : `<span class="sq">${svg("link")}</span>`}<div class="t"><b>${l.from}</b><small>${S.links === 2 ? (l.ok || l.bad) : l.name}</small></div>${S.links === 2 ? (l.bad ? svg("x", "no") : svg("ok", "good")) : ""}</div>`).join("") : `<button class="drop tall" data-do="paste">${svg("link")}<span><b>Paste links</b><small>As many as you like, all at once</small></span></button>`}</div>${S.links === 1 ? `<div class="foot">${tap("Study 4 links", "study", money(P.link * 4))}</div>` : ""}`,

  style: () => head("Style guide", "Hadi Test Store · Website") + `<div class="body"><div class="hero" data-point="the main picture" tabindex="0" role="button">${pic(S.b > 4 ? TESTS[S.pick][0]   : "b2", "The look of this client")}</div>
    <div class="sw">${LOOK.colours.map(([c, n]) => `<button data-point="the ${n.toLowerCase()} colour"><i data-c="${c}"></i><small>${n}</small></button>`).join("")}</div>
    <div class="rows">${LOOK.rows.map(([k, n, t]) => `<button data-point="${n.toLowerCase()}"><b>${n}</b><span>${k === "light" && S.b > 3 ? "Late sun, a bit warmer than before" : t}</span></button>`).join("")}</div></div>`,

  brand: () => head("Brand kit", "Hadi Test Store") + `<div class="body kit"><div class="cover">${pic("b2")}<b>Warm, calm,<br>the product in front</b></div><div class="strip">${LOOK.colours.map(([c]) => `<i data-c="${c}"></i>`).join("")}</div><div class="g3">${["t1", "f2", "s1", "s2", "f3", "t3"].map(k => pic(k)).join("")}</div></div><div class="foot"><button class="soft" data-toast="In the real app this copies a link for your client.">${svg("send")} Send to your client</button></div>`,

  tapTests: () => head("Ten test images", "One tap makes all ten", 0) + `<div class="body"><div class="fan">${["b10", "b2", "b5"].map(k => pic(k)).join("")}</div><ul class="sum"><li>Your real bag, in ten different looks</li><li>Ready in about a minute</li></ul></div><div class="foot">${tap("Make ten", "mkTests", money(P.test * 10))}<button class="ghost" data-do="notNow">Not now</button></div>`,

  tests: () => S.b > 4
    ? head("This is the look", TESTS[S.pick][1]) + `<div class="body"><div class="chosen">${pic(TESTS[S.pick][0], TESTS[S.pick][1])}<span>${svg("ok")} Saved for this client</span></div></div>`
    : `<header><div><h2>Pick one</h2><p>${S.tst < 10 ? S.tst + " of 10 ready" : "All ten are ready"}</p></div><button class="round" data-do="view" aria-label="${S.grid ? "One at a time" : "See all ten"}">${svg(S.grid ? "one" : "grid")}</button></header>` +
      (S.grid ? `<div class="body g2">${TESTS.map(([k, n], i) => i < S.tst ? `<button data-pick="${i}">${pic(k, n)}<small>${n}</small></button>` : `<span class="sk"></span>`).join("")}</div>`
        : `<div class="swipe" id="swipe">${TESTS.map(([k, n], i) => i < S.tst ? `<figure>${pic(k, n)}<figcaption>${n}</figcaption></figure>` : `<figure class="sk"></figure>`).join("")}</div><div class="foot"><button class="tap" data-do="pick"><span>Pick this one</span></button></div>`),

  approve: () => head("Nine images", "For the website of Hadi Test Store", 0) + `<div class="body"><div class="lookrow">${pic(TESTS[S.pick][0], "", "sq")}<span><b>The look you picked</b><small>${TESTS[S.pick][1]}</small></span></div><div class="bill">${ITEMS.map(it => `<div>${pic(it.real[0], "", "sq")}<span><b>${it.name}</b><small>${it.made.length} images</small></span><b>${money(P.final * 3)}</b></div>`).join("")}</div></div><div class="foot">${tap("Approve and start", "start", money(P.final * 9))}<button class="ghost" data-do="notNow">Not now</button></div>`,

  progress: () => head(S.done < 9 ? "Making nine images" : "Nine images ready", S.done < 9 ? `${S.done} ready · about ${Math.max(1, Math.ceil((9 - S.done) / 2))} min left` : "Tap one to open it") + `<i class="bar top"><i data-w="${S.done / 9 * 100}"></i></i><div class="body">${ITEMS.map((it, r) => `<h3>${it.name}</h3><div class="g3">${it.made.map(([k, n], c) => { const i = r * 3 + c; return i < S.done ? `<button data-open="${i}">${pic(im(k), it.name + ", " + n)}</button>` : `<span class="sk ${i === S.done ? "now" : ""}"></span>`; }).join("")}</div>`).join("")}</div>`,

  viewer: () => `<div class="full view"><div class="swipe" id="swipe">${MADE.map(m => `<figure>${pic(im(m.img), m.item + ", " + m.shot)}</figure>`).join("")}</div><div class="vh"><button class="round" data-do="close" aria-label="Close">${svg("x")}</button><div><b id="vt"></b><small id="vs"></small></div><button class="round" data-go="edit" aria-label="Draw on it">${svg("pen")}</button></div></div>`,

  edit: () => S.ed < 3
    ? head("Fix a part", S.ed === 2 ? "Changing the handles only" : S.ink.length ? "Now say the change" : "Draw around it with your finger") + `<div class="body ed"><div class="pad ${S.ed === 2 ? "busy" : ""}">${pic("f1", "Brown suede bag")}<canvas id="ink"></canvas>${S.ink.length && S.ed < 2 ? `<button class="round" data-do="undo" aria-label="Undo">${svg("undo")}</button>` : ""}</div></div>${S.ed === 1 ? `<div class="foot"><p class="heard">Make the handles darker</p>${tap("Make the change", "fix", money(P.edit))}</div>` : ""}`
    : head("Before and after", "Only the handles changed") + `<div class="body ed">${slider("f1", "e1")}</div><div class="foot two"><button class="ghost" data-do="drop">Go back to before</button><button class="tap" data-do="keep"><span>Keep it</span></button></div>`,

  compare: () => head("Compare", "Brown suede bag") + `<div class="seg" role="tablist">${[["real", "Real photo"], ["ba", "Before and after"]].map(([k, n]) => `<button role="tab" aria-selected="${S.cmp === k}" data-cmp="${k}">${n}</button>`).join("")}</div>` +
    (S.cmp === "real" ? `<div class="body"><div class="pair">${COMP[S.part].map((p, i) => `<figure><span><img src="./img/${im(p[0])}.jpg" alt="" data-z="${p.slice(1).join()}"></span><figcaption>${i ? "Made by Estalon" : "Real photo"}</figcaption></figure>`).join("")}</div><div class="chips">${Object.keys(COMP).map(k => `<button aria-pressed="${S.part === k}" data-part="${k}">${k}</button>`).join("")}</div></div>`
      : S.fixed ? `<div class="body ed">${slider("f1", "e1")}</div>` : `<div class="body empty"><p>Nothing has been changed on this image yet.</p><button class="soft" data-go="edit">${svg("pen")} Fix a part</button></div>`),

  past: () => head("Past work", "Hadi Test Store") + `<div class="body"><h3>Today · website</h3><div class="g3">${MADE.map((m, i) => `<button data-open="${i}">${pic(im(m.img), m.item)}</button>`).join("")}</div><h3>Today · test images</h3><div class="g5">${TESTS.map(([k, n]) => pic(k, n)).join("")}</div></div>`,

  settings: () => head("Settings", "Change any of these by asking") + `<div class="body"><div class="leb ${S.set.leb ? "on" : ""}"><div><b>Talk in Lebanese</b><p>Not fully calibrated yet. It sounds half Lebanese, half Syrian.</p></div>${sw("leb")}</div>
    <div class="sets"><div><span>Estalon answers in</span>${opt("ans", ["English", "Arabic"])}</div><div><span>Voice</span>${opt("vox", ["Warm", "Bright", "Deep"])}</div><div><span>Captions</span>${sw("cap")}</div><div><span>Message me on WhatsApp when a job ends</span>${sw("wa")}</div></div></div>`,

  mic: () => `<div class="full start"><span class="orb big dead">${svg("off")}</span><h2>I can’t hear you</h2><p>The microphone is off for Estalon. Turn it on in your browser’s settings for this site, then try again.</p><button class="tap" data-go="greet"><span>Try again</span></button></div>`,

  weak: () => head("Weak connection", "Trying again by itself", 0) + `<div class="body"><div class="weak"><i></i><i></i><i></i><i></i></div><ul class="sum"><li>Everything you said is kept</li><li>Uploads carry on where they stopped</li></ul></div><div class="foot"><button class="soft" data-do="note">${svg("mic")} ${S.vn ? "Recording. Tap to send" : "Leave a voice note instead"}</button></div>`,

  end: () => `<div class="full start done"><div class="fan">${[bagImg(), "t1", "s1"].map(k => pic(k)).join("")}</div><h2>Nine images made</h2><p>Saved in Hadi Test Store. You were on the call for ${S.secs}.</p><button class="tap" data-go="start"><span>Call again</span></button></div>`,
};
// Real photo and made photo at the same part: [image, zoom, centre x %, centre y %]
const COMP = { "Whole bag": [["r6", 1, 50, 50], ["f1", 1, 50, 50]], "The lock": [["r4", 1.15, 62, 48], ["f2", 1.5, 42, 42]], "The stitching": [["r5", 1.3, 70, 55], ["f1", 2.6, 24, 46]], "The handles": [["r6", 1.9, 48, 12], ["f1", 1.9, 52, 18]] };
const slider = (a, b) => `<div class="ba" id="ba">${pic(b, "After")}<div class="clip">${pic(a, "Before")}</div><span class="l">Before</span><span class="r">After</span><input type="range" id="bar" min="0" max="100" value="50" aria-label="Slide between before and after"><i class="h"></i></div>`;
const sw = k => `<button class="switch" role="switch" aria-checked="${!!S.set[k]}" data-set="${k}" aria-label="${k === "leb" ? "Lebanese" : k === "cap" ? "Captions" : "WhatsApp messages"}"><i></i></button>`;
const opt = (k, a) => `<div class="seg s">${a.map(v => `<button aria-pressed="${S.set[k] === v}" data-opt="${k}|${v}">${v}</button>`).join("")}</div>`;
