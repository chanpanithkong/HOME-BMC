"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowDown,
  ArrowUp,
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
  FolderInput,
  FolderPlus,
  FolderUp,
  Grid,
  HardDrive,
  History,
  Image as ImageIcon,
  List,
  MoreVertical,
  PanelLeft,
  Pencil,
  Plus,
  Presentation,
  RotateCcw,
  Search,
  Share2,
  Square,
  Star,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { apiFetch, authFetch, downloadFrom, DriveNode, formatBytes, formatDay, mediaUrl, setToken, UserProfile } from "@/lib/api";
import { getSavedLocale, Locale, saveLocale, tr } from "@/lib/i18n";
import { AccountModal } from "@/components/account-modal";
import { DetailsDrawer } from "@/components/details-drawer";
import { LanguageSwitcher } from "@/components/language-switcher";
import { Badge, cardCls, dangerBtn, iconBtn, inputCls, Modal, pill, plainBtn, primaryBtn, segment, segmentWrap, smallBtn, smallDangerBtn, Toast } from "@/components/modal";
import { MoveModal } from "@/components/move-modal";
import { PreviewModal } from "@/components/preview-modal";
import { ShareModal } from "@/components/share-modal";
import { DriveSkeleton } from "@/components/skeletons";
import { UserMenu } from "@/components/user-menu";

type DriveView = "drive" | "shared" | "recent" | "starred" | "trash";

type SortKey = "name" | "size" | "updated_at";
type ConflictMode = "new_version" | "rename" | "skip";

const VIEW_LABEL: Record<DriveView, string> = {
  drive: "My Drive",
  shared: "Shared with Me",
  recent: "Recent",
  starred: "Starred",
  trash: "Trash",
};

const TYPE_FILTERS = [
  { v: "", l: "All Types" },
  { v: "office", l: "Office Docs" },
  { v: "pdf", l: "PDF" },
  { v: "image", l: "Images" },
  { v: "folder", l: "Folders" },
];

const ROLE_LABEL: Record<string, string> = { SUPER_ADMIN: "Super Admin", TEAM_MANAGER: "Team Manager", MEMBER: "Member" };

const canEdit = (n: DriveNode) => n.effective_role === "owner" || n.effective_role === "editor";
const isOwner = (n: DriveNode) => n.effective_role === "owner";
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export default function DriveWorkspacePage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const loadSeq = useRef(0);

  const [locale, setLocale] = useState<Locale>("en");
  const [collapsed, setCollapsed] = useState(false);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [view, setView] = useState<DriveView>("drive");
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [parentId, setParentId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string; name: string }[]>([]);
  const [nodes, setNodes] = useState<DriveNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState("");
  const [searchQ, setSearchQ] = useState("");
  const [starredOnly, setStarredOnly] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean } | null>(null);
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
  const [details, setDetails] = useState<{ node: DriveNode; tab: "versions" | "activity" } | null>(null);
  const [shareNode, setShareNode] = useState<DriveNode | null>(null);
  const [previewNode, setPreviewNode] = useState<DriveNode | null>(null);
  const [moveNodes, setMoveNodes] = useState<DriveNode[] | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<DriveNode[] | null>(null);
  const [conflict, setConflict] = useState<{ names: string[]; resolve: (m: ConflictMode) => void } | null>(null);

  const t = (s: string) => tr(s, locale);
  const searching = !!(searchQ.trim() || typeFilter || starredOnly);
  const inTrash = view === "trash" && !searching;

  const notify = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  useEffect(() => {
    setLocale(getSavedLocale());
    setCollapsed(window.innerWidth < 768);
  }, []);

  // Search only after the user pauses typing
  useEffect(() => {
    const timer = setTimeout(() => setSearchQ(searchText), 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const loadUser = useCallback(async () => {
    try {
      const me = await apiFetch<UserProfile>("/auth/me");
      setUser(me);
    } catch {
      router.replace("/login");
    }
  }, [router]);

  const loadNodes = useCallback(
    async (quiet = false) => {
      const seq = ++loadSeq.current;
      if (!quiet) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (searching) {
          if (searchQ.trim()) params.set("q", searchQ.trim());
          if (typeFilter) params.set("file_type", typeFilter);
          if (starredOnly) params.set("starred_only", "true");
        } else {
          // Inside a folder the list is the same whichever view the user came from
          params.set("view", parentId ? "drive" : view);
          if (parentId) params.set("parent_id", parentId);
        }
        const res = await apiFetch<{ items: DriveNode[]; breadcrumbs?: { id: string; name: string }[] }>(
          `/nodes${searching ? "/search" : ""}?${params.toString()}`
        );
        if (seq !== loadSeq.current) return;
        setNodes(res.items);
        setBreadcrumbs(res.breadcrumbs || []);
        const ids = new Set(res.items.map((n) => n.id));
        setSelectedIds((cur) => new Set([...cur].filter((id) => ids.has(id))));
      } catch (err) {
        if (seq === loadSeq.current) notify(messageOf(err));
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [view, parentId, searching, searchQ, typeFilter, starredOnly, notify]
  );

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
      loadNodes(true);
    };
    return () => ws.close();
  }, [user, loadNodes]);

  const sortedNodes = useMemo(() => {
    if (!sort) return nodes;
    const dir = sort.desc ? -1 : 1;
    return [...nodes].sort((a, b) => {
      if (a.node_type !== b.node_type) return a.node_type === "folder" ? -1 : 1;
      if (sort.key === "size") return (a.size_bytes - b.size_bytes) * dir;
      if (sort.key === "updated_at") return a.updated_at.localeCompare(b.updated_at) * dir;
      return a.name.localeCompare(b.name) * dir;
    });
  }, [nodes, sort]);
  const selectedNodes = nodes.filter((n) => selectedIds.has(n.id));
  const dialogOpen = !!(createModal || renameNode || details || shareNode || previewNode || moveNodes || accountOpen || confirmDelete || conflict || user?.must_change_password);

  // Menus close on any outside click. Shortcuts: Ctrl/Cmd+K search, F2 rename, Del trash.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if ((e.target as Element).closest?.("[data-menu-trigger]")) return;
      setCtxMenu(null);
      setNewMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCtxMenu(null);
        setNewMenuOpen(false);
      }
      if (dialogOpen) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if ((e.target as Element).closest?.("input, textarea, select")) return;
      if (e.key === "F2" && !inTrash && selectedNodes.length === 1 && canEdit(selectedNodes[0])) {
        e.preventDefault();
        startRename(selectedNodes[0]);
      }
      if (e.key === "Delete" && !inTrash && selectedNodes.length) trashNodes(selectedNodes);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  });

  const startRename = (node: DriveNode) => {
    setRenameNode(node);
    setRenameText(node.name);
  };

  const clearSearch = () => {
    setSearchText("");
    setSearchQ("");
    setTypeFilter("");
    setStarredOnly(false);
  };

  const openFolder = (id: string | null) => {
    clearSearch();
    setSelectedIds(new Set());
    setParentId(id);
  };

  const openNode = (node: DriveNode) => {
    if (inTrash) return;
    if (node.node_type === "folder") openFolder(node.id);
    else if (node.is_office) router.push(`/editor/${node.id}`);
    else setPreviewNode(node);
  };

  const handleLocaleChange = async (l: Locale) => {
    setLocale(l);
    saveLocale(l);
    if (user) {
      apiFetch("/auth/me", { method: "PATCH", body: JSON.stringify({ preferred_locale: l }) }).catch(() => {});
    }
  };

  const goToLogin = () => {
    setToken(null);
    router.replace("/login");
  };

  async function handleLogout() {
    await apiFetch("/auth/logout", { method: "POST" }).catch(() => {});
    goToLogin();
  }

  /** Reads a folder's children; null is the root of My Drive. */
  async function listFolder(folderId: string | null): Promise<DriveNode[]> {
    return (await apiFetch<{ items: DriveNode[] }>(`/nodes?view=drive${folderId ? `&parent_id=${folderId}` : ""}`)).items;
  }

  async function uploadOne(file: File, folderId: string | null, mode: ConflictMode) {
    const label = `${t("Uploading")} ${file.name}`;
    setUploadProgress(label);
    if (file.size <= 10 * 1024 * 1024) {
      const fd = new FormData();
      fd.append("file", file);
      if (folderId) fd.append("parent_id", folderId);
      fd.append("conflict_mode", mode);
      await apiFetch("/uploads/direct", { method: "POST", body: fd });
      return;
    }
    const init = await apiFetch<{ upload_id: string; chunk_size_bytes: number }>("/uploads/init", {
      method: "POST",
      body: JSON.stringify({ filename: file.name, size_bytes: file.size, mime_type: file.type || null, parent_id: folderId, conflict_mode: mode }),
    });
    const chunkSize = init.chunk_size_bytes || 5 * 1024 * 1024;
    const totalParts = Math.ceil(file.size / chunkSize);
    for (let part = 1; part <= totalParts; part++) {
      const body = file.slice((part - 1) * chunkSize, part * chunkSize);
      // A missing part would give a damaged file, so each one is retried and then stops the upload.
      for (let attempt = 1; ; attempt++) {
        try {
          await apiFetch(`/uploads/${init.upload_id}/part/${part}`, {
            method: "PUT",
            headers: { "Content-Type": "application/octet-stream" },
            body,
          });
          break;
        } catch (err) {
          if (attempt >= 3) throw err;
          await new Promise((r) => setTimeout(r, attempt * 1000));
        }
      }
      setUploadProgress(`${label} (${Math.round((part / totalParts) * 100)}%)`);
    }
    await apiFetch(`/uploads/${init.upload_id}/complete`, { method: "POST" });
  }

  async function handleUploadFiles(fileList: FileList | null) {
    const files = Array.from(fileList || []);
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (folderInputRef.current) folderInputRef.current.value = "";
    if (!files.length) return;

    const base = parentId;
    const children = new Map<string | null, DriveNode[]>();
    const childrenOf = async (id: string | null) => {
      if (!children.has(id)) children.set(id, await listFolder(id));
      return children.get(id)!;
    };
    let done = 0;
    let failure = "";
    try {
      // "Upload Folder" gives each file a path such as Reports/2026/may.pdf: make the same folders here.
      setUploadProgress(t("Preparing upload..."));
      const folderIds = new Map<string, string | null>([["", base]]);
      const targets: { file: File; folderId: string | null; exists: boolean }[] = [];
      for (const file of files) {
        const dirs = (file.webkitRelativePath || "").split("/").slice(0, -1);
        let path = "";
        for (const dir of dirs) {
          const parent = folderIds.get(path) ?? null;
          path = path ? `${path}/${dir}` : dir;
          if (folderIds.has(path)) continue;
          const siblings = await childrenOf(parent);
          let folder = siblings.find((n) => n.node_type === "folder" && n.name.toLowerCase() === dir.toLowerCase());
          if (!folder) {
            folder = await apiFetch<DriveNode>("/nodes/folders", { method: "POST", body: JSON.stringify({ name: dir, parent_id: parent }) });
            siblings.push(folder);
          }
          folderIds.set(path, folder.id);
        }
        const folderId = folderIds.get(path) ?? null;
        const exists = (await childrenOf(folderId)).some((n) => n.node_type === "file" && n.name.toLowerCase() === file.name.toLowerCase());
        targets.push({ file, folderId, exists });
      }

      const names = targets.filter((x) => x.exists).map((x) => x.file.name);
      const mode: ConflictMode = names.length ? await new Promise((resolve) => setConflict({ names, resolve })) : "rename";
      setConflict(null);
      for (const { file, folderId, exists } of targets) {
        if (exists && mode === "skip") continue;
        try {
          await uploadOne(file, folderId, mode === "skip" ? "rename" : mode);
          done++;
        } catch (err) {
          failure = `${file.name}: ${messageOf(err)}`;
        }
      }
    } catch (err) {
      failure = messageOf(err);
    }
    setUploadProgress(null);
    if (failure) notify(failure);
    else if (done) notify(`${t("Uploaded")}: ${done}`);
    loadUser();
    loadNodes(true);
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!createModal || !newName.trim()) return;
    try {
      if (createModal === "folder") {
        await apiFetch("/nodes/folders", {
          method: "POST",
          body: JSON.stringify({ name: newName.trim(), parent_id: parentId }),
        });
        notify(`${t("Folder created")}: ${newName.trim()}`);
      } else {
        const res = await apiFetch<{ id: string }>("/office/create", {
          method: "POST",
          body: JSON.stringify({ doc_type: createModal, title: newName.trim(), parent_id: parentId }),
        });
        setCreateModal(null);
        setNewName("");
        router.push(`/editor/${res.id}`);
        return;
      }
      setCreateModal(null);
      setNewName("");
      loadNodes(true);
    } catch (err) {
      notify(messageOf(err));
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
      notify(t("Renamed"));
      loadNodes(true);
    } catch (err) {
      notify(messageOf(err));
    }
  }

  /** Runs one request per item, then reports how many worked and the first problem. */
  async function runForEach(items: DriveNode[], doneText: string, action: (n: DriveNode) => Promise<unknown>) {
    let failure = "";
    let done = 0;
    for (const item of items) {
      try {
        await action(item);
        done++;
      } catch (err) {
        failure ||= `${item.name}: ${messageOf(err)}`;
      }
    }
    notify(failure || (items.length === 1 ? doneText : `${doneText}: ${done}`));
    setSelectedIds(new Set());
    loadUser();
    await loadNodes(true);
  }

  const moveTo = (items: DriveNode[], folderId: string | null) =>
    runForEach(items, t("Moved"), (n) =>
      apiFetch(`/nodes/${n.id}`, { method: "PATCH", body: JSON.stringify(folderId ? { parent_id: folderId } : { move_to_root: true }) })
    );
  const trashNodes = (items: DriveNode[]) => runForEach(items, t("Moved to Trash"), (n) => apiFetch(`/nodes/${n.id}`, { method: "DELETE" }));
  const restoreNodes = (items: DriveNode[]) => runForEach(items, t("Restored"), (n) => apiFetch(`/nodes/${n.id}/restore`, { method: "POST" }));
  const purgeNodes = (items: DriveNode[]) =>
    runForEach(items, t("Permanently deleted"), (n) => apiFetch(`/nodes/${n.id}?permanent=true`, { method: "DELETE" }));
  const copyNode = (node: DriveNode) =>
    runForEach([node], t("Copied"), (n) => apiFetch(`/nodes/${n.id}/copy`, { method: "POST", body: JSON.stringify({ destination_parent_id: parentId }) }));

  async function toggleStar(node: DriveNode) {
    try {
      await apiFetch(`/nodes/${node.id}/star`, { method: "POST" });
      loadNodes(true);
    } catch (err) {
      notify(messageOf(err));
    }
  }

  async function handleDropMove(target: DriveNode | { id: string }) {
    const dragged = nodes.find((n) => n.id === dragNodeId);
    setDragNodeId(null);
    if (!dragged || dragged.id === target.id || !canEdit(dragged)) return;
    await moveTo(selectedIds.has(dragged.id) ? selectedNodes.filter((n) => n.id !== target.id) : [dragged], target.id);
  }

  async function handleBulkZip() {
    const files = selectedNodes.filter((n) => n.node_type === "file");
    if (!files.length) return notify(t("Choose files to download. Folders are not included in the ZIP."));
    if (files.length > 50) return notify(t("Choose 50 files or fewer"));
    try {
      const res = await authFetch("/nodes/bulk/zip", { method: "POST", body: JSON.stringify({ node_ids: files.map((n) => n.id) }) });
      if (!res.ok) throw new Error(res.statusText);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "home-bmc-archive.zip";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify(messageOf(err));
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
    if (node.node_type === "folder") return <Folder className="h-5 w-5 shrink-0 text-primary" />;
    if (node.extension === "docx") return <FileText className="h-5 w-5 shrink-0 text-info" />;
    if (node.extension === "xlsx") return <FileSpreadsheet className="h-5 w-5 shrink-0 text-success" />;
    if (node.extension === "pptx") return <Presentation className="h-5 w-5 shrink-0 text-warning" />;
    if (node.mime_type.startsWith("image/")) return <ImageIcon className="h-5 w-5 shrink-0 text-primary" />;
    return <FileText className="h-5 w-5 shrink-0 text-fg-muted" />;
  }

  function openMenu(e: React.MouseEvent, node: DriveNode) {
    e.preventDefault();
    // Opened from the keyboard there is no pointer position, so use the button's own place
    const box = e.currentTarget.getBoundingClientRect();
    const byKeyboard = !e.clientX && !e.clientY;
    setCtxMenu({ x: byKeyboard ? box.right - 224 : e.clientX, y: byKeyboard ? box.bottom : e.clientY, node });
  }

  const dragProps = (node: DriveNode) => ({
    draggable: !inTrash && canEdit(node),
    onDragStart: () => setDragNodeId(node.id),
    onDragEnd: () => setDragNodeId(null),
    onDragOver: (e: React.DragEvent) => { if (node.node_type === "folder" && dragNodeId) e.preventDefault(); },
    onDrop: () => { if (node.node_type === "folder" && dragNodeId) handleDropMove(node); },
    onContextMenu: (e: React.MouseEvent) => openMenu(e, node),
  });

  const selectBox = (node: DriveNode) => (
    <button type="button" role="checkbox" aria-checked={selectedIds.has(node.id)} aria-label={`${t("Select")} ${node.name}`} onClick={() => toggleSelect(node.id)} className="block text-fg-muted hover:text-primary">
      {selectedIds.has(node.id) ? <CheckSquare className="h-4 w-4 text-primary" /> : <Square className="h-4 w-4" />}
    </button>
  );

  const starButton = (node: DriveNode) => (
    <button type="button" aria-pressed={node.is_starred} aria-label={`${t("Starred")}: ${node.name}`} onClick={() => toggleStar(node)} className={`hidden rounded p-1 sm:block ${node.is_starred ? "text-warning" : "text-fg-muted/50 hover:text-warning"}`}>
      <Star className="h-4 w-4" fill={node.is_starred ? "currentColor" : "none"} />
    </button>
  );

  const rowActions = (node: DriveNode) =>
    inTrash ? (
      <>
        <button type="button" onClick={() => restoreNodes([node])} className={smallBtn}>
          <RotateCcw className="h-3.5 w-3.5 text-success" />
          {t("Restore")}
        </button>
        <button type="button" onClick={() => setConfirmDelete([node])} aria-label={`${t("Delete Permanently")}: ${node.name}`} className={`${smallDangerBtn} w-8 !px-0`}>
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </>
    ) : (
      <>
        {node.node_type === "file" && (
          <button type="button" onClick={() => downloadFrom(`/nodes/${node.id}/download`)} aria-label={`${t("Download")}: ${node.name}`} className={`${iconBtn} hidden sm:grid`}>
            <Download className="h-4 w-4" />
          </button>
        )}
        {isOwner(node) && (
          <button type="button" onClick={() => setShareNode(node)} aria-label={`${t("Share")}: ${node.name}`} className={`${iconBtn} hidden sm:grid`}>
            <Share2 className="h-4 w-4" />
          </button>
        )}
        <button type="button" data-menu-trigger aria-haspopup="menu" onClick={(e) => openMenu(e, node)} aria-label={`${t("Actions")}: ${node.name}`} className={iconBtn}>
          <MoreVertical className="h-4 w-4" />
        </button>
      </>
    );

  const menuItems = (node: DriveNode): { label: string; icon: typeof Eye; run: () => void; danger?: boolean }[] => {
    if (inTrash)
      return [
        { label: "Restore", icon: RotateCcw, run: () => restoreNodes([node]) },
        { label: "Delete Permanently", icon: Trash2, run: () => setConfirmDelete([node]), danger: true },
      ];
    const file = node.node_type === "file";
    return [
      { label: node.is_office ? "Open in ONLYOFFICE" : file ? "Preview" : "Open", icon: node.is_office ? ExternalLink : file ? Eye : Folder, run: () => openNode(node) },
      ...(file ? [{ label: "Download", icon: Download, run: () => { downloadFrom(`/nodes/${node.id}/download`); } }] : []),
      ...(isOwner(node) ? [{ label: "Share", icon: Share2, run: () => setShareNode(node) }] : []),
      ...(canEdit(node) ? [{ label: "Rename", icon: Pencil, run: () => startRename(node) }] : []),
      ...(node.owner_id === user?.id ? [{ label: "Move", icon: FolderInput, run: () => setMoveNodes([node]) }] : []),
      { label: node.is_starred ? "Remove Star" : "Add Star", icon: Star, run: () => { toggleStar(node); } },
      { label: "Copy", icon: Copy, run: () => { copyNode(node); } },
      ...(file ? [{ label: "Version History", icon: History, run: () => setDetails({ node, tab: "versions" as const }) }] : []),
      { label: "Activity", icon: Activity, run: () => setDetails({ node, tab: "activity" }) },
      ...(canEdit(node) ? [{ label: "Move to Trash", icon: Trash2, run: () => { trashNodes([node]); }, danger: true }] : []),
    ];
  };

  const sortHeader = (key: SortKey, label: string, cls: string) => {
    const on = sort?.key === key;
    return (
      <th className={cls} aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}>
        <button type="button" onClick={() => setSort({ key, desc: on ? !sort.desc : false })} className={`flex items-center gap-1 uppercase transition-colors hover:text-fg khmer-safe ${on ? "font-bold text-primary" : ""}`}>
          {t(label)}
          {on && (sort.desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
        </button>
      </th>
    );
  };

  if (!user) return <DriveSkeleton />;

  const quotaPct = Math.min(100, user.quota_percent || 0);

  return (
    <div
      className="flex h-screen overflow-hidden bg-sidebar text-fg"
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

      {/* Collapsible sidebar on the page background; the work area floats beside it */}
      <aside className={`flex h-screen shrink-0 flex-col text-sidebar-fg transition-[width] duration-200 ${collapsed ? "w-16" : "w-[17rem]"}`}>
        <div className={`flex h-16 shrink-0 items-center gap-3 border-b border-sidebar-border px-3 ${collapsed ? "justify-center" : ""}`}>
          <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-primary/75 text-primary-fg shadow-sm ring-1 ring-primary/20">
            <HardDrive className="h-4 w-4" />
            <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-sidebar bg-gold" aria-hidden="true" />
          </span>
          {!collapsed && (
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-[15px] font-semibold tracking-tight text-fg">HOME-BMC</span>
              <span className="block truncate text-[11px] text-fg-muted khmer-safe">{t("Cloud Drive & Office")}</span>
            </span>
          )}
        </div>

        {/* + New Button */}
        <div className={`relative pt-3 ${collapsed ? "px-2" : "px-3"}`}>
          <button
            type="button"
            data-menu-trigger
            aria-label={t("New")}
            aria-expanded={newMenuOpen}
            onClick={() => setNewMenuOpen((v) => !v)}
            className={`${primaryBtn} !h-10 w-full ${collapsed ? "!px-0" : ""}`}
          >
            <Plus className="h-4 w-4" />
            {!collapsed && <span className="khmer-safe">{tr("New", locale)}</span>}
          </button>
          {newMenuOpen && (
            <div className="absolute left-3 top-[3.75rem] z-40 w-60 rounded-xl border border-border bg-popover p-1.5 text-fg shadow-xl">
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); fileInputRef.current?.click(); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-accent"
              >
                <Upload className="h-4 w-4 text-primary" />
                <span className="khmer-safe">{tr("Upload File", locale)}</span>
              </button>
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); folderInputRef.current?.click(); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-accent"
              >
                <FolderUp className="h-4 w-4 text-primary" />
                <span className="khmer-safe">{tr("Upload Folder", locale)}</span>
              </button>
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); setCreateModal("folder"); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-accent"
              >
                <FolderPlus className="h-4 w-4 text-primary" />
                <span className="khmer-safe">{tr("New Folder", locale)}</span>
              </button>
              <div className="my-1 border-t border-border" />
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); setCreateModal("docx"); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-accent"
              >
                <FileText className="h-4 w-4 text-info" />
                <span className="khmer-safe">{tr("New Word Document", locale)}</span>
              </button>
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); setCreateModal("xlsx"); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-accent"
              >
                <FileSpreadsheet className="h-4 w-4 text-success" />
                <span className="khmer-safe">{tr("New Excel Spreadsheet", locale)}</span>
              </button>
              <button
                type="button"
                onClick={() => { setNewMenuOpen(false); setCreateModal("pptx"); }}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-accent"
              >
                <Presentation className="h-4 w-4 text-warning" />
                <span className="khmer-safe">{tr("New PowerPoint Deck", locale)}</span>
              </button>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="scrollbar-thin flex-1 space-y-1 overflow-y-auto px-2 py-3">
          {[
            { id: "drive", label: "My Drive", icon: HardDrive },
            { id: "shared", label: "Shared with Me", icon: Users },
            { id: "recent", label: "Recent", icon: Clock },
            { id: "starred", label: "Starred", icon: Star },
            { id: "trash", label: "Trash", icon: Trash2 },
          ].map((item) => {
            const Icon = item.icon;
            const active = view === item.id && !searching;
            return (
              <button
                key={item.id}
                type="button"
                aria-label={t(item.label)}
                onClick={() => {
                  setView(item.id as DriveView);
                  openFolder(null);
                }}
                aria-current={active ? "page" : undefined}
                className={`group flex h-10 w-full items-center gap-3 rounded-lg text-[0.9rem] transition-colors ${collapsed ? "justify-center" : "px-3"} ${
                  active ? "bg-card font-medium text-fg shadow-[0_1px_2px_0_rgb(0_0_0/0.06)] ring-1 ring-sidebar-border" : "hover:bg-sidebar-accent hover:text-sidebar-accent-fg"
                }`}
              >
                <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? "text-primary" : "text-fg-muted group-hover:text-sidebar-accent-fg"}`} />
                {!collapsed && <span className="truncate khmer-safe">{tr(item.label, locale)}</span>}
              </button>
            );
          })}
        </nav>

        {/* Who is signed in, and how much space is left */}
        {!collapsed && (
          <div className="p-2 pt-1">
            <div className="rounded-xl border border-sidebar-border bg-bg/70 px-3 py-2.5 shadow-[0_1px_2px_0_rgb(0_0_0/0.04)]">
              <div className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 truncate text-sm font-semibold text-fg">{user.display_name}</span>
                <span className="ml-auto shrink-0 whitespace-nowrap rounded-md bg-sidebar-accent px-1.5 py-0.5 text-[10.5px] font-medium text-sidebar-accent-fg khmer-safe">
                  {t(ROLE_LABEL[user.role] || user.role)}{user.totp_enabled ? " • 2FA" : ""}
                </span>
              </div>
              <div className="mt-2.5 border-t border-sidebar-border pt-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="khmer-safe">{t("Storage Quota")}</span>
                  <span className="font-semibold tabular-nums text-fg">{quotaPct}%</span>
                </div>
                <div className="my-1.5 h-1.5 w-full overflow-hidden rounded-full bg-border">
                  <div className={`h-full rounded-full ${quotaPct >= 85 ? "bg-warning" : "bg-primary"}`} style={{ width: `${Math.max(2, quotaPct)}%` }} />
                </div>
                <p className="font-mono text-[10.5px] tabular-nums text-fg-muted">
                  {formatBytes(user.storage_used_bytes)} / {formatBytes(user.storage_quota_bytes)}
                </p>
                {quotaPct >= 85 && (
                  <p className="mt-1.5 rounded-md bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning khmer-safe">{t("Storage almost full")}</p>
                )}
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Floating work area */}
      <div className="flex min-w-0 flex-1 flex-col py-2 pr-2">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-bg shadow-[0_1px_3px_0_rgb(0_0_0/0.05)]">
        <header className="relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-bg px-3 lg:px-4">
          <button type="button" onClick={() => setCollapsed((v) => !v)} className={iconBtn} aria-label={t("Toggle Sidebar")}>
            <PanelLeft className="h-4 w-4" />
          </button>
          <div className="mx-1 hidden h-4 w-px bg-border sm:block" />
          <div className="flex min-w-0 flex-1 justify-center lg:px-2">
            <div className="relative w-full max-w-lg">
              <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-fg-muted" />
              <input
                ref={searchRef}
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                aria-label={t("Search files and folders...")}
                aria-keyshortcuts="Control+K"
                placeholder={t("Search files and folders...")}
                className={`${pill} w-full min-w-0 pl-10 pr-3 text-sm text-fg placeholder:text-fg-muted focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 xl:pr-16`}
              />
              {!searchText && (
                <kbd className="pointer-events-none absolute right-3.5 top-2.5 hidden rounded-md border border-border bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium text-fg-muted xl:block">Ctrl K</kbd>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <LanguageSwitcher locale={locale} onChange={handleLocaleChange} className="hidden sm:flex" />
            <UserMenu
              name={user.display_name}
              email={user.email}
              role={ROLE_LABEL[user.role] || user.role}
              themeKey="home_bmc_web_theme"
              locale={locale}
              onLocale={handleLocaleChange}
              onAccount={() => setAccountOpen(true)}
              onSignOut={handleLogout}
            />
          </div>
        </header>

        {/* Breadcrumbs & Bulk Selection Toolbar */}
        <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3 text-sm lg:px-6">
          {selectedIds.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="primary">{selectedIds.size} {t("Selected")}</Badge>
              {(inTrash
                ? [
                    { label: "Restore", icon: RotateCcw, run: () => restoreNodes(selectedNodes) },
                    { label: "Delete Permanently", icon: Trash2, run: () => setConfirmDelete(selectedNodes), danger: true },
                  ]
                : [
                    { label: "Download ZIP", icon: Download, run: handleBulkZip },
                    ...(selectedNodes.every((n) => n.owner_id === user.id) ? [{ label: "Move", icon: FolderInput, run: () => setMoveNodes(selectedNodes) }] : []),
                    ...(selectedNodes.every(canEdit) ? [{ label: "Move to Trash", icon: Trash2, run: () => trashNodes(selectedNodes), danger: true }] : []),
                  ]
              ).map((b: { label: string; icon: typeof Eye; run: () => void; danger?: boolean }) => (
                <button key={b.label} type="button" onClick={b.run} className={b.danger ? smallDangerBtn : smallBtn}>
                  <b.icon className="h-3.5 w-3.5" />
                  {t(b.label)}
                </button>
              ))}
              <button type="button" onClick={() => setSelectedIds(new Set())} className="px-1 text-xs font-medium text-fg-muted hover:text-fg khmer-safe">
                {tr("Clear", locale)}
              </button>
            </div>
          ) : (
            <div className="flex min-w-0 max-w-full items-center gap-1.5 overflow-x-auto overflow-y-hidden whitespace-nowrap">
              <button
                type="button"
                onClick={() => openFolder(null)}
                className="text-lg font-semibold tracking-tight text-fg hover:text-primary khmer-safe"
              >
                {t(searching ? "Search Results" : VIEW_LABEL[view])}
              </button>
              {breadcrumbs.map((b) => (
                <span key={b.id} className="flex items-center gap-1.5">
                  <ChevronRight className="h-4 w-4 text-fg-muted" />
                  <button
                    type="button"
                    onClick={() => openFolder(b.id)}
                    onDragOver={(e) => { if (dragNodeId) e.preventDefault(); }}
                    onDrop={() => handleDropMove(b)}
                    className="font-medium text-fg-muted hover:text-primary"
                  >
                    {b.name}
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {uploadProgress && <span role="status" className="max-w-72 truncate rounded-full border border-info/25 bg-info-soft px-3 py-1 text-xs font-medium text-info">{uploadProgress}</span>}
            <div className={`${segmentWrap} max-w-full overflow-x-auto overflow-y-hidden [scrollbar-width:none]`}>
              {TYPE_FILTERS.map((f) => (
                <button key={f.v} type="button" aria-pressed={typeFilter === f.v} onClick={() => setTypeFilter(f.v)} className={segment(typeFilter === f.v)}>
                  {t(f.l)}
                </button>
              ))}
              <button type="button" aria-pressed={starredOnly} onClick={() => setStarredOnly((v) => !v)} className={segment(starredOnly)}>
                <Star className="h-3.5 w-3.5" fill={starredOnly ? "currentColor" : "none"} />
                {t("Starred")}
              </button>
            </div>
            <div className={segmentWrap}>
              <button type="button" aria-label={t("List view")} aria-pressed={layout === "list"} onClick={() => setLayout("list")} className={segment(layout === "list")}><List className="h-4 w-4" /></button>
              <button type="button" aria-label={t("Grid view")} aria-pressed={layout === "grid"} onClick={() => setLayout("grid")} className={segment(layout === "grid")}><Grid className="h-4 w-4" /></button>
            </div>
          </div>
        </div>

        {/* Workspace Content */}
        <main className="scrollbar-thin relative flex-1 overflow-y-auto px-4 pb-6 pt-4 lg:px-6">
          {dragging && (
            <div className="pointer-events-none absolute inset-4 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-primary bg-accent/80 text-lg font-semibold text-primary khmer-safe">
              {tr("Drop files here to upload", locale)}
            </div>
          )}

          {loading ? (
            <DriveSkeleton />
          ) : nodes.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card text-fg-muted">
              <span className="mb-3 grid h-12 w-12 place-items-center rounded-xl bg-accent text-primary"><Folder className="h-6 w-6" /></span>
              <p className="text-sm khmer-safe">{tr("No files or folders found", locale)}</p>
            </div>
          ) : layout === "grid" ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
              {sortedNodes.map((node) => (
                <div
                  key={node.id}
                  {...dragProps(node)}
                  className={`flex flex-col justify-between overflow-hidden rounded-xl border bg-card shadow-[0_1px_2px_0_rgb(0_0_0/0.04)] transition-all hover:-translate-y-px hover:shadow-md ${
                    selectedIds.has(node.id) ? "border-primary bg-accent/30" : "border-border hover:border-primary/30"
                  }`}
                >
                  <button type="button" disabled={inTrash} onClick={() => openNode(node)} className="w-full text-left">
                    <span className="flex h-32 items-center justify-center overflow-hidden border-b border-border bg-gradient-to-b from-muted/30 to-muted [&>svg]:h-10 [&>svg]:w-10">
                      {node.has_thumbnail && !inTrash ? (
                        <img src={mediaUrl(`/nodes/${node.id}/thumbnail`)} alt="" loading="lazy" className="h-full w-full object-cover" />
                      ) : (
                        fileIcon(node)
                      )}
                    </span>
                    <span className="block px-3 pt-3">
                      <span className="block truncate text-sm font-semibold text-fg">{node.name}</span>
                      <span className="block text-xs text-fg-muted tabular-nums">
                        {node.node_type === "folder" ? t("Folder") : formatBytes(node.size_bytes)}
                        {node.owner_name && ` · ${node.owner_name}`}
                      </span>
                      {node.snippet && <span className="mt-1 line-clamp-2 text-[11px] italic text-fg-muted">...{node.snippet}...</span>}
                    </span>
                  </button>
                  <div className="flex items-center justify-between px-3 py-2">
                    <div className="flex items-center gap-1">
                      {selectBox(node)}
                      {!inTrash && starButton(node)}
                    </div>
                    <div className="flex items-center gap-1">{rowActions(node)}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className={`overflow-x-auto ${cardCls}`}>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border bg-muted/40 text-xs font-semibold uppercase text-fg-muted">
                  <tr>
                    <th className="w-10 px-3 py-3">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={selectedIds.size === nodes.length}
                        aria-label={t("Select All")}
                        onClick={() => setSelectedIds(selectedIds.size === nodes.length ? new Set() : new Set(nodes.map((n) => n.id)))}
                        className="block text-fg-muted hover:text-primary"
                      >
                        {selectedIds.size === nodes.length ? <CheckSquare className="h-4 w-4 text-primary" /> : <Square className="h-4 w-4" />}
                      </button>
                    </th>
                    {sortHeader("name", "Name", "px-3 py-3")}
                    {view === "shared" && !parentId && !searching && <th className="hidden px-4 py-3 khmer-safe md:table-cell">{t("Owner")}</th>}
                    {view === "shared" && !parentId && !searching && <th className="hidden px-4 py-3 khmer-safe md:table-cell">{t("Access")}</th>}
                    {sortHeader("size", "Size", "hidden px-4 py-3 sm:table-cell")}
                    {sortHeader("updated_at", "Modified", "hidden px-4 py-3 sm:table-cell")}
                    <th className="px-2 py-3 text-right khmer-safe sm:px-4"><span className="sr-only sm:not-sr-only">{t("Actions")}</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sortedNodes.map((node) => (
                    <tr key={node.id} {...dragProps(node)} className={selectedIds.has(node.id) ? "bg-accent/30" : "hover:bg-muted/40"}>
                      <td className="px-3 py-2.5">{selectBox(node)}</td>
                      <td className="max-w-0 w-full px-3 py-2.5 sm:w-auto sm:max-w-md">
                        <div className="flex items-center gap-2.5">
                          {!inTrash && starButton(node)}
                          {fileIcon(node)}
                          <div className="min-w-0">
                            <button type="button" disabled={inTrash} onClick={() => openNode(node)} className="block max-w-full truncate text-left font-medium text-fg enabled:hover:text-primary">
                              {node.name}
                            </button>
                            {node.snippet && <p className="truncate text-[11px] italic text-fg-muted">...{node.snippet}...</p>}
                          </div>
                        </div>
                      </td>
                      {view === "shared" && !parentId && !searching && <td className="hidden px-4 py-2.5 text-fg-muted md:table-cell">{node.owner_name}</td>}
                      {view === "shared" && !parentId && !searching && (
                        <td className="hidden px-4 py-2.5 text-fg-muted khmer-safe md:table-cell">
                          {t(node.effective_role.charAt(0).toUpperCase() + node.effective_role.slice(1))}
                        </td>
                      )}
                      <td className="hidden whitespace-nowrap px-4 py-2.5 text-fg-muted tabular-nums sm:table-cell">{node.node_type === "folder" ? "—" : formatBytes(node.size_bytes)}</td>
                      <td className="hidden whitespace-nowrap px-4 py-2.5 text-fg-muted tabular-nums sm:table-cell">{formatDay(node.updated_at, locale)}</td>
                      <td className="px-2 py-2.5 sm:px-4">
                        <div className="flex items-center justify-end gap-1">{rowActions(node)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </main>
        </div>
      </div>

      {/* Item menu: right-click, or the three-dot button */}
      {ctxMenu && (
        <div
          role="menu"
          style={{ left: Math.max(8, Math.min(ctxMenu.x, window.innerWidth - 232)), top: Math.max(8, Math.min(ctxMenu.y, window.innerHeight - menuItems(ctxMenu.node).length * 38 - 24)) }}
          className="fixed z-50 w-56 rounded-xl border border-border bg-popover p-1.5 text-sm shadow-xl"
        >
          {menuItems(ctxMenu.node).map((m) => (
            <button
              key={m.label}
              type="button"
              role="menuitem"
              onClick={() => { setCtxMenu(null); m.run(); }}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left khmer-safe ${m.danger ? "text-danger hover:bg-danger-soft" : "hover:bg-accent"}`}
            >
              <m.icon className={`h-4 w-4 shrink-0 ${m.danger ? "" : "text-fg-muted"}`} /> {t(m.label)}
            </button>
          ))}
        </div>
      )}

      {createModal && (
        <Modal
          title={t({ folder: "New Folder", docx: "New Word Document", xlsx: "New Excel Spreadsheet", pptx: "New PowerPoint Deck" }[createModal])}
          locale={locale}
          onClose={() => setCreateModal(null)}
        >
          <form onSubmit={handleCreateSubmit}>
            <input autoFocus required value={newName} onChange={(e) => setNewName(e.target.value)} aria-label={t("Name")} placeholder={t("Name")} className={inputCls} />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setCreateModal(null)} className={plainBtn}>{t("Cancel")}</button>
              <button type="submit" className={primaryBtn}>{t("Create")}</button>
            </div>
          </form>
        </Modal>
      )}

      {renameNode && (
        <Modal title={t("Rename Item")} locale={locale} onClose={() => setRenameNode(null)}>
          <form onSubmit={handleRenameSubmit}>
            <input autoFocus required value={renameText} onChange={(e) => setRenameText(e.target.value)} aria-label={t("Name")} className={inputCls} />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setRenameNode(null)} className={plainBtn}>{t("Cancel")}</button>
              <button type="submit" className={primaryBtn}>{t("Save")}</button>
            </div>
          </form>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title={t("Delete Permanently")} locale={locale} onClose={() => setConfirmDelete(null)}>
          <p className="text-sm font-semibold text-fg">{confirmDelete.length === 1 ? confirmDelete[0].name : `${confirmDelete.length} ${t("Selected")}`}</p>
          <p className="mt-1 text-sm text-fg-muted khmer-safe">{t("This cannot be undone. All versions will be deleted too.")}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmDelete(null)} className={plainBtn}>{t("Cancel")}</button>
            <button type="button" onClick={() => { purgeNodes(confirmDelete); setConfirmDelete(null); }} className={dangerBtn}>{t("Delete Permanently")}</button>
          </div>
        </Modal>
      )}

      {conflict && (
        <Modal title={t("These files already exist here")} locale={locale} onClose={() => conflict.resolve("skip")}>
          <ul className="max-h-32 list-inside list-disc overflow-y-auto text-sm text-fg-muted">
            {conflict.names.map((n, i) => <li key={i} className="truncate">{n}</li>)}
          </ul>
          <div className="mt-5 flex flex-col gap-2">
            <button type="button" onClick={() => conflict.resolve("new_version")} className={primaryBtn}>{t("Save as New Version")}</button>
            <button type="button" onClick={() => conflict.resolve("rename")} className={plainBtn}>{t("Keep Both")}</button>
            <button type="button" onClick={() => conflict.resolve("skip")} className={plainBtn}>{t("Skip These Files")}</button>
          </div>
        </Modal>
      )}

      {moveNodes && (
        <MoveModal
          nodes={moveNodes}
          locale={locale}
          onClose={() => setMoveNodes(null)}
          onMove={async (folderId) => { await moveTo(moveNodes, folderId); setMoveNodes(null); }}
        />
      )}

      {details && (
        <DetailsDrawer
          node={details.node}
          initialTab={details.tab}
          locale={locale}
          onClose={() => setDetails(null)}
          onRestored={() => { loadUser(); loadNodes(true); }}
          notify={notify}
        />
      )}

      {shareNode && <ShareModal node={shareNode} role={user.role} locale={locale} onClose={() => setShareNode(null)} notify={notify} />}

      {previewNode && (
        <PreviewModal
          node={previewNode}
          siblings={sortedNodes.filter((n) => n.node_type === "file" && !n.is_office)}
          watermark={`${user.email} • CONFIDENTIAL`}
          locale={locale}
          onClose={() => setPreviewNode(null)}
          onNavigate={setPreviewNode}
        />
      )}

      {(accountOpen || user.must_change_password) && (
        <AccountModal user={user} locale={locale} onClose={() => setAccountOpen(false)} onChanged={loadUser} onSignedOut={goToLogin} notify={notify} />
      )}

      {toast && (
        <Toast>{toast}</Toast>
      )}
    </div>
  );
}
