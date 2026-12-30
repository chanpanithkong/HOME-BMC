"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Save, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { getSavedLocale, Locale, tr } from "@/lib/i18n";

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (id: string, config: Record<string, unknown>) => { destroyEditor?: () => void };
    };
  }
}

interface OfficeConfigResponse {
  config: {
    document: { title: string; fileType: string };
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
  const [status, setStatus] = useState<string>("Loading ONLYOFFICE Document Server...");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const loc = getSavedLocale();
    setLocale(loc);
    let destroyed = false;

    async function init() {
      try {
        const res = await apiFetch<OfficeConfigResponse>(`/office/${params.nodeId}/config?locale=${loc}`);
        if (destroyed) return;
        setMeta(res);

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
          setStatus("ONLYOFFICE Document Server is starting or unreachable at " + scriptUrl);
        };
        document.body.appendChild(script);
      } catch (err) {
        setStatus(err instanceof Error ? err.message : "Failed to initialize editor");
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
      await apiFetch(`/office/${params.nodeId}/forcesave`, { method: "POST" });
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
            className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {tr("Back to Drive", locale)}
          </button>
          <span className="truncate text-sm font-semibold text-fg">{meta?.config.document.title || "Document Editor"}</span>
          {meta?.ce_limit_reached && (
            <span className="rounded bg-warning-soft px-2 py-0.5 text-xs font-semibold text-warning whitespace-nowrap">
              CE 20-Session Cap (View Only)
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {meta && (
            <span className="flex items-center gap-1.5 rounded-lg bg-muted px-2.5 py-1 text-xs text-fg-muted tabular-nums">
              <Users className="h-3.5 w-3.5" />
              {meta.active_connections} / {meta.max_connections}
            </span>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleForceSave}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-fg hover:opacity-95 disabled:opacity-60 whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" />
            {tr("Save Snapshot Now", locale)}
          </button>
        </div>
      </header>
      <div className="relative flex-1">
        {status && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-bg/90 p-6 text-center text-sm text-fg-muted">
            {status}
          </div>
        )}
        <div id="onlyoffice-editor-mount" className="h-full w-full" />
      </div>
    </div>
  );
}
