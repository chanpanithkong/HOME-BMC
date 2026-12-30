export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1";
const TOKEN_KEY = "home_bmc_admin_token";

export interface AdminUser {
  id: string;
  email: string;
  username: string;
  display_name: string;
  role: string;
  preferred_locale: "en" | "km";
  storage_quota_bytes: number;
  storage_used_bytes: number;
  quota_percent: number;
  is_active: boolean;
  totp_enabled?: boolean;
  created_at: string;
}

export function getAdminToken(): string | null {
  if (typeof window === "undefined") return null;
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setAdminToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

export async function adminFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAdminToken();
  const locale = (typeof window !== "undefined" && localStorage.getItem("home_bmc_admin_locale")) || "en";
  const headers = new Headers(init.headers || {});
  if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
  headers.set("Accept-Language", locale);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: "include" });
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
