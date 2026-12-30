"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  ChevronRight,
  FileText,
  HardDrive,
  LayoutDashboard,
  PanelLeft,
  RefreshCw,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  Users,
  UsersRound,
} from "lucide-react";
import { adminFetch, AdminUser, formatBytes, formatDateTime, setAdminToken } from "@/lib/api";
import { getSavedLocale, Locale, saveLocale, tr } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/language-switcher";
import { DonutChart, TrendChart } from "@/components/charts";
import { AuditPanel } from "@/components/audit-panel";
import { GroupItem, GroupsPanel } from "@/components/groups-panel";
import { Badge, cardCls, iconBtn, inputCls, plainBtn, primaryBtn, segment, segmentWrap, Toast } from "@/components/modal";
import { RbacMatrixPanel, RbacPayload } from "@/components/rbac-matrix-panel";
import { UserMenu } from "@/components/user-menu";
import { roleLabel, UsersPanel } from "@/components/users-panel";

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

const SETTINGS: Record<string, { label: string; type: "number" | "boolean" }> = {
  default_user_quota_gb: { label: "Default storage per user (GB)", type: "number" },
  max_upload_mb: { label: "Largest upload (MB)", type: "number" },
  trash_retention_days: { label: "Keep Trash for (days)", type: "number" },
  onlyoffice_max_connections: { label: "Most people editing at once", type: "number" },
  ldap_enabled: { label: "LDAP sign-in", type: "boolean" },
  clamav_enabled: { label: "Virus scanning (ClamAV)", type: "boolean" },
};

const PERIODS = [
  { v: "TODAY", l: "Today" },
  { v: "7D", l: "7 days" },
  { v: "MTD", l: "30 days" },
  { v: "YTD", l: "90 days" },
];

export default function AdminConsolePage() {
  const router = useRouter();
  const [locale, setLocale] = useState<Locale>("en");
  const [collapsed, setCollapsed] = useState(false);
  const [me, setMe] = useState<AdminUser | null>(null);
  const [tab, setTab] = useState<SectionTab>("dashboard");
  const [period, setPeriod] = useState("7D");

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [groups, setGroups] = useState<GroupItem[]>([]);
  const [rbac, setRbac] = useState<RbacPayload | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [health, setHealth] = useState<HealthItem[]>([]);
  const [settingsMap, setSettingsMap] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  const t = (s: string) => tr(s, locale);
  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    setLocale(getSavedLocale());
    setCollapsed(window.innerWidth < 768);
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
        const res = await adminFetch<{ items: GroupItem[] }>("/admin/groups");
        setGroups(res.items);
      } else if (tab === "rbac") {
        setRbac(await adminFetch<RbacPayload>("/admin/rbac"));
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

  // The health page keeps itself up to date (FR-ADMIN-006: every 15 seconds)
  useEffect(() => {
    if (tab !== "health") return;
    const timer = setInterval(loadTabData, 15_000);
    return () => clearInterval(timer);
  }, [tab, loadTabData]);

  const changeLocale = (l: Locale) => {
    setLocale(l);
    saveLocale(l);
  };

  async function handleLogout() {
    await adminFetch("/auth/logout", { method: "POST" }).catch(() => {});
    setAdminToken(null);
    router.replace("/login");
  }

  async function saveSettings() {
    try {
      await adminFetch("/admin/settings", { method: "PUT", body: JSON.stringify({ settings: settingsMap }) });
      notify(t("Settings saved"));
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err));
    }
  }

  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2.5 bg-sidebar text-sm font-medium text-fg-muted">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        {t("Loading...")}
      </div>
    );
  }

  // The API lets only a Super Admin read the audit log and the settings
  const isAdmin = me.role === "SUPER_ADMIN";
  const navGroups: { label: string; items: { id: SectionTab; label: string; hint: string; icon: typeof LayoutDashboard }[] }[] = [
    { label: "Overview", items: [{ id: "dashboard", label: "Dashboard", hint: "Storage and activity on this server", icon: LayoutDashboard }] },
    {
      label: "People and access",
      items: [
        { id: "users", label: "Users & Quotas", hint: "Accounts, roles and storage space", icon: Users },
        { id: "groups", label: "Groups & Teams", hint: "Teams that files can be shared with", icon: UsersRound },
        { id: "rbac", label: "RBAC Matrix", hint: "What each role is allowed to do", icon: Shield },
      ],
    },
    {
      label: "System",
      items: [
        ...(isAdmin ? [{ id: "audit" as const, label: "Audit Logs", hint: "Who did what, and when", icon: ScrollText }] : []),
        { id: "health", label: "Service Health", hint: "Checked again every 15 seconds", icon: Activity },
        ...(isAdmin ? [{ id: "settings" as const, label: "System Settings", hint: "Limits and features for everyone", icon: Settings }] : []),
      ],
    },
  ];
  const group = navGroups.find((g) => g.items.some((i) => i.id === tab)) || navGroups[0];
  const current = group.items.find((i) => i.id === tab) || group.items[0];

  return (
    <div className="flex h-screen overflow-hidden bg-sidebar text-fg">
      {/* Collapsible sidebar on the page background; the work area floats beside it */}
      <aside className={`flex h-screen shrink-0 flex-col text-sidebar-fg transition-[width] duration-200 ${collapsed ? "w-16" : "w-[17rem]"}`}>
        <div className={`flex h-16 shrink-0 items-center gap-3 border-b border-sidebar-border px-3 ${collapsed ? "justify-center" : ""}`}>
          <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-primary/75 text-primary-fg shadow-sm ring-1 ring-primary/20">
            <ShieldCheck className="h-4 w-4" />
            <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-sidebar bg-gold" aria-hidden="true" />
          </span>
          {!collapsed && (
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[15px] font-semibold tracking-tight text-fg">HOME-BMC</span>
              <span className="block truncate text-[11px] text-fg-muted khmer-safe">{t("Administration Console")}</span>
            </span>
          )}
        </div>
        <nav className="scrollbar-thin flex-1 overflow-y-auto px-2 py-3">
          {navGroups.map((g) => (
            <div key={g.label} className="mt-3 first:mt-0">
              {collapsed ? (
                <div className={`mx-2 mb-2 h-px bg-sidebar-border ${g === navGroups[0] ? "hidden" : ""}`} />
              ) : (
                <p className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-fg-muted khmer-safe">{t(g.label)}</p>
              )}
              <div className="space-y-1">
                {g.items.map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={t(item.label)}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setTab(item.id)}
                      className={`group flex h-10 w-full items-center gap-3 rounded-lg text-[0.9rem] transition-colors ${collapsed ? "justify-center" : "px-3"} ${
                        active ? "bg-card font-medium text-fg shadow-[0_1px_2px_0_rgb(0_0_0/0.06)] ring-1 ring-sidebar-border" : "hover:bg-sidebar-accent hover:text-sidebar-accent-fg"
                      }`}
                    >
                      <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-primary" : "text-fg-muted group-hover:text-sidebar-accent-fg"}`} />
                      {!collapsed && <span className="truncate khmer-safe">{t(item.label)}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
        {!collapsed && (
          <div className="p-2 pt-1">
            <div className="flex min-w-0 items-center gap-2 rounded-xl border border-sidebar-border bg-bg/70 px-3 py-2.5 shadow-[0_1px_2px_0_rgb(0_0_0/0.04)]">
              <span className="min-w-0 truncate text-sm font-semibold text-fg">{me.display_name}</span>
              <span className="ml-auto shrink-0 whitespace-nowrap rounded-md bg-sidebar-accent px-1.5 py-0.5 text-[10.5px] font-medium text-sidebar-accent-fg khmer-safe">{t(roleLabel(me.role))}</span>
            </div>
          </div>
        )}
      </aside>

      {/* Floating work area */}
      <div className="flex min-w-0 flex-1 flex-col py-2 pr-2">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-bg shadow-[0_1px_3px_0_rgb(0_0_0/0.05)]">
        <header className="relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-bg px-3 lg:px-4">
          <button type="button" onClick={() => setCollapsed((v) => !v)} aria-label={t("Toggle Sidebar")} className={iconBtn}>
            <PanelLeft className="h-4 w-4" />
          </button>
          <div className="mx-1 h-4 w-px bg-border" />
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-sm">
            <span className="hidden whitespace-nowrap text-fg-muted khmer-safe md:inline">{t(group.label)}</span>
            <ChevronRight className="hidden h-3.5 w-3.5 shrink-0 text-fg-muted md:block" />
            <span className="truncate font-medium khmer-safe">{t(current.label)}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <LanguageSwitcher locale={locale} onChange={changeLocale} className="hidden sm:flex" />
            <UserMenu name={me.display_name} email={me.email} role={roleLabel(me.role)} themeKey="home_bmc_admin_theme" locale={locale} onLocale={changeLocale} onSignOut={handleLogout} />
          </div>
        </header>

        <main className="scrollbar-thin flex-1 overflow-y-auto px-4 py-6 lg:px-8">
          <div className="mx-auto w-full max-w-[1500px] space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent text-primary"><current.icon className="h-5 w-5" /></span>
              <div className="min-w-0">
                <h1 className="truncate text-2xl font-semibold tracking-tight">{t(current.label)}</h1>
                <p className="mt-0.5 text-sm text-fg-muted khmer-safe">{t(current.hint)}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {tab === "dashboard" && (
                <div className={segmentWrap}>
                  {PERIODS.map((p) => (
                    <button key={p.v} type="button" aria-pressed={period === p.v} onClick={() => setPeriod(p.v)} className={segment(period === p.v)}>{t(p.l)}</button>
                  ))}
                </div>
              )}
              <button type="button" onClick={() => { loadTabData(); setRefreshKey((k) => k + 1); }} className={plainBtn}>
                <RefreshCw className="h-4 w-4" /> {t("Refresh")}
              </button>
            </div>
          </div>

          {tab === "dashboard" && summary && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  { label: "Total Users", val: `${summary.kpis.active_users} / ${summary.kpis.total_users}`, icon: Users, tone: "bg-accent text-primary" },
                  { label: "Stored Files", val: `${summary.kpis.total_files} (${summary.kpis.total_folders} ${t("folders")})`, icon: FileText, tone: "bg-info-soft text-info" },
                  { label: "Storage Used", val: `${formatBytes(summary.kpis.storage_used_bytes)}`, icon: HardDrive, tone: "bg-gold/15 text-warning" },
                  { label: "Active Office Sessions", val: `${summary.kpis.active_office_sessions} / ${summary.kpis.max_office_sessions}`, icon: Activity, tone: "bg-success-soft text-success" },
                ].map((k) => {
                  const Icon = k.icon;
                  return (
                    <div key={k.label} className={`${cardCls} bg-gradient-to-b from-card to-muted/30 p-4`}>
                      <div className="flex items-start justify-between gap-3">
                        <span className="text-[13px] font-medium text-fg-muted khmer-safe">{t(k.label)}</span>
                        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${k.tone}`}><Icon className="h-4 w-4" /></span>
                      </div>
                      <p className="mt-2 text-[1.65rem] font-semibold tracking-tight tabular-nums">{k.val}</p>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className={`${cardCls} p-5 lg:col-span-2`}>
                  <h2 className="mb-3 text-[15px] font-semibold tracking-tight">{tr("Activity Trend", locale)}</h2>
                  <TrendChart data={summary.trend} locale={locale} />
                </div>
                <div className={`${cardCls} p-5`}>
                  <h2 className="mb-3 text-[15px] font-semibold tracking-tight">{tr("File Type Mix", locale)}</h2>
                  <DonutChart data={summary.file_mix} locale={locale} />
                </div>
              </div>

              <div className={`${cardCls} p-5`}>
                <h2 className="mb-3 text-[15px] font-semibold tracking-tight">{tr("Recent Audit Events", locale)}</h2>
                <div className="divide-y divide-border text-sm">
                  {summary.recent_audit.map((a) => (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                      <span className="font-mono text-xs font-semibold text-primary">{a.action}</span>
                      <span className="text-xs text-fg-muted">{t(roleLabel(a.actor_role))} • {a.ip_address}</span>
                      <span className="text-xs text-fg-muted tabular-nums">{formatDateTime(a.created_at, locale)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {tab === "users" && <UsersPanel users={users} me={me} locale={locale} onChanged={loadTabData} notify={notify} />}

          {tab === "groups" && <GroupsPanel groups={groups} locale={locale} onChanged={loadTabData} notify={notify} />}

          {tab === "rbac" && rbac && (
            <RbacMatrixPanel data={rbac} locale={locale} canEdit={isAdmin} notify={notify} onSaved={() => { notify(t("Role permissions saved")); loadTabData(); }} />
          )}

          {tab === "audit" && <AuditPanel locale={locale} refreshKey={refreshKey} notify={notify} />}

          {tab === "health" && health.length === 0 && <p className="text-sm text-fg-muted khmer-safe">{t("Loading...")}</p>}
          {tab === "health" && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {health.map((svc) => (
                <div key={svc.name} className={`${cardCls} space-y-2 p-5`}>
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold">{svc.name}</h3>
                    <Badge tone={svc.status === "UP" ? "success" : svc.status === "DOWN" ? "danger" : "warning"}>{t(svc.status)}</Badge>
                  </div>
                  <p className="text-xs text-fg-muted">{svc.detail}</p>
                  {svc.latency_ms > 0 && <p className="text-xs font-mono text-fg-muted tabular-nums">{t("Response time")}: {svc.latency_ms} ms</p>}
                </div>
              ))}
            </div>
          )}

          {tab === "settings" && (
            <form onSubmit={(e) => { e.preventDefault(); saveSettings(); }} className={`${cardCls} max-w-xl space-y-4 p-5`}>
              {Object.entries(settingsMap).map(([k, v]) => {
                const def = SETTINGS[k];
                const set = (value: string) => setSettingsMap((prev) => ({ ...prev, [k]: value }));
                const cls = `${inputCls} !w-40 shrink-0 tabular-nums`;
                return (
                  <label key={k} className="flex items-center justify-between gap-4 text-sm font-medium text-fg khmer-safe">
                    {def ? t(def.label) : k}
                    {def?.type === "boolean" ? (
                      <select value={v} onChange={(e) => set(e.target.value)} className={cls}>
                        <option value="true">{t("On")}</option>
                        <option value="false">{t("Off")}</option>
                      </select>
                    ) : (
                      <input type={def ? "number" : "text"} min={def ? 1 : undefined} required value={v} onChange={(e) => set(e.target.value)} className={cls} />
                    )}
                  </label>
                );
              })}
              <button type="submit" className={primaryBtn}>{t("Save Settings")}</button>
            </form>
          )}
          </div>
        </main>
        </div>
      </div>

      {toast && (
        <Toast>{toast}</Toast>
      )}
    </div>
  );
}
