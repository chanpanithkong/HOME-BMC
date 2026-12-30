"use client";

import { useCallback, useEffect, useState } from "react";
import { Link2, Lock, Users } from "lucide-react";
import { apiFetch, DriveNode, formatDay } from "@/lib/api";
import { Locale, tr } from "@/lib/i18n";
import { inputCls, Modal, plainBtn, primaryBtn } from "@/components/modal";

interface ShareInfo {
  permissions: { id: string; grantee_type: "user" | "group"; grantee_name: string; grantee_email?: string; permission_level: string }[];
  links: {
    id: string;
    token: string;
    permission_level: string;
    has_password: boolean;
    allow_download: boolean;
    access_count: number;
    expires_at?: string | null;
  }[];
}

const LEVELS = [
  { v: "viewer", l: "Viewer" },
  { v: "commenter", l: "Commenter" },
  { v: "editor", l: "Editor" },
];
const levelLabel = (v: string) => LEVELS.find((x) => x.v === v)?.l || v;
const selectCls = inputCls.replace("w-full", "w-auto");

export function ShareModal({
  node,
  role,
  locale,
  onClose,
  notify,
}: {
  node: Pick<DriveNode, "id" | "name" | "node_type">;
  /** Role of the signed-in user: only managers and admins may list groups. */
  role: string;
  locale: Locale;
  onClose: () => void;
  notify: (msg: string) => void;
}) {
  const t = (s: string) => tr(s, locale);
  const canListGroups = role === "SUPER_ADMIN" || role === "TEAM_MANAGER";

  const [info, setInfo] = useState<ShareInfo | null>(null);
  const [groups, setGroups] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const [target, setTarget] = useState<"user" | "group">("user");
  const [email, setEmail] = useState("");
  const [groupId, setGroupId] = useState("");
  const [level, setLevel] = useState("viewer");

  const [linkLevel, setLinkLevel] = useState("viewer");
  const [linkPassword, setLinkPassword] = useState("");
  const [linkDays, setLinkDays] = useState("7");
  const [linkDownload, setLinkDownload] = useState(true);

  const load = useCallback(async () => {
    setInfo(await apiFetch<ShareInfo>(`/nodes/${node.id}/permissions`));
  }, [node.id]);

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    run(load);
  }, [run, load]);

  useEffect(() => {
    if (!canListGroups) return;
    apiFetch<{ items: { id: string; name: string }[] }>("/admin/groups")
      .then((r) => setGroups(r.items))
      .catch(() => setGroups([]));
  }, [canListGroups]);

  const grant = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await apiFetch(`/nodes/${node.id}/permissions`, {
        method: "POST",
        body: JSON.stringify({
          permission_level: level,
          ...(target === "group" ? { grantee_group_id: groupId } : { grantee_email: email.trim() }),
        }),
      });
      setEmail("");
      await load();
      notify(t("Permission granted"));
    });
  };

  const copyLink = async (token: string) => {
    const url = `${window.location.origin}/s/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      notify(t("Share link copied"));
    } catch {
      // The clipboard is only available over https or on localhost.
      window.prompt(t("Copy Link"), url);
    }
  };

  const createLink = () =>
    run(async () => {
      await apiFetch(`/nodes/${node.id}/links`, {
        method: "POST",
        body: JSON.stringify({
          permission_level: linkLevel,
          password: linkPassword || null,
          expires_in_days: linkDays ? Number(linkDays) : null,
          allow_download: linkDownload,
        }),
      });
      setLinkPassword("");
      await load();
      notify(t("Share link created"));
    });

  const remove = (path: string) =>
    run(async () => {
      await apiFetch(`/nodes/${node.id}/${path}`, { method: "DELETE" });
      await load();
      notify(t("Access removed"));
    });

  return (
    <Modal title={`${t("Share Settings")}: ${node.name}`} locale={locale} onClose={onClose} wide>
      {error && <p role="alert" className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger khmer-safe">{error}</p>}

      <h3 className="mb-2 text-sm font-semibold khmer-safe">{t("People and Groups")}</h3>
      <form onSubmit={grant} className="flex flex-wrap gap-2">
        {groups.length > 0 && (
          <select aria-label={t("Share with")} value={target} onChange={(e) => setTarget(e.target.value as "user" | "group")} className={selectCls}>
            <option value="user">{t("User")}</option>
            <option value="group">{t("Group")}</option>
          </select>
        )}
        <div className="min-w-[180px] flex-1">
          {target === "group" ? (
            <select required aria-label={t("Group")} value={groupId} onChange={(e) => setGroupId(e.target.value)} className={inputCls}>
              <option value="">{t("Choose a group")}</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          ) : (
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-label={t("Share with User (Email)")}
              placeholder={t("Share with User (Email)")}
              className={inputCls}
            />
          )}
        </div>
        <select aria-label={t("Access")} value={level} onChange={(e) => setLevel(e.target.value)} className={selectCls}>
          {LEVELS.map((x) => <option key={x.v} value={x.v}>{t(x.l)}</option>)}
        </select>
        <button type="submit" disabled={busy} className={`${primaryBtn} !h-10`}>{t("Share")}</button>
      </form>

      <div className="mt-3 space-y-1.5">
        {info?.permissions.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2 text-xs">
            <span className="flex min-w-0 items-center gap-2">
              {p.grantee_type === "group" && <Users className="h-3.5 w-3.5 shrink-0 text-fg-muted" />}
              <span className="truncate"><strong>{p.grantee_name}</strong> {p.grantee_email}</span>
            </span>
            <span className="flex shrink-0 items-center gap-3">
              <span className="text-fg-muted khmer-safe">{t(levelLabel(p.permission_level))}</span>
              <button type="button" disabled={busy} onClick={() => remove(`permissions/${p.id}`)} className="font-semibold text-danger hover:underline khmer-safe">{t("Remove")}</button>
            </span>
          </div>
        ))}
        {info?.permissions.length === 0 && <p className="text-xs text-fg-muted khmer-safe">{t("Not shared with anyone yet.")}</p>}
      </div>

      <h3 className="mb-2 mt-5 border-t border-border pt-4 text-sm font-semibold khmer-safe">{t("Share Links")}</h3>
      {node.node_type === "folder" ? (
        <p className="text-xs text-fg-muted khmer-safe">{t("Links work for files only. Share a folder with people or groups.")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <select aria-label={t("Access")} value={linkLevel} onChange={(e) => setLinkLevel(e.target.value)} className={selectCls}>
            {LEVELS.map((x) => <option key={x.v} value={x.v}>{t(x.l)}</option>)}
          </select>
          <select aria-label={t("Expires")} value={linkDays} onChange={(e) => setLinkDays(e.target.value)} className={selectCls}>
            <option value="1">{t("Expires in 1 day")}</option>
            <option value="7">{t("Expires in 7 days")}</option>
            <option value="30">{t("Expires in 30 days")}</option>
            <option value="">{t("Never expires")}</option>
          </select>
          <input type="password" autoComplete="new-password" value={linkPassword} onChange={(e) => setLinkPassword(e.target.value)} aria-label={t("Optional Password")} placeholder={t("Optional Password")} className={inputCls} />
          <label className="flex h-10 items-center gap-2 text-sm khmer-safe">
            <input type="checkbox" checked={linkDownload} onChange={(e) => setLinkDownload(e.target.checked)} className="h-4 w-4" />
            {t("Allow download")}
          </label>
          <button type="button" disabled={busy} onClick={createLink} className={`${plainBtn} sm:col-span-2`}>
            <Link2 className="h-4 w-4" /> {t("Create Share Link")}
          </button>
        </div>
      )}

      <div className="mt-3 space-y-1.5">
        {info?.links.map((lk) => {
          const expired = !!lk.expires_at && new Date(lk.expires_at) < new Date();
          return (
            <div key={lk.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-bg px-3 py-2 text-xs">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 font-mono">
                  {lk.has_password && <Lock className="h-3 w-3 shrink-0 text-fg-muted" aria-label={t("Password")} />}
                  /s/{lk.token.slice(0, 12)}…
                </p>
                <p className="mt-0.5 text-fg-muted khmer-safe">
                  {t(levelLabel(lk.permission_level))} · {t("Opened")}: {lk.access_count} ·{" "}
                  {expired ? <span className="text-danger">{t("Expired")}</span> : lk.expires_at ? `${t("Expires")}: ${formatDay(lk.expires_at, locale)}` : t("Never expires")}
                  {!lk.allow_download && ` · ${t("No download")}`}
                </p>
              </div>
              <div className="flex gap-3">
                <button type="button" onClick={() => copyLink(lk.token)} className="font-semibold text-primary hover:underline khmer-safe">{t("Copy Link")}</button>
                <button type="button" disabled={busy} onClick={() => remove(`links/${lk.id}`)} className="font-semibold text-danger hover:underline khmer-safe">{t("Remove")}</button>
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
