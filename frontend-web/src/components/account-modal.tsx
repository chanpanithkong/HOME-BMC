"use client";

import { useCallback, useEffect, useState } from "react";
import { Monitor } from "lucide-react";
import { apiFetch, formatDateTime, UserProfile } from "@/lib/api";
import { Locale, tr } from "@/lib/i18n";
import { inputCls, Modal, plainBtn, primaryBtn, smallDangerBtn } from "@/components/modal";

type Tab = "profile" | "password" | "2fa" | "sessions";

interface Session {
  id: string;
  user_agent: string;
  ip_address: string;
  created_at: string;
}

function describeDevice(ua: string): string {
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return [browser, os].filter(Boolean).join(" · ") || ua.slice(0, 40) || "—";
}

export function AccountModal({
  user,
  locale,
  onClose,
  onChanged,
  onSignedOut,
  notify,
}: {
  user: UserProfile;
  locale: Locale;
  onClose: () => void;
  onChanged: () => void;
  onSignedOut: () => void;
  notify: (msg: string) => void;
}) {
  const t = (s: string) => tr(s, locale);
  const forced = !!user.must_change_password;
  const [tab, setTab] = useState<Tab>(forced ? "password" : "profile");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [displayName, setDisplayName] = useState(user.display_name);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [repeatPw, setRepeatPw] = useState("");
  const [totpSecret, setTotpSecret] = useState("");
  const [totpUri, setTotpUri] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [sessions, setSessions] = useState<Session[] | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const loadSessions = useCallback(async () => {
    try {
      setSessions((await apiFetch<{ items: Session[] }>("/auth/sessions")).items);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    if (tab === "sessions") loadSessions();
  }, [tab, loadSessions]);

  const saveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await apiFetch("/auth/me", { method: "PATCH", body: JSON.stringify({ display_name: displayName.trim() }) });
      notify(t("Profile saved"));
      onChanged();
    });
  };

  const savePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPw !== repeatPw) {
      setError(t("The two new passwords are not the same"));
      return;
    }
    run(async () => {
      await apiFetch("/auth/me", { method: "PATCH", body: JSON.stringify({ current_password: currentPw, new_password: newPw }) });
      // The server ends every session when the password changes, this one included.
      onSignedOut();
    });
  };

  const start2fa = () =>
    run(async () => {
      const res = await apiFetch<{ secret: string; otpauth_uri: string }>("/auth/2fa/setup", { method: "POST" });
      setTotpSecret(res.secret);
      setTotpUri(res.otpauth_uri);
    });

  const submit2fa = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await apiFetch(`/auth/2fa/${user.totp_enabled ? "disable" : "enable"}`, { method: "POST", body: JSON.stringify({ code: totpCode }) });
      notify(t(user.totp_enabled ? "2FA disabled" : "2FA enabled"));
      setTotpCode("");
      setTotpSecret("");
      onChanged();
    });
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: "profile", label: "Profile" },
    { id: "password", label: "Password" },
    { id: "2fa", label: "Two-Factor Auth (2FA)" },
    { id: "sessions", label: "Signed-in Devices" },
  ];

  return (
    <Modal title={t("My Account")} locale={locale} onClose={forced ? undefined : onClose} wide>
      {forced ? (
        <p className="mb-4 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning khmer-safe">
          {t("Your password was set by an administrator. Choose your own password to continue.")}
        </p>
      ) : (
        <div className="mb-4 flex flex-wrap gap-1.5 border-b border-border pb-3">
          {tabs.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => { setTab(x.id); setError(""); }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors khmer-safe ${tab === x.id ? "bg-accent text-accent-fg" : "text-fg-muted hover:bg-muted hover:text-fg"}`}
            >
              {t(x.label)}
            </button>
          ))}
        </div>
      )}

      {error && <p role="alert" className="mb-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger khmer-safe">{error}</p>}

      {tab === "profile" && (
        <form onSubmit={saveProfile} className="space-y-4">
          <label className="block text-sm font-medium khmer-safe">
            {t("Display Name")}
            <input required value={displayName} onChange={(e) => setDisplayName(e.target.value)} className={`mt-1.5 ${inputCls}`} />
          </label>
          <label className="block text-sm font-medium khmer-safe">
            {t("Email")}
            <input disabled value={user.email} className={`mt-1.5 opacity-70 ${inputCls}`} />
          </label>
          <div className="flex justify-end">
            <button type="submit" disabled={busy} className={primaryBtn}>{t("Save")}</button>
          </div>
        </form>
      )}

      {tab === "password" && (
        <form onSubmit={savePassword} className="space-y-4">
          <label className="block text-sm font-medium khmer-safe">
            {t("Current Password")}
            <input type="password" required autoComplete="current-password" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} className={`mt-1.5 ${inputCls}`} />
          </label>
          <label className="block text-sm font-medium khmer-safe">
            {t("New Password")}
            <input type="password" required minLength={12} autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} className={`mt-1.5 ${inputCls}`} />
          </label>
          <label className="block text-sm font-medium khmer-safe">
            {t("Repeat New Password")}
            <input type="password" required autoComplete="new-password" value={repeatPw} onChange={(e) => setRepeatPw(e.target.value)} className={`mt-1.5 ${inputCls}`} />
          </label>
          <p className="text-xs text-fg-muted khmer-safe">
            {t("At least 12 characters with upper case, lower case and a number. You will sign in again on every device.")}
          </p>
          <div className="flex justify-end gap-2">
            {forced && <button type="button" onClick={onSignedOut} className={plainBtn}>{t("Sign Out")}</button>}
            <button type="submit" disabled={busy} className={primaryBtn}>{t("Change Password")}</button>
          </div>
        </form>
      )}

      {tab === "2fa" &&
        (!user.totp_enabled && !totpSecret ? (
          <div className="space-y-4">
            <p className="text-sm text-fg-muted khmer-safe">
              {t("Ask for a 6-digit code from an authenticator app each time you sign in.")}
            </p>
            <button type="button" disabled={busy} onClick={start2fa} className={primaryBtn}>{t("Set Up 2FA")}</button>
          </div>
        ) : (
          <form onSubmit={submit2fa} className="space-y-4">
            {totpSecret && !user.totp_enabled && (
              <div className="space-y-1.5 rounded-xl border border-border bg-muted/60 p-3 text-xs">
                <p className="font-semibold text-fg khmer-safe">{t("Add this key to Google or Microsoft Authenticator:")}</p>
                <p className="break-all font-mono text-sm text-primary">{totpSecret}</p>
                <a href={totpUri} className="inline-block font-medium text-primary underline khmer-safe">{t("Open in authenticator app")}</a>
              </div>
            )}
            <input
              inputMode="numeric"
              maxLength={6}
              required
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              aria-label={t("6-Digit Authenticator Code")}
              placeholder={t("6-Digit Authenticator Code")}
              className={inputCls}
            />
            <div className="flex justify-end">
              <button type="submit" disabled={busy} className={primaryBtn}>{t(user.totp_enabled ? "Disable 2FA" : "Enable 2FA")}</button>
            </div>
          </form>
        ))}

      {tab === "sessions" && (
        <div className="space-y-3">
          {sessions === null ? (
            <p className="text-sm text-fg-muted khmer-safe">{t("Loading...")}</p>
          ) : (
            sessions.map((s) => (
              <div key={s.id} className="flex items-center gap-3 rounded-xl border border-border bg-bg p-3">
                <Monitor className="h-5 w-5 shrink-0 text-fg-muted" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-fg">{describeDevice(s.user_agent)}</p>
                  <p className="text-xs text-fg-muted tabular-nums">{s.ip_address} · {formatDateTime(s.created_at, locale)}</p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(async () => { await apiFetch(`/auth/sessions/${s.id}`, { method: "DELETE" }); await loadSessions(); })}
                  className={smallDangerBtn}
                >
                  {t("Sign Out")}
                </button>
              </div>
            ))
          )}
          <p className="text-xs text-fg-muted khmer-safe">{t("A signed-out device can stay open for up to 15 minutes.")}</p>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={() => run(async () => { await apiFetch("/auth/sessions/all", { method: "DELETE" }); onSignedOut(); })}
              className={plainBtn}
            >
              {t("Sign Out Everywhere")}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
