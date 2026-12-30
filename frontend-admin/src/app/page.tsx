"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  Download,
  FileText,
  HardDrive,
  LayoutDashboard,
  LogOut,
  Moon,
  PanelLeft,
  RefreshCw,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  Sun,
  UserPlus,
  Users,
  UsersRound,
} from "lucide-react";
import { adminFetch, AdminUser, API_BASE, formatBytes, getAdminToken, setAdminToken } from "@/lib/api";
import { getSavedLocale, Locale, saveLocale, tr } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/language-switcher";
import { DonutChart, TrendChart } from "@/components/charts";
import { RbacMatrixPanel, RbacPayload } from "@/components/rbac-matrix-panel";

type SectionTab = "dashboard" | "users" | "groups" | "rbac" | "audit" | "health" | "settings";

interface DashboardSummary {
  period: string;
  kpis: {
    total_users: number;
    active_users: number;
    total_files: number;
    total_folders: number;
    storage_used_bytes: number;
    storage_quota_bytes: number;
    active_office_sessions: number;
    max_office_sessions: number;
    audit_events_period: number;
  };
  trend: { label: string; uploads: number; office_saves: number }[];
  file_mix: { name: string; value: number }[];
  recent_audit: { id: number; action: string; actor_role: string; target_type: string; ip_address: string; created_at: string }[];
}

interface HealthItem {
  name: string;
  status: string;
  latency_ms: number;
  detail: string;
}

export default function AdminConsolePage() {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>("en");
  const [dark, setDark] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [me, setMe] = useState<AdminUser | null>(null);
  const [tab, setTab] = useState<SectionTab>("dashboard");
  const [period, setPeriod] = useState("7D");

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [groups, setGroups] = useState<{ id: string; name: string; description: string; member_count: number }[]>([]);
  const [rbac, setRbac] = useState<RbacPayload | null>(null);
  const [audits, setAudits] = useState<{ id: number; actor_name: string; actor_role: string; action: string; target_type: string; ip_address: string; created_at: string }[]>([]);
  const [health, setHealth] = useState<HealthItem[]>([]);
  const [settingsMap, setSettingsMap] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  // Forms
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserRole, setNewUserRole] = useState("MEMBER");
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupDesc, setNewGroupDesc] = useState("");

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    setLocale(getSavedLocale());
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  const loadMe = useCallback(async () => {
    try {
      const u = await adminFetch<AdminUser>("/auth/me");
      if (!["SUPER_ADMIN", "TEAM_MANAGER"].includes(u.role)) {
        router.replace("/login");
        return;
      }
      setMe(u);
    } catch {
      router.replace("/login");
    }
  }, [router]);

  const loadTabData = useCallback(async () => {
    if (!me) return;
    try {
      if (tab === "dashboard") {
        setSummary(await adminFetch<DashboardSummary>(`/admin/dashboard/summary?period=${period}`));
      } else if (tab === "users") {
        const res = await adminFetch<{ items: AdminUser[] }>("/admin/users");
        setUsers(res.items);
      } else if (tab === "groups") {
        const res = await adminFetch<{ items: { id: string; name: string; description: string; member_count: number }[] }>("/admin/groups");
        setGroups(res.items);
      } else if (tab === "rbac") {
        setRbac(await adminFetch<RbacPayload>("/admin/rbac"));
      } else if (tab === "audit") {
        const res = await adminFetch<{ items: { id: number; actor_name: string; actor_role: string; action: string; target_type: string; ip_address: string; created_at: string }[] }>("/admin/audit-logs");
        setAudits(res.items);
      } else if (tab === "health") {
        const res = await adminFetch<{ services: HealthItem[] }>("/admin/health");
        setHealth(res.services);
      } else if (tab === "settings") {
        const res = await adminFetch<{ settings: Record<string, string> }>("/admin/settings");
        setSettingsMap(res.settings);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to load data");
    }
  }, [me, tab, period]);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  useEffect(() => {
    loadTabData();
  }, [loadTabData]);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("home_bmc_admin_theme", next ? "dark" : "light");
  };

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    try {
      await adminFetch("/admin/users", {
        method: "POST",
        body: JSON.stringify({
          email: newUserEmail,
          username: newUserEmail.split("@")[0],
          display_name: newUserName,
          password: "User@HomeBMC2026!",
          role: newUserRole,
          storage_quota_gb: 50,
        }),
      });
      setNewUserEmail("");
      setNewUserName("");
      notify("User provisioned");
      loadTabData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to create user");
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    try {
      await adminFetch("/admin/groups", {
        method: "POST",
        body: JSON.stringify({ name: newGroupName, description: newGroupDesc }),
      });
      setNewGroupName("");
      setNewGroupDesc("");
      notify("Group created");
      loadTabData();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to create group");
    }
  }

  if (!me) {
    return <div className="p-8 text-sm text-fg-muted">Loading Administration Console...</div>;
  }

  const navItems: { id: SectionTab; label: string; icon: typeof LayoutDashboard }[] = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "users", label: "Users & Quotas", icon: Users },
    { id: "groups", label: "Groups & Teams", icon: UsersRound },
    { id: "rbac", label: "RBAC Matrix", icon: Shield },
    { id: "audit", label: "Audit Logs", icon: ScrollText },
    { id: "health", label: "Service Health", icon: Activity },
    { id: "settings", label: "System Settings", icon: Settings },
  ];

  return (
    <div className="flex h-screen overflow-hidden bg-bg text-fg">
      {/* Sticky 100vh Collapsible Sidebar */}
      <aside className={`flex h-screen flex-col border-r border-border bg-card transition-all ${collapsed ? "w-16" : "w-64"} shrink-0`}>
        <div className="flex h-14 items-center gap-2.5 border-b border-border px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-primary shrink-0">
            <ShieldCheck className="h-4 w-4" />
          </div>
          {!collapsed && <span className="truncate font-bold text-fg">HOME-BMC Admin</span>}
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-2.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                  active ? "bg-accent text-primary" : "text-fg-muted hover:bg-muted hover:text-fg"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate khmer-safe">{tr(item.label, locale)}</span>}
              </button>
            );
          })}
        </nav>
        {!collapsed && (
          <div className="border-t border-border p-3">
            <div className="flex items-center justify-between rounded-lg bg-muted/60 px-2.5 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-fg">{me.display_name}</p>
                <p className="truncate text-[11px] text-fg-muted">{me.role}</p>
              </div>
              <button
                type="button"
                onClick={() => { setAdminToken(null); router.replace("/login"); }}
                title={tr("Sign Out", locale)}
                className="rounded p-1.5 text-fg-muted hover:bg-card hover:text-danger"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex h-14 items-center justify-between gap-3 border-b border-border bg-card px-5 shrink-0">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-muted"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <h1 className="text-base font-bold text-fg khmer-safe">
              {tr(navItems.find((n) => n.id === tab)?.label || "Dashboard", locale)}
            </h1>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button type="button" onClick={loadTabData} className="flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted whitespace-nowrap">
              <RefreshCw className="h-3.5 w-3.5" />
              {tr("Refresh", locale)}
            </button>
            <LanguageSwitcher locale={locale} onChange={(l) => { setLocale(l); saveLocale(l); }} />
            <button type="button" onClick={toggleTheme} className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-muted">
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6 space-y-6">
          {tab === "dashboard" && summary && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-fg-muted">On-Premise Platform Telemetry & Storage Utilization</p>
                <div className="flex items-center rounded-lg border border-border bg-card p-0.5">
                  {["TODAY", "7D", "MTD", "YTD"].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPeriod(p)}
                      className={`h-8 rounded-md px-3 text-xs font-semibold ${period === p ? "bg-primary text-primary-fg" : "text-fg-muted hover:text-fg"}`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: "Total Users", val: `${summary.kpis.active_users} / ${summary.kpis.total_users}`, icon: Users },
                  { label: "Stored Files", val: `${summary.kpis.total_files} (${summary.kpis.total_folders} folders)`, icon: FileText },
                  { label: "Storage Used", val: `${formatBytes(summary.kpis.storage_used_bytes)}`, icon: HardDrive },
                  { label: "Active Office Sessions", val: `${summary.kpis.active_office_sessions} / ${summary.kpis.max_office_sessions}`, icon: Activity },
                ].map((k) => {
                  const Icon = k.icon;
                  return (
                    <div key={k.label} className="rounded-xl border border-border bg-card p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-fg-muted khmer-safe">{tr(k.label, locale)}</span>
                        <Icon className="h-4 w-4 text-primary" />
                      </div>
                      <p className="mt-2 text-2xl font-bold text-fg tabular-nums">{k.val}</p>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5">
                  <h2 className="mb-3 text-sm font-bold text-fg khmer-safe">{tr("Activity Trend", locale)}</h2>
                  <TrendChart data={summary.trend} />
                </div>
                <div className="rounded-xl border border-border bg-card p-5">
                  <h2 className="mb-3 text-sm font-bold text-fg khmer-safe">{tr("File Type Mix", locale)}</h2>
                  <DonutChart data={summary.file_mix} />
                </div>
              </div>

              <div className="rounded-xl border border-border bg-card p-5">
                <h2 className="mb-3 text-sm font-bold text-fg khmer-safe">{tr("Recent Audit Events", locale)}</h2>
                <div className="divide-y divide-border text-sm">
                  {summary.recent_audit.map((a) => (
                    <div key={a.id} className="flex items-center justify-between py-2">
                      <span className="font-mono text-xs font-semibold text-primary">{a.action}</span>
                      <span className="text-xs text-fg-muted">{a.actor_role} • {a.ip_address}</span>
                      <span className="text-xs text-fg-muted tabular-nums">{new Date(a.created_at).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === "users" && (
            <div className="space-y-4">
              <form onSubmit={handleCreateUser} className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-4">
                <input type="email" required value={newUserEmail} onChange={(e) => setNewUserEmail(e.target.value)} placeholder={tr("Email Address", locale)} className="h-9 flex-1 min-w-[200px] rounded-lg border border-border bg-bg px-3 text-sm" />
                <input type="text" required value={newUserName} onChange={(e) => setNewUserName(e.target.value)} placeholder={tr("Display Name", locale)} className="h-9 flex-1 min-w-[160px] rounded-lg border border-border bg-bg px-3 text-sm" />
                <select value={newUserRole} onChange={(e) => setNewUserRole(e.target.value)} className="h-9 rounded-lg border border-border bg-bg px-2.5 text-sm">
                  <option value="MEMBER">{tr("Member", locale)}</option>
                  <option value="TEAM_MANAGER">{tr("Team Manager", locale)}</option>
                  <option value="SUPER_ADMIN">{tr("Super Admin", locale)}</option>
                </select>
                <button type="submit" className="flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-fg">
                  <UserPlus className="h-4 w-4" />
                  {tr("Create User", locale)}
                </button>
              </form>

              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/60 text-xs uppercase text-fg-muted">
                    <tr>
                      <th className="px-4 py-3 khmer-safe">{tr("User", locale)}</th>
                      <th className="px-4 py-3 khmer-safe">{tr("Role", locale)}</th>
                      <th className="px-4 py-3 khmer-safe">{tr("Storage", locale)}</th>
                      <th className="px-4 py-3 khmer-safe">{tr("Status", locale)}</th>
                      <th className="px-4 py-3 text-right khmer-safe">{tr("Actions", locale)}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-fg">{u.display_name}</p>
                          <p className="text-xs text-fg-muted">{u.email}</p>
                        </td>
                        <td className="px-4 py-3"><span className="rounded bg-accent px-2 py-0.5 text-xs font-semibold text-primary">{u.role}</span></td>
                        <td className="px-4 py-3 tabular-nums text-xs">{formatBytes(u.storage_used_bytes)} / {formatBytes(u.storage_quota_bytes)}</td>
                        <td className="px-4 py-3">
                          <span className={`rounded px-2 py-0.5 text-xs font-semibold ${u.is_active ? "bg-success-soft text-success" : "bg-danger-soft text-danger"}`}>
                            {u.is_active ? "Active" : "Suspended"}
                          </span>
                          {u.totp_enabled && (
                            <span className="ml-1.5 rounded bg-info-soft px-1.5 py-0.5 text-[10px] font-bold text-info">2FA</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={async () => {
                              await adminFetch(`/admin/users/${u.id}`, { method: "PATCH", body: JSON.stringify({ is_active: !u.is_active }) });
                              loadTabData();
                            }}
                            className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted"
                          >
                            {u.is_active ? tr("Suspend", locale) : tr("Activate", locale)}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "groups" && (
            <div className="space-y-4">
              <form onSubmit={handleCreateGroup} className="flex flex-wrap gap-2 rounded-xl border border-border bg-card p-4">
                <input type="text" required value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} placeholder={tr("Group Name", locale)} className="h-9 flex-1 rounded-lg border border-border bg-bg px-3 text-sm" />
                <input type="text" value={newGroupDesc} onChange={(e) => setNewGroupDesc(e.target.value)} placeholder={tr("Description", locale)} className="h-9 flex-1 rounded-lg border border-border bg-bg px-3 text-sm" />
                <button type="submit" className="h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-fg">{tr("Create Group", locale)}</button>
              </form>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {groups.map((g) => (
                  <div key={g.id} className="rounded-xl border border-border bg-card p-4">
                    <h3 className="font-bold text-fg">{g.name}</h3>
                    <p className="mt-1 text-xs text-fg-muted">{g.description}</p>
                    <p className="mt-3 text-xs font-semibold text-primary tabular-nums">{g.member_count} members</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "rbac" && rbac && (
            <RbacMatrixPanel data={rbac} locale={locale} onSaved={() => { notify("RBAC permissions saved"); loadTabData(); }} />
          )}

          {tab === "audit" && (
            <div className="space-y-4">
              <div className="flex justify-end">
                <a
                  href={`${API_BASE}/admin/audit-logs?format=csv&access_token=${encodeURIComponent(getAdminToken() || "")}`}
                  className="flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-fg"
                >
                  <Download className="h-4 w-4" />
                  {tr("Export CSV", locale)}
                </a>
              </div>
              <div className="overflow-x-auto rounded-xl border border-border bg-card">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border bg-muted/60 text-xs uppercase text-fg-muted">
                    <tr>
                      <th className="px-4 py-3 khmer-safe">{tr("Timestamp", locale)}</th>
                      <th className="px-4 py-3 khmer-safe">{tr("Actor", locale)}</th>
                      <th className="px-4 py-3 khmer-safe">{tr("Action", locale)}</th>
                      <th className="px-4 py-3 khmer-safe">{tr("Target", locale)}</th>
                      <th className="px-4 py-3 khmer-safe">{tr("IP", locale)}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {audits.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2.5 text-xs tabular-nums text-fg-muted">{new Date(a.created_at).toLocaleString()}</td>
                        <td className="px-4 py-2.5 text-xs font-medium">{a.actor_name} ({a.actor_role})</td>
                        <td className="px-4 py-2.5 font-mono text-xs font-semibold text-primary">{a.action}</td>
                        <td className="px-4 py-2.5 text-xs text-fg-muted">{a.target_type}</td>
                        <td className="px-4 py-2.5 font-mono text-xs text-fg-muted">{a.ip_address}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "health" && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {health.map((svc) => (
                <div key={svc.name} className="rounded-xl border border-border bg-card p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-fg">{svc.name}</h3>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      svc.status === "UP" ? "bg-success-soft text-success" : svc.status === "DOWN" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning"
                    }`}>
                      {svc.status}
                    </span>
                  </div>
                  <p className="text-xs text-fg-muted">{svc.detail}</p>
                  {svc.latency_ms > 0 && <p className="text-xs font-mono text-fg-muted tabular-nums">Latency: {svc.latency_ms} ms</p>}
                </div>
              ))}
            </div>
          )}

          {tab === "settings" && (
            <div className="max-w-xl rounded-xl border border-border bg-card p-5 space-y-4">
              {Object.entries(settingsMap).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-4">
                  <label className="text-sm font-medium text-fg">{k}</label>
                  <input
                    type="text"
                    value={v}
                    onChange={(e) => setSettingsMap((prev) => ({ ...prev, [k]: e.target.value }))}
                    className="h-9 w-48 rounded-lg border border-border bg-bg px-3 text-sm tabular-nums"
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={async () => {
                  await adminFetch("/admin/settings", { method: "PUT", body: JSON.stringify({ settings: settingsMap }) });
                  notify("Settings saved");
                }}
                className="h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-fg"
              >
                {tr("Save Settings", locale)}
              </button>
            </div>
          )}
        </main>
      </div>

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-medium text-fg shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
