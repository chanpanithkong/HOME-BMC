"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { Locale, tr } from "@/lib/i18n";

// Shared look of the controls (same as GMS-BMC)
export const inputCls =
  "h-10 w-full min-w-0 rounded-lg border border-input bg-card px-3 text-sm text-fg shadow-sm transition-colors placeholder:text-fg-muted focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 disabled:opacity-50";
const btn =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border font-medium shadow-sm transition-all active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 khmer-safe";
export const primaryBtn = `${btn} h-9 border-primary bg-primary px-3.5 text-sm text-primary-fg hover:bg-primary/90`;
export const dangerBtn = `${btn} h-9 border-danger bg-danger px-3.5 text-sm text-card hover:bg-danger/90`;
export const plainBtn = `${btn} h-9 border-input bg-bg px-3.5 text-sm text-fg hover:border-primary/40 hover:bg-accent hover:text-accent-fg`;
export const smallBtn = `${btn} h-8 border-input bg-bg px-3 text-xs text-fg hover:border-primary/40 hover:bg-accent hover:text-accent-fg`;
export const smallDangerBtn = `${btn} h-8 border-input bg-bg px-3 text-xs text-danger hover:border-danger/40 hover:bg-danger-soft`;
export const iconBtn =
  "grid h-8 w-8 shrink-0 place-items-center rounded-lg text-fg-muted transition-colors hover:bg-accent hover:text-fg disabled:pointer-events-none disabled:opacity-30";
/** Round control in the top bar. */
export const pill = "h-10 rounded-full border border-border bg-card shadow-[0_1px_2px_0_rgb(0_0_0/0.04)]";
export const cardCls = "rounded-xl border border-border bg-card shadow-[0_1px_2px_0_rgb(0_0_0/0.04)]";
export const segmentWrap = "flex rounded-lg border border-border bg-muted/40 p-0.5";
export const segment = (on: boolean) =>
  `flex h-7 items-center gap-1 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors khmer-safe ${on ? "bg-card text-fg shadow-sm ring-1 ring-border" : "text-fg-muted hover:text-fg"}`;

const TONES = {
  slate: "border-border bg-secondary text-fg",
  primary: "border-primary/25 bg-accent text-accent-fg",
  success: "border-success/25 bg-success-soft text-success",
  warning: "border-warning/30 bg-warning-soft text-warning",
  danger: "border-danger/25 bg-danger-soft text-danger",
  info: "border-info/25 bg-info-soft text-info",
};
export function Badge({ tone = "slate", children }: { tone?: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={`inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 text-[11px] font-medium khmer-safe ${TONES[tone]}`}>{children}</span>;
}

export function Toast({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="fixed bottom-5 right-5 z-[60] max-w-sm rounded-xl border border-border bg-popover px-4 py-2.5 text-sm font-medium text-fg shadow-xl khmer-safe">
      {children}
    </div>
  );
}

export function Modal({
  title,
  locale,
  onClose,
  children,
  wide,
}: {
  title: string;
  locale: Locale;
  /** Leave out for a dialog the user must complete. */
  onClose?: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 !m-0 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl ${wide ? "max-w-xl" : "max-w-md"}`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/50 px-5 py-3.5">
          <h2 className="truncate text-base font-semibold text-fg khmer-safe">{title}</h2>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={tr("Close", locale)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-card text-fg-muted shadow-sm transition-colors hover:bg-accent hover:text-fg"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}
