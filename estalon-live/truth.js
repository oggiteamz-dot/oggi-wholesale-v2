// Estalon Live · the truth check (Desk #928, Dec 19 2026). The voice sometimes says "it is in front of you" and forgets to open it. After each of its
// answers the app compares the words with what is really there. Opening something is free, so the app simply does it. Everything else goes back to
// the voice as a fact, so it corrects itself. Money is never touched here.
const NAMES = [["uploader", /upload|[أا]بلودر/i], ["brief", /\bbrief\b|بريف/i], ["links", /\blinks?\b (panel|area|box)|(paste|put|drop) (it|the link|your link)|مطرح (ال)?لينك/i], ["search", /\bsearch (panel|window|area)\b|\bbrowser\b|براوزر/i], ["style_guide", /style ?guide|ستايل ?[غجكگ]ا?ي?يد|دليل الستايل/i], ["talk", /transcript|النص الكامل/i]];
const SHOWN = /قد[ّ]?امك|عال?ى? ?ال?شاشة|عالشاشة|فتحت|منفتح|رح ا?[أن]?فتح|مفتوح|in front of you|on (your|the) screen|\bopen(ed|ing)?\b|here (it is|is|are|you go)|there (it is|you go)|up now/i;
const AWAY = /شيل|شلت|سك[ّ]?ر|خب[ّ]?ي|ز[غع]ر|صغ[ّ]?ر|\bclos|\baway\b|\bhid(e|ing)\b|remov|smaller/i, CARD = /كبس|الز[ّ]?ر\b|الكارت|\bbutton\b|\byour tap\b|\btap (it|the)|\bcard\b/i, OLD = /[\u064b-\u0652]/g;
const photo = (t) => { const m = /(?:photo|صورة|الصورة)\s*(?:رقم\s*)?(\d+)/i.exec(t); return m ? `photo ${+m[1]}` : null; };
// false things it has really said (Dec 20): that a call is paid by the minute, and that nothing is bigger when something is
const MONEY = /\b(cost|price|bill|billed|paid|pay|charge|charged|tracks?|calculat\w*|based on)\b|كلفة|تكلفة|سعر|بتدفع|محسوب/i, CLOCK = /\b(time (connected|you are connected|online)|connected time|connection time|session time|duration|by the minute|per minute|how long|length of (the|our) (call|session))\b|حسب (ال)?وقت|عال?دقيقة|مدة (ال)?(اتصال|مكالمة)/i, NOTTIME = /\bnot\b|n't|\bnever\b|rather than|instead of|مش|مو\b|ليس/i;
const OWN = /\b(OGGI|we|our team) (has |have )?(trained|built|developed) (our|its|my|the) own (AI|model)|\bour own (AI )?model\b/i, MOST = /\b(biggest|largest|maximum|max|as big as|can't (go|get) (any )?bigger|full ?screen|entire screen|whole screen)\b|أكبر شي|كامل الشاشة|ملء الشاشة|فل سكرين/i, ASKMOST = /\b(biggest|bigger|full ?screen|largest|max)\b|أكبر|فل سكرين|كامل/i;

// "I'll make it smaller": said, and then nothing happened (Dec 20)
const PROMISE = /(رح|راح|هلّ?أ)\s+\S*(فتح|صغ|كبر|عرض|شيل|سك|خب|ضيف|فرج|رتب|رجع|حط|خلي)|\b(I'll|I will|let me|I'm going to|going to)\s+(just )?(open|close|show|put|bring|make it|make the|move|shrink|enlarge|resize|clear|hide|pull up|arrange)\b/i;
// results announced before anything was searched (Dec 20)
const FOUND = /\b(results?|photos|pictures|images) (are|is) (ready|here|in|up|there)\b|\bhere are\b|\bI('ve| have)? ?found\b|(النتايج|النتائج|الصور) (جاهز|صار|موجود|هون)|لقيت|\bthese are the (results|photos|pictures)/i;
const ORDER = /\b(open|close|show|put|bring|make|move|smaller|bigger|full ?screen|clear|hide|arrange|search|find)\b|افتح|سك[ّ]?ر|فرج|حط|شيل|زغر|صغ|كبر|رتب|رجع|عم[ي]?ل/i, ARAB = /[\u0621-\u064a]/g, LATIN = /[a-z]/gi, ASKLANG = /arabic|lebanese|english|لبناني|عربي|إنجليزي|انجليزي|انكليزي/i;

/** @param s {said, asked, did: names of tools used in this answer, open: ids now visible, card: is a card there, exists: (id) => bool, whole: id that covers the page, button: is there another button to tap, unsearched: the search still waits for their tap, keep: they asked for Arabic}
 *  @returns {open} | {act} | null */
export function check({ said = "", asked = "", did = [], open = [], card = false, busy = 0, exists = () => true, whole = null, button = false, keep = false, unsearched = false }) {
  const t = said.replace(OLD, ""), q = asked.replace(OLD, ""); if (!t.trim()) return null;
  if (OWN.test(t) && !/\bnot\b|n't|\bnever\b|did ?n.t/i.test(t)) return { act: "You said that OGGI trained or owns its own AI model. That is not true: Estalon is OGGI's product and uses outside AI models. Correct it in one sentence" };
  for (const part of t.split(/[.!?؟]\s/)) if (CLOCK.test(part) && (MONEY.test(part) || MONEY.test(q) || /token/i.test(q)) && !NOTTIME.test(part)) return { act: "You said that the call is paid by time. That is not true: it is paid by tokens, for what is said and for what you read again at every answer; staying connected in silence costs nothing. Correct it in one short sentence" };
  if (unsearched && FOUND.test(t) && !/[?؟]\s*$/.test(t)) return { act: "You spoke as if there were results, but nothing was searched yet: it waits for their tap on the button with the price. Say that in one short sentence" };
  if (PROMISE.test(t) && ORDER.test(q) && !did.length && !/\?|؟/.test(t)) return { act: "You said that you would do it, but you called no tool, so nothing happened. Do it now with the tool, and say nothing more than a word" };
  // an English sentence answered in Arabic
  if (!ASKLANG.test(q) && !ASKLANG.test(t) && (q.match(LATIN) ?? []).length > 12 && !ARAB.test(q) && (t.match(ARAB) ?? []).length > (t.match(LATIN) ?? []).length * 2 && (t.match(ARAB) ?? []).length > 12 && !keep) return { act: "They spoke English and you answered in Arabic. Say the same again in English, shortly, and go on in English" };
  if (MOST.test(t) && ASKMOST.test(q) && !whole && open.length && !NOTTIME.test(t) && !AWAY.test(t)) return { act: "You said that it is as big as it can be, but nothing covers the whole page now. Make it really full with the tool screen, size full, or say that it can still grow" };
  // it speaks of a button or a card, and there is none, and nothing is being made
  if (CARD.test(t) && !card && !button && !busy && !did.some((n) => /^(propose_|search)/.test(n))) return { act: "You spoke of a card or a button, but there is none on the screen. If you know what they want, call propose_picture or propose_change now; otherwise ask the one thing you still need" };
  if (!SHOWN.test(t) || AWAY.test(t) || did.length) return null;
  const named = (x) => [...NAMES.filter(([, re]) => re.test(x)).map(([id]) => id), photo(x)].filter((id) => id && exists(id)), mine = named(t), theirs = AWAY.test(q) ? [] : named(q), want = (mine.length ? mine : theirs).filter((id) => !open.includes(id));
  if (want.length) return { open: want };
  if (!mine.length && !theirs.length && !open.length && !card && !/[?؟]\s*$/.test(t)) return { act: "You said that something is in front of them, but the screen is empty. Open what you meant now" };
  return null;
}
