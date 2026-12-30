"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Mail, ShieldCheck } from "lucide-react";
import { adminFetch, AdminUser, setAdminToken } from "@/lib/api";
import { getSavedLocale, Locale, saveLocale, tr } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/language-switcher";

export default function AdminLoginPage() {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>("en");
  const [email, setEmail] = useState("admin@home.bmc.local");
  const [password, setPassword] = useState("Admin@HomeBMC2026!");
  const [totpCode, setTotpCode] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLocale(getSavedLocale());
  }, []);

  const handleLocale = (l: Locale) => {
    setLocale(l);
    saveLocale(l);
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await adminFetch<{ access_token: string; user: AdminUser }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password, totp_code: totpCode || undefined }),
      });
      if (!["SUPER_ADMIN", "TEAM_MANAGER"].includes(data.user.role)) {
        setError(tr("Access denied: Administrator privileges required.", locale));
        setLoading(false);
        return;
      }
      setAdminToken(data.access_token);
      router.replace("/");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sign in failed";
      if (msg.toLowerCase().includes("two-factor") || msg.includes("2FA")) setNeedsTotp(true);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-bg px-4">
      <div className="absolute right-6 top-6">
        <LanguageSwitcher locale={locale} onChange={handleLocale} />
      </div>
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-primary">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-fg khmer-safe">{tr("HOME-BMC Admin Console", locale)}</h1>
            <p className="text-xs text-fg-muted khmer-safe">{tr("Administrator Sign In", locale)}</p>
          </div>
        </div>

        {error && <div className="mb-4 rounded-lg border border-danger/25 bg-danger-soft px-3.5 py-2.5 text-sm text-danger khmer-safe">{error}</div>}

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-sm font-medium text-fg khmer-safe">{tr("Email", locale)}</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-fg-muted" />
              <input type="text" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-10 w-full rounded-lg border border-border bg-bg pl-9 pr-3 text-sm" />
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium text-fg khmer-safe">{tr("Password", locale)}</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-fg-muted" />
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="h-10 w-full rounded-lg border border-border bg-bg pl-9 pr-3 text-sm" />
            </div>
          </div>
          {needsTotp && (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-fg khmer-safe">{tr("6-Digit Authenticator Code", locale)}</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="h-10 w-full rounded-lg border border-border bg-bg px-3 text-sm tracking-widest"
              />
            </div>
          )}
          <button type="submit" disabled={loading} className="h-10 w-full rounded-lg bg-primary text-sm font-semibold text-primary-fg disabled:opacity-60">
            {tr("Sign In", locale)}
          </button>
        </form>
      </div>
    </div>
  );
}
