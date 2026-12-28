import { useEffect, useId, useMemo, useState } from "react";
import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { PerformanceData } from "../api/client";

export interface Fact { label: string; value: string; tone?: "up" | "down" }

interface Props {
  load: () => Promise<PerformanceData>;
  /** Formats a price / NAV in the page's currency. */
  fmt: (v: number) => string;
  /** The user's average cost, drawn as a dashed line so price can be read against it. */
  avgCost?: number | null;
  /** What the user holds: units, value, P&L ... shown beside the chart. */
  position: Fact[];
  noun?: string;
  /** Converts a native price to the displayed currency, for the axis (the chart itself stays in native units). */
  conv?: (v: number) => number;
}

const DAY = 86_400_000;
const RANGES = [["1M", 30], ["3M", 91], ["6M", 182], ["1Y", 365], ["3Y", 1096], ["5Y", 1826], ["ALL", 0]] as const;
type RangeId = (typeof RANGES)[number][0];

const at = (d: string) => new Date(d + "T00:00:00").getTime();
const pct = (a: number, b: number) => (a > 0 ? (b / a - 1) * 100 : null);
const signed = (v: number | null, dp = 1) => (v === null ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(dp)}%`);
const tone = (v: number | null): Fact["tone"] => (v === null ? undefined : v >= 0 ? "up" : "down");

function compact(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  return n.toLocaleString();
}

/** Expanded-row panel: price or NAV history for one holding, plus the numbers that matter. */
export default function HoldingPerformance({ load, fmt, avgCost, position, noun = "Price", conv = (v) => v }: Props) {
  const [data, setData] = useState<PerformanceData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [range, setRange] = useState<RangeId>("1Y");
  const uid = useId().replace(/:/g, "");

  useEffect(() => {
    let live = true;
    setErr(null);
    load().then((d) => { if (live) setData(d) })
      .catch((e: Error) => { if (live) setErr(e.message || "Could not load history"); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pts = useMemo(() => (data ? data.series.map((p) => ({ t: at(p.d), c: p.c })) : []), [data]);
  const last = pts[pts.length - 1];
  const spanDays = pts.length ? (last.t - pts[0].t) / DAY : 0;
  const ranges = RANGES.filter(([id, d]) => id === "ALL" || spanDays >= d * 0.9);
  const active: RangeId = ranges.some(([id]) => id === range) ? range : "ALL";

  const view = useMemo(() => {
    if (!pts.length) return [];
    const days = RANGES.find(([id]) => id === active)![1];
    return days === 0 ? pts : pts.filter((p) => p.t >= last.t - days * DAY);
  }, [pts, active, last]);

  const facts = useMemo<Fact[]>(() => {
    if (!pts.length) return [];
    const back = (days: number) => { const c = pts.find((p) => p.t >= last.t - days * DAY); return c && last.t - c.t < days * DAY * 1.1 + 10 * DAY ? c.c : null; };
    const year = pts.filter((p) => p.t >= last.t - 365 * DAY);
    const hi = Math.max(...year.map((p) => p.c)), lo = Math.min(...year.map((p) => p.c));
    const out: Fact[] = [];
    const r1 = back(365); const r3 = back(1096); const r5 = back(1826);
    if (r1) { const v = pct(r1, last.c); out.push({ label: "1 year", value: signed(v), tone: tone(v) }); }
    if (r3) { const v = (Math.pow(last.c / r3, 1 / 3) - 1) * 100; out.push({ label: "3 yr / yr", value: signed(v), tone: tone(v) }); }
    if (r5) { const v = (Math.pow(last.c / r5, 1 / 5) - 1) * 100; out.push({ label: "5 yr / yr", value: signed(v), tone: tone(v) }); }
    out.push({ label: "52w range", value: `${fmt(lo)} – ${fmt(hi)}` });
    const off = pct(hi, last.c);
    if (off !== null && year.length > 20) out.push({ label: "From 52w high", value: signed(off), tone: tone(off) });
    // worst fall from a previous peak inside the last year
    let peak = 0, dd = 0;
    for (const p of year) { peak = Math.max(peak, p.c); dd = Math.min(dd, p.c / peak - 1); }
    if (year.length > 20) out.push({ label: "Worst drop (1y)", value: `${(dd * 100).toFixed(1)}%`, tone: dd < -0.001 ? "down" : undefined });
    return out;
  }, [pts, last, fmt]);

  const about = useMemo<Fact[]>(() => {
    const i = data?.info ?? {};
    const o: Fact[] = [];
    const s = (k: string) => (i[k] != null ? String(i[k]) : null);
    if (s("fund_house")) o.push({ label: "Fund house", value: s("fund_house")! });
    if (s("scheme_category")) o.push({ label: "Category", value: s("scheme_category")!.replace(/^[A-Za-z ]+ Schemes - /, "") });
    if (s("sector")) o.push({ label: "Sector", value: s("sector")! });
    if (s("industry")) o.push({ label: "Industry", value: s("industry")! });
    if (typeof i.market_cap === "number") o.push({ label: "Market cap", value: `${i.currency ?? ""} ${compact(i.market_cap)}`.trim() });
    if (typeof i.pe === "number") o.push({ label: "P/E", value: i.pe.toFixed(1) });
    if (typeof i.dividend_yield === "number" && i.dividend_yield > 0) o.push({ label: "Dividend yield", value: `${i.dividend_yield.toFixed(2)}%` });
    if (typeof i.beta === "number") o.push({ label: "Beta", value: i.beta.toFixed(2) });
    return o;
  }, [data]);

  const shell = "px-4 md:px-6 py-4";
  const box = { background: "rgb(var(--fg) / 0.025)", borderTop: "1px solid rgb(var(--fg) / 0.05)" };
  if (err) return <div className={shell} style={box}><p className="text-xs text-fg/55">{err}</p></div>;
  if (!data) return <div className={shell} style={box}><div className="h-48 rounded-lg animate-pulse" style={{ background: "rgb(var(--fg) / 0.05)" }} /></div>;

  const first = view[0];
  const change = first ? pct(first.c, last.c) : null;
  const up = (change ?? 0) >= 0;
  const color = up ? "#34d399" : "#f87171";
  const gid = `hp${uid}${active}`;
  const fmtTick = (t: number) => new Date(t).toLocaleDateString("en-US", spanDays > 500 && (view.length ? view[view.length - 1].t - view[0].t : 0) > 400 * DAY ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" });
  const lo = Math.min(...view.map((p) => p.c), avgCost && avgCost > 0 ? avgCost : Infinity);
  const hi = Math.max(...view.map((p) => p.c), avgCost ?? 0);
  const pad = (hi - lo) * 0.08 || hi * 0.02;

  return (
    <div className={shell} style={box}>
      <div className="flex flex-col lg:flex-row gap-5">
        <div className="flex-1 min-w-0">
          <div className="flex items-end justify-between gap-3 mb-2 flex-wrap">
            <div>
              <div className="text-[10px] uppercase tracking-[0.16em] text-fg/45">{noun} · {active === "ALL" ? "all history" : active}</div>
              <div className="flex items-baseline gap-2">
                <span className="text-xl font-bold tabular-nums text-fg">{fmt(last.c)}</span>
                <span className="text-sm font-semibold tabular-nums" style={{ color }}>{signed(change, 2)}</span>
              </div>
            </div>
            <div role="group" aria-label="Range" className="inline-flex rounded-lg p-0.5" style={{ background: "rgb(var(--fg) / 0.06)" }}>
              {ranges.map(([id]) => (
                <button key={id} onClick={(e) => { e.stopPropagation(); setRange(id); }} aria-pressed={active === id}
                  className="px-2 py-1 rounded-md text-[11px] font-semibold transition-colors"
                  style={{ background: active === id ? "rgb(var(--fg) / 0.14)" : "transparent", color: active === id ? "rgb(var(--fg) / 0.95)" : "rgb(var(--fg) / 0.5)" }}>{id}</button>
              ))}
            </div>
          </div>
          <div style={{ height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={view} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={color} stopOpacity={0.3} /><stop offset="100%" stopColor={color} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={fmtTick} tickCount={5} minTickGap={56}
                  tick={{ fontSize: 10, fill: "rgb(var(--fg) / 0.45)" }} axisLine={false} tickLine={false} />
                <YAxis domain={[lo - pad, hi + pad]} orientation="right" width={52} tickCount={4} axisLine={false} tickLine={false}
                  tick={{ fontSize: 10, fill: "rgb(var(--fg) / 0.45)" }} tickFormatter={(v: number) => { const x = conv(v); const a = Math.abs(x); return a >= 1000 ? `${(x / 1000).toFixed(1)}k` : x.toFixed(a < 1 ? 3 : a < 10 ? 2 : a < 100 ? 1 : 0); }} />
                {avgCost ? <ReferenceLine y={avgCost} stroke="rgb(var(--fg) / 0.4)" strokeDasharray="4 4"
                  label={{ value: "your avg", position: "insideTopLeft", fontSize: 10, fill: "rgb(var(--fg) / 0.5)" }} /> : null}
                <Tooltip cursor={{ stroke: "rgb(var(--fg) / 0.25)" }} isAnimationActive={false}
                  contentStyle={{ background: "rgb(var(--panel))", border: "1px solid rgb(var(--fg) / 0.12)", borderRadius: 8, fontSize: 12 }}
                  labelStyle={{ color: "rgb(var(--fg) / 0.6)" }} labelFormatter={(t) => new Date(Number(t)).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}
                  formatter={(v) => [fmt(Number(v)), noun]} />
                <Area type="monotone" dataKey="c" stroke={color} strokeWidth={2} fill={`url(#${gid})`} dot={false} isAnimationActive={false} activeDot={{ r: 4 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:w-72 shrink-0 flex flex-col gap-4">
          <Group title="Your position" facts={position} />
          <Group title="Performance" facts={facts} />
          {about.length > 0 && <Group title="About" facts={about} />}
        </div>
      </div>
    </div>
  );
}

function Group({ title, facts }: { title: string; facts: Fact[] }) {
  if (!facts.length) return null;
  return (
    <div>
      <div className="text-[10px] uppercase tracking-[0.16em] text-fg/45 mb-1.5">{title}</div>
      <dl className="flex flex-col gap-1">
        {facts.map((f) => (
          <div key={f.label} className="flex items-baseline justify-between gap-3 text-xs">
            <dt className="text-fg/55 shrink-0">{f.label}</dt>
            <dd className={`tabular-nums font-semibold text-right min-w-0 ${f.tone === "up" ? "text-emerald-400" : f.tone === "down" ? "text-red-400" : "text-fg/85"}`}>{f.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
