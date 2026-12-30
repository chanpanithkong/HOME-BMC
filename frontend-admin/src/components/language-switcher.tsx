"use client";

import { Locale } from "@/lib/i18n";
import { pill } from "@/components/modal";

export function LanguageSwitcher({ locale, onChange, className = "flex" }: { locale: Locale; onChange: (l: Locale) => void; className?: string }) {
  return (
    <div role="group" aria-label="Language / ភាសា" className={`${pill} shrink-0 items-center gap-0.5 p-1 ${className}`}>
      {(["en", "km"] as const).map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={locale === l}
          aria-label={l === "en" ? "English" : "ភាសាខ្មែរ"}
          onClick={() => onChange(l)}
          className={`h-8 rounded-full px-3 text-xs font-semibold leading-none transition-colors ${
            locale === l ? "bg-primary text-primary-fg shadow-sm" : "text-fg-muted hover:bg-accent hover:text-fg"
          }`}
        >
          {l === "en" ? "EN" : "ខ្មែរ"}
        </button>
      ))}
    </div>
  );
}
