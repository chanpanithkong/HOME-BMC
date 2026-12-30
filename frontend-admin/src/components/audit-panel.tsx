"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Search } from "lucide-react";
import { adminFetch, adminRequest, formatDateTime } from "@/lib/api";
import { Locale, tr } from "@/lib/i18n";
import { cardCls, inputCls, plainBtn } from "@/components/modal";
import { roleLabel } from "@/components/users-panel";

interface AuditRow {
  id: number;
  actor_name: string;
  actor_role: string;
  action: string;
  target_type: string;
  target_id: string;
  ip_address: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

const ACTIONS = [
  "LOGIN_SUCCESS", "LOGIN_FAIL", "LOGIN_RATE_LIMITED", "LOGOUT", "PASSWORD_CHANGED", "PASSWORD_RESET_BY_ADMIN", "SESSION_REVOKED",
  "TOTP_2FA_ENABLED", "TOTP_2FA_DISABLED", "SEC_TOKEN_REUSE", "SEC_MALWARE_DETECTED", "SEC_SSRF_BLOCKED",
  "USER_CREATED", "USER_SUSPENDED", "QUOTA_CHANGED", "GROUP_CREATED", "RBAC_UPDATED", "SETTINGS_UPDATED",
  "FILE_UPLOADED", "FILE_VERSION_UPLOADED", "FILE_OFFICE_SAVED", "VERSION_RESTORED", "FOLDER_CREATED", "NODE_UPDATED", "NODE_COPIED",
  "NODE_DELETE", "NODE_RESTORED", "NODE_PURGED", "SHARE_CREATED", "SHARE_LINK_CREATED", "SHARE_REVOKED",
];

const describe = (meta: AuditRow["metadata"]) =>
  Object.entries(meta || {})
    .filter(([, v]) => v !== null && v !== "")
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`)
    .join(", ");

export function AuditPanel({ locale, refreshKey, notify }: { locale: Locale; refreshKey: number; notify: (msg: string) => void }) {
  const t = (s: string) => tr(s, locale);
  const [q, setQ] = useState("");
  const [action, setAction] = useState("");
  const [limit, setLimit] = useState("100");
  const [rows, setRows] = useState<AuditRow[] | null>(null);

  const query = useCallback(
    (extra: Record<string, string> = {}) => {
      const p = new URLSearchParams({ limit, ...extra });
      if (q.trim()) p.set("q", q.trim());
      if (action) p.set("action", action);
      return `/admin/audit-logs?${p.toString()}`;
    },
    [q, action, limit]
  );

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      adminFetch<{ items: AuditRow[] }>(query())
        .then((r) => { if (current) setRows(r.items); })
        .catch((err) => { if (current) notify(err instanceof Error ? err.message : String(err)); });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
    // notify is a plain function recreated on each render of the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, refreshKey]);

  async function exportAs(format: "csv" | "json") {
    try {
      const res = await adminRequest(query({ limit: "500", format }));
      if (!res.ok) throw new Error(res.statusText);
      const blob = format === "csv" ? await res.blob() : new Blob([JSON.stringify((await res.json()).items, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `home_bmc_audit_logs.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-fg-muted" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("Search action or IP...")} placeholder={t("Search action or IP...")} className={`${inputCls} pl-9`} />
        </div>
        <select aria-label={t("Action")} value={action} onChange={(e) => setAction(e.target.value)} className={`${inputCls} !w-56`}>
          <option value="">{t("All actions")}</option>
          {ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <select aria-label={t("Rows")} value={limit} onChange={(e) => setLimit(e.target.value)} className={`${inputCls} !w-32`}>
          {["50", "100", "250", "500"].map((n) => <option key={n} value={n}>{n} {t("Rows")}</option>)}
        </select>
        <button type="button" onClick={() => exportAs("csv")} className={`${plainBtn} !h-10`}><Download className="h-4 w-4" /> {t("Export CSV")}</button>
        <button type="button" onClick={() => exportAs("json")} className={`${plainBtn} !h-10`}><Download className="h-4 w-4" /> {t("Export JSON")}</button>
      </div>
      <p className="text-xs text-fg-muted khmer-safe">{t("An export holds the newest 500 matching records.")}</p>
      <div className={`overflow-x-auto ${cardCls}`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border bg-muted/40 text-xs font-semibold uppercase text-fg-muted">
            <tr>{["Timestamp", "Actor", "Action", "Target", "Details", "IP"].map((h) => <th key={h} className="px-4 py-3 khmer-safe">{t(h)}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows?.map((a) => (
              <tr key={a.id} className="hover:bg-muted/40">
                <td className="whitespace-nowrap px-4 py-2.5 text-xs tabular-nums text-fg-muted">{formatDateTime(a.created_at, locale)}</td>
                <td className="px-4 py-2.5 text-xs"><span className="font-medium">{a.actor_name}</span> <span className="text-fg-muted khmer-safe">{t(roleLabel(a.actor_role))}</span></td>
                <td className="px-4 py-2.5 font-mono text-xs font-semibold text-primary">{a.action}</td>
                <td className="px-4 py-2.5 text-xs text-fg-muted">{a.target_type}</td>
                <td className="max-w-md break-words px-4 py-2.5 text-xs text-fg-muted">{describe(a.metadata)}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-fg-muted">{a.ip_address}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows?.length === 0 && <p className="p-6 text-center text-sm text-fg-muted khmer-safe">{t("No records found")}</p>}
      </div>
    </div>
  );
}
