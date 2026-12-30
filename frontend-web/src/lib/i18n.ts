import kmDict from "./locales/km.json";

export type Locale = "en" | "km";
const LOCALE_KEY = "home_bmc_web_locale";

export function getSavedLocale(): Locale {
  if (typeof window === "undefined") return "en";
  const v = localStorage.getItem(LOCALE_KEY);
  return v === "km" ? "km" : "en";
}

export function saveLocale(loc: Locale): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(LOCALE_KEY, loc);
  document.documentElement.lang = loc;
  document.cookie = `${LOCALE_KEY}=${loc}; path=/; max-age=31536000`;
}

export function tr(enText: string, locale: Locale): string {
  if (locale === "en") return enText;
  return (kmDict as Record<string, string>)[enText] || enText;
}
