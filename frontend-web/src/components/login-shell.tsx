"use client";

import type { LucideIcon } from "lucide-react";
import { Locale, saveLocale, tr } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/language-switcher";

/** Sign-in page: product panel on the left (large screens), form on the right. Same layout as GMS-BMC. */
export function LoginShell({
  icon: Icon,
  tagline,
  headline,
  features,
  locale,
  onLocale,
  children,
}: {
  icon: LucideIcon;
  tagline: string;
  headline: string;
  features: { icon: LucideIcon; name: string; text: string }[];
  locale: Locale;
  onLocale: (l: Locale) => void;
  children: React.ReactNode;
}) {
  const t = (s: string) => tr(s, locale);
  return (
    <div className="grid min-h-screen bg-bg text-fg lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-[linear-gradient(150deg,oklch(0.3_0.06_175),oklch(0.22_0.045_195))] p-12 text-white lg:flex lg:flex-col">
        <div aria-hidden="true" className="absolute -left-24 -top-24 h-96 w-96 rounded-full bg-[oklch(0.6_0.12_165)] opacity-25 blur-3xl" />
        <div aria-hidden="true" className="absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-[oklch(0.75_0.13_80)] opacity-20 blur-3xl" />
        <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgb(255_255_255/0.06)_1px,transparent_0)] [background-size:22px_22px]" />
        <div className="relative flex items-center gap-3">
          <span className="relative grid h-10 w-10 place-items-center rounded-xl bg-white/10 ring-1 ring-white/20">
            <Icon className="h-5 w-5" />
            <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[oklch(0.28_0.055_180)] bg-[oklch(0.78_0.13_80)]" />
          </span>
          <div>
            <p className="font-semibold tracking-tight">HOME-BMC</p>
            <p className="text-xs text-white/70 khmer-safe">{t(tagline)}</p>
          </div>
        </div>
        <div className="relative my-auto max-w-lg py-10">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight">{t(headline)}</h2>
          <ul className="mt-8 grid gap-5">
            {features.map((f) => (
              <li key={f.name} className="flex gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <f.icon className="h-4 w-4" />
                </span>
                <span>
                  <span className="block text-sm font-medium khmer-safe">{t(f.name)}</span>
                  <span className="block text-sm text-white/70 khmer-safe">{t(f.text)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center justify-between gap-3">
            <div className="min-w-0 lg:invisible">
              <p className="text-lg font-semibold tracking-tight">HOME-BMC</p>
              <p className="text-xs text-fg-muted khmer-safe">{t(tagline)}</p>
            </div>
            <LanguageSwitcher locale={locale} onChange={(l) => { onLocale(l); saveLocale(l); }} />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("Welcome back")}</h1>
          <p className="mb-7 mt-1 text-sm text-fg-muted khmer-safe">{t("Sign in with your account to continue.")}</p>
          {children}
          <p className="mt-6 border-t border-border pt-4 text-xs text-fg-muted khmer-safe">
            {t("For authorised staff only. Sign-ins and failed attempts are recorded.")}
          </p>
        </div>
      </main>
    </div>
  );
}
