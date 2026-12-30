// Names are typed in Arabic (farms, parcels, people, sensors). In English the app shows them in English
// letters: the English the admin gave to that very thing, else a built-in conversion:
//   مزرعة الأمل -> Al-Amal Farm      أرض ٦ -> Parcel 6      محمد علي -> Mohamed Ali
// Nothing is sent outside the app.
import i18n from "./i18n";

// A name together with its own English, as one text with invisible marks around it. Every page can use it
// like any other text; shown() picks the right one at the end.
const EDGE = "\u2063";
const MIDDLE = "\u2064";
export const both = (arabic: string, english: string | null | undefined): string => (english ? `${EDGE}${arabic}${MIDDLE}${english}${EDGE}` : arabic);
const BOTH = new RegExp(`${EDGE}([^${EDGE}${MIDDLE}]*)${MIDDLE}([^${EDGE}]*)${EDGE}`, "g");

// ---- The conversion ---------------------------------------------------------------------------

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const westernDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
/** The name without differences of typing: digits, extra spaces, tatweel. */
const key = (s: string) => westernDigits(s).replace(/ـ/g, "").replace(/\s+/g, " ").trim();

// Words with a known English meaning. A "kind" word (farm, garden ...) moves to the end:
// مزرعة الأمل -> Al-Amal Farm, but أرض ٦ -> Parcel 6 (a number stays after it).
const KIND: Record<string, string> = {
  مزرعة: "Farm",
  المزرعة: "Farm",
  حديقة: "Garden",
  الحديقة: "Garden",
  حقل: "Field",
  الحقل: "Field",
  أرض: "Parcel",
  ارض: "Parcel",
  قطعة: "Parcel",
  صندوق: "Box",
  جهاز: "Device",
  حساس: "Sensor",
  مشتل: "Nursery",
  بستان: "Orchard",
};
const WORDS: Record<string, string> = {
  الجامعة: "University",
  جامعة: "University",
  كلية: "Faculty",
  الزراعة: "Agriculture",
  الشمالية: "North",
  الشمالي: "North",
  شمال: "North",
  الشمال: "North",
  الجنوب: "South",
  الشرق: "East",
  الغرب: "West",
  الجنوبية: "South",
  الجنوبي: "South",
  جنوب: "South",
  الشرقية: "East",
  الشرقي: "East",
  شرق: "East",
  الغربية: "West",
  الغربي: "West",
  غرب: "West",
  الكبيرة: "Big",
  الكبير: "Big",
  الصغيرة: "Small",
  الصغير: "Small",
  الجديدة: "New",
  الجديد: "New",
  القديمة: "Old",
  القديم: "Old",
  التجريبية: "Demo",
  تجريبية: "Demo",
  مزارع: "Farm Owner",
  مفتش: "Inspector",
  مشرف: "Moderator",
  مسؤول: "Admin",
  المسؤول: "Admin",
  // Common names, written the usual Egyptian way.
  محمد: "Mohamed",
  أحمد: "Ahmed",
  احمد: "Ahmed",
  محمود: "Mahmoud",
  مصطفى: "Moustafa",
  مصطفي: "Moustafa",
  علي: "Ali",
  عمر: "Omar",
  عمرو: "Amr",
  يوسف: "Youssef",
  إبراهيم: "Ibrahim",
  ابراهيم: "Ibrahim",
  حسن: "Hassan",
  حسين: "Hussein",
  خالد: "Khaled",
  سعيد: "Saeed",
  طارق: "Tarek",
  كريم: "Karim",
  أيمن: "Ayman",
  ايمن: "Ayman",
  عادل: "Adel",
  سامي: "Samy",
  مجدي: "Magdy",
  هشام: "Hesham",
  وليد: "Walid",
  ياسر: "Yasser",
  جمال: "Gamal",
  صلاح: "Salah",
  عبد: "Abdel",
  الدفراوي: "El-Dafrawy",
  دفراوي: "Dafrawy",
  فاطمة: "Fatma",
  مريم: "Mariam",
  جودي: "Judy",
  نور: "Nour",
  سارة: "Sara",
  سارا: "Sara",
  منى: "Mona",
  هدى: "Hoda",
  آية: "Aya",
  اية: "Aya",
  ياسمين: "Yasmin",
  سلمى: "Salma",
  الأمل: "Al-Amal",
  أمل: "Amal",
};

// Letter by letter, for any other word. Digraphs (sh, kh ...) count as one sound.
const LETTER: Record<string, string> = {
  ا: "a", أ: "a", إ: "i", آ: "aa", ء: "", ؤ: "o", ئ: "e", ى: "a", ة: "a",
  ب: "b", ت: "t", ث: "th", ج: "g", ح: "h", خ: "kh", د: "d", ذ: "z", ر: "r", ز: "z",
  س: "s", ش: "sh", ص: "s", ض: "d", ط: "t", ظ: "z", ع: "a", غ: "gh", ف: "f", ق: "k",
  ك: "k", ل: "l", م: "m", ن: "n", ه: "h", و: "w", ي: "y",
};
const VOWELS = /[aeiou]/;


function spell(word: string): string {
  let w = word;
  let prefix = "";
  if (w.startsWith("ال") && w.length > 3) {
    prefix = "El-";
    w = w.slice(2);
  }
  let out = "";
  const letters = [...w];
  letters.forEach((ch, i) => {
    const next = letters[i + 1];
    // و / ي between letters are mostly long vowels.
    if (ch === "و" && i > 0) out += "o";
    else if (ch === "ي" && i > 0) out += next ? "i" : "y";
    else out += LETTER[ch] ?? ch;
  });
  // Short vowels aren't written in Arabic: two sounds at the start get an "a" between them
  // (سمير -> Samir, كمال -> Kamal), and so does a word with no vowel at all.
  const first = /^(sh|kh|th|gh)/.test(out) ? 2 : 1;
  const second = out.slice(first);
  if (out.length > first && second && (!VOWELS.test(out) || !VOWELS.test(second[0]))) {
    out = out.slice(0, first) + "a" + second;
  }
  return prefix + capital(out);
}

const capital = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function wordToEnglish(word: string): string {
  if (/^\d+$/.test(word)) return word;
  return WORDS[word] ?? KIND[word] ?? spell(word);
}

// Role names made of two words, given in English as one.
const PHRASES: [string, string][] = [
  ["مالك مزرعة", "Farm Owner"],
  ["مالك المزرعة", "Farm Owner"],
  ["ملاك المزارع", "Farm Owners"],
];

/** The built-in English for an Arabic name. */
export function guessEnglish(name: string): string {
  const k = key(name);
  // A repeat mark from the KML import stays as it is: أرض ٦ (2) -> Parcel 6 (2).
  const repeat = /\s*\((\d+)\)$/.exec(k);
  if (repeat) return `${guessEnglish(k.slice(0, repeat.index))} (${repeat[1]})`;
  // Two-word role names come first: مالك مزرعة ١ -> Farm Owner 1.
  for (const [ar, en] of PHRASES) {
    if (k === ar || k.startsWith(ar + " ") || new RegExp(`^${ar}\\d`).test(k)) {
      const after = k.slice(ar.length).trim();
      return after ? `${en} ${guessEnglish(after)}` : en;
    }
  }
  // Split numbers from letters: أرض6 -> أرض 6.
  const words = k.replace(/(\d+)/g, " $1 ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return name;
  const first = words[0];
  const kind = KIND[first];
  const rest = words.slice(1);
  if (kind && rest.length > 0 && !/^\d/.test(rest[0])) {
    // A number at the end stays at the end: صندوق الحديقة ١ -> Garden Box 1.
    const numbers = rest.length > 1 && /^\d+$/.test(rest[rest.length - 1]) ? rest.splice(-1) : [];
    return [...rest.map(wordToEnglish), kind, ...numbers].join(" ");
  }
  return words.map(wordToEnglish).join(" ");
}

// Any run of Arabic text inside a line (names only: in English every app word is already English).
const ARABIC_RUN = /[؀-ۿ][؀-ۿ٠-٩\d ()]*/g;

/** A whole line of text for English: every Arabic name in it is given in English. */
export function englishNames(text: string): string {
  if (!/[؀-ۿ]/.test(text)) return text;
  return text.replace(ARABIC_RUN, (run) => {
    const trimmed = run.trimEnd();
    const tail = run.slice(trimmed.length);
    return guessEnglish(trimmed) + tail;
  });
}

// Arabic digits (٠١٢…) in Arabic. Digits glued to English letters (a username like owner1) are left alone.
const toArabicDigits = (text: string) =>
  text
    .replace(/(?<![A-Za-z_@.\d])\d+(?:\.\d+)?(?![A-Za-z_@\d])/g, (n) =>
      n.replace(/\d/g, (d) => AR_DIGITS[+d]).replace(".", "٫"),
    )
    .replace(/([٠-٩])\s?%/g, "$1٪")
    .replace(/°C/g, "°م");

/** Text as the person should see it in the app language: Arabic digits, or English names. */
export function shown(text: string): string {
  const arabic = i18n.language === "ar";
  // The admin's English is final: no word of it is converted again.
  if (!arabic) return englishOf(text);
  return toArabicDigits(arabicOf(text));
}

/** Only the Arabic, or only the English, of a name: for files and file names. */
export const arabicOf = (text: string) => text.replace(BOTH, "$1");
export const englishOf = (text: string) => text.split(BOTH).map((part, i) => (i % 3 === 0 ? englishNames(part) : i % 3 === 2 ? part : "")).join("");
