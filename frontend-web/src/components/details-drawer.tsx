"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, RotateCcw, X } from "lucide-react";
import { apiFetch, downloadFrom, DriveNode, formatBytes, formatDateTime } from "@/lib/api";
import { Locale, tr } from "@/lib/i18n";
import { Badge, iconBtn, smallBtn } from "@/components/modal";

interface VersionItem {
  id: string;
  version_number: number;
  size_bytes: number;
  size_delta_bytes: number;
  source_trigger: string;
  created_by_name: string;
  is_current: boolean;
  created_at: string;
}

interface ActivityItem {
  id: number;
  action: string;
  actor_name: string;
  created_at: string;
}

const TRIGGERS: Record<string, string> = {
  initial_upload: "First upload",
  manual_upload: "New version uploaded",
  office_save: "Saved in editor",
  office_forcesave: "Snapshot",
  restore: "Restored version",
};

const ACTIONS: Record<string, string> = {
  FILE_UPLOADED: "Uploaded",
  FILE_VERSION_UPLOADED: "New version uploaded",
  FILE_OFFICE_SAVED: "Saved in editor",
  FOLDER_CREATED: "Folder created",
  NODE_UPDATED: "Renamed or moved",
  NODE_COPIED: "Copied",
  NODE_DELETE: "Moved to Trash",
  NODE_RESTORED: "Restored from Trash",
  SHARE_CREATED: "Shared",
  SHARE_LINK_CREATED: "Share link created",
  SHARE_REVOKED: "Access removed",
  VERSION_RESTORED: "Restored version",
};

/** Version history and activity of one file or folder. */
export function DetailsDrawer({
  node,
  initialTab,
  locale,
  onClose,
  onRestored,
  notify,
}: {
  node: DriveNode;
  initialTab: "versions" | "activity";
  locale: Locale;
  onClose: () => void;
  onRestored: () => void;
  notify: (msg: string) => void;
}) {
  const t = (s: string) => tr(s, locale);
  const isFile = node.node_type === "file";
  const canEdit = ["owner", "editor"].includes(node.effective_role);
  const [tab, setTab] = useState(isFile ? initialTab : "activity");
  const [versions, setVersions] = useState<VersionItem[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [v, a] = await Promise.all([
        isFile ? apiFetch<{ items: VersionItem[] }>(`/nodes/${node.id}/versions`) : { items: [] },
        apiFetch<{ items: ActivityItem[] }>(`/nodes/${node.id}/activity`),
      ]);
      setVersions(v.items);
      setActivities(a.items);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
    // notify is a plain function recreated on each render of the page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id, isFile]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function restore(versionId: string) {
    setBusy(true);
    try {
      await apiFetch(`/nodes/${node.id}/versions/${versionId}/restore`, { method: "POST" });
      notify(t("Version restored as the newest version"));
      await load();
      onRestored();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const tabCls = (on: boolean) =>
    `rounded-lg px-3 py-1.5 text-xs font-medium transition-colors khmer-safe ${on ? "bg-accent text-accent-fg" : "text-fg-muted hover:bg-muted hover:text-fg"}`;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={node.name} onClick={(e) => e.stopPropagation()} className="flex h-full w-full max-w-md flex-col border-l border-border bg-card p-5 shadow-xl">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="truncate text-base font-semibold text-fg">{node.name}</h2>
          <button type="button" onClick={onClose} aria-label={t("Close")} className={iconBtn}><X className="h-4 w-4" /></button>
        </div>
        <div className="mb-4 flex gap-2 border-b border-border pb-2">
          {isFile && <button type="button" onClick={() => setTab("versions")} className={tabCls(tab === "versions")}>{t("Version History")}</button>}
          <button type="button" onClick={() => setTab("activity")} className={tabCls(tab === "activity")}>{t("Activity")}</button>
        </div>
        <div className="flex-1 space-y-2.5 overflow-y-auto">
          {tab === "versions"
            ? versions.map((v) => (
                <div key={v.id} className="rounded-xl border border-border bg-bg p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-fg tabular-nums">
                      v{v.version_number}
                      {v.is_current && <span className="ml-2"><Badge tone="success">{t("Current")}</Badge></span>}
                    </span>
                    <span className="text-xs text-fg-muted tabular-nums">
                      {formatBytes(v.size_bytes)}
                      {v.version_number > 1 && v.size_delta_bytes !== 0 && ` (${v.size_delta_bytes > 0 ? "+" : "−"}${formatBytes(Math.abs(v.size_delta_bytes))})`}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-fg-muted khmer-safe">{t(TRIGGERS[v.source_trigger] || v.source_trigger)} · {v.created_by_name}</p>
                  <p className="text-xs text-fg-muted tabular-nums">{formatDateTime(v.created_at, locale)}</p>
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => downloadFrom(`/nodes/${node.id}/versions/${v.id}/download`)} className={smallBtn}>
                      <Download className="h-3.5 w-3.5" /> {t("Download")}
                    </button>
                    {!v.is_current && canEdit && (
                      <button type="button" disabled={busy} onClick={() => restore(v.id)} className={smallBtn}>
                        <RotateCcw className="h-3.5 w-3.5" /> {t("Restore")}
                      </button>
                    )}
                  </div>
                </div>
              ))
            : activities.map((a) => (
                <div key={a.id} className="rounded-xl border border-border bg-bg p-3 text-xs">
                  <p className="font-semibold text-fg khmer-safe">{t(ACTIONS[a.action] || a.action)}</p>
                  <p className="mt-1 text-fg-muted">{a.actor_name} · {formatDateTime(a.created_at, locale)}</p>
                </div>
              ))}
          {tab === "activity" && activities.length === 0 && <p className="text-sm text-fg-muted khmer-safe">{t("No activity yet")}</p>}
        </div>
      </div>
    </div>
  );
}
