"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { authFetch, downloadFrom, DriveNode, formatBytes, mediaUrl } from "@/lib/api";
import { Locale, tr } from "@/lib/i18n";
import { iconBtn, primaryBtn } from "@/components/modal";

const TEXT_EXT = ["md", "json", "yaml", "yml", "csv", "txt", "log", "xml", "ini", "toml", "sql", "py", "js", "ts", "tsx", "jsx", "css", "sh", "html"];
const MAX_TEXT_BYTES = 5 * 1024 * 1024;

export function PreviewModal({
  node,
  siblings,
  watermark,
  locale,
  onClose,
  onNavigate,
}: {
  node: DriveNode;
  /** Previewable files of the current list, for the previous and next buttons. */
  siblings: DriveNode[];
  watermark: string;
  locale: Locale;
  onClose: () => void;
  onNavigate: (n: DriveNode) => void;
}) {
  const t = (s: string) => tr(s, locale);
  const [text, setText] = useState<string | null>(null);
  const isText = node.mime_type.startsWith("text/") || node.mime_type === "application/json" || TEXT_EXT.includes(node.extension);
  const readable = isText && node.size_bytes <= MAX_TEXT_BYTES;
  const src = mediaUrl(`/nodes/${node.id}/download?disposition=inline`);

  const idx = siblings.findIndex((n) => n.id === node.id);
  const prev = idx > 0 ? siblings[idx - 1] : null;
  const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;

  useEffect(() => {
    let current = true;
    setText(null);
    if (readable) {
      authFetch(`/nodes/${node.id}/download?disposition=inline`)
        .then((r) => (r.ok ? r.text() : ""))
        .catch(() => "")
        .then((body) => { if (current) setText(body); });
    }
    return () => { current = false; };
  }, [node.id, readable]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft" && prev) onNavigate(prev);
      if (e.key === "ArrowRight" && next) onNavigate(next);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, onNavigate, prev, next]);


  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-label={node.name} className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/50 px-5 py-3">
          <span className="truncate font-semibold text-fg">{node.name}</span>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" disabled={!prev} onClick={() => prev && onNavigate(prev)} aria-label={t("Previous file")} className={iconBtn}><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" disabled={!next} onClick={() => next && onNavigate(next)} aria-label={t("Next file")} className={iconBtn}><ChevronRight className="h-5 w-5" /></button>
            <button type="button" onClick={() => downloadFrom(`/nodes/${node.id}/download`)} aria-label={t("Download")} className={iconBtn}><Download className="h-5 w-5" /></button>
            <button type="button" onClick={onClose} aria-label={t("Close")} className={iconBtn}><X className="h-5 w-5" /></button>
          </div>
        </div>
        <div className="relative flex-1 overflow-auto bg-bg p-5">
          {node.effective_role === "viewer" && (
            <div className="pointer-events-none absolute inset-0 z-20 flex select-none items-center justify-center overflow-hidden opacity-15">
              <span className="-rotate-[30deg] text-2xl font-bold tracking-widest text-fg">{watermark}</span>
            </div>
          )}
          {node.mime_type.startsWith("image/") ? (
            <img src={src} alt={node.name} className="mx-auto max-h-[70vh] rounded-lg" />
          ) : node.mime_type === "application/pdf" ? (
            <iframe src={src} title={node.name} className="h-[70vh] w-full rounded-lg border border-border" />
          ) : node.mime_type.startsWith("video/") ? (
            <video controls className="mx-auto max-h-[70vh] rounded-lg" src={src} />
          ) : node.mime_type.startsWith("audio/") ? (
            <audio controls className="w-full" src={src} />
          ) : readable ? (
            <pre className="whitespace-pre-wrap break-words rounded-lg bg-card p-4 font-mono text-xs leading-relaxed text-fg">
              {text === null ? t("Loading...") : text}
            </pre>
          ) : (
            <div className="py-12 text-center text-sm text-fg-muted">
              <p className="mb-1 khmer-safe">{t(isText ? "This file is too large to preview" : "No preview for this type of file")}</p>
              <p className="mb-4">{node.mime_type} ({formatBytes(node.size_bytes)})</p>
              <button type="button" onClick={() => downloadFrom(`/nodes/${node.id}/download`)} className={primaryBtn}>
                <Download className="h-4 w-4" /> {t("Download")}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
