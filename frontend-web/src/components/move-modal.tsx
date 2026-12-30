"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Folder } from "lucide-react";
import { apiFetch, DriveNode } from "@/lib/api";
import { Locale, tr } from "@/lib/i18n";
import { Modal, plainBtn, primaryBtn } from "@/components/modal";

/** Pick a folder of My Drive as the new place for one or more items. */
export function MoveModal({
  nodes,
  locale,
  onClose,
  onMove,
}: {
  nodes: DriveNode[];
  locale: Locale;
  onClose: () => void;
  onMove: (folderId: string | null) => Promise<void>;
}) {
  const t = (s: string) => tr(s, locale);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [trail, setTrail] = useState<{ id: string; name: string }[]>([]);
  const [folders, setFolders] = useState<DriveNode[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    setFolders(null);
    setError("");
    apiFetch<{ items: DriveNode[]; breadcrumbs: { id: string; name: string }[] }>(`/nodes?view=drive${folderId ? `&parent_id=${folderId}` : ""}`)
      .then((r) => {
        if (!current) return;
        setTrail(r.breadcrumbs);
        setFolders(r.items.filter((n) => n.node_type === "folder" && !nodes.some((m) => m.id === n.id)));
      })
      .catch((err) => {
        if (current) setError(err instanceof Error ? err.message : String(err));
      });
    return () => { current = false; };
  }, [folderId, nodes]);

  const alreadyThere = nodes.every((n) => n.parent_id === folderId);

  return (
    <Modal title={nodes.length === 1 ? `${t("Move")}: ${nodes[0].name}` : `${t("Move")}: ${nodes.length} ${t("Selected")}`} locale={locale} onClose={onClose}>
      <div className="mb-2 flex flex-wrap items-center gap-1 text-sm">
        <button type="button" onClick={() => setFolderId(null)} className="font-semibold hover:text-primary khmer-safe">{t("My Drive")}</button>
        {trail.map((b) => (
          <span key={b.id} className="flex items-center gap-1">
            <ChevronRight className="h-4 w-4 text-fg-muted" />
            <button type="button" onClick={() => setFolderId(b.id)} className="hover:text-primary">{b.name}</button>
          </span>
        ))}
      </div>
      <div className="h-56 overflow-y-auto rounded-lg border border-border bg-bg p-1.5">
        {error ? (
          <p role="alert" className="p-3 text-sm text-danger">{error}</p>
        ) : folders === null ? (
          <p className="p-3 text-sm text-fg-muted khmer-safe">{t("Loading...")}</p>
        ) : folders.length === 0 ? (
          <p className="p-3 text-sm text-fg-muted khmer-safe">{t("No folders here")}</p>
        ) : (
          folders.map((f) => (
            <button key={f.id} type="button" onClick={() => setFolderId(f.id)} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted">
              <Folder className="h-4 w-4 shrink-0 text-primary" />
              <span className="flex-1 truncate">{f.name}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-fg-muted" />
            </button>
          ))
        )}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={plainBtn}>{t("Cancel")}</button>
        <button
          type="button"
          disabled={busy || alreadyThere || folders === null}
          onClick={async () => { setBusy(true); await onMove(folderId); setBusy(false); }}
          className={primaryBtn}
        >
          {t("Move Here")}
        </button>
      </div>
    </Modal>
  );
}
