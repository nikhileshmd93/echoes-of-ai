import { Area, AreaChart, CartesianGrid, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { compactMain, fmtMain } from "../lib/money";
import { NetWorthSnapshot } from "../api/client";

interface Props {
  snapshots: NetWorthSnapshot[];
  height?: number;
  dark?: boolean;
  hideBadge?: boolean;
  flows?: { date: string; kind: "deposit" | "withdrawal" }[];   // marked on the line
}

function fmtDate(d: string) {
  const date = new Date(d + "T00:00:00");
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 86_400_000;

const at = (date: string) => new Date(date + "T00:00:00").getTime();

/**
 * Evenly spaced calendar ticks for a real time axis: every day / 2 days / week / 2 weeks for a short range,
 * then the 1st of every 1, 2, 3, 6 or 12 months, using the smallest step that gives about nine labels or fewer.
 * Ticks need not be snapshot dates, so a sparse history still gets a full, readable axis.
 */
function axisTicks(t0: number, t1: number): { ticks: number[]; label: (t: number) => string } {
  const spanDays = Math.max(1, (t1 - t0) / DAY);
  const MAX = 9;
  const dayStep = [1, 2, 7, 14].find((d) => spanDays / d <= MAX);
  const dayLabel = (t: number) => { const d = new Date(t); return `${MON[d.getMonth()]} ${d.getDate()}`; };

  if (dayStep) {
    const ticks: number[] = [];
    for (let t = t0; t <= t1 + 1; t += dayStep * DAY) ticks.push(t);
    return { ticks, label: dayLabel };
  }

  const months = spanDays / 30.44;
  const step = [1, 2, 3, 6, 12].find((m) => months / m <= MAX) ?? 12;
  const start = new Date(t0);
  let y = start.getFullYear(), m = start.getMonth() + 1;           // the first month start after the range begins
  const ticks: number[] = [];
  for (;;) {
    const t = new Date(y, m, 1).getTime();
    if (t > t1) break;
    ticks.push(t);
    m += step; y += Math.floor(m / 12); m %= 12;
  }
  const crossesYear = new Date(t0).getFullYear() !== new Date(t1).getFullYear() || spanDays > 330;
  return {
    ticks,
    label: (t) => { const d = new Date(t); return crossesYear ? `${MON[d.getMonth()]} ’${String(d.getFullYear()).slice(2)}` : MON[d.getMonth()]; },
  };
}

const MILESTONES = [100_000, 250_000, 500_000, 750_000, 1_000_000, 1_500_000, 2_000_000, 5_000_000, 10_000_000];

export default function NetWorthChart({ snapshots, height = 180, dark = false, hideBadge = false, flows = [] }: Props) {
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

  // a money-in / money-out dot sits on the first snapshot on or after the day it happened
  const markers = flows.flatMap((f) => {
    const snap = snapshots.find((x) => x.date >= f.date);
    return snap && f.date >= snapshots[0].date ? [{ date: snap.date, t: at(snap.date), y: snap.total_usd, kind: f.kind }] : [];
  });

  const points = snapshots.map((x) => ({ ...x, t: at(x.date) }));
  const axis = axisTicks(points[0].t, points[points.length - 1].t);
  const nextMilestone = dark ? MILESTONES.find(m => m > maxVal && m < domainMax * 1.5) ?? null : null;

  return (
    <div>
      {!hideBadge && (
        <div className="flex items-baseline gap-3 mb-4">
          <span className={`text-xs font-semibold rounded-full px-2.5 py-1 ${positive ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"}`}>
            {positive ? "+" : "−"}{compactMain(Math.abs(change))} ({Math.abs(changePct).toFixed(1)}%)
          </span>
          <span className="text-xs text-gray-400">since {fmtDate(snapshots[0].date)}</span>
        </div>
      )}

      {dark && markers.length > 0 && (
        <p className="flex gap-3 text-[10px] mb-1" style={{ color: "rgb(var(--fg) / 0.45)" }} aria-label="Chart markers">
          <span><span style={{ color: "#34d399" }}>●</span> money added</span>
          {markers.some((m) => m.kind === "withdrawal") && <span><span style={{ color: "#f87171" }}>●</span> money taken out</span>}
        </p>
      )}
      {/* Glow wrapper — only in dark mode */}
      <div style={dark ? { filter: `drop-shadow(0 0 10px ${glowColor}) drop-shadow(0 0 22px ${glowColor.replace("0.6", "0.25")})` } : undefined}>
        <ResponsiveContainer width="100%" height={height}>
          <AreaChart data={points} margin={{ top: 6, right: 4, bottom: 0, left: 0 }}>
            <defs>
              <linearGradient id="nwGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%"  stopColor={color} stopOpacity={dark ? 0.55 : 0.18} />
                <stop offset="45%" stopColor={color} stopOpacity={dark ? 0.22 : 0.08} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              ticks={axis.ticks}
              tickFormatter={axis.label}
              tick={{ fontSize: 10, fill: tickFill }}
              axisLine={false}
              tickLine={false}
              padding={{ left: 8, right: 24 }}
            />
            <YAxis
              domain={[domainMin, domainMax]}
              tickFormatter={(v: number) => compactMain(v)}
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
                label={{ value: compactMain(nextMilestone), fill: "rgb(var(--fg) / 0.2)", fontSize: 9, position: "insideTopRight" }}
              />
            )}
            <Tooltip
              formatter={(v) => [fmtMain(Number(v)), "Net Worth"]}
              labelFormatter={(label) => new Date(Number(label)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
              contentStyle={dark
                ? { fontSize: 12, borderRadius: 8, border: "1px solid rgb(var(--fg) / 0.1)", background: "#1e293b", color: "#f1f5f9", boxShadow: "0 8px 32px rgba(0,0,0,0.5)" }
                : { fontSize: 12, borderRadius: 8, border: "1px solid #e5e7eb", boxShadow: "0 2px 8px rgba(0,0,0,0.06)" }}
              labelStyle={dark ? { color: "rgb(var(--fg) / 0.45)", marginBottom: 2 } : undefined}
            />
            {dark && markers.map((m, i) => (
              <ReferenceDot key={`${m.date}-${i}`} x={m.t} y={m.y} r={4} fill={m.kind === "deposit" ? "#34d399" : "#f87171"} stroke="rgb(var(--fg) / 0.7)" strokeWidth={1.5} ifOverflow="extendDomain" />
            ))}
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
