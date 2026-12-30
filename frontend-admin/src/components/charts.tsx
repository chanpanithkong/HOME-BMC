"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

export function TrendChart({ data }: { data: { label: string; uploads: number; office_saves: number }[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id="gUploads" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#0284c7" stopOpacity={0.35} />
              <stop offset="95%" stopColor="#0284c7" stopOpacity={0.02} />
            </linearGradient>
            <linearGradient id="gOffice" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#059669" stopOpacity={0.35} />
              <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
          <XAxis dataKey="label" tick={{ fill: "var(--fg-muted)", fontSize: 12 }} />
          <YAxis allowDecimals={false} tick={{ fill: "var(--fg-muted)", fontSize: 12 }} />
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: "10px",
              color: "var(--fg)",
              fontSize: "12px",
            }}
          />
          <Area type="monotone" dataKey="uploads" name="Uploads & Creates" stroke="#0284c7" fill="url(#gUploads)" strokeWidth={2} />
          <Area type="monotone" dataKey="office_saves" name="ONLYOFFICE Saves" stroke="#059669" fill="url(#gOffice)" strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const COLORS = ["#0284c7", "#059669", "#d97706", "#64748b"];

export function DonutChart({ data }: { data: { name: string; value: number }[] }) {
  const safeData = data.some((d) => d.value > 0) ? data : [{ name: "No Files", value: 1 }];
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={safeData} dataKey="value" nameKey="name" innerRadius={56} outerRadius={84} paddingAngle={3}>
            {safeData.map((_, idx) => (
              <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              backgroundColor: "var(--card)",
              borderColor: "var(--border)",
              borderRadius: "10px",
              color: "var(--fg)",
              fontSize: "12px",
            }}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
