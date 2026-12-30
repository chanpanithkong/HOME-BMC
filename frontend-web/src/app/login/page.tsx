"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileText, HardDrive, History, Loader2, LockKeyhole, Server, Share2 } from "lucide-react";
import { apiFetch, setToken, UserProfile } from "@/lib/api";
import { getSavedLocale, Locale, tr } from "@/lib/i18n";
import { LoginShell } from "@/components/login-shell";
import { inputCls, primaryBtn } from "@/components/modal";

const FEATURES = [
  { icon: FileText, name: "Edit documents together", text: "Word, Excel and PowerPoint files open in the browser." },
  { icon: Share2, name: "Share safely", text: "With people, groups, or a link with a password and an end date." },
  { icon: History, name: "Nothing gets lost", text: "Older versions and deleted files can be restored." },
  { icon: Server, name: "Your files stay with you", text: "Everything is stored on your own server." },
];

const DEMO_ACCOUNTS = [
  { person: "Sokha", role: "Member", email: "member@home.bmc.local", password: "Member@HomeBMC2026!" },
  { person: "Bopha", role: "Member", email: "bopha@home.bmc.local", password: "Member@HomeBMC2026!" },
  { person: "Rithy", role: "Super Admin", email: "admin@home.bmc.local", password: "Admin@HomeBMC2026!" },
];

export default function LoginPage() {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>("en");
  const [email, setEmail] = useState("member@home.bmc.local");
  const [password, setPassword] = useState("Member@HomeBMC2026!");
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
      const data = await apiFetch<{ access_token: string; user: UserProfile }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password, totp_code: totpCode || undefined }),
      });
      setToken(data.access_token);
      router.replace("/");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Login failed";
      if (msg.toLowerCase().includes("two-factor") || msg.includes("2FA")) {
        setNeedsTotp(true);
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <LoginShell icon={HardDrive} tagline="Cloud Drive & Office" headline="Keep, share and edit your files on your own server." features={FEATURES} locale={locale} onLocale={setLocale}>
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-danger/20 bg-danger-soft px-3.5 py-2.5 text-sm text-danger khmer-safe">{error}</div>
        )}
        <form onSubmit={onSubmit} className="space-y-4">
          <label className="grid gap-1.5 text-sm font-medium khmer-safe">
            {t("Email or Username")}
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

        <div className="mt-6 border-t border-border pt-4">
          <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-fg-muted khmer-safe">{t("Demo accounts")}</p>
          <div className="grid grid-cols-3 gap-1.5">
            {DEMO_ACCOUNTS.map((a) => (
              <button
                key={a.email}
                type="button"
                onClick={() => { setEmail(a.email); setPassword(a.password); }}
                className={`rounded-lg border px-2.5 py-1.5 text-left transition-colors ${email === a.email ? "border-primary/40 bg-accent text-accent-fg" : "border-border bg-card hover:bg-muted/50"}`}
              >
                <span className="block text-xs font-medium">{a.person}</span>
                <span className="block text-[10.5px] text-fg-muted khmer-safe">{t(a.role)}</span>
              </button>
            ))}
          </div>
        </div>
    </LoginShell>
  );
}
