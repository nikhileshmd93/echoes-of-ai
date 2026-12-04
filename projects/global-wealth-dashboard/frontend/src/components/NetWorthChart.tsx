import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { NetWorthSnapshot } from "../api/client";

interface Props {
  snapshots: NetWorthSnapshot[];
  height?: number;
  dark?: boolean;
  hideBadge?: boolean;
}

function fmtUsd(v: number) {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
}

function fmtDate(d: string) {
  const date = new Date(d + "T00:00:00");
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const MILESTONES = [100_000, 250_000, 500_000, 750_000, 1_000_000, 1_500_000, 2_000_000, 5_000_000, 10_000_000];

export default function NetWorthChart({ snapshots, height = 180, dark = false, hideBadge = false }: Props) {
  if (snapshots.length === 0) {
    return (
      <div className={`flex items-center justify-center h-24 text-sm ${dark ? "text-fg/25" : "text-gray-400"}`}>
        No history yet — sync prices to start recording snapshots
      </div>
    );
  }

  const first = snapshots[0]?.total_usd ?? 0;
  const last  = snapshots[snapshots.length - 1]?.total_usd ?? 0;
  const change    = last - first;
  const changePct = first > 0 ? (change / first) * 100 : 0;
  const positive  = change >= 0;
  const color     = positive ? "rgb(var(--accent))" : "#ef4444";
  const glowColor = positive ? "rgb(var(--accent) / 0.6)" : "rgba(239,68,68,0.6)";

  const gridStroke = dark ? "rgb(var(--fg) / 0.04)" : "#f3f4f6";
  const tickFill   = dark ? "rgb(var(--fg) / 0.22)" : "#9ca3af";

  const vals   = snapshots.map(s => s.total_usd);
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const spread = maxVal - minVal || maxVal * 0.01;
  const pad    = spread * 0.18;
  const domainMin = Math.max(0, minVal - pad);
  const domainMax = maxVal + pad;

  const nextMilestone = dark ? MILESTONES.find(m => m > maxVal && m < domainMax * 1.5) ?? null : null;

  return (
    <div>
      {!hideBadge && (
        <div className="flex items-baseline gap-3 mb-4">
          <span className={`text-xs font-semibold rounded-full px-2.5 py-1 ${positive ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"}`}>
            {positive ? "+" : "−"}{fmtUsd(Math.abs(change))} ({Math.abs(changePct).toFixed(1)}%)
          </span>
          <span className="text-xs text-gray-400">since {fmtDate(snapshots[0].date)}</span>
        </div>
      )}

      {/* Glow wrapper — only in dark mode */}
      <div style={dark ? { filter: `drop-shadow(0 0 10px ${glowColor}) drop-shadow(0 0 22px ${glowColor.replace("0.6", "0.25")})` } : undefined}>
        <ResponsiveContainer width="100%" height={height}>
          <AreaChart data={snapshots} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="nwGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%"  stopColor={color} stopOpacity={dark ? 0.55 : 0.18} />
                <stop offset="45%" stopColor={color} stopOpacity={dark ? 0.22 : 0.08} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={fmtDate}
              tick={{ fontSize: 10, fill: tickFill }}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
            />
            <YAxis
              domain={[domainMin, domainMax]}
              tickFormatter={fmtUsd}
              tick={{ fontSize: 10, fill: tickFill }}
              axisLine={false}
              tickLine={false}
              width={52}
            />
            {nextMilestone && (
              <ReferenceLine
                y={nextMilestone}
                stroke="rgb(var(--fg) / 0.12)"
                strokeDasharray="4 4"
                label={{ value: fmtUsd(nextMilestone), fill: "rgb(var(--fg) / 0.2)", fontSize: 9, position: "insideTopRight" }}
              />
            )}
            <Tooltip
              formatter={(v) => [`$${Number(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`, "Net Worth"]}
              labelFormatter={(label) => fmtDate(String(label))}
              contentStyle={dark
                ? { fontSize: 12, borderRadius: 8, border: "1px solid rgb(var(--fg) / 0.1)", background: "#1e293b", color: "#f1f5f9", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }
                : { fontSize: 12, borderRadius: 8, border: "1px solid #e5e7eb", boxShadow: "0 2px 8px rgba(0,0,0,0.06)" }}
              labelStyle={dark ? { color: "rgb(var(--fg) / 0.45)", marginBottom: 2 } : undefined}
            />
            <Area
              type="monotone"
              dataKey="total_usd"
              stroke={color}
              strokeWidth={dark ? 2.5 : 2}
              fill="url(#nwGrad)"
              dot={(props: any) => {
                if (props.index !== snapshots.length - 1) return <g key={`d-${props.index}`} />;
                return (
                  <g key={`d-${props.index}`}>
                    <circle cx={props.cx} cy={props.cy} r={9} fill={color} opacity={0.12} />
                    <circle cx={props.cx} cy={props.cy} r={4.5} fill={color} />
                    <circle cx={props.cx} cy={props.cy} r={2} fill="white" opacity={0.7} />
                  </g>
                );
              }}
              activeDot={{ r: 5, fill: color, stroke: "rgb(var(--fg) / 0.3)", strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
