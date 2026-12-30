"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Save, Share2, Users } from "lucide-react";
import { apiFetch, DriveNode } from "@/lib/api";
import { getSavedLocale, Locale, tr } from "@/lib/i18n";
import { Badge, primaryBtn, smallBtn, Toast } from "@/components/modal";
import { ShareModal } from "@/components/share-modal";

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (id: string, config: Record<string, unknown>) => { destroyEditor?: () => void };
    };
  }
}

interface OfficeConfigResponse {
  config: {
    document: { title: string; fileType: string; permissions: { edit: boolean } };
    editorConfig: { mode: string };
    token: string;
  };
  onlyoffice_public_url: string;
  active_connections: number;
  max_connections: number;
  ce_limit_warning: boolean;
  ce_limit_reached: boolean;
}

export default function OfficeEditorPage() {
  const params = useParams<{ nodeId: string }>();
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>("en");
  const [meta, setMeta] = useState<OfficeConfigResponse | null>(null);
  const [status, setStatus] = useState<string>("Loading the editor...");
  const [saving, setSaving] = useState(false);
  const [node, setNode] = useState<DriveNode | null>(null);
  const [role, setRole] = useState("");
  const [sharing, setSharing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const t = (s: string) => tr(s, locale);
  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    const loc = getSavedLocale();
    setLocale(loc);
    let destroyed = false;

    async function init() {
      try {
        const res = await apiFetch<OfficeConfigResponse>(`/office/${params.nodeId}/config?locale=${loc}`);
        if (destroyed) return;
        setMeta(res);
        apiFetch<DriveNode>(`/nodes/${params.nodeId}`).then(setNode).catch(() => {});
        apiFetch<{ role: string }>("/auth/me").then((me) => setRole(me.role)).catch(() => {});

        const scriptUrl = `${res.onlyoffice_public_url}/web-apps/apps/api/documents/api.js`;
        const script = document.createElement("script");
        script.src = scriptUrl;
        script.async = true;
        script.onload = () => {
          if (destroyed || !window.DocsAPI) return;
          setStatus("");
          new window.DocsAPI.DocEditor("onlyoffice-editor-mount", {
            ...res.config,
            width: "100%",
            height: "100%",
          });
        };
        script.onerror = () => {
          setStatus("The editor is starting or cannot be reached. Try again in a minute.");
        };
        document.body.appendChild(script);
      } catch (err) {
        setStatus(err instanceof Error ? err.message : "The editor could not be opened");
      }
    }
    init();
    return () => {
      destroyed = true;
    };
  }, [params.nodeId]);

  async function handleForceSave() {
    setSaving(true);
    try {
      const res = await apiFetch<{ status: string; onlyoffice_response?: { error: number } }>(`/office/${params.nodeId}/forcesave`, { method: "POST" });
      // ONLYOFFICE answers 0 = saving, 4 = nothing changed since the last save
      const code = res.onlyoffice_response?.error;
      notify(t(code === 0 ? "Snapshot saved" : code === 4 ? "No changes to save" : "The snapshot was not saved. Your work is saved when you close the document."));
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex h-screen flex-col bg-bg text-fg">
      <header className="flex h-12 items-center justify-between border-b border-border bg-card px-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/")}
            className={`${smallBtn} shrink-0`}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {tr("Back to Drive", locale)}
          </button>
          <span className="truncate text-sm font-semibold text-fg">{meta?.config.document.title || t("Document Editor")}</span>
          {meta?.ce_limit_reached && (
            <Badge tone="warning">{t("Editor limit reached: view only")}</Badge>
          )}
          {meta?.ce_limit_warning && !meta.ce_limit_reached && (
            <Badge tone="warning">{t("Few editing places left")}</Badge>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {meta && (
            <span aria-label={t("People editing now")} className="flex h-8 items-center gap-1.5 rounded-full border border-border bg-muted/40 px-3 text-xs text-fg-muted tabular-nums">
              <Users className="h-3.5 w-3.5" />
              {meta.active_connections} / {meta.max_connections}
            </span>
          )}
          {node?.effective_role === "owner" && (
            <button type="button" onClick={() => setSharing(true)} className={smallBtn}>
              <Share2 className="h-3.5 w-3.5" />
              {t("Share")}
            </button>
          )}
          {meta?.config.document.permissions.edit && (
            <button
              type="button"
              disabled={saving}
              onClick={handleForceSave}
              className={`${primaryBtn} !h-8 !text-xs`}
            >
              <Save className="h-3.5 w-3.5" />
              {tr("Save Snapshot Now", locale)}
            </button>
          )}
        </div>
      </header>
      <div className="relative flex-1">
        {status && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-bg/90 p-6 text-center text-sm text-fg-muted">
            {t(status)}
          </div>
        )}
        <div id="onlyoffice-editor-mount" className="h-full w-full" />
      </div>
      {sharing && node && <ShareModal node={node} role={role} locale={locale} onClose={() => setSharing(false)} notify={notify} />}
      {toast && (
        <Toast>{toast}</Toast>
      )}
    </div>
  );
}
