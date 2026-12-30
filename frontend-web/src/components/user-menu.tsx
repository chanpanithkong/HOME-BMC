"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, Moon, Sun, UserCog } from "lucide-react";
import { Locale, tr } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/language-switcher";
import { pill, segment, segmentWrap } from "@/components/modal";

const ACCENTS = [
  { id: "emerald", label: "Emerald", color: "oklch(0.47 0.095 168)" },
  { id: "blue", label: "Blue", color: "oklch(0.5 0.16 255)" },
  { id: "violet", label: "Violet", color: "oklch(0.5 0.18 295)" },
  { id: "amber", label: "Amber", color: "oklch(0.55 0.13 60)" },
  { id: "rose", label: "Rose", color: "oklch(0.52 0.17 12)" },
  { id: "slate", label: "Slate", color: "oklch(0.42 0.04 255)" },
];
const SIZES = [
  { id: "sm", label: "Small text", px: 11 },
  { id: "md", label: "Default text", px: 12.5 },
  { id: "lg", label: "Large text", px: 14 },
  { id: "xl", label: "Extra large text", px: 15.5 },
];

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => Array.from(p)[0]).join("").toUpperCase();

/** Round account button in the top bar: name and role, theme, accent colour, text size, language, sign out. */
export function UserMenu({
  name,
  email,
  role,
  themeKey,
  locale,
  onLocale,
  onAccount,
  onSignOut,
}: {
  name: string;
  email: string;
  role: string;
  /** localStorage key of the light/dark choice */
  themeKey: string;
  locale: Locale;
  onLocale: (l: Locale) => void;
  onAccount?: () => void;
  onSignOut: () => void;
}) {
  const t = (s: string) => tr(s, locale);
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [accent, setAccent] = useState("emerald");
  const [size, setSize] = useState("md");

  useEffect(() => {
    const el = document.documentElement;
    setDark(el.classList.contains("dark"));
    setAccent(el.dataset.accent || "emerald");
    setSize(el.dataset.text || "md");
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const chooseTheme = (next: boolean) => {
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem(themeKey, next ? "dark" : "light");
  };
  /** The default choice removes the attribute, so the base colours and size apply. */
  const choose = (key: "accent" | "text", value: string, isDefault: boolean) => {
    if (isDefault) {
      delete document.documentElement.dataset[key];
      localStorage.removeItem(`home_bmc_${key}`);
    } else {
      document.documentElement.dataset[key] = value;
      localStorage.setItem(`home_bmc_${key}`, value);
    }
  };

  const avatar = "grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-primary/70 font-semibold text-primary-fg";
  const row = "flex items-center justify-between gap-3";
  const rowLabel = "text-[13px] text-fg-muted khmer-safe";
  const item = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm khmer-safe";

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-label={`${t("Account and display")}: ${name}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`${pill} flex items-center gap-2.5 px-1 transition-colors hover:border-primary/35 hover:bg-accent/60 xl:pr-3 ${open ? "border-primary/40 bg-accent/60" : ""}`}
      >
        <span className={`${avatar} h-8 w-8 text-xs`}>{initials(name)}</span>
        <span className="hidden min-w-0 max-w-44 text-left leading-tight xl:block">
          <span className="block truncate text-sm font-semibold text-fg">{name}</span>
          <span className="block truncate text-xs text-fg-muted">{t(role)}</span>
        </span>
        <ChevronDown className={`hidden h-4 w-4 text-fg-muted transition-transform xl:block ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-72 max-w-[calc(100vw-6rem)] overflow-hidden rounded-xl border border-border bg-popover text-fg shadow-xl">
          <div className="flex items-center gap-3 border-b border-border bg-gradient-to-br from-primary/10 via-primary/5 to-transparent px-3.5 py-3">
            <span className={`${avatar} h-10 w-10 text-sm`}>{initials(name)}</span>
            <div className="min-w-0 leading-tight">
              <p className="truncate text-sm font-semibold">{name}</p>
              <p className="mt-0.5 truncate text-xs text-fg-muted">{email}</p>
            </div>
          </div>
          <div className="space-y-2.5 border-b border-border px-3.5 py-3">
            <div className={`${row} sm:hidden`}>
              <span className={rowLabel}>{t("Language")}</span>
              <LanguageSwitcher locale={locale} onChange={onLocale} />
            </div>
            <div className={row}>
              <span className={rowLabel}>{t("Theme")}</span>
              <div className={segmentWrap}>
                <button type="button" aria-pressed={!dark} onClick={() => chooseTheme(false)} className={segment(!dark)}><Sun className="h-3.5 w-3.5" /> {t("Light")}</button>
                <button type="button" aria-pressed={dark} onClick={() => chooseTheme(true)} className={segment(dark)}><Moon className="h-3.5 w-3.5" /> {t("Dark")}</button>
              </div>
            </div>
            <div className={row}>
              <span className={rowLabel}>{t("Accent")}</span>
              <div className="flex gap-2">
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-label={`${t("Accent")}: ${t(a.label)}`}
                    aria-pressed={accent === a.id}
                    onClick={() => { setAccent(a.id); choose("accent", a.id, a.id === "emerald"); }}
                    style={{ background: a.color }}
                    className={`h-4 w-4 rounded-full ring-offset-2 ring-offset-popover ${accent === a.id ? "ring-2 ring-fg/60" : ""}`}
                  />
                ))}
              </div>
            </div>
            <div className={row}>
              <span className={rowLabel}>{t("Text size")}</span>
              <div className={segmentWrap}>
                {SIZES.map((s) => (
                  <button key={s.id} type="button" aria-label={t(s.label)} aria-pressed={size === s.id} onClick={() => { setSize(s.id); choose("text", s.id, s.id === "md"); }} className={segment(size === s.id)}>
                    <span style={{ fontSize: s.px }}>A</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="space-y-0.5 p-1.5">
            {onAccount && (
              <button type="button" onClick={() => { setOpen(false); onAccount(); }} className={`${item} hover:bg-accent`}>
                <UserCog className="h-4 w-4 text-primary" /> {t("My Account")}
              </button>
            )}
            <button type="button" onClick={onSignOut} className={`${item} text-danger hover:bg-danger-soft`}>
              <LogOut className="h-4 w-4" /> {t("Sign Out")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
