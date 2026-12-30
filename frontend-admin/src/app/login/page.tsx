"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, Loader2, LockKeyhole, ScrollText, Shield, ShieldCheck, Users } from "lucide-react";
import { adminFetch, AdminUser, setAdminToken } from "@/lib/api";
import { getSavedLocale, Locale, tr } from "@/lib/i18n";
import { LoginShell } from "@/components/login-shell";
import { inputCls, primaryBtn } from "@/components/modal";

const FEATURES = [
  { icon: Users, name: "Users & Quotas", text: "Create accounts and set how much space each person gets." },
  { icon: Shield, name: "Groups and roles", text: "Put people in teams and see what each role can do." },
  { icon: ScrollText, name: "Audit Logs", text: "See who did what, when, and from which address." },
  { icon: Activity, name: "Service Health", text: "Check that every part of the system is running." },
];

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

  const t = (x: string) => tr(x, locale);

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
    <LoginShell icon={ShieldCheck} tagline="Administration Console" headline="Look after people, storage and security in one place." features={FEATURES} locale={locale} onLocale={setLocale}>
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger khmer-safe">{error}</div>
        )}
        <form onSubmit={onSubmit} className="space-y-4">
          <label className="grid gap-1.5 text-sm font-medium khmer-safe">
            {t("Email")}
            <input type="text" required autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
          </label>
          <label className="grid gap-1.5 text-sm font-medium khmer-safe">
            {t("Password")}
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
          </label>
          {needsTotp && (
            <label className="grid gap-1.5 text-sm font-medium khmer-safe">
              {t("6-Digit Authenticator Code")}
              <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={totpCode} onChange={(e) => setTotpCode(e.target.value)} className={`${inputCls} font-mono tracking-widest`} />
            </label>
          )}
          <button type="submit" disabled={loading} className={`${primaryBtn} !h-10 w-full`}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />}
            {t(loading ? "Signing in..." : "Sign In")}
          </button>
        </form>
    </LoginShell>
  );
}
