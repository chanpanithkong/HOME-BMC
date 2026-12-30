"use client";

import { useState } from "react";
import { Pencil, Search, UserPlus } from "lucide-react";
import { adminFetch, AdminUser, formatBytes } from "@/lib/api";
import { Locale, tr } from "@/lib/i18n";
import { Badge, cardCls, dangerBtn, inputCls, Modal, plainBtn, primaryBtn, smallBtn, smallDangerBtn } from "@/components/modal";

const GB = 1024 ** 3;
const ROLES = [
  { v: "MEMBER", l: "Member" },
  { v: "TEAM_MANAGER", l: "Team Manager" },
  { v: "SUPER_ADMIN", l: "Super Admin" },
];
export const roleLabel = (code: string) => ROLES.find((r) => r.v === code)?.l || code;

function randomPassword(): string {
  const sets = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789"];
  const all = sets.join("");
  const pick = (chars: string) => chars[crypto.getRandomValues(new Uint32Array(1))[0] % chars.length];
  // The first three letters guarantee one character of each kind
  return [...sets.map(pick), ...Array.from({ length: 13 }, () => pick(all))].join("");
}

const isStrong = (pw: string) => pw.length >= 12 && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /[0-9]/.test(pw);

export function UsersPanel({
  users,
  me,
  locale,
  onChanged,
  notify,
}: {
  users: AdminUser[];
  me: AdminUser;
  locale: Locale;
  onChanged: () => void;
  notify: (msg: string) => void;
}) {
  const t = (s: string) => tr(s, locale);
  const canManage = me.role === "SUPER_ADMIN";
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<AdminUser | "new" | null>(null);
  const [suspending, setSuspending] = useState<AdminUser | null>(null);

  const term = q.trim().toLowerCase();
  const shown = users.filter((u) => !term || `${u.display_name} ${u.email} ${u.username}`.toLowerCase().includes(term));

  async function setActive(u: AdminUser, active: boolean) {
    try {
      await adminFetch(`/admin/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ is_active: active }) });
      notify(t(active ? "User activated" : "User suspended"));
      onChanged();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-muted" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("Search users...")} placeholder={t("Search users...")} className={`${inputCls} pl-9`} />
        </div>
        {canManage && (
          <button type="button" onClick={() => setEditing("new")} className={primaryBtn}>
            <UserPlus className="h-4 w-4" /> {t("Create User")}
          </button>
        )}
      </div>

      <div className={`overflow-x-auto ${cardCls}`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-muted/40 text-xs font-semibold uppercase text-fg-muted">
            <tr>
              {["User", "Role", "Storage", "Status"].map((h) => <th key={h} className="px-4 py-3 khmer-safe">{t(h)}</th>)}
              {canManage && <th className="px-4 py-3 text-right khmer-safe">{t("Actions")}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map((u) => (
              <tr key={u.id} className="hover:bg-muted/40">
                <td className="px-4 py-3">
                  <p className="font-semibold text-fg">{u.display_name}</p>
                  <p className="text-xs text-fg-muted">{u.email}</p>
                </td>
                <td className="px-4 py-3"><Badge tone={u.role === "MEMBER" ? "slate" : "primary"}>{t(roleLabel(u.role))}</Badge></td>
                <td className="min-w-[170px] px-4 py-3 text-xs tabular-nums">
                  {formatBytes(u.storage_used_bytes)} / {formatBytes(u.storage_quota_bytes)}
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className={`h-full rounded-full ${u.quota_percent >= 85 ? "bg-warning" : "bg-primary"}`} style={{ width: `${Math.min(100, u.quota_percent)}%` }} />
                  </div>
                </td>
                <td className="whitespace-nowrap px-4 py-3">
                  <span className="inline-flex gap-1.5">
                    <Badge tone={u.is_active ? "success" : "danger"}>{t(u.is_active ? "Active" : "Suspended")}</Badge>
                    {u.totp_enabled && <Badge tone="info">2FA</Badge>}
                  </span>
                </td>
                {canManage && (
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setEditing(u)} aria-label={`${t("Edit")}: ${u.display_name}`} className={smallBtn}>
                        <Pencil className="h-3.5 w-3.5" /> {t("Edit")}
                      </button>
                      {u.id !== me.id && (
                        <button type="button" onClick={() => (u.is_active ? setSuspending(u) : setActive(u, true))} className={u.is_active ? smallDangerBtn : smallBtn}>
                          {t(u.is_active ? "Suspend" : "Activate")}
                        </button>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="p-6 text-center text-sm text-fg-muted khmer-safe">{t("No users found")}</p>}
      </div>

      {editing && (
        <UserForm
          key={editing === "new" ? "new" : editing.id}
          user={editing === "new" ? null : editing}
          isSelf={editing !== "new" && editing.id === me.id}
          locale={locale}
          onClose={() => setEditing(null)}
          onSaved={(msg) => { setEditing(null); notify(msg); onChanged(); }}
        />
      )}

      {suspending && (
        <Modal title={`${t("Suspend")}: ${suspending.display_name}`} locale={locale} onClose={() => setSuspending(null)}>
          <p className="text-sm text-fg-muted khmer-safe">{t("This person will be signed out and cannot sign in until you activate the account again. Their files are kept.")}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setSuspending(null)} className={plainBtn}>{t("Cancel")}</button>
            <button type="button" onClick={() => { setActive(suspending, false); setSuspending(null); }} className={dangerBtn}>{t("Suspend")}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function UserForm({
  user,
  isSelf,
  locale,
  onClose,
  onSaved,
}: {
  user: AdminUser | null;
  isSelf: boolean;
  locale: Locale;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const t = (s: string) => tr(s, locale);
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [name, setName] = useState(user?.display_name || "");
  const [role, setRole] = useState(user?.role || "MEMBER");
  const [quota, setQuota] = useState(user ? String(Math.round((user.storage_quota_bytes / GB) * 100) / 100) : "50");
  const [lang, setLang] = useState("en");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password && !isStrong(password)) {
      setError(t("Password needs at least 12 characters with upper case, lower case and a number"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (user) {
        await adminFetch(`/admin/users/${user.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            display_name: name.trim(),
            ...(role !== user.role ? { role } : {}),
            ...(Number(quota) * GB !== user.storage_quota_bytes ? { storage_quota_gb: Number(quota) } : {}),
            ...(password ? { reset_password: password } : {}),
          }),
        });
        onSaved(t("User saved"));
      } else {
        await adminFetch("/admin/users", {
          method: "POST",
          body: JSON.stringify({
            email: email.trim(),
            username: username.trim() || email.split("@")[0],
            display_name: name.trim(),
            password,
            role,
            storage_quota_gb: Number(quota),
            preferred_locale: lang,
          }),
        });
        onSaved(t("User created"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const label = "block text-sm font-medium khmer-safe";
  return (
    <Modal title={user ? `${t("Edit")}: ${user.display_name}` : t("Create User")} locale={locale} onClose={onClose} wide>
      <form onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger khmer-safe sm:col-span-2">{error}</p>}
        {!user && (
          <>
            <label className={label}>{t("Email Address")}
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={`mt-1.5 ${inputCls}`} />
            </label>
            <label className={label}>{t("Username")}
              <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder={email.split("@")[0]} className={`mt-1.5 ${inputCls}`} />
            </label>
          </>
        )}
        <label className={label}>{t("Display Name")}
          <input required value={name} onChange={(e) => setName(e.target.value)} className={`mt-1.5 ${inputCls}`} />
        </label>
        <label className={label}>{t("Role")}
          <select disabled={isSelf} value={role} onChange={(e) => setRole(e.target.value)} className={`mt-1.5 disabled:opacity-60 ${inputCls}`}>
            {ROLES.map((r) => <option key={r.v} value={r.v}>{t(r.l)}</option>)}
          </select>
        </label>
        <label className={label}>{t("Storage Quota (GB)")}
          <input type="number" required min={0.01} step="any" value={quota} onChange={(e) => setQuota(e.target.value)} className={`mt-1.5 tabular-nums ${inputCls}`} />
        </label>
        {!user && (
          <label className={label}>{t("Language")}
            <select value={lang} onChange={(e) => setLang(e.target.value)} className={`mt-1.5 ${inputCls}`}>
              <option value="en">English</option>
              <option value="km">ភាសាខ្មែរ</option>
            </select>
          </label>
        )}
        {!isSelf && (
          <div className="sm:col-span-2">
            <label className={label} htmlFor="user-password">{t(user ? "New Password (leave empty to keep the current one)" : "Password")}</label>
            <div className="mt-1.5 flex gap-2">
              <input id="user-password" type="text" autoComplete="off" required={!user} value={password} onChange={(e) => setPassword(e.target.value)} className={`font-mono ${inputCls}`} />
              <button type="button" onClick={() => setPassword(randomPassword())} className={`${plainBtn} !h-10`}>{t("Generate")}</button>
            </div>
            <p className="mt-1.5 text-xs text-fg-muted khmer-safe">
              {t(user ? "Give the new password to the user. They must choose their own at the next sign-in." : "Copy the password now and give it to the user. It is not shown again.")}
            </p>
          </div>
        )}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <button type="button" onClick={onClose} className={plainBtn}>{t("Cancel")}</button>
          <button type="submit" disabled={busy} className={primaryBtn}>{t("Save")}</button>
        </div>
      </form>
    </Modal>
  );
}
