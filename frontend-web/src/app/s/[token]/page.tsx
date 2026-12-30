"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Download, FileText, Lock } from "lucide-react";
import { API_BASE, formatBytes } from "@/lib/api";
import { getSavedLocale, Locale, saveLocale, tr } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/language-switcher";
import { inputCls, primaryBtn } from "@/components/modal";

interface SharedMeta {
  requires_password?: boolean;
  name: string;
  node_type?: string;
  mime_type?: string;
  size_bytes?: number;
  permission_level: string;
  allow_download?: boolean;
}

export default function ShareLinkPage() {
  const params = useParams<{ token: string }>();
  const [locale, setLocale] = useState<Locale>("en");
  const [meta, setMeta] = useState<SharedMeta | null>(null);
  const [password, setPassword] = useState("");
  const [unlockedPw, setUnlockedPw] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setLocale(getSavedLocale());
    fetch(`${API_BASE}/share/${params.token}`)
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json()).detail?.message || "Link expired");
        return r.json();
      })
      .then(setMeta)
      .catch((e) => setError(e.message));
  }, [params.token]);

  async function onUnlock(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const res = await fetch(`${API_BASE}/share/${params.token}/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.detail?.message || "Invalid password");
      return;
    }
    setUnlockedPw(password);
    setMeta(await res.json());
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-sidebar p-4 text-fg">
      <div className="absolute right-4 top-4">
        <LanguageSwitcher locale={locale} onChange={(l) => { setLocale(l); saveLocale(l); }} />
      </div>
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-xl">
        <div className="mb-4 flex items-center gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-primary/75 text-primary-fg shadow-sm">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-semibold text-fg khmer-safe">{tr("Shared Link", locale)}</h1>
            <p className="text-xs text-fg-muted">{meta?.name || "HOME-BMC"}</p>
          </div>
        </div>

        {error && <div className="mb-4 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</div>}

        {meta?.requires_password ? (
          <form onSubmit={onUnlock} className="space-y-3">
            <label className="block text-sm font-medium khmer-safe">{tr("Enter password to unlock", locale)}</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-muted" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputCls} pl-9`}
              />
            </div>
            <button type="submit" className={`${primaryBtn} !h-10 w-full`}>
              {tr("Unlock", locale)}
            </button>
          </form>
        ) : meta ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-muted/60 p-3 text-xs space-y-1">
              <p><strong>{tr("File", locale)}:</strong> {meta.name}</p>
              <p><strong>{tr("Type", locale)}:</strong> {meta.mime_type || "file"}</p>
              <p><strong>{tr("Size", locale)}:</strong> {formatBytes(meta.size_bytes || 0)}</p>
              <p><strong>{tr("Access", locale)}:</strong> {tr(meta.permission_level.charAt(0).toUpperCase() + meta.permission_level.slice(1), locale)}</p>
            </div>
            {(!meta.allow_download || meta.node_type === "folder") && (
              <p className="text-sm text-fg-muted khmer-safe">{tr("Download is not available for this link.", locale)}</p>
            )}
            {meta.allow_download && meta.node_type !== "folder" && (
              <a
                href={`${API_BASE}/share/${params.token}/download${unlockedPw ? `?password=${encodeURIComponent(unlockedPw)}` : ""}`}
                className={`${primaryBtn} !h-10 w-full`}
              >
                <Download className="h-4 w-4" />
                {tr("Download", locale)}
              </a>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
