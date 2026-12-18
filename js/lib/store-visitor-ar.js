// Arabic for js/lib/store-visitor.js and the banner button (18 Dec 2026, Desk #942).
import { AR } from "./i18n.js";
const add = {
  "Colours": "الألوان", "Sizes": "المقاسات", "Fabric": "القماش", "About it": "عن القطعة",
  "Prices are for registered shops. Signing up takes a minute and you can order straight away.": "الأسعار للمحلات المسجّلة. التسجيل بياخد دقيقة وفيك تطلب فوراً.",
  "Wholesale prices": "أسعار الجملة",
  "{store} is open to every shop: sign up and start ordering straight away.": "{store} مفتوح لكل المحلات: سجّل وابدأ الطلب فوراً.",
  "Sign up and {store} will let you in to see prices and order.": "سجّل، و{store} بيفتحلك الأسعار والطلب.",
  "Show the list": "إظهار اللائحة", "Nothing called “{q}” yet.": "ما في شي اسمه «{q}» بعد.", "Nothing here yet.": "ما في شي هون بعد.",
  "Create new category": "إنشاء فئة جديدة", "Choose or type a category": "اختر فئة أو اكتبها",
  "Banner button": "زر البانر", "What it says": "شو مكتوب عليه", "What it opens": "شو بيفتح", "Save button": "احفظ الزر",
  "Every product": "كل المنتجات", "One category": "فئة وحدة", "One product": "منتج واحد", "The offer": "العرض", "The sign-up page": "صفحة التسجيل",
  "Which category": "أي فئة", "Which product": "أي منتج", "Shop the offer": "تسوّق العرض", "Sign up": "تسجيل",
  "View as buyer": "شوف متل الزبون", "Open my store as a buyer": "افتح متجري متل الزبون",
  "While an offer is running. With no offer it opens every product.": "طول ما في عرض شغّال. إذا ما في عرض بيفتح كل المنتجات.",
  "For a shop that is not signed in. Your buyers go to every product.": "للمحل اللي مش مسجّل دخول. زبائنك بيروحو على كل المنتجات.",
  "You have no picture or video on top, so the button sits on the products in your banner.": "ما عندك صورة أو فيديو فوق، فالزر بيطلع على منتجات البانر.",
  "{n} pictures, one after another": "{n} صور، وحدة ورا التانية",
  "Shop the collection": "تسوّق المجموعة",
  "Create an offer": "إنشاء عرض", "Running now": "شغّال هلّأ", "Open the offers": "افتح العروض",
};
for (const [k, v] of Object.entries(add)) if (!(k in AR)) AR[k] = v;
