// How a language counts: Arabic has six forms (صورتان، ٣ صور، ١١ صورة), English two. Browsers know this
// (Intl.PluralRules); the phones' JavaScript doesn't, and would use the wrong Arabic form.
type Form = "zero" | "one" | "two" | "few" | "many" | "other";

const FORMS: Record<"ar" | "en", Form[]> = { ar: ["zero", "one", "two", "few", "many", "other"], en: ["one", "other"] };

export function pluralForm(language: "ar" | "en", n: number): Form {
  if (language === "en") return n === 1 ? "one" : "other";
  if (!Number.isInteger(n)) return "other";
  if (n === 0) return "zero";
  if (n === 1) return "one";
  if (n === 2) return "two";
  const end = n % 100;
  if (end >= 3 && end <= 10) return "few";
  return end >= 11 ? "many" : "other";
}

class PluralRules {
  private language: "ar" | "en";
  constructor(locale?: string | string[]) {
    this.language = String(locale).startsWith("ar") ? "ar" : "en";
  }
  select(n: number) {
    return pluralForm(this.language, n);
  }
  resolvedOptions() {
    return { locale: this.language, pluralCategories: FORMS[this.language] };
  }
}

function knowsArabic() {
  try {
    return new Intl.PluralRules("ar").select(2) === "two";
  } catch {
    return false;
  }
}

/** Call before the texts are loaded. */
export function teachCounting() {
  if (!knowsArabic()) Object.defineProperty(Intl, "PluralRules", { value: PluralRules, configurable: true, writable: true });
}
