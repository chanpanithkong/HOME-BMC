"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { adminFetch, AdminUser } from "@/lib/api";
import { Locale, tr } from "@/lib/i18n";
import { Badge, cardCls, inputCls, Modal, plainBtn, primaryBtn } from "@/components/modal";

export interface GroupItem {
  id: string;
  name: string;
  description: string;
  member_count: number;
  members: { user_id: string; display_name: string }[];
}

export function GroupsPanel({
  groups,
  locale,
  onChanged,
  notify,
}: {
  groups: GroupItem[];
  locale: Locale;
  onChanged: () => void;
  notify: (msg: string) => void;
}) {
  const t = (s: string) => tr(s, locale);
  const [creating, setCreating] = useState(false);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [members, setMembers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!creating) return;
    adminFetch<{ items: AdminUser[] }>("/admin/users")
      .then((r) => setUsers(r.items.filter((u) => u.is_active)))
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [creating]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (groups.some((g) => g.name.toLowerCase() === name.trim().toLowerCase())) {
      setError(t("A group with this name already exists"));
      return;
    }
    setBusy(true);
    try {
      await adminFetch("/admin/groups", { method: "POST", body: JSON.stringify({ name: name.trim(), description: desc.trim(), member_ids: members }) });
      setCreating(false);
      setName("");
      setDesc("");
      setMembers([]);
      notify(t("Group created"));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button type="button" onClick={() => { setError(""); setCreating(true); }} className={primaryBtn}><Plus className="h-4 w-4" /> {t("Create Group")}</button>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => (
          <div key={g.id} className={`${cardCls} p-4`}>
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-semibold text-fg">{g.name}</h3>
              <Badge tone="primary">{g.member_count} {t("Members")}</Badge>
            </div>
            {g.description && <p className="mt-1 text-xs text-fg-muted">{g.description}</p>}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {g.members.map((m) => <Badge key={m.user_id}>{m.display_name}</Badge>)}
              {g.members.length === 0 && <span className="text-xs text-fg-muted khmer-safe">{t("No members")}</span>}
            </div>
          </div>
        ))}
      </div>

      {creating && (
        <Modal title={t("Create Group")} locale={locale} onClose={() => setCreating(false)}>
          <form onSubmit={submit} className="space-y-4">
            {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger khmer-safe">{error}</p>}
            <label className="block text-sm font-medium khmer-safe">{t("Group Name")}
              <input required value={name} onChange={(e) => setName(e.target.value)} className={`mt-1.5 ${inputCls}`} />
            </label>
            <label className="block text-sm font-medium khmer-safe">{t("Description")}
              <input value={desc} onChange={(e) => setDesc(e.target.value)} className={`mt-1.5 ${inputCls}`} />
            </label>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium khmer-safe">{t("Members")} ({members.length})</legend>
              <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-bg p-2">
                {users.map((u) => (
                  <label key={u.id} className="flex items-center gap-2.5 rounded px-2 py-1.5 text-sm hover:bg-muted">
                    <input
                      type="checkbox"
                      checked={members.includes(u.id)}
                      onChange={(e) => setMembers((cur) => (e.target.checked ? [...cur, u.id] : cur.filter((x) => x !== u.id)))}
                      className="h-4 w-4"
                    />
                    <span className="truncate">{u.display_name}</span>
                    <span className="truncate text-xs text-fg-muted">{u.email}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreating(false)} className={plainBtn}>{t("Cancel")}</button>
              <button type="submit" disabled={busy} className={primaryBtn}>{t("Create Group")}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
