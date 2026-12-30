export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1";
const TOKEN_KEY = "home_bmc_web_token";

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  display_name: string;
  role: string;
  preferred_locale: "en" | "km";
  storage_quota_bytes: number;
  storage_used_bytes: number;
  quota_percent: number;
  totp_enabled?: boolean;
  must_change_password?: boolean;
  auth_provider?: string;
}

export interface DriveNode {
  id: string;
  parent_id: string | null;
  owner_id: string;
  owner_name?: string | null;
  node_type: "folder" | "file";
  name: string;
  extension: string;
  mime_type: string;
  size_bytes: number;
  is_office: boolean;
  is_starred: boolean;
  effective_role: string;
  has_thumbnail: boolean;
  deleted_at: string | null;
  snippet?: string;
  created_at: string;
  updated_at: string;
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

function tokenClaims(token: string | null): { sub?: string; exp?: number } {
  try {
    return JSON.parse(atob((token || "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
  } catch {
    return {};
  }
}

// One refresh at a time: the server treats a second use of the same refresh cookie as theft and ends the session.
let refreshing: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, { method: "POST", credentials: "include" });
      if (!res.ok) return false;
      const data = await res.json();
      // The cookie is shared with the admin console on the same host, so it may belong to another account.
      const previous = tokenClaims(getToken()).sub;
      if (previous && previous !== data.user.id) return false;
      setToken(data.access_token);
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Same as fetch, with the access token added and renewed once when it has expired. */
export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const send = () => {
    const headers = new Headers(init.headers || {});
    const token = getToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    headers.set("Accept-Language", localStorage.getItem("home_bmc_web_locale") || "en");
    if (typeof init.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    return fetch(`${API_BASE}${path}`, { ...init, headers, credentials: "include" });
  };
  const res = await send();
  const renewable = !["/auth/login", "/auth/refresh", "/auth/logout"].includes(path);
  if (res.status === 401 && renewable && (await refreshSession())) return send();
  return res;
}

export async function apiFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await authFetch(path, init);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: { message: res.statusText } }));
    const msg = typeof err.detail === "string" ? err.detail : err.detail?.message || res.statusText;
    throw new Error(msg);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  return (await res.text()) as unknown as T;
}

/** Address for <img>, <video>, <iframe> and downloads, which cannot send an Authorization header. */
export function mediaUrl(path: string): string {
  return `${API_BASE}${path}${path.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(getToken() || "")}`;
}

export async function downloadFrom(path: string): Promise<void> {
  const exp = tokenClaims(getToken()).exp || 0;
  if (exp * 1000 < Date.now() + 30_000) await refreshSession();
  const a = document.createElement("a");
  a.href = mediaUrl(path);
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// Most browsers have no Khmer month names, so Khmer uses 30/12/2026
const dateStyleOf = (locale: string) => (locale === "km" ? "short" : "medium");

export function formatDateTime(iso: string, locale: string): string {
  return new Date(iso).toLocaleString("en-GB", { dateStyle: dateStyleOf(locale), timeStyle: "short" });
}

export function formatDay(iso: string, locale: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { dateStyle: dateStyleOf(locale) });
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}
