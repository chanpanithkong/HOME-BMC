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

export async function apiFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const locale = (typeof window !== "undefined" && localStorage.getItem("home_bmc_web_locale")) || "en";
  const headers = new Headers(init.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  headers.set("Accept-Language", locale);
  if (!(init.body instanceof FormData) && !headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }

  let res = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: "include" });
  if (res.status === 401 && !path.startsWith("/auth/")) {
    const ref = await fetch(`${API_BASE}/auth/refresh`, { method: "POST", credentials: "include" });
    if (ref.ok) {
      const data = await ref.json();
      setToken(data.access_token);
      headers.set("Authorization", `Bearer ${data.access_token}`);
      res = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: "include" });
    }
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: { message: res.statusText } }));
    const msg = typeof err.detail === "string" ? err.detail : err.detail?.message || res.statusText;
    throw new Error(msg);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  return (await res.text()) as unknown as T;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}
