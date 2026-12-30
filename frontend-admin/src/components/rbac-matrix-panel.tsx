"use client";

import { useState } from "react";
import { Check, Save } from "lucide-react";
import { adminFetch } from "@/lib/api";
import { Locale, tr } from "@/lib/i18n";
import { Badge, cardCls, primaryBtn, segment, segmentWrap } from "@/components/modal";

export interface RbacPayload {
  roles: { code: string; name: string; description: string }[];
  modules: { key: string; domain: string; label: string }[];
  capabilities: string[];
  matrix: Record<string, Record<string, string[]>>;
}

function tierBadge(caps: string[]) {
  if (caps.includes("admin")) return { label: "M", cls: "bg-primary text-primary-fg" };
  if (caps.includes("manage")) return { label: "A", cls: "bg-info-soft text-info" };
  if (caps.includes("create") || caps.includes("update")) return { label: "W", cls: "bg-success-soft text-success" };
  if (caps.includes("view")) return { label: "V", cls: "bg-warning-soft text-warning" };
  return { label: "—", cls: "bg-muted text-fg-muted" };
}

export function RbacMatrixPanel({
  data,
  locale,
  canEdit,
  notify,
  onSaved,
}: {
  data: RbacPayload;
  locale: Locale;
  canEdit: boolean;
  notify: (msg: string) => void;
  onSaved: () => void;
}) {
  const [view, setView] = useState<"grid" | "editor" | "directory">("grid");
  const [selectedRole, setSelectedRole] = useState(data.roles[1]?.code || "TEAM_MANAGER");
  const [draft, setDraft] = useState<Record<string, string[]>>(data.matrix[selectedRole] || {});
  const [saving, setSaving] = useState(false);

  const selectRole = (code: string) => {
    setSelectedRole(code);
    setDraft(JSON.parse(JSON.stringify(data.matrix[code] || {})));
  };

  const toggleCap = (modKey: string, cap: string) => {
    setDraft((prev) => {
      const cur = new Set(prev[modKey] || []);
      if (cur.has(cap)) cur.delete(cap);
      else cur.add(cap);
      return { ...prev, [modKey]: Array.from(cur) };
    });
  };

  const applyPreset = (modKey: string, preset: "none" | "view" | "edit" | "full") => {
    const map = {
      none: [],
      view: ["view"],
      edit: ["view", "create", "update", "share", "export"],
      full: [...data.capabilities],
    };
    setDraft((prev) => ({ ...prev, [modKey]: map[preset] }));
  };

  async function saveRole() {
    setSaving(true);
    try {
      await adminFetch("/admin/rbac", {
        method: "PUT",
        body: JSON.stringify({ role_code: selectedRole, permissions: draft }),
      });
      onSaved();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className={`${segmentWrap} w-fit max-w-full flex-wrap`}>
        {[
          { id: "grid", label: "Cross-Role Matrix" },
          ...(canEdit ? [{ id: "editor", label: "Role Editor" }] : []),
          { id: "directory", label: "Role Directory" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setView(tab.id as "grid" | "editor" | "directory")}
            aria-pressed={view === tab.id}
            className={segment(view === tab.id)}
          >
            {tr(tab.label, locale)}
          </button>
        ))}
      </div>

      {view === "grid" && (
        <div className={`overflow-x-auto ${cardCls}`}>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/40 text-xs font-semibold uppercase text-fg-muted">
              <tr>
                <th className="px-4 py-3 khmer-safe">{tr("Module", locale)}</th>
                {data.roles.map((r) => (
                  <th key={r.code} className="px-4 py-3 text-center">{tr(r.name, locale)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.modules.map((m) => (
                <tr key={m.key} className="hover:bg-muted/40">
                  <td className="px-4 py-3">
                    <p className="font-medium text-fg">{tr(m.label, locale)}</p>
                    <p className="text-xs text-fg-muted">{tr(m.domain, locale)}</p>
                  </td>
                  {data.roles.map((r) => {
                    const caps = data.matrix[r.code]?.[m.key] || [];
                    const badge = tierBadge(caps);
                    return (
                      <td key={r.code} className="px-4 py-3 text-center" aria-label={caps.map((c) => tr(c, locale)).join(", ") || tr("No access", locale)}>
                        <span className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-border px-4 py-3 text-xs text-fg-muted khmer-safe">
            M = {tr("admin", locale)} · A = {tr("manage", locale)} · W = {tr("edit", locale)} · V = {tr("view", locale)} · — = {tr("No access", locale)}
          </p>
        </div>
      )}

      {view === "editor" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
          <div className={`${cardCls} space-y-1 p-2`}>
            {data.roles.map((r) => (
              <button
                key={r.code}
                type="button"
                onClick={() => selectRole(r.code)}
                className={`w-full rounded-lg p-3 text-left text-sm ${
                  selectedRole === r.code ? "bg-accent font-semibold text-accent-fg" : "text-fg hover:bg-muted"
                }`}
              >
                <p>{tr(r.name, locale)}</p>
                <p className="text-xs font-normal text-fg-muted">{r.code}</p>
              </button>
            ))}
          </div>
          <div className={`${cardCls} space-y-3 p-4 lg:col-span-3`}>
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-fg">{tr(data.roles.find((r) => r.code === selectedRole)?.name || selectedRole, locale)}</h3>
              <button
                type="button"
                disabled={saving}
                onClick={saveRole}
                className={primaryBtn}
              >
                <Save className="h-4 w-4" />
                {tr("Save Role Permissions", locale)}
              </button>
            </div>
            <div className="divide-y divide-border">
              {data.modules.map((m) => {
                const activeCaps = draft[m.key] || [];
                return (
                  <div key={m.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-[180px]">
                      <p className="text-sm font-medium text-fg">{tr(m.label, locale)}</p>
                      <div className="mt-1 flex gap-1">
                        {(["none", "view", "edit", "full"] as const).map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => applyPreset(m.key, p)}
                            className="rounded border border-border px-1.5 py-0.5 text-[10px] uppercase text-fg-muted hover:bg-muted"
                          >
                            {tr(p, locale)}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {data.capabilities.map((cap) => {
                        const on = activeCaps.includes(cap);
                        return (
                          <button
                            key={cap}
                            type="button"
                            onClick={() => toggleCap(m.key, cap)}
                            className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                              on ? "bg-primary text-primary-fg" : "border border-border bg-bg text-fg-muted hover:bg-muted"
                            }`}
                          >
                            {on && <Check className="h-3 w-3" />}
                            {tr(cap, locale)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {view === "directory" && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.roles.map((r) => {
            const totalSlots = data.modules.length * data.capabilities.length;
            const granted = data.modules.reduce((acc, m) => acc + (data.matrix[r.code]?.[m.key]?.length || 0), 0);
            const pct = Math.round((granted / Math.max(1, totalSlots)) * 100);
            return (
              <div key={r.code} className={`${cardCls} space-y-2 p-4`}>
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-fg">{tr(r.name, locale)}</h3>
                  <Badge tone="primary">{pct}%</Badge>
                </div>
                <p className="text-xs text-fg-muted">{tr(r.description, locale)}</p>
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
