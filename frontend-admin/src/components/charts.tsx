"use client";

import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Locale, tr } from "@/lib/i18n";

const C = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
const SERIES = [
  { key: "uploads", label: "Uploads & Creates" },
  { key: "office_saves", label: "ONLYOFFICE Saves" },
];

function ChartTip({ active, payload, label }: { active?: boolean; payload?: { name?: string; value?: number; color?: string; payload?: { color?: string } }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs text-fg shadow-lg">
      {label && <p className="mb-1.5 font-semibold">{label}</p>}
      <div className="space-y-1">
        {payload.map((p, i) => (
          <p key={i} className="flex items-center gap-3">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.payload?.color || p.color }} />
            <span className="text-fg-muted khmer-safe">{p.name}</span>
            <span className="ml-auto font-mono font-semibold tabular-nums">{p.value ?? 0}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

export function TrendChart({ data, locale }: { data: { label: string; uploads: number; office_saves: number }[]; locale: Locale }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {SERIES.map((s, i) => (
          <span key={s.key} className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/40 px-2.5 py-1 font-medium khmer-safe">
            <span className="h-2 w-2 rounded-full" style={{ background: C[i] }} />
            {tr(s.label, locale)}
          </span>
        ))}
      </div>
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
            <defs>
              {SERIES.map((s, i) => (
                <linearGradient key={s.key} id={`trend-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={C[i]} stopOpacity={0.32} />
                  <stop offset="95%" stopColor={C[i]} stopOpacity={0.02} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} />
            <Tooltip content={<ChartTip />} />
            {SERIES.map((s, i) => (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={tr(s.label, locale)}
                stroke={C[i]}
                strokeWidth={2.25}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                fill={`url(#trend-${s.key})`}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function DonutChart({ data, locale }: { data: { name: string; value: number }[]; locale: Locale }) {
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const rows = data.map((d, i) => ({ name: tr(d.name, locale), value: d.value, color: C[i % C.length], pct: total ? Math.round((d.value / total) * 100) : 0 }));
  return (
    <div className="flex flex-col items-center gap-5">
      <div className="relative h-44 w-44 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={total ? rows : [{ name: "", value: 1, color: "var(--border)" }]} dataKey="value" nameKey="name" innerRadius={56} outerRadius={78} paddingAngle={total ? 2.5 : 0} stroke="none">
              {(total ? rows : [{ color: "var(--border)" }]).map((d, i) => <Cell key={i} fill={d.color} />)}
            </Pie>
            {total > 0 && <Tooltip content={<ChartTip />} />}
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="text-xl font-semibold tabular-nums">{total}</p>
            <p className="text-[11px] font-medium text-fg-muted khmer-safe">{tr("files", locale)}</p>
          </div>
        </div>
      </div>
      <ul className="w-full space-y-3 text-xs">
        {rows.map((d) => (
          <li key={d.name} className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: d.color }} />
              <span className="truncate font-medium khmer-safe">{d.name}</span>
              <span className="ml-auto font-mono font-semibold tabular-nums">{d.value}</span>
              <span className="w-9 text-right font-mono text-[11px] tabular-nums text-fg-muted">{d.pct}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full" style={{ width: `${d.pct}%`, background: d.color }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
