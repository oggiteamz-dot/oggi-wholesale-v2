// Estalon call screens: the sample content and the order of the walk.
// Prices are Google's list price, read on Dec 18, 2026. What Estalon will charge is not decided.
const VOICE = { v0: ["Hi Hadi. What are we working on today?", 2.28], v1: ["On it. The website, the marketing plan, or something else?", 4.42],
  v2: ["Good. Warm, calm, the product in front. Is it new products today?", 6.24], v3: ["Lovely. Drop them in, one item at a time. I’m listening while they upload.", 5.04],
  v4: ["Softer, later in the day. Got it. Want to see ten quick versions first? Heads up, that one needs your tap.", 7.42], v5: ["Here they come. Tell me when one feels right.", 2.76],
  v6: ["That’s the one. I saved it as the look for this client.", 3.96], v7: ["Heads up, I’ll ask you to approve before I start. Stay with me.", 3.89],
  v8: ["Started. The first ones are about a minute away. What’s next?", 3.77], v9: ["Here it is, full size.", 2.28], v10: ["Only the handles, darker. Give me a second.", 4.34],
  v11: ["On the left is your real photo. Check the lock and the stitching.", 3.7], v12: ["Here’s everything we made for them. Today’s is on top.", 3.1],
  v13: ["Sure. Who are we working on?", 1.82], v14: ["Paste as many as you like. I’ll study them while we talk.", 3.07],
  v15: ["Of course. If you want, we can talk in Lebanese too, but mine isn’t fully calibrated yet. I sound half Lebanese, half Syrian.", 8.35],
  v16: ["This is how the look feels on real pictures. You can send it to your client.", 4.61], v17: ["Circle the part, and tell me what to change.", 2.71],
  v18: ["Saved. The first version is still there if you want it back.", 3.74], v19: ["I heard you, but this one needs your tap, not your voice.", 3.62],
  v20: ["This is what I have so far. Tell me if something is wrong.", 2.9], v21: ["Talk soon, Hadi. Everything is saved.", 2.52],
  v22: ["Three of them I can use. One is private, so I left it out.", 3.26], v23: ["Your line got weak. I kept everything, and I’m still here.", 4.49] };

const P = { test: 0.05, final: 0.05, edit: 0.05, link: 0.02 };
const money = n => "$" + n.toFixed(2);

const ITEMS = [
  { id: "bag", name: "Brown suede bag", real: ["r6", "r4", "r5"], made: [["f1", "Three-quarter"], ["f2", "The lock"], ["f3", "In the hand"]] },
  { id: "tee", name: "White T-shirt", real: ["t0"], made: [["t1", "Worn"], ["t2", "The collar"], ["t3", "Folded"]] },
  { id: "shirt", name: "Blue linen shirt", real: ["s0"], made: [["s1", "Worn"], ["s2", "The pocket"], ["s3", "Hanging"]] } ];
const MADE = ITEMS.flatMap(i => i.made.map(([img, shot]) => ({ img, shot, item: i.name })));

const TESTS = [["b2", "Plaster, low sun"], ["b10", "Garden wall"], ["b3", "Stone steps"], ["b4", "Café table"], ["b5", "On the street"], ["b6", "Terracotta"], ["b7", "Olive"], ["b8", "At home"], ["b9", "Old car"], ["b1", "Clean grey"]];

const CLIENTS = [
  { id: "hadi", name: "Hadi Test Store", line: "Bags and clothes · worked on today", img: "f1", on: 1 },
  { id: "a", name: "Sample Shoes", line: "Last worked on Tuesday" }, { id: "b", name: "Sample Café", line: "Last worked on Dec 9" }, { id: "c", name: "Sample Perfume", line: "No images yet" } ];

const LOOK = { colours: [["#e7d9c2", "Sand"], ["#c9a77c", "Plaster"], ["#7b4323", "Suede"], ["#f7f2ea", "Cream"], ["#2c211b", "Ink"]],
  rows: [["light", "Light", "Late sun from the left, soft shadows"], ["place", "Place", "Plain plaster walls, nothing busy"], ["frame", "Framing", "The product first, close to mid shots"], ["people", "People", "Looking away from the camera, shirts never tucked in"], ["never", "Never", "Neon colours, crowded backgrounds, text on the photo"]] };

const LINKS = [
  { from: "Pinterest", name: "Board, 24 pictures", img: "b10", ok: "Used for the light and the colours" },
  { from: "YouTube", name: "Video, 0:42", img: "b9", ok: "Used for how the camera moves in" },
  { from: "Instagram", name: "Reel, 0:15", img: "b5", ok: "Used for the close-ups" },
  { from: "YouTube", name: "Video", bad: "Not used. It is private, so it can’t be opened" } ];

// Each screen: panel it opens, the spoken answer, how full the brief is (b), what the person can say next ([words, screen or action]).
const SCREENS = [
  { id: "start", g: "The walk", n: "Open the app", panel: "start", b: 0, say: [["Tap the dot to start", "greet", 1]], note: "The first tap also lets the browser use the microphone and the sound." },
  { id: "greet", n: "It is already listening", v: "v0", b: 0, say: [["Today we’re working on Hadi Test Store.", "ask"], ["Who are my clients?", "clients"], ["Can we talk in Lebanese?", "settings"]], note: "No tabs and no menu. Only the voice." },
  { id: "ask", n: "The client loads", v: "v1", b: 1, rail: 1, say: [["The website.", "style"], ["Show me the last look we used.", "brand"]], note: "The brief starts at the top and fills in as they talk." },
  { id: "style", n: "Style guide", panel: "style", v: "v2", b: 2, say: [["I have three new products.", "upload"], ["Show me that on real pictures.", "brand"], ["I have some links I like.", "links"]], note: "Touch a line and Estalon knows which one you mean." },
  { id: "upload", n: "Upload, item by item", panel: "upload", v: "v3", b: 3, say: [["Product images. Same style, a bit warmer.", "tests-ok"], ["What do you have so far?", "brief"]], note: "Photos go up while the call carries on. The count comes from the photos, not from what it heard." },
  { id: "tests-ok", n: "Price of the test images", panel: "tapTests", v: "v4", b: 4, say: [["Yes, I approve.", "!voice"]], note: "One tap covers all ten. Saying yes is never enough." },
  { id: "tests", n: "Ten test images", panel: "tests", v: "v5", b: 4, say: [["I like the first one.", "!pick"]], note: "Swipe through them, or look at all ten together." },
  { id: "picked", n: "The look is chosen", panel: "tests", v: "v6", b: 5, say: [["Launch it.", "approve"], ["What do you have so far?", "brief"]], note: "The picked image becomes this client’s saved style." },
  { id: "approve", n: "Price and approve", panel: "approve", v: "v7", b: 6, say: [["Yes, I approve.", "!voice"]], note: "Estalon warns first, then the panel opens. Only the tap starts it." },
  { id: "progress", n: "Progress", panel: "progress", v: "v8", b: 7, say: [["Open the bag.", "viewer"], ["Who else are we working on?", "clients"]], note: "Sped up here. In the real app an image takes about a minute." },
  { id: "viewer", n: "One image, full screen", panel: "viewer", v: "v9", b: 7, say: [["Fix this part.", "edit"], ["Compare it with the real one.", "compare"]], note: "Swipe for the next one. Estalon always knows which image is open." },
  { id: "edit", n: "Circle it and say it", panel: "edit", v: "v17", b: 7, say: [["Make the handles darker.", "!edit"]], note: "Draw on the picture with a finger. Only the circled part may change." },
  { id: "compare", n: "Compare", panel: "compare", v: "v11", b: 7, say: [["Looks right. Show me everything.", "past"], ["Fix this part.", "edit"]], note: "Real photo beside the made one, or before and after the fix." },
  { id: "past", n: "Past work", panel: "past", v: "v12", b: 7, say: [["That’s all for today.", "end"], ["Open the bag.", "viewer"]], note: "Everything made for this client, newest on top." },
  { id: "end", n: "The call ends", panel: "end", v: "v21", b: 7, say: [["Start again", "start", 1]], note: "Work keeps running after the call ends." },

  { id: "brief", g: "Opens when needed", n: "Live brief", panel: "brief", v: "v20", say: [["All good, carry on.", "!back"]], note: "The same record the job runs from, so nothing is typed twice." },
  { id: "clients", n: "Client switcher", panel: "clients", v: "v13", say: [["Hadi Test Store.", "ask"], ["Go back.", "!back"]], note: "Saying the name does the same as the tap. The other three are samples." },
  { id: "links", n: "Links", panel: "links", v: "v14", b: 2, say: [["Here are four.", "!paste"], ["Go back.", "!back"]], note: "Each link says if it was used, and why not." },
  { id: "brand", n: "Brand kit", panel: "brand", v: "v16", b: 2, say: [["Nice. I have three new products.", "upload"], ["Go back.", "!back"]], note: "The style guide as pictures, for you or your client." },
  { id: "settings", n: "Settings and Lebanese", panel: "settings", v: "v15", say: [["Yes, talk to me in Lebanese.", "!leb"], ["Go back.", "!back"]], note: "Offered once, near the start. Every setting can be changed by asking." },

  { id: "mic", g: "When something goes wrong", n: "Microphone is off", panel: "mic", say: [["Microphone is on now", "greet", 1]], note: "Estalon cannot speak for itself here, so the screen does." },
  { id: "weak", n: "Weak connection", panel: "weak", v: "v23", b: 4, say: [["Connection is back", "ask", 1]], note: "Nothing said is lost. A voice note is the backup." },
];
