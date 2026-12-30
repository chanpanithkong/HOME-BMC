"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Locale } from "@/lib/i18n";

function UkFlag() {
  return (
    <svg viewBox="0 0 24 16" className="h-3.5 w-5 rounded-[2px] shrink-0" aria-hidden="true">
      <rect width="24" height="16" fill="#012169" />
      <path d="M0 0L24 16M24 0L0 16" stroke="#fff" strokeWidth="3" />
      <path d="M0 0L24 16M24 0L0 16" stroke="#C8102E" strokeWidth="1.5" />
      <path d="M12 0V16M0 8H24" stroke="#fff" strokeWidth="5" />
      <path d="M12 0V16M0 8H24" stroke="#C8102E" strokeWidth="3" />
    </svg>
  );
}

function CambodiaFlag() {
  return (
    <svg viewBox="0 0 24 16" className="h-3.5 w-5 rounded-[2px] shrink-0" aria-hidden="true">
      <rect width="24" height="16" fill="#032EA1" />
      <rect y="4" width="24" height="8" fill="#E00025" />
      <path d="M8 11V8.5L9.5 7.5V6.5L12 5L14.5 6.5V7.5L16 8.5V11H8Z" fill="#fff" />
    </svg>
  );
}

export function LanguageSwitcher({ locale, onChange }: { locale: Locale; onChange: (l: Locale) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onEsc);
    };
  }, []);

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-2.5 text-sm font-medium text-fg hover:bg-muted whitespace-nowrap shrink-0"
      >
        {locale === "en" ? <UkFlag /> : <CambodiaFlag />}
        <span>{locale === "en" ? "EN" : "ខ្មែរ"}</span>
        <ChevronDown className="h-3.5 w-3.5 text-fg-muted" />
      </button>
      {open && (
        <div className="absolute right-0 top-10 z-50 w-40 rounded-lg border border-border bg-card p-1 shadow-lg">
          <button
            type="button"
            onClick={() => { onChange("en"); setOpen(false); }}
            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm hover:bg-muted ${locale === "en" ? "bg-accent font-semibold text-primary" : "text-fg"}`}
          >
            <UkFlag />
            <span>English (EN)</span>
          </button>
          <button
            type="button"
            onClick={() => { onChange("km"); setOpen(false); }}
            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm hover:bg-muted khmer-safe ${locale === "km" ? "bg-accent font-semibold text-primary" : "text-fg"}`}
          >
            <CambodiaFlag />
            <span>ភាសាខ្មែរ (KH)</span>
          </button>
        </div>
      )}
    </div>
  );
}
