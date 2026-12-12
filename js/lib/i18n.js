// =============================================================================
// OGGI Wholesale v2 — ENGLISH + ARABIC                    Chat 2, Desk #778, 12 Dec 2026
// =============================================================================
// The brief's standing rule: "Arabic and English, right-to-left must work."
// Until today there was no Arabic screen anywhere (census §0.4). This is the
// foundation every later chat builds on:
//
//   t("Sign up", vars)   the string in the person's language. The ENGLISH text
//                        is the key, so a screen reads naturally in its own
//                        source and a missing Arabic line falls back to English
//                        rather than to a blank or a key name.
//   applyDir(el)         dir="rtl" + lang="ar" on a screen, so the layout flips.
//   translateDom(root)   ⭐ swaps known English text for Arabic AFTER a screen
//                        has drawn itself. This is how an OLD screen becomes
//                        bilingual without one of its lines being edited — Gate 1
//                        (check_no_feature_loss.sh) forbids changing those
//                        lines, and translating by rewriting them is exactly the
//                        kind of rewrite that has lost features here before.
//   langToggle()         the "العربية / English" button.
//
// Arabic here is plain, clear Arabic for a screen — short words a shop owner
// in Beirut reads at a glance. Lebanese dialect is for scripts and voice, not UI.
// =============================================================================

const KEY = "oggi.lang";

/** English → Arabic. Placeholders in {braces} are filled by t(). */
export const AR = {
  // ---- shared
  "العربية": "العربية",
  "English": "English",
  "Loading…": "جارٍ التحميل…",
  "Try again": "حاول مجدداً",
  "Back": "رجوع",
  "Save": "حفظ",
  "Saving…": "جارٍ الحفظ…",
  "Saved.": "تم الحفظ.",
  "Nothing to change.": "لا شيء لتغييره.",
  "Sign out": "تسجيل الخروج",
  "Optional": "اختياري",

  // ---- Chat 9: WhatsApp (send photos, broadcast, set up, order messages)
  "WhatsApp": "واتساب",
  "Set up": "الإعداد",
  "Send your products to your customers — from your own WhatsApp, or to hundreds at once from WhatsApp Business.": "أرسل منتجاتك إلى زبائنك — من واتساب الخاص بك، أو إلى المئات دفعة واحدة من واتساب للأعمال.",
  "No products yet": "لا منتجات بعد",
  "Add products in Inventory, then come back to send them on WhatsApp.": "أضف منتجات في المخزون، ثم عد لإرسالها على واتساب.",
  "Search a code or a name": "ابحث برمز أو اسم",
  "Only products with photos": "المنتجات التي لها صور فقط",
  "selected": "محدد",
  "Select all shown": "حدد كل المعروض",
  "Clear": "مسح",
  "Send on WhatsApp": "أرسل على واتساب",
  "Nothing matches.": "لا شيء يطابق.",
  "Could not load": "تعذّر التحميل",
  "Broadcast to hundreds of customers in one click": "أرسل إلى مئات الزبائن بضغطة واحدة",
  "This needs your own WhatsApp Business number, connected once. Your personal WhatsApp is never used for this, so it cannot be banned for it.": "يحتاج هذا إلى رقم واتساب للأعمال خاص بك، تربطه مرة واحدة. لا يُستعمل رقمك الشخصي أبداً لهذا، لذلك لا يمكن حظره بسببه.",
  "Connect WhatsApp Business": "اربط واتساب للأعمال",
  "Who gets it": "من يستلمها",
  "All customers": "كل الزبائن",
  "Traders": "التجار",
  "Regular customers": "الزبائن العاديون",
  "The message": "الرسالة",
  "Template name (approved by Meta)": "اسم القالب (الموافق عليه من ميتا)",
  "Template language": "لغة القالب",
  "My template says {{1}} for the customer's name": "قالبي يحتوي {{1}} لاسم الزبون",
  "My template has a photo at the top": "قالبي فيه صورة في الأعلى",
  "Check and send": "راجع وأرسل",
  "{n} customers with a phone number — tap to choose": "{n} زبون لديهم رقم هاتف — اضغط للاختيار",
  "Photo at the top": "الصورة في الأعلى",
  "{n} customers × ${rate} (Meta's price per marketing message) ≈ ${cost}. Meta bills your Business account, not OGGI.": "{n} زبون × ${rate} (سعر ميتا لكل رسالة تسويقية) ≈ ${cost}. ميتا تحاسب حسابك للأعمال، وليس OGGI.",
  "Send to {n} customers": "أرسل إلى {n} زبون",
  "Type the exact template name from Meta (small letters, numbers and _).": "اكتب اسم القالب كما هو في ميتا (أحرف صغيرة وأرقام و _).",
  "Tap again to send to {n} customers (≈ ${cost})": "اضغط مرة ثانية للإرسال إلى {n} زبون (≈ ${cost})",
  "Sent to {s}. Not sent: {f}.": "أُرسلت إلى {s}. لم تُرسل: {f}.",
  "Meta said": "قالت ميتا",
  "Nothing was sent.": "لم يُرسل شيء.",
  "Meta charges per message": "ميتا تحاسب على كل رسالة",
  "About ${m} for each marketing message (new products, offers) and ${u} for an order update, in Lebanon. Meta bills your own Business account.": "حوالي ${m} لكل رسالة تسويقية (منتجات جديدة، عروض) و${u} لتحديث طلب، في لبنان. ميتا تحاسب حسابك للأعمال.",
  "Meta's price list": "لائحة أسعار ميتا",
  "The 24-hour rule": "قاعدة الـ24 ساعة",
  "You can write freely to a customer only within 24 hours of their last message to you. Outside that, WhatsApp only lets you send a template Meta approved in advance.": "يمكنك مراسلة الزبون بحرية فقط خلال 24 ساعة من آخر رسالة منه. بعد ذلك، يسمح واتساب فقط بإرسال قالب وافقت عليه ميتا مسبقاً.",
  "Templates": "القوالب",
  "Write your template once in Meta's WhatsApp Manager (for example “New arrivals” with a photo). Meta approves it, usually within minutes. Then type its name here.": "اكتب قالبك مرة واحدة في مدير واتساب لدى ميتا (مثلاً «وصل حديثاً» مع صورة). توافق عليه ميتا عادةً خلال دقائق. ثم اكتب اسمه هنا.",
  "Open WhatsApp Manager": "افتح مدير واتساب",
  "WhatsApp Business is connected": "واتساب للأعمال مربوط",
  "Broadcasts and order messages go from your Business number.": "الرسائل الجماعية ورسائل الطلبات تُرسل من رقمك للأعمال.",
  "Not connected yet": "غير مربوط بعد",
  "Until then you can still send photos from your own WhatsApp (Send photos tab).": "حتى ذلك الحين يمكنك إرسال الصور من واتساب الخاص بك (تبويب إرسال الصور).",
  "Connect your WhatsApp Business number": "اربط رقم واتساب للأعمال",
  "Use a phone number that is NOT on normal WhatsApp (a new SIM or a landline is fine).": "استعمل رقماً غير مسجّل على واتساب العادي (خط جديد أو هاتف أرضي يفي بالغرض).",
  "In Meta for Developers, create an app, add WhatsApp, and add your number.": "في Meta for Developers، أنشئ تطبيقاً وأضف واتساب ثم أضف رقمك.",
  "Meta's guide": "دليل ميتا",
  "Copy the “Phone number ID” and a permanent access token, and paste them below.": "انسخ «Phone number ID» ورمز وصول دائم، والصقهما في الأسفل.",
  "Phone number ID": "معرّف رقم الهاتف",
  "Access token": "رمز الوصول",
  "saved": "محفوظ",
  "Saved — paste a new one to replace it": "محفوظ — الصق رمزاً جديداً لاستبداله",
  "Your own number, for a note when a new order arrives (optional)": "رقمك الخاص، لتصلك ملاحظة عند وصول طلب جديد (اختياري)",
  "Switch WhatsApp Business on": "شغّل واتساب للأعمال",
  "Send a test message to": "أرسل رسالة تجربة إلى",
  "Send test": "أرسل تجربة",
  "Sent. Check that phone.": "أُرسلت. تحقّق من ذلك الهاتف.",
  "Order messages to your customers": "رسائل الطلبات إلى زبائنك",
  "Like a tracker: your customer gets a WhatsApp when their order arrives, is confirmed, ships, is delivered or is cancelled — in Arabic, or English if that is their language.": "مثل التتبّع: يصل زبونك واتساب عندما يصل طلبه، ويُؤكَّد، ويُشحن، ويُسلَّم أو يُلغى — بالعربية، أو بالإنكليزية إن كانت لغته.",
  "Send order messages automatically": "أرسل رسائل الطلبات تلقائياً",
  "What they receive": "ماذا يصلهم",
  "Order-update template (optional, recommended)": "قالب تحديث الطلب (اختياري، ومُستحسن)",
  "Without a template, an order message only reaches a customer who wrote to you in the last 24 hours. With an approved “utility” template it always does. Its text must have {{1}} order number, {{2}} status and {{3}} your store name.": "بدون قالب، تصل رسالة الطلب فقط لزبون راسلك خلال آخر 24 ساعة. مع قالب «utility» موافق عليه تصل دائماً. يجب أن يحتوي نصه على {{1}} رقم الطلب و{{2}} الحالة و{{3}} اسم متجرك.",
  "Order messages start once WhatsApp Business is connected (step 1).": "تبدأ رسائل الطلبات بعد ربط واتساب للأعمال (الخطوة 1).",
  "Meta's prices (used for the estimate before a broadcast)": "أسعار ميتا (تُستعمل لتقدير الكلفة قبل الإرسال الجماعي)",
  "Marketing message": "رسالة تسويقية",
  "Order update": "تحديث طلب",
  "Filled in with Meta's rate for Lebanon from 1 October 2026. Meta changes it every few months.": "معبّأة بسعر ميتا للبنان ابتداءً من 1 تشرين الأول 2026. ميتا تغيّره كل بضعة أشهر.",
  "Saved messages": "الرسائل المحفوظة",
  "Used when you send photos. {store}, {items} and {link} are filled in for you.": "تُستعمل عند إرسال الصور. يُملأ {store} و{items} و{link} تلقائياً.",
  "New message": "رسالة جديدة",
  "Save this message": "احفظ هذه الرسالة",
  "Pick products and send their photos to your customers, or broadcast to all of them from WhatsApp Business.": "اختر منتجات وأرسل صورها إلى زبائنك، أو أرسل إليهم جميعاً من واتساب للأعمال.",
  "Send photos": "أرسل الصور",
  "Broadcast": "إرسال جماعي",
  "Send products on WhatsApp": "أرسل المنتجات على واتساب",
  "Pick products, send their photos with a ready message.": "اختر منتجات، وأرسل صورها مع رسالة جاهزة.",
  "Step-by-step WhatsApp Business setup, order messages to customers and broadcasts": "إعداد واتساب للأعمال خطوة بخطوة، ورسائل الطلبات للزبائن والإرسال الجماعي",
  "Tell the buyer on WhatsApp": "أخبر الزبون على واتساب",
  "Sent automatically": "تُرسل تلقائياً",
  "Automatic messages off": "الرسائل التلقائية متوقفة",
  "Send to {name}": "أرسل إلى {name}",
  "This customer has no phone number saved. Add one in Clients to message them.": "لا يوجد رقم هاتف محفوظ لهذا الزبون. أضفه في الزبائن لمراسلته.",
  "Send these automatically": "أرسلها تلقائياً",
  "{n} products · {m} photos": "{n} منتج · {m} صورة",
  "{n} of these have no photo yet — only their name and price go in the message.": "{n} منها بلا صورة بعد — يُرسل اسمها وسعرها فقط في الرسالة.",
  "Send as": "أرسل كـ",
  "Loose photos": "صور منفصلة",
  "One zip file": "ملف مضغوط واحد",
  "Quality": "الجودة",
  "Normal (fast)": "عادية (سريعة)",
  "Full resolution": "دقة كاملة",
  "Message": "الرسالة",
  "{store} {items} {link} are filled in for you.": "يُملأ {store} و{items} و{link} تلقائياً.",
  "Open WhatsApp for": "افتح واتساب لـ",
  "I will choose in WhatsApp": "سأختار في واتساب",
  "Get photos ready": "جهّز الصور",
  "This sends from your own WhatsApp, one chat or group at a time. To reach hundreds of customers at once without risking your number, use WhatsApp Business.": "هذا يرسل من واتساب الخاص بك، محادثة أو مجموعة في كل مرة. للوصول إلى مئات الزبائن دفعة واحدة دون تعريض رقمك للخطر، استعمل واتساب للأعمال.",
  "Set it up": "أعدّه",
  "Arabic (default)": "عربي (افتراضي)",
  "English (default)": "إنكليزي (افتراضي)",
  "Message saved.": "تم حفظ الرسالة.",
  "Getting photos ready… {d} of {n}": "جارٍ تجهيز الصور… {d} من {n}",
  "Making the zip…": "جارٍ إنشاء الملف المضغوط…",
  "{n} photos ready ({mb} MB). {f} could not be fetched (kept on another website).": "{n} صورة جاهزة ({mb} ميغابايت). تعذّر جلب {f} (محفوظة على موقع آخر).",
  "{n} photos ready ({mb} MB).": "{n} صورة جاهزة ({mb} ميغابايت).",
  "Send photos {a}–{b} on WhatsApp": "أرسل الصور {a}–{b} على واتساب",
  "Sent to WhatsApp": "أُرسلت إلى واتساب",
  "If the message is not under the photos in WhatsApp, paste it — it is copied.": "إن لم تظهر الرسالة تحت الصور في واتساب، الصقها — فهي منسوخة.",
  "This phone would not open WhatsApp. Try again, or send as a zip.": "لم يفتح هذا الهاتف واتساب. حاول مجدداً، أو أرسل كملف مضغوط.",
  "WhatsApp opened": "فُتح واتساب",
  "The photos are in your Downloads. Drag them into the WhatsApp chat that just opened.": "الصور في مجلد التنزيلات. اسحبها إلى محادثة واتساب التي فُتحت للتو.",

  // ---- Chat 7: the buyer's product card, cart and orders
  "Fabric": "القماش",
  "tap again to see it big": "اضغط مرة ثانية لتراه كبيراً",
  "{colour} — tap again to see it big": "{colour} — اضغط مرة ثانية لتراه كبيراً",
  "{n} in your cart": "{n} في سلتك",
  "Add series": "أضف سلسلة",
  "Add pack": "أضف رزمة",
  "Orders waiting for the wholesaler": "طلبات بانتظار التاجر",
  "Not confirmed yet, so you can still change them.": "لم تُؤكَّد بعد، لذلك يمكنك تغييرها.",
  "Change this order": "غيّر هذا الطلب",
  "Opening your order…": "جارٍ فتح طلبك…",
  "Your order is back in your cart. Change it, then send it again.": "طلبك عاد إلى السلة. غيّره ثم أرسله من جديد.",
  "{n} line(s) could not be held — someone else took that stock.": "تعذّر حجز {n} من الأصناف — أخذ أحدهم هذه الكمية.",
  "You are changing your order from {date}": "أنت تغيّر طلبك من {date}",
  "Send it again to place it. Until then the wholesaler sees it as changed.": "أرسله من جديد ليُسجَّل. حتى ذلك الحين يراه التاجر كطلب تم تغييره.",
  "Your order goes back into your cart so you can change it. Send it again when you are done.": "سيعود طلبك إلى السلة لتغيّره. أرسله من جديد عندما تنتهي.",
  "{n} pieces": "{n} قطعة",
  "Order details": "تفاصيل الطلب",
  "Close": "إغلاق",
  "Placed {date}": "أُرسل في {date}",
  "Waiting for the wholesaler": "بانتظار التاجر",
  "Confirmed": "مؤكَّد",
  "Shipped": "تم الشحن",
  "Delivered": "تم التسليم",
  "Cancelled": "ملغى",
  "Total": "المجموع",
  "Your note": "ملاحظتك",
  "pack": "رزمة",
  "Tap a photo to see it big.": "اضغط على الصورة لتراها كبيرة.",

  // ---- the store's sign-up page
  "Sign up to {store}": "التسجيل في {store}",
  "Create your account to order from {store}.": "أنشئ حسابك لتطلب من {store}.",
  "{store} checks every new shop before letting it in. Sign up now — you will see their goods as soon as they approve you.":
    "يراجع {store} كل متجر جديد قبل قبوله. سجّل الآن وسترى البضاعة فور الموافقة عليك.",
  "{store} is open: sign up and start ordering straight away.":
    "{store} مفتوح للجميع: سجّل وابدأ الطلب فوراً.",
  "Company / shop name": "اسم الشركة / المتجر",
  "Owner's name": "اسم صاحب المتجر",
  "What do you sell?": "ماذا تبيع؟",
  "Womenswear, kidswear…": "ملابس نسائية، ملابس أطفال…",
  "Phone number": "رقم الهاتف",
  "This is how they reach you about your orders.": "هكذا يتواصلون معك بخصوص طلباتك.",
  "You are a…": "أنت…",
  "Trader": "تاجر",
  "A shop or business buying wholesale": "متجر أو شركة تشتري بالجملة",
  "Regular customer": "زبون عادي",
  "Buying for yourself": "تشتري لنفسك",
  "Choose a username": "اختر اسم مستخدم",
  "Choose a password": "اختر كلمة مرور",
  "At least 6 characters. You can change it later.": "6 أحرف على الأقل. يمكنك تغييرها لاحقاً.",
  "Sign up": "تسجيل",
  "Signing you up…": "جارٍ التسجيل…",
  "See their products first": "شاهد منتجاتهم أولاً",
  "Already have an account? Sign in": "لديك حساب؟ سجّل الدخول",
  "Please give your company or shop name.": "يرجى كتابة اسم الشركة أو المتجر.",
  "Please give a phone number we can reach you on.": "يرجى كتابة رقم هاتف للتواصل معك.",
  "Please choose trader or regular customer.": "يرجى الاختيار: تاجر أو زبون عادي.",
  "Your username needs at least 3 characters.": "اسم المستخدم يحتاج 3 أحرف على الأقل.",
  "Your password needs at least 6 characters.": "كلمة المرور تحتاج 6 أحرف على الأقل.",
  "This store's sign-up page isn't available.": "صفحة التسجيل لهذا المتجر غير متاحة.",
  "Ask the store for a new link.": "اطلب من المتجر رابطاً جديداً.",
  "We couldn't reach OGGI": "تعذّر الاتصال بـ OGGI",
  "Nothing is paid here. {store} invoices you the way they always do.":
    "لا يوجد دفع هنا. {store} يرسل لك الفاتورة كالمعتاد.",

  // ---- endings
  "You're in": "تم تسجيلك",
  "{store} is in your account. Open it and start ordering.": "{store} أصبح في حسابك. افتحه وابدأ الطلب.",
  "Open the store": "افتح المتجر",
  "You already shop here": "أنت تتسوّق هنا مسبقاً",
  "{store} is already in your account.": "{store} موجود في حسابك مسبقاً.",

  // ---- waiting for approval
  "Waiting for approval": "بانتظار الموافقة",
  "You're signed up. {store} will check your details and let you in.":
    "تم تسجيلك. سيراجع {store} معلوماتك ويسمح لك بالدخول.",
  "They usually answer within {time}.": "عادةً يردّون خلال {time}.",
  "It has been longer than usual. Send them a message on WhatsApp.":
    "تأخّر الرد أكثر من المعتاد. راسلهم على واتساب.",
  "You will see their goods and prices here as soon as they say yes.":
    "سترى البضاعة والأسعار هنا فور موافقتهم.",
  "Check again": "تحقّق مجدداً",
  "Approved — opening the store…": "تمت الموافقة — جارٍ فتح المتجر…",
  "Not approved": "لم تتم الموافقة",
  "{store} did not approve this request.": "لم يوافق {store} على هذا الطلب.",
  "Reason: {reason}": "السبب: {reason}",
  "Sign in with your phone number to see where your request stands.":
    "سجّل الدخول برقم هاتفك لترى حالة طلبك.",
  "Go to sign in": "اذهب لتسجيل الدخول",
  "a day": "يوم",
  "{n} days": "{n} أيام",
  "{n} hours": "{n} ساعات",
  "an hour": "ساعة",

  // ---- products before approval
  "{store} — products": "{store} — المنتجات",
  "Prices show once {store} lets you in.": "تظهر الأسعار بعد أن يقبلك {store}.",
  "{n} colours": "{n} ألوان",
  "1 colour": "لون واحد",
  "No products to show yet.": "لا توجد منتجات لعرضها بعد.",
  "Sign up to order": "سجّل لتطلب",

  // ---- my account
  "My account": "حسابي",
  "Your username, password and how {store} knows you.": "اسم المستخدم وكلمة المرور وكيف يعرفك {store}.",
  "Please choose your own password": "يرجى اختيار كلمة مرور خاصة بك",
  "You are using a password someone else set for you. Choose your own now.":
    "أنت تستخدم كلمة مرور وضعها شخص آخر. اختر كلمة مرورك الآن.",
  "Shop": "المتجر",
  "Username": "اسم المستخدم",
  "New username": "اسم مستخدم جديد",
  "Leave empty to keep it": "اتركه فارغاً للإبقاء عليه",
  "New password": "كلمة مرور جديدة",
  "Current password": "كلمة المرور الحالية",
  "Needed to save any change.": "مطلوبة لحفظ أي تغيير.",
  "Enter your current password.": "أدخل كلمة المرور الحالية.",
  "Language": "اللغة",
  "Not set": "غير محدد",

  // ---- older public pages, translated in place by translateDom()
  // join.js (a share link)
  "Opening your invitation…": "جارٍ فتح الدعوة…",
  "Invitation": "دعوة",
  "Your shop's name": "اسم متجرك",
  "Your name": "اسمك",
  "Your phone number": "رقم هاتفك",
  "Use the number they sent this to and you are straight in.": "استخدم الرقم الذي أُرسل إليه الرابط وستدخل مباشرة.",
  "Optional. It helps them show you the right things.": "اختياري. يساعدهم على عرض ما يناسبك.",
  "At least 6 characters. This signs you in to OGGI, not only to this store.": "6 أحرف على الأقل.",
  "This link isn't active": "هذا الرابط غير فعّال",
  "Please give your shop's name.": "يرجى كتابة اسم متجرك.",
  // public-order.js (an invitation)
  "has set up an account for you to order online.": "أنشأ لك حساباً لتطلب عبر الإنترنت.",
  "At least 6 characters.": "6 أحرف على الأقل.",
  "Create my account": "أنشئ حسابي",
  "Creating your account…": "جارٍ إنشاء حسابك…",
  "This invitation was withdrawn": "تم سحب هذه الدعوة",
  "This invitation has already been used": "تم استخدام هذه الدعوة مسبقاً",
  "This invitation has expired": "انتهت صلاحية هذه الدعوة",
  "This link doesn't work": "هذا الرابط لا يعمل",
  "Sign in": "تسجيل الدخول",
  // login.js (the buyer's side)
  "Sign in with the phone number your wholesaler has for you.": "سجّل الدخول برقم الهاتف المسجّل لدى التاجر.",
  "Phone number or email": "رقم الهاتف أو البريد الإلكتروني",
  "Password": "كلمة المرور",
  "Sign in with a wholesaler code instead": "سجّل الدخول برمز التاجر بدلاً من ذلك",
  "Sign in with your phone number instead": "سجّل الدخول برقم هاتفك بدلاً من ذلك",
  "Don't have an account? Request access": "ليس لديك حساب؟ سجّل الآن",
  "Wholesaler code": "رمز التاجر",
  "from your wholesaler": "من التاجر",
  "Signing in…": "جارٍ تسجيل الدخول…",
  "Enter your phone number and password": "أدخل رقم هاتفك وكلمة المرور",
  "Fill in all three fields": "املأ الحقول الثلاثة",
  // ---- Chat 4 (Desk #778): quick add, type-a-code, first-time guide, group pricing
  "Type or scan a product code": "اكتب رمز المنتج أو امسحه",
  "e.g. SG3286B": "مثلاً SG3286B",
  "Open": "فتح",
  "Quick add": "إضافة سريعة",
  "Read a label": "اقرأ ملصقاً",
  "No product has the code {code} yet.": "لا يوجد منتج بالرمز {code} بعد.",
  "Create {code}": "أنشئ {code}",
  "Getting started — 3 steps": "البداية — 3 خطوات",
  "Hide": "إخفاء",
  "Add your first product": "أضف منتجك الأول",
  "Its code, name, colours, sizes and price. Photos can come later.": "الرمز والاسم والألوان والمقاسات والسعر. الصور لاحقاً.",
  "Done": "تم",
  "Your catalog": "الكتالوج الخاص بك",
  "New products go into your main catalog automatically. Make more catalogs for seasons or offers.": "تدخل المنتجات الجديدة إلى الكتالوج الرئيسي تلقائياً. أنشئ كتالوجات أخرى للمواسم أو العروض.",
  "Open catalogs": "افتح الكتالوجات",
  "How do you sell it?": "كيف تبيعه؟",
  "By series or box, by size, by colour — or any amount.": "بالسيري أو بالكرتونة، بالمقاس، باللون — أو بأي كمية.",
  "By series / box": "بالسيري / بالكرتونة",
  "A set size mix per colour, e.g. 1 S, 2 M, 1 L": "توزيع مقاسات ثابت لكل لون، مثلاً 1 S، 2 M، 1 L",
  "By size": "بالمقاس",
  "One size in every colour": "مقاس واحد بكل الألوان",
  "By colour": "باللون",
  "One colour in every size": "لون واحد بكل المقاسات",
  "Any amount": "أي كمية",
  "Buyers pick any number of each": "الزبون يختار أي عدد من كل قطعة",
  "That could not be saved.": "تعذّر الحفظ.",
  "Close": "إغلاق",
  "Read the label, box or invoice": "اقرأ الملصق أو الكرتونة أو الفاتورة",
  "Product code": "رمز المنتج",
  "No code? Make one": "ما في رمز؟ أنشئ واحداً",
  "Name": "الاسم",
  "e.g. Linen shirt": "مثلاً قميص كتان",
  "Category": "الفئة",
  "e.g. Linen shirts": "مثلاً قمصان كتان",
  "Colours": "الألوان",
  "Type a colour, then Add": "اكتب لوناً ثم اضغط إضافة",
  "Add": "إضافة",
  "Sizes": "المقاسات",
  "Another size, then Add": "مقاس آخر ثم إضافة",
  "Wholesale price": "سعر الجملة",
  "Per piece, every colour and size.": "للقطعة، لكل الألوان والمقاسات.",
  "In stock, each": "المخزون، لكل قطعة",
  "Optional. Pieces of every colour and size.": "اختياري. عدد القطع من كل لون ومقاس.",
  "Create product": "أنشئ المنتج",
  "Create, then add photos & details": "أنشئ، ثم أضف الصور والتفاصيل",
  "{n} items: {c} colours × {s} sizes": "{n} قطعة: {c} ألوان × {s} مقاسات",
  "Reading the photo…": "جارٍ قراءة الصورة…",
  "The label could not be read.": "تعذّرت قراءة الملصق.",
  "Filled from the photo — check it, then create.": "تمّت التعبئة من الصورة — راجعها ثم أنشئ.",
  "Created, with a problem on some items.": "تم الإنشاء، مع مشكلة في بعض القطع.",
  "Created": "تم الإنشاء",
  "{n} items, ready to sell. Photos can be added any time.": "{n} قطعة جاهزة للبيع. يمكن إضافة الصور في أي وقت.",
  "Add another": "أضف منتجاً آخر",
  "Add photos & details": "أضف الصور والتفاصيل",
  "Change prices for one group": "غيّر أسعار مجموعة واحدة",
  "One category or one catalog, by a percentage. See it first, then apply. It can be undone from the list below.": "فئة واحدة أو كتالوج واحد، بنسبة مئوية. شاهد النتيجة أولاً ثم طبّق. يمكن التراجع من القائمة أدناه.",
  "Catalog": "الكتالوج",
  "Which group": "أي مجموعة",
  "e.g. 10 or -5": "مثلاً 10 أو ‎-5",
  "Percentage": "النسبة المئوية",
  "Preview": "معاينة",
  "No categories yet": "لا توجد فئات بعد",
  "No catalogs yet": "لا توجد كتالوجات بعد",
  "Choose a group first.": "اختر مجموعة أولاً.",
  "Enter a percentage, e.g. 10 or -5.": "أدخل نسبة، مثلاً 10 أو ‎-5.",
  "Working it out…": "جارٍ الحساب…",
  "Nothing in that group has a price yet.": "لا يوجد سعر لأي منتج في هذه المجموعة بعد.",
  "{p} products ({v} items) in {g}": "{p} منتجات ({v} قطعة) في {g}",
  "{n} archived items are left alone.": "{n} قطعة مؤرشفة لن تتغيّر.",
  "Apply {pct}% to {p} products": "طبّق {pct}% على {p} منتجات",
  "{n} prices changed. Undo it from the list below if needed.": "تغيّر {n} سعر. يمكنك التراجع من القائمة أدناه.",
  "Every product starts with its code — the one on the box, the label or the invoice.": "كل منتج يبدأ برمزه — الرمز المكتوب على الكرتونة أو الملصق أو الفاتورة.",
  "Give it a short name buyers will recognise.": "أعطه اسماً قصيراً يعرفه الزبائن.",
  "Add at least one colour.": "أضف لوناً واحداً على الأقل.",
  "Pick the sizes it comes in.": "اختر المقاسات المتوفرة.",
  "Enter the wholesale price per piece.": "أدخل سعر الجملة للقطعة.",
  "AI reading isn't switched on yet. Type the details instead — everything else works. (Needs an AI key on the project.)": "قراءة الصور بالذكاء الاصطناعي غير مفعّلة بعد. اكتب التفاصيل بدلاً من ذلك — كل شيء آخر يعمل.",
  "Black": "أسود", "White": "أبيض", "Navy": "كحلي", "Grey": "رمادي", "Beige": "بيج", "Khaki": "خاكي",
  "Olive": "زيتي", "Brown": "بني", "Blue": "أزرق", "Sky": "سماوي", "Red": "أحمر", "Burgundy": "خمري",
  "Green": "أخضر", "Pink": "زهري", "Cream": "كريمي", "Mustard": "خردلي",
  "One size": "مقاس واحد",
  // ---- Chat 6 (Desk #778): storefronts, the hero, shop by category
  "Shop by category": "تسوّق حسب الفئة",
  "All": "الكل",
  "Shop now": "تسوّق الآن",
  "Our other shops": "متاجرنا الأخرى",
  "Sign up and order": "سجّل واطلب",
  "I have an account": "عندي حساب",
  "Sign up to see the goods": "سجّل لترى البضاعة",
  "This shop link is not available": "رابط هذا المتجر غير متاح",
  "It may have been switched off or renamed. Ask whoever sent it for the current link.": "ربما أُوقف أو تغيّر اسمه. اطلب الرابط الحالي ممن أرسله لك.",
  "This is what a shop sees before signing in.": "هكذا يرى المتجر صفحتك قبل تسجيل الدخول.",
  "Storefronts": "واجهات المتجر",
  "Your storefronts": "واجهات متجرك",
  "New storefront": "واجهة جديدة",
  "Several shops for one store — one per brand, or women and men apart. Each has its own link, picture or video, and catalogues.":
    "عدة واجهات لمتجر واحد — واحدة لكل ماركة، أو للنساء وللرجال كلٌّ على حدة. لكل واجهة رابطها وصورتها أو الفيديو الخاص بها وكتالوجاتها.",
  "One shop per brand, or women and men apart — each with its own link and its own picture or video.":
    "واجهة لكل ماركة، أو للنساء وللرجال كلٌّ على حدة — لكلٍّ منها رابطها وصورتها أو الفيديو الخاص بها.",
  "{n} storefronts — one link each. Tap to change the picture, the catalogues or the link.":
    "{n} واجهات — لكلٍّ منها رابط. اضغط لتغيير الصورة أو الكتالوجات أو الرابط.",
  "Choose which catalogues each storefront shows.": "اختر الكتالوجات التي تعرضها كل واجهة.",
  "{n} products · {c} catalogues": "{n} منتج · {c} كتالوج",
  "{n} products · your whole store": "{n} منتج · كل متجرك",
  "Main": "الرئيسية",
  "Main storefront": "الواجهة الرئيسية",
  "Hidden": "مخفية",
  "Shown": "ظاهرة",
  "Edit": "تعديل",
  "Copy link": "نسخ الرابط",
  "Copy this link": "انسخ هذا الرابط",
  "Link copied": "تم نسخ الرابط",
  "Storefront not found": "الواجهة غير موجودة",
  "It may have been changed on another phone. Go back to the list.": "ربما تغيّرت من هاتف آخر. ارجع إلى القائمة.",
  "Name it, pick what it shows, save — then add a picture or video.": "سمّها، اختر ما تعرضه، احفظ — ثم أضف صورة أو فيديو.",
  "Change what this storefront shows and how it looks.": "غيّر ما تعرضه هذه الواجهة وشكلها.",
  "e.g. Square Women": "مثلاً: Square نسائي",
  "One line under the name": "سطر تحت الاسم",
  "e.g. Linen and cotton for summer": "مثلاً: كتان وقطن للصيف",
  "Brand": "الماركة",
  "What it shows": "ماذا تعرض",
  "Tick the catalogues for this storefront. Tick none to show your whole store.": "اختر كتالوجات هذه الواجهة. إن لم تختر شيئاً تُعرض كل بضاعتك.",
  "Main catalogue": "الكتالوج الرئيسي",
  "Offer": "عرض",
  "No catalogues yet.": "لا توجد كتالوجات بعد.",
  "Before a shop is approved": "قبل الموافقة على المتجر",
  "Show products before approval": "اعرض المنتجات قبل الموافقة",
  "Photos and names only — prices stay hidden until you approve the shop.": "صور وأسماء فقط — تبقى الأسعار مخفية حتى توافق على المتجر.",
  "Link and web address": "الرابط وعنوان الموقع",
  "Link": "الرابط",
  "made from the name": "يُصنع من الاسم",
  "Your own web address": "عنوان موقعك الخاص",
  "When this address is connected, it opens this storefront. OGGI connects it for you.": "عند ربط هذا العنوان يفتح هذه الواجهة. OGGI يربطه لك.",
  "Hidden storefronts keep everything; their link stops working until you show them again.": "الواجهة المخفية تحتفظ بكل شيء، لكن رابطها يتوقف حتى تُظهرها مجدداً.",
  "Create storefront": "أنشئ الواجهة",
  "Picture or video at the top": "صورة أو فيديو في الأعلى",
  "A photo, a GIF or a short video (MP4, up to 25 MB). Videos play silently on loop.": "صورة أو GIF أو فيديو قصير (MP4 حتى 25 ميغابايت). الفيديو يعمل بلا صوت وبشكل متكرر.",
  "Upload picture or video": "ارفع صورة أو فيديو",
  "Replace": "استبدال",
  "Remove": "إزالة",
  "Button text": "نص الزر",
  "Save button text": "احفظ نص الزر",
  "Its link": "رابطها",
  "Make this the main storefront": "اجعلها الواجهة الرئيسية",
  "The main storefront is the one your store code and your own web address open.": "الواجهة الرئيسية هي التي يفتحها رمز متجرك وعنوان موقعك الخاص.",
  "This is now your main storefront.": "هذه الآن واجهتك الرئيسية.",
  "That link is taken. Try another one.": "هذا الرابط مستخدم. جرّب رابطاً آخر.",
  "Give the storefront a name (up to 80 letters).": "أعطِ الواجهة اسماً (حتى 80 حرفاً).",
  "The main storefront cannot be hidden. Make another one main first.": "لا يمكن إخفاء الواجهة الرئيسية. اجعل واجهة أخرى رئيسية أولاً.",
  "That web address is already used by another storefront.": "عنوان الموقع هذا مستخدم لواجهة أخرى.",

  // ---- Chat 8: the Desk and the store are one account; the Desk's review tools in the store
  "Open my Desk": "افتح مكتبي (Desk)",
  "Open my store": "افتح متجري",
  "Your Desk and your store are one account.": "مكتبك (Desk) ومتجرك حساب واحد.",
  "Your Desk and your store are one account. This opens your Desk, already signed in.": "مكتبك (Desk) ومتجرك حساب واحد. هذا يفتح مكتبك وأنت مسجّل الدخول.",
  "Your Desk could not be opened. Try again.": "تعذّر فتح مكتبك. حاول مجدداً.",
  "Opening your store…": "جارٍ فتح متجرك…",
  "This link has already been used or is too old.": "هذا الرابط استُخدم من قبل أو انتهت صلاحيته.",
  "Tap “Open my store” on your Desk again, or sign in here.": "اضغط «افتح متجري» في مكتبك مرة أخرى، أو سجّل الدخول هنا.",
  "From your Desk": "من مكتبك",
  "Voice note": "رسالة صوتية",
  "Notes": "الملاحظات",
  "Note": "ملاحظة",
  "Change asked": "طُلب تغيير",
  "Approved": "تمت الموافقة",
  "Recording": "جارٍ التسجيل",
  "Stop": "إيقاف",
  "Cancel": "إلغاء",
  "Delete": "حذف",
  "Send": "إرسال",
  "Sending…": "جارٍ الإرسال…",
  "Send as a change": "أرسلها كطلب تغيير",
  "Send as a comment": "أرسلها كتعليق",
  "Sent. The new version will appear here.": "تم الإرسال. ستظهر النسخة الجديدة هنا.",
  "Sent to the OGGI team.": "أُرسلت إلى فريق OGGI.",
  "Opening the microphone…": "جارٍ فتح الميكروفون…",
  "The microphone is blocked. Allow it in your phone settings, or write instead.": "الميكروفون مقفل. اسمح به من إعدادات هاتفك، أو اكتب بدلاً من ذلك.",
  "This phone cannot record here. Write your note instead.": "لا يمكن التسجيل على هذا الهاتف هنا. اكتب ملاحظتك بدلاً من ذلك.",
  "Play the voice note": "شغّل الرسالة الصوتية",
  "Voice note:": "الرسالة الصوتية:",
  "No notes yet. Write one, or record a voice note.": "لا ملاحظات بعد. اكتب واحدة أو سجّل رسالة صوتية.",
  "Write a comment to the OGGI team…": "اكتب تعليقاً لفريق OGGI…",
  "Change it": "غيّرها",
  "What should change? It comes back as a new version.": "ما الذي يجب تغييره؟ ستعود كنسخة جديدة.",
  "Redo": "أعد صنعها",
  "Write what to change.": "اكتب ما يجب تغييره.",
  "Write something or record a voice note.": "اكتب شيئاً أو سجّل رسالة صوتية.",
  "That voice note is too long. Keep it under 3 minutes.": "الرسالة الصوتية طويلة جداً. اجعلها أقل من 3 دقائق.",
  "This image is no longer here. Refresh the page.": "هذه الصورة لم تعد هنا. حدّث الصفحة.",
  "Sign in as the wholesaler first.": "سجّل الدخول كتاجر الجملة أولاً.",
  "It could not be sent. Check your connection and try again.": "تعذّر الإرسال. تحقق من الاتصال وحاول مجدداً.",
};

function hasStorage() {
  try { return typeof localStorage !== "undefined"; } catch { return false; }
}

/** 'ar' or 'en'. A saved choice wins; otherwise the phone's own language. */
export function lang() {
  try {
    const saved = hasStorage() ? localStorage.getItem(KEY) : null;
    if (saved === "ar" || saved === "en") return saved;
  } catch { /* private mode */ }
  try {
    const nav = (typeof navigator !== "undefined" && (navigator.language || "")) || "";
    if (/^ar\b/i.test(nav)) return "ar";
  } catch { /* no navigator */ }
  return "en";
}

export function setLang(l) {
  const v = l === "ar" ? "ar" : "en";
  try { if (hasStorage()) localStorage.setItem(KEY, v); } catch { /* private mode */ }
  try { document.dispatchEvent(new CustomEvent("v2:lang", { detail: { lang: v } })); } catch { /* no DOM */ }
  return v;
}

/** The string in the current language, with {placeholders} filled. */
export function t(en, vars) {
  let s = lang() === "ar" && Object.prototype.hasOwnProperty.call(AR, en) ? AR[en] : en;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(v == null ? "" : String(v));
  }
  return s;
}

/** dir + lang on one element. Scoped to a screen, never the whole document,
 *  so an Arabic sign-up page cannot flip a wholesaler's English console. */
export function applyDir(el) {
  if (!el || !el.setAttribute) return el;
  const ar = lang() === "ar";
  el.setAttribute("dir", ar ? "rtl" : "ltr");
  el.setAttribute("lang", ar ? "ar" : "en");
  return el;
}

/** "2 days", "about an hour" — for "they usually answer within …". */
export function humanWait(hours) {
  const h = Number(hours) || 0;
  if (h <= 1) return t("an hour");
  if (h < 24) return t("{n} hours", { n: h });
  const d = Math.round(h / 24);
  return d <= 1 ? t("a day") : t("{n} days", { n: d });
}

/** ⭐ Translate a screen that was drawn in English, without editing it.
 *  Only EXACT matches (after trimming) are swapped, so a sentence carrying a
 *  shop's name is never half-translated into nonsense. Text inside inputs a
 *  person typed is never touched — only text nodes and three attributes. */
export function translateDom(root, dict = AR) {
  if (!root || lang() !== "ar") return 0;
  let n = 0;
  const doc = root.ownerDocument || document;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
  for (const node of nodes) {
    const raw = node.nodeValue || "";
    const key = raw.trim();
    if (key && Object.prototype.hasOwnProperty.call(dict, key)) {
      node.nodeValue = raw.replace(key, dict[key]);
      n += 1;
    }
  }
  root.querySelectorAll?.("[placeholder],[aria-label],[title]").forEach((el) => {
    for (const attr of ["placeholder", "aria-label", "title"]) {
      const v = el.getAttribute(attr);
      if (v && Object.prototype.hasOwnProperty.call(dict, v.trim())) {
        el.setAttribute(attr, dict[v.trim()]);
        n += 1;
      }
    }
  });
  return n;
}

/** The language button. `onChange` re-renders the screen. */
export function langToggle(onChange) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn btn-ghost btn-sm lang-toggle";
  b.setAttribute("data-lang-toggle", "");
  b.textContent = lang() === "ar" ? "English" : "العربية";
  b.style.cssText = "min-height:44px;font-weight:650;";
  b.addEventListener("click", () => {
    setLang(lang() === "ar" ? "en" : "ar");
    if (typeof onChange === "function") onChange();
  });
  return b;
}
