"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  CheckSquare,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderPlus,
  FolderUp,
  Grid,
  HardDrive,
  History,
  Image as ImageIcon,
  Link2,
  List,
  LogOut,
  Moon,
  PanelLeft,
  Pencil,
  Plus,
  Presentation,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Square,
  Star,
  Sun,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { API_BASE, apiFetch, DriveNode, formatBytes, getToken, setToken, UserProfile } from "@/lib/api";
import { getSavedLocale, Locale, saveLocale, tr } from "@/lib/i18n";
import { LanguageSwitcher } from "@/components/language-switcher";
import { DriveSkeleton } from "@/components/skeletons";

type DriveView = "drive" | "shared" | "recent" | "starred" | "trash";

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

interface ShareInfo {
  permissions: { id: string; grantee_name: string; grantee_email?: string; permission_level: string }[];
  links: { id: string; token: string; permission_level: string; has_password: boolean; access_count: number; expires_at?: string }[];
}

export default function DriveWorkspacePage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const [locale, setLocale] = useState<Locale>("en");
  const [dark, setDark] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [view, setView] = useState<DriveView>("drive");
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [parentId, setParentId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string; name: string }[]>([]);
  const [nodes, setNodes] = useState<DriveNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQ, setSearchQ] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragNodeId, setDragNodeId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; node: DriveNode } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Modals / Drawers
  const [createModal, setCreateModal] = useState<null | "folder" | "docx" | "xlsx" | "pptx">(null);
  const [newName, setNewName] = useState("");
  const [renameNode, setRenameNode] = useState<DriveNode | null>(null);
  const [renameText, setRenameText] = useState("");
  const [versionNode, setVersionNode] = useState<DriveNode | null>(null);
  const [drawerTab, setDrawerTab] = useState<"versions" | "activity">("versions");
  const [versions, setVersions] = useState<VersionItem[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [shareNode, setShareNode] = useState<DriveNode | null>(null);
  const [shareInfo, setShareInfo] = useState<ShareInfo | null>(null);
  const [shareEmail, setShareEmail] = useState("");
  const [shareLevel, setShareLevel] = useState("viewer");
  const [linkPassword, setLinkPassword] = useState("");
  const [previewNode, setPreviewNode] = useState<DriveNode | null>(null);
  const [previewText, setPreviewText] = useState<string>("");
  const [twoFaOpen, setTwoFaOpen] = useState(false);
  const [totpSecret, setTotpSecret] = useState("");
  const [totpUri, setTotpUri] = useState("");
  const [totpCode, setTotpCode] = useState("");

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    setLocale(getSavedLocale());
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  const loadUser = useCallback(async () => {
    try {
      const me = await apiFetch<UserProfile>("/auth/me");
      setUser(me);
    } catch {
      router.replace("/login");
    }
  }, [router]);

  const loadNodes = useCallback(async () => {
    setLoading(true);
    try {
      if (searchQ.trim() || typeFilter) {
        const params = new URLSearchParams();
        if (searchQ.trim()) params.set("q", searchQ.trim());
        if (typeFilter) params.set("file_type", typeFilter);
        const res = await apiFetch<{ items: DriveNode[] }>(`/nodes/search?${params.toString()}`);
        setNodes(res.items);
        setBreadcrumbs([]);
      } else {
        const params = new URLSearchParams({ view });
        if (view === "drive" && parentId) params.set("parent_id", parentId);
        const res = await apiFetch<{ items: DriveNode[]; breadcrumbs: { id: string; name: string }[] }>(`/nodes?${params.toString()}`);
        setNodes(res.items);
        setBreadcrumbs(res.breadcrumbs || []);
      }
      setSelectedIds(new Set());
    } catch (err) {
      notify(err instanceof Error ? err.message : "Failed to load files");
    } finally {
      setLoading(false);
    }
  }, [view, parentId, searchQ, typeFilter]);

  useEffect(() => {
    loadUser();
  }, [loadUser]);

  useEffect(() => {
    if (user) loadNodes();
  }, [user, loadNodes]);

  // Live WebSocket notifications for real-time Drive updates
  useEffect(() => {
    if (!user || typeof window === "undefined") return;
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/notifications`);
    ws.onmessage = () => {
      loadNodes();
    };
    return () => ws.close();
  }, [user, loadNodes]);

  // Close right-click menu on click / Escape; F2 shortcut for renaming single selected node
  useEffect(() => {
    const closeCtx = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCtxMenu(null);
      if (e.key === "F2" && selectedIds.size === 1) {
        const id = Array.from(selectedIds)[0];
        const target = nodes.find((n) => n.id === id);
        if (target) {
          setRenameNode(target);
          setRenameText(target.name);
        }
      }
    };
    document.addEventListener("click", closeCtx);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", closeCtx);
      document.removeEventListener("keydown", onKey);
    };
  }, [selectedIds, nodes]);

  const handleLocaleChange = async (l: Locale) => {
    setLocale(l);
    saveLocale(l);
    if (user) {
      apiFetch("/auth/me", { method: "PATCH", body: JSON.stringify({ preferred_locale: l }) }).catch(() => {});
    }
  };

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("home_bmc_web_theme", next ? "dark" : "light");
  };

  async function handleLogout() {
    await apiFetch("/auth/logout", { method: "POST" }).catch(() => {});
    setToken(null);
    router.replace("/login");
  }

  async function handleUploadFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      try {
        setUploadProgress(`Uploading ${file.name}...`);
        if (file.size > 10 * 1024 * 1024) {
          const init = await apiFetch<{ upload_id: string; chunk_size_bytes: number }>("/uploads/init", {
            method: "POST",
            body: JSON.stringify({
              filename: file.name,
              size_bytes: file.size,
              mime_type: file.type,
              parent_id: view === "drive" ? parentId : null,
              conflict_mode: "rename",
            }),
          });
          const chunkSize = init.chunk_size_bytes || 5 * 1024 * 1024;
          const totalParts = Math.ceil(file.size / chunkSize);
          for (let part = 1; part <= totalParts; part++) {
            const slice = file.slice((part - 1) * chunkSize, part * chunkSize);
            setUploadProgress(`Uploading ${file.name} (${Math.round((part / totalParts) * 100)}%)`);
            await fetch(`${API_BASE}/uploads/${init.upload_id}/part/${part}`, {
              method: "PUT",
              headers: { Authorization: `Bearer ${getToken() || ""}` },
              body: slice,
            });
          }
          await apiFetch(`/uploads/${init.upload_id}/complete`, { method: "POST" });
        } else {
          const fd = new FormData();
          fd.append("file", file);
          if (view === "drive" && parentId) fd.append("parent_id", parentId);
          fd.append("conflict_mode", "rename");
          await apiFetch("/uploads/direct", { method: "POST", body: fd });
        }
        notify(`Uploaded ${file.name}`);
      } catch (err) {
        notify(err instanceof Error ? err.message : `Failed to upload ${file.name}`);
      }
    }
    setUploadProgress(null);
    loadUser();
    loadNodes();
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!createModal || !newName.trim()) return;
    try {
      if (createModal === "folder") {
        await apiFetch("/nodes/folders", {
          method: "POST",
          body: JSON.stringify({ name: newName.trim(), parent_id: view === "drive" ? parentId : null }),
        });
        notify(`Created folder "${newName.trim()}"`);
      } else {
        const res = await apiFetch<{ id: string }>("/office/create", {
          method: "POST",
          body: JSON.stringify({ doc_type: createModal, title: newName.trim(), parent_id: view === "drive" ? parentId : null }),
        });
        setCreateModal(null);
        setNewName("");
        router.push(`/editor/${res.id}`);
        return;
      }
      setCreateModal(null);
      setNewName("");
      loadNodes();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Create failed");
    }
  }

  async function handleRenameSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!renameNode || !renameText.trim()) return;
    try {
      await apiFetch(`/nodes/${renameNode.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: renameText.trim() }),
      });
      setRenameNode(null);
      notify("Renamed");
      loadNodes();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Rename failed");
    }
  }

  async function handleDropMove(targetFolderId: string) {
    if (!dragNodeId || dragNodeId === targetFolderId) return;
    try {
      await apiFetch(`/nodes/${dragNodeId}`, {
        method: "PATCH",
        body: JSON.stringify({ parent_id: targetFolderId }),
      });
      notify("Moved item");
      loadNodes();
    } catch (err) {
      notify(err instanceof Error ? err.message : "Move failed");
    } finally {
      setDragNodeId(null);
    }
  }

  async function handleBulkZip() {
    const ids = Array.from(selectedIds);
    if (!ids.length) return;
    const res = await fetch(`${API_BASE}/nodes/bulk/zip`, {
      method: "POST",
      headers: { Authorization: `Bearer ${getToken() || ""}`, "Content-Type": "application/json" },
      body: JSON.stringify({ node_ids: ids }),
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "home-bmc-archive.zip";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleBulkTrash() {
    for (const id of Array.from(selectedIds)) {
      await apiFetch(`/nodes/${id}`, { method: "DELETE" }).catch(() => {});
    }
    notify(`Moved ${selectedIds.size} items to Trash`);
    loadNodes();
  }

  async function openVersions(node: DriveNode, initialTab: "versions" | "activity" = "versions") {
    setVersionNode(node);
    setDrawerTab(initialTab);
    if (node.node_type === "file") {
      const res = await apiFetch<{ items: VersionItem[] }>(`/nodes/${node.id}/versions`).catch(() => ({ items: [] }));
      setVersions(res.items);
    } else {
      setVersions([]);
    }
    const act = await apiFetch<{ items: ActivityItem[] }>(`/nodes/${node.id}/activity`).catch(() => ({ items: [] }));
    setActivities(act.items);
  }

  async function restoreVersion(nodeId: string, versionId: string) {
    await apiFetch(`/nodes/${nodeId}/versions/${versionId}/restore`, { method: "POST" });
    notify("Version restored as new latest revision");
    if (versionNode) openVersions(versionNode, "versions");
    loadNodes();
  }

  async function openShare(node: DriveNode) {
    setShareNode(node);
    setShareEmail("");
    setLinkPassword("");
    const info = await apiFetch<ShareInfo>(`/nodes/${node.id}/permissions`);
    setShareInfo(info);
  }

  async function grantUserShare(e: React.FormEvent) {
    e.preventDefault();
    if (!shareNode || !shareEmail.trim()) return;
    try {
      await apiFetch(`/nodes/${shareNode.id}/permissions`, {
        method: "POST",
        body: JSON.stringify({ grantee_email: shareEmail.trim(), permission_level: shareLevel }),
      });
      setShareEmail("");
      openShare(shareNode);
      notify("Permission granted");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Share failed");
    }
  }

  async function createShareLink() {
    if (!shareNode) return;
    await apiFetch(`/nodes/${shareNode.id}/links`, {
      method: "POST",
      body: JSON.stringify({
        permission_level: shareLevel,
        password: linkPassword || null,
        expires_in_days: 7,
        allow_download: true,
      }),
    });
    setLinkPassword("");
    openShare(shareNode);
    notify("Share link created");
  }

  async function openPreview(node: DriveNode) {
    if (node.is_office) {
      router.push(`/editor/${node.id}`);
      return;
    }
    setPreviewNode(node);
    setPreviewText("");
    if (node.mime_type.startsWith("text/") || node.extension === "md" || node.extension === "json") {
      const res = await fetch(`${API_BASE}/nodes/${node.id}/download?disposition=inline`, {
        headers: { Authorization: `Bearer ${getToken() || ""}` },
      });
      if (res.ok) setPreviewText(await res.text());
    }
  }

  async function open2faModal() {
    setTwoFaOpen(true);
    setTotpCode("");
    if (!user?.totp_enabled) {
      const res = await apiFetch<{ secret: string; otpauth_uri: string }>("/auth/2fa/setup", { method: "POST" });
      setTotpSecret(res.secret);
      setTotpUri(res.otpauth_uri);
    }
  }

  async function handleToggle2fa(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (user?.totp_enabled) {
        await apiFetch("/auth/2fa/disable", { method: "POST", body: JSON.stringify({ code: totpCode }) });
        notify("2FA disabled");
      } else {
        await apiFetch("/auth/2fa/enable", { method: "POST", body: JSON.stringify({ code: totpCode }) });
        notify("2FA enabled");
      }
      setTwoFaOpen(false);
      loadUser();
    } catch (err) {
      notify(err instanceof Error ? err.message : "2FA verification failed");
    }
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  function fileIcon(node: DriveNode) {
    if (node.node_type === "folder") return <Folder className="h-5 w-5 text-primary" />;
    if (node.extension === "docx") return <FileText className="h-5 w-5 text-info" />;
    if (node.extension === "xlsx") return <FileSpreadsheet className="h-5 w-5 text-success" />;
    if (node.extension === "pptx") return <Presentation className="h-5 w-5 text-warning" />;
    if (node.mime_type.startsWith("image/")) return <ImageIcon className="h-5 w-5 text-primary" />;
    return <FileText className="h-5 w-5 text-fg-muted" />;
  }

  if (!user) return <DriveSkeleton />;

  const quotaPct = Math.min(100, user.quota_percent || 0);

  return (
    <div
      className="flex h-screen overflow-hidden bg-bg text-fg"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          setDragging(false);
          handleUploadFiles(e.dataTransfer.files);
        }
      }}
    >
      <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(e) => handleUploadFiles(e.target.files)} />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="hidden"
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        onChange={(e) => handleUploadFiles(e.target.files)}
      />

      {/* Sticky 100vh Collapsible Sidebar */}
      <aside className={`flex h-screen flex-col border-r border-border bg-card transition-all ${collapsed ? "w-16" : "w-64"} shrink-0`}>
        <div className="flex h-14 items-center gap-2.5 border-b border-border px-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-primary shrink-0">
            <HardDrive className="h-4 w-4" />
          </div>
          {!collapsed && <span className="truncate font-bold text-fg">HOME-BMC Drive</span>}
        </div>

        {/* + New Button */}
        <div className="relative p-3">
          <button
            type="button"
            onClick={() => setNewMenuOpen((v) => !v)}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-fg shadow-sm hover:opacity-95"
          >
            <Plus className="h-4 w-4" />
            {!collapsed && <span className="khmer-safe">{tr("New", locale)}</span>}
          </button>
          {newMenuOpen && (
            <div className="absolute left-3 top-14 z-40 w-56 rounded-xl border border-border bg-card p-1.5 shadow-xl">
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); fileInputRef.current?.click(); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-muted"
              >
                <Upload className="h-4 w-4 text-primary" />
                <span className="khmer-safe">{tr("Upload File", locale)}</span>
              </button>
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); folderInputRef.current?.click(); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-muted"
              >
                <FolderUp className="h-4 w-4 text-primary" />
                <span className="khmer-safe">{tr("Upload Folder", locale)}</span>
              </button>
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); setCreateModal("folder"); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-muted"
              >
                <FolderPlus className="h-4 w-4 text-primary" />
                <span className="khmer-safe">{tr("New Folder", locale)}</span>
              </button>
              <div className="my-1 border-t border-border" />
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); setCreateModal("docx"); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-muted"
              >
                <FileText className="h-4 w-4 text-info" />
                <span className="khmer-safe">{tr("New Word Document", locale)}</span>
              </button>
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); setCreateModal("xlsx"); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-muted"
              >
                <FileSpreadsheet className="h-4 w-4 text-success" />
                <span className="khmer-safe">{tr("New Excel Spreadsheet", locale)}</span>
              </button>
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); setCreateModal("pptx"); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-muted"
              >
                <Presentation className="h-4 w-4 text-warning" />
                <span className="khmer-safe">{tr("New PowerPoint Deck", locale)}</span>
              </button>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-2.5">
          {[
            { id: "drive", label: "My Drive", icon: HardDrive },
            { id: "shared", label: "Shared with Me", icon: Users },
            { id: "recent", label: "Recent", icon: Clock },
            { id: "starred", label: "Starred", icon: Star },
            { id: "trash", label: "Trash", icon: Trash2 },
          ].map((item) => {
            const Icon = item.icon;
            const active = view === item.id && !searchQ;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setView(item.id as DriveView);
                  setParentId(null);
                  setSearchQ("");
                  setTypeFilter("");
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active ? "bg-accent text-primary" : "text-fg-muted hover:bg-muted hover:text-fg"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate khmer-safe">{tr(item.label, locale)}</span>}
              </button>
            );
          })}
        </nav>

        {/* Quota & User Card */}
        {!collapsed && (
          <div className="border-t border-border p-3.5 space-y-3">
            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-medium text-fg-muted khmer-safe">{tr("Storage Quota", locale)}</span>
                <span className="tabular-nums font-semibold text-fg">{quotaPct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={`h-full rounded-full ${quotaPct >= 85 ? "bg-warning" : "bg-primary"}`}
                  style={{ width: `${Math.max(2, quotaPct)}%` }}
                />
              </div>
              <p className="mt-1 text-[11px] text-fg-muted tabular-nums">
                {formatBytes(user.storage_used_bytes)} / {formatBytes(user.storage_quota_bytes)}
              </p>
              {quotaPct >= 85 && (
                <p className="mt-1 rounded bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning khmer-safe">
                  {tr("Storage almost full", locale)}
                </p>
              )}
            </div>
            <div className="flex items-center justify-between rounded-lg bg-muted/60 px-2.5 py-2">
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-fg">{user.display_name}</p>
                <p className="truncate text-[11px] text-fg-muted">{user.role}{user.totp_enabled ? " • 2FA" : ""}</p>
              </div>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={open2faModal}
                  title={tr("Two-Factor Auth (2FA)", locale)}
                  className={`rounded p-1.5 hover:bg-card ${user.totp_enabled ? "text-success" : "text-fg-muted hover:text-primary"}`}
                >
                  <ShieldCheck className="h-4 w-4" />
                </button>
                <button type="button" onClick={handleLogout} title={tr("Sign Out", locale)} className="rounded p-1.5 text-fg-muted hover:bg-card hover:text-danger">
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Main Column */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Single-Line Top Bar */}
        <header className="flex h-14 items-center justify-between gap-3 border-b border-border bg-card px-4 shrink-0">
          <div className="flex flex-1 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCollapsed((v) => !v)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-muted shrink-0"
              aria-label="Toggle Sidebar"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-fg-muted" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={tr("Search files and folders...", locale)}
                className="h-9 w-full rounded-lg border border-border bg-bg pl-9 pr-3 text-sm text-fg focus:border-primary focus:outline-none"
              />
            </div>
            <div className="hidden md:flex items-center gap-1">
              {[
                { v: "", l: "All Types" },
                { v: "office", l: "Office Docs" },
                { v: "pdf", l: "PDF" },
                { v: "image", l: "Images" },
              ].map((f) => (
                <button
                  key={f.v}
                  type="button"
                  onClick={() => setTypeFilter(f.v)}
                  className={`h-8 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                    typeFilter === f.v ? "bg-accent text-primary" : "text-fg-muted hover:bg-muted"
                  }`}
                >
                  {tr(f.l, locale)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLayout(layout === "list" ? "grid" : "list")}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-muted"
              aria-label="Toggle Layout"
            >
              {layout === "list" ? <Grid className="h-4 w-4" /> : <List className="h-4 w-4" />}
            </button>
            <LanguageSwitcher locale={locale} onChange={handleLocaleChange} />
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border hover:bg-muted"
              aria-label="Toggle Theme"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        {/* Breadcrumbs & Bulk Selection Toolbar */}
        <div className="flex items-center justify-between border-b border-border bg-card/50 px-5 py-2.5 text-sm">
          {selectedIds.size > 0 ? (
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-primary tabular-nums">
                {selectedIds.size} {tr("Selected", locale)}
              </span>
              <button type="button" onClick={handleBulkZip} className="flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium hover:bg-muted">
                <Download className="h-3.5 w-3.5" />
                {tr("Download ZIP", locale)}
              </button>
              <button type="button" onClick={handleBulkTrash} className="flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-danger hover:bg-danger-soft">
                <Trash2 className="h-3.5 w-3.5" />
                {tr("Move to Trash", locale)}
              </button>
              <button type="button" onClick={() => setSelectedIds(new Set())} className="text-xs text-fg-muted hover:text-fg">
                {tr("Clear", locale)}
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap">
              <button
                type="button"
                onClick={() => { setParentId(null); setSearchQ(""); }}
                className="font-semibold text-fg hover:text-primary khmer-safe"
              >
                {tr(
                  view === "drive" ? "My Drive" : view === "shared" ? "Shared with Me" : view === "recent" ? "Recent" : view === "starred" ? "Starred" : "Trash",
                  locale
                )}
              </button>
              {breadcrumbs.map((b) => (
                <span key={b.id} className="flex items-center gap-1.5">
                  <ChevronRight className="h-4 w-4 text-fg-muted" />
                  <button
                    type="button"
                    onClick={() => setParentId(b.id)}
                    onDragOver={(e) => { if (dragNodeId) e.preventDefault(); }}
                    onDrop={() => handleDropMove(b.id)}
                    className="font-medium text-fg-muted hover:text-primary"
                  >
                    {b.name}
                  </button>
                </span>
              ))}
            </div>
          )}
          {uploadProgress && <span className="rounded-full bg-info-soft px-3 py-1 text-xs font-semibold text-info">{uploadProgress}</span>}
        </div>

        {/* Workspace Content */}
        <main className="relative flex-1 overflow-y-auto p-5">
          {dragging && (
            <div className="pointer-events-none absolute inset-4 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-accent/80 text-lg font-semibold text-primary">
              {tr("Drop files here to upload", locale)}
            </div>
          )}

          {loading ? (
            <DriveSkeleton />
          ) : nodes.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card text-fg-muted">
              <Folder className="mb-2 h-10 w-10 opacity-40" />
              <p className="text-sm khmer-safe">{tr("No files or folders found", locale)}</p>
            </div>
          ) : layout === "grid" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {nodes.map((node) => (
                <div
                  key={node.id}
                  draggable
                  onDragStart={() => setDragNodeId(node.id)}
                  onDragOver={(e) => { if (node.node_type === "folder" && dragNodeId) e.preventDefault(); }}
                  onDrop={() => { if (node.node_type === "folder") handleDropMove(node.id); }}
                  onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, node }); }}
                  className={`group flex flex-col justify-between rounded-xl border bg-card p-4 transition-colors ${
                    selectedIds.has(node.id) ? "border-primary bg-accent/30" : "border-border hover:border-primary/60"
                  }`}
                >
                  <div
                    className="flex cursor-pointer items-center gap-3"
                    onClick={() => (node.node_type === "folder" ? setParentId(node.id) : openPreview(node))}
                  >
                    {fileIcon(node)}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-fg">{node.name}</p>
                      <p className="text-xs text-fg-muted tabular-nums">
                        {node.node_type === "folder" ? "Folder" : formatBytes(node.size_bytes)}
                      </p>
                    </div>
                  </div>
                  {node.snippet && <p className="mt-2 line-clamp-2 text-[11px] text-fg-muted italic">...{node.snippet}...</p>}
                  <div className="mt-3 flex items-center justify-between border-t border-border pt-2">
                    <button type="button" onClick={() => toggleSelect(node.id)} className="text-fg-muted hover:text-primary">
                      {selectedIds.has(node.id) ? <CheckSquare className="h-4 w-4 text-primary" /> : <Square className="h-4 w-4" />}
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={async () => { await apiFetch(`/nodes/${node.id}/star`, { method: "POST" }); loadNodes(); }}
                        className={`rounded p-1.5 hover:bg-muted ${node.is_starred ? "text-warning" : "text-fg-muted"}`}
                      >
                        <Star className="h-3.5 w-3.5" fill={node.is_starred ? "currentColor" : "none"} />
                      </button>
                      <button type="button" onClick={() => openShare(node)} className="rounded p-1.5 text-fg-muted hover:bg-muted hover:text-primary">
                        <Share2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => { await apiFetch(`/nodes/${node.id}`, { method: "DELETE" }); loadNodes(); notify("Moved to Trash"); }}
                        className="rounded p-1.5 text-fg-muted hover:bg-muted hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/60 text-xs uppercase text-fg-muted">
                  <tr>
                    <th className="w-10 px-3 py-3">
                      <button
                        type="button"
                        onClick={() => setSelectedIds(selectedIds.size === nodes.length ? new Set() : new Set(nodes.map((n) => n.id)))}
                        className="text-fg-muted hover:text-primary"
                      >
                        {selectedIds.size === nodes.length && nodes.length > 0 ? <CheckSquare className="h-4 w-4 text-primary" /> : <Square className="h-4 w-4" />}
                      </button>
                    </th>
                    <th className="px-3 py-3 khmer-safe">{tr("Name", locale)}</th>
                    <th className="px-4 py-3 khmer-safe">{tr("Size", locale)}</th>
                    <th className="px-4 py-3 khmer-safe">{tr("Modified", locale)}</th>
                    <th className="px-4 py-3 text-right khmer-safe">{tr("Actions", locale)}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {nodes.map((node) => (
                    <tr
                      key={node.id}
                      draggable
                      onDragStart={() => setDragNodeId(node.id)}
                      onDragOver={(e) => { if (node.node_type === "folder" && dragNodeId) e.preventDefault(); }}
                      onDrop={() => { if (node.node_type === "folder") handleDropMove(node.id); }}
                      onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, node }); }}
                      className={selectedIds.has(node.id) ? "bg-accent/30" : "hover:bg-muted/40"}
                    >
                      <td className="px-3 py-3">
                        <button type="button" onClick={() => toggleSelect(node.id)} className="text-fg-muted hover:text-primary">
                          {selectedIds.has(node.id) ? <CheckSquare className="h-4 w-4 text-primary" /> : <Square className="h-4 w-4" />}
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={async () => { await apiFetch(`/nodes/${node.id}/star`, { method: "POST" }); loadNodes(); }}
                            className={node.is_starred ? "text-warning" : "text-fg-muted/40 hover:text-warning"}
                          >
                            <Star className="h-4 w-4" fill={node.is_starred ? "currentColor" : "none"} />
                          </button>
                          {fileIcon(node)}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => (node.node_type === "folder" ? setParentId(node.id) : openPreview(node))}
                                className="truncate font-medium text-fg hover:text-primary text-left"
                              >
                                {node.name}
                              </button>
                              {node.is_office && (
                                <span className="rounded bg-info-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase text-info">ONLYOFFICE</span>
                              )}
                            </div>
                            {node.snippet && <p className="truncate max-w-md text-[11px] text-fg-muted italic">...{node.snippet}...</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-fg-muted tabular-nums">
                        {node.node_type === "folder" ? "—" : formatBytes(node.size_bytes)}
                      </td>
                      <td className="px-4 py-3 text-fg-muted tabular-nums">
                        {new Date(node.updated_at).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {view === "trash" ? (
                            <>
                              <button
                                type="button"
                                onClick={async () => { await apiFetch(`/nodes/${node.id}/restore`, { method: "POST" }); loadNodes(); notify("Restored"); }}
                                className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-success hover:bg-success-soft"
                              >
                                <RotateCcw className="inline h-3.5 w-3.5 mr-1" />
                                {tr("Restore", locale)}
                              </button>
                              <button
                                type="button"
                                onClick={async () => { await apiFetch(`/nodes/${node.id}?permanent=true`, { method: "DELETE" }); loadUser(); loadNodes(); notify("Permanently deleted"); }}
                                className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-danger hover:bg-danger-soft"
                              >
                                {tr("Delete Permanently", locale)}
                              </button>
                            </>
                          ) : (
                            <>
                              {node.is_office && (
                                <button type="button" onClick={() => router.push(`/editor/${node.id}`)} title={tr("Open in ONLYOFFICE", locale)} className="rounded p-1.5 text-primary hover:bg-accent">
                                  <ExternalLink className="h-4 w-4" />
                                </button>
                              )}
                              {node.node_type === "file" && !node.is_office && (
                                <button type="button" onClick={() => openPreview(node)} title={tr("Preview", locale)} className="rounded p-1.5 text-fg-muted hover:bg-muted hover:text-fg">
                                  <Eye className="h-4 w-4" />
                                </button>
                              )}
                              <button type="button" onClick={() => { setRenameNode(node); setRenameText(node.name); }} title={tr("Rename", locale)} className="rounded p-1.5 text-fg-muted hover:bg-muted hover:text-fg">
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button type="button" onClick={() => openVersions(node, "versions")} title={tr("Version History", locale)} className="rounded p-1.5 text-fg-muted hover:bg-muted hover:text-fg">
                                <History className="h-4 w-4" />
                              </button>
                              <button type="button" onClick={() => openShare(node)} title={tr("Share", locale)} className="rounded p-1.5 text-fg-muted hover:bg-muted hover:text-primary">
                                <Share2 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => { await apiFetch(`/nodes/${node.id}`, { method: "DELETE" }); loadNodes(); notify("Moved to Trash"); }}
                                title={tr("Move to Trash", locale)}
                                className="rounded p-1.5 text-fg-muted hover:bg-muted hover:text-danger"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
      </div>

      {/* Right-Click Context Menu */}
      {ctxMenu && (
        <div
          style={{ left: Math.min(ctxMenu.x, window.innerWidth - 200), top: Math.min(ctxMenu.y, window.innerHeight - 240) }}
          className="fixed z-50 w-48 rounded-xl border border-border bg-card p-1.5 shadow-2xl text-sm"
        >
          <button type="button" onClick={() => { ctxMenu.node.node_type === "folder" ? setParentId(ctxMenu.node.id) : openPreview(ctxMenu.node); setCtxMenu(null); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-muted">
            <Eye className="h-4 w-4 text-primary" /> {tr("Preview", locale)}
          </button>
          <button type="button" onClick={() => { setRenameNode(ctxMenu.node); setRenameText(ctxMenu.node.name); setCtxMenu(null); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-muted">
            <Pencil className="h-4 w-4 text-fg-muted" /> {tr("Rename", locale)}
          </button>
          <button type="button" onClick={async () => { await apiFetch(`/nodes/${ctxMenu.node.id}/copy`, { method: "POST", body: JSON.stringify({ destination_parent_id: parentId }) }); loadUser(); loadNodes(); setCtxMenu(null); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-muted">
            <Copy className="h-4 w-4 text-fg-muted" /> {tr("Copy", locale)}
          </button>
          <button type="button" onClick={() => { openShare(ctxMenu.node); setCtxMenu(null); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-muted">
            <Share2 className="h-4 w-4 text-fg-muted" /> {tr("Share", locale)}
          </button>
          <button type="button" onClick={() => { openVersions(ctxMenu.node, "activity"); setCtxMenu(null); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-muted">
            <Activity className="h-4 w-4 text-fg-muted" /> {tr("Activity", locale)}
          </button>
          <div className="my-1 border-t border-border" />
          <button type="button" onClick={async () => { await apiFetch(`/nodes/${ctxMenu.node.id}`, { method: "DELETE" }); loadNodes(); setCtxMenu(null); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-danger hover:bg-danger-soft">
            <Trash2 className="h-4 w-4" /> {tr("Move to Trash", locale)}
          </button>
        </div>
      )}

      {/* Create Folder / Office Document Modal */}
      {createModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreateSubmit} className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl">
            <h2 className="mb-4 text-lg font-bold text-fg khmer-safe">
              {createModal === "folder" ? tr("New Folder", locale) : `New .${createModal.toUpperCase()}`}
            </h2>
            <input
              type="text"
              autoFocus
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={tr("Name", locale)}
              className="mb-4 h-10 w-full rounded-lg border border-border bg-bg px-3 text-sm text-fg focus:border-primary focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreateModal(null)} className="h-9 rounded-lg border border-border px-4 text-sm">{tr("Cancel", locale)}</button>
              <button type="submit" className="h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-fg">{tr("Create", locale)}</button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Modal (F2) */}
      {renameNode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleRenameSubmit} className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl">
            <h2 className="mb-4 text-lg font-bold text-fg khmer-safe">{tr("Rename Item", locale)}</h2>
            <input
              type="text"
              autoFocus
              required
              value={renameText}
              onChange={(e) => setRenameText(e.target.value)}
              className="mb-4 h-10 w-full rounded-lg border border-border bg-bg px-3 text-sm text-fg focus:border-primary focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRenameNode(null)} className="h-9 rounded-lg border border-border px-4 text-sm">{tr("Cancel", locale)}</button>
              <button type="submit" className="h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-fg">{tr("Save", locale)}</button>
            </div>
          </form>
        </div>
      )}

      {/* Version History & Per-File Activity Drawer */}
      {versionNode && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40">
          <div className="flex h-full w-full max-w-md flex-col border-l border-border bg-card p-6 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="truncate text-lg font-bold text-fg">{versionNode.name}</h2>
              <button type="button" onClick={() => setVersionNode(null)} className="rounded p-1 hover:bg-muted"><X className="h-5 w-5" /></button>
            </div>
            <div className="mb-4 flex gap-2 border-b border-border pb-2">
              <button type="button" onClick={() => setDrawerTab("versions")} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${drawerTab === "versions" ? "bg-accent text-primary" : "text-fg-muted hover:bg-muted"}`}>
                {tr("Version History", locale)}
              </button>
              <button type="button" onClick={() => setDrawerTab("activity")} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${drawerTab === "activity" ? "bg-accent text-primary" : "text-fg-muted hover:bg-muted"}`}>
                {tr("Activity", locale)}
              </button>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto">
              {drawerTab === "versions" ? (
                versions.map((v) => (
                  <div key={v.id} className="rounded-xl border border-border bg-bg p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-fg tabular-nums">
                        v{v.version_number} {v.is_current && <span className="ml-1 rounded bg-success-soft px-1.5 py-0.5 text-[10px] text-success">CURRENT</span>}
                      </span>
                      <span className="text-xs text-fg-muted tabular-nums">{formatBytes(v.size_bytes)}</span>
                    </div>
                    <p className="mt-1 text-xs text-fg-muted">{v.created_by_name} • {v.source_trigger} • {new Date(v.created_at).toLocaleString()}</p>
                    {!v.is_current && (
                      <button type="button" onClick={() => restoreVersion(versionNode.id, v.id)} className="mt-2 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-primary hover:bg-accent">
                        {tr("Restore", locale)}
                      </button>
                    )}
                  </div>
                ))
              ) : (
                activities.map((a) => (
                  <div key={a.id} className="rounded-xl border border-border bg-bg p-3 text-xs">
                    <p className="font-mono font-semibold text-primary">{a.action}</p>
                    <p className="mt-1 text-fg-muted">{a.actor_name} • {new Date(a.created_at).toLocaleString()}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TOTP 2FA Security Modal */}
      {twoFaOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleToggle2fa} className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-fg khmer-safe">{tr("Two-Factor Auth (2FA)", locale)}</h2>
              <button type="button" onClick={() => setTwoFaOpen(false)} className="rounded p-1 hover:bg-muted"><X className="h-5 w-5" /></button>
            </div>
            {!user.totp_enabled && totpSecret && (
              <div className="rounded-xl border border-border bg-muted/60 p-3 text-xs space-y-1.5">
                <p className="font-semibold text-fg">Add to Google / Microsoft Authenticator:</p>
                <p className="font-mono break-all text-primary">{totpSecret}</p>
                <p className="truncate text-[10px] text-fg-muted">{totpUri}</p>
              </div>
            )}
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder={tr("6-Digit Authenticator Code", locale)}
              className="h-10 w-full rounded-lg border border-border bg-bg px-3 text-sm tracking-widest"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setTwoFaOpen(false)} className="h-9 rounded-lg border border-border px-4 text-sm">{tr("Cancel", locale)}</button>
              <button type="submit" className="h-9 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-fg">
                {user.totp_enabled ? tr("Disable 2FA", locale) : tr("Enable 2FA", locale)}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Share & Links Modal */}
      {shareNode && shareInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-fg khmer-safe">{tr("Share Settings", locale)}: {shareNode.name}</h2>
              <button type="button" onClick={() => setShareNode(null)} className="rounded p-1 hover:bg-muted"><X className="h-5 w-5" /></button>
            </div>
            <form onSubmit={grantUserShare} className="flex gap-2">
              <input
                type="email"
                required
                value={shareEmail}
                onChange={(e) => setShareEmail(e.target.value)}
                placeholder={tr("Share with User (Email)", locale)}
                className="h-9 flex-1 rounded-lg border border-border bg-bg px-3 text-sm"
              />
              <select value={shareLevel} onChange={(e) => setShareLevel(e.target.value)} className="h-9 rounded-lg border border-border bg-bg px-2 text-sm">
                <option value="viewer">{tr("Viewer", locale)}</option>
                <option value="commenter">{tr("Commenter", locale)}</option>
                <option value="editor">{tr("Editor", locale)}</option>
              </select>
              <button type="submit" className="h-9 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-fg">{tr("Share", locale)}</button>
            </form>
            {shareInfo.permissions.length > 0 && (
              <div className="space-y-1.5">
                {shareInfo.permissions.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-lg bg-muted/60 px-3 py-2 text-xs">
                    <span><strong>{p.grantee_name}</strong> ({p.permission_level})</span>
                    <button type="button" onClick={async () => { await apiFetch(`/nodes/${shareNode.id}/permissions/${p.id}`, { method: "DELETE" }); openShare(shareNode); }} className="text-danger hover:underline">Revoke</button>
                  </div>
                ))}
              </div>
            )}
            <div className="border-t border-border pt-3 space-y-2">
              <div className="flex gap-2">
                <input type="password" value={linkPassword} onChange={(e) => setLinkPassword(e.target.value)} placeholder={tr("Optional Password", locale)} className="h-9 flex-1 rounded-lg border border-border bg-bg px-3 text-sm" />
                <button type="button" onClick={createShareLink} className="flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-sm font-medium hover:bg-muted">
                  <Link2 className="h-4 w-4" /> {tr("Create Share Link", locale)}
                </button>
              </div>
              {shareInfo.links.map((lk) => (
                <div key={lk.id} className="flex items-center justify-between rounded-lg border border-border bg-bg px-3 py-2 text-xs">
                  <span className="truncate font-mono">/s/{lk.token.slice(0, 16)}... ({lk.permission_level})</span>
                  <button type="button" onClick={() => { navigator.clipboard?.writeText(`${window.location.origin}/s/${lk.token}`); notify("Share link copied"); }} className="font-semibold text-primary hover:underline">
                    {tr("Copy Link", locale)}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Watermarked Preview Modal */}
      {previewNode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="relative flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-5 py-3">
              <span className="truncate font-semibold text-fg">{previewNode.name}</span>
              <button type="button" onClick={() => setPreviewNode(null)} className="rounded p-1 hover:bg-muted"><X className="h-5 w-5" /></button>
            </div>
            <div className="relative flex-1 overflow-auto p-5 bg-bg">
              {previewNode.effective_role === "viewer" && (
                <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center overflow-hidden opacity-15 select-none">
                  <span className="-rotate-30 text-2xl font-bold tracking-widest text-fg">{user.email} • CONFIDENTIAL</span>
                </div>
              )}
              {previewNode.mime_type.startsWith("image/") ? (
                <img src={`${API_BASE}/nodes/${previewNode.id}/download?disposition=inline&access_token=${encodeURIComponent(getToken() || "")}`} alt={previewNode.name} className="mx-auto max-h-[65vh] rounded-lg" />
              ) : previewNode.mime_type === "application/pdf" ? (
                <iframe src={`${API_BASE}/nodes/${previewNode.id}/download?disposition=inline&access_token=${encodeURIComponent(getToken() || "")}`} className="h-[65vh] w-full rounded-lg border border-border" />
              ) : previewNode.mime_type.startsWith("video/") ? (
                <video controls className="mx-auto max-h-[65vh] rounded-lg" src={`${API_BASE}/nodes/${previewNode.id}/download?disposition=inline&access_token=${encodeURIComponent(getToken() || "")}`} />
              ) : previewNode.mime_type.startsWith("audio/") ? (
                <audio controls className="w-full" src={`${API_BASE}/nodes/${previewNode.id}/download?disposition=inline&access_token=${encodeURIComponent(getToken() || "")}`} />
              ) : previewText ? (
                <pre className="whitespace-pre-wrap rounded-lg bg-card p-4 text-xs font-mono text-fg">{previewText}</pre>
              ) : (
                <div className="py-12 text-center text-sm text-fg-muted">
                  <p className="mb-3">{previewNode.mime_type} ({formatBytes(previewNode.size_bytes)})</p>
                  <a href={`${API_BASE}/nodes/${previewNode.id}/download?access_token=${encodeURIComponent(getToken() || "")}`} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-fg">
                    <Download className="h-4 w-4" /> {tr("Download", locale)}
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-medium text-fg shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
