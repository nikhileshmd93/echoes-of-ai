import { useMemo, useState } from "react";
import { api, AssetsResponse, Goal, GoalCreate, IndiaNetWorthResponse, LiabilitiesResponse, ManualAsset, NetWorthResponse, NetWorthSnapshot } from "../api/client";
import { Page } from "../App";
import AllocationChart from "../components/AllocationChart";
import CustomizeMenu from "../components/CustomizeMenu";
import NetWorthChart from "../components/NetWorthChart";
import { useCountUp } from "../hooks/useCountUp";

interface Props {
  usData: NetWorthResponse | null;
  indiaData: IndiaNetWorthResponse | null;
  assetsData: AssetsResponse | null;
  liabilitiesData: LiabilitiesResponse | null;
  historyData: NetWorthSnapshot[];
  goalsData: Goal[];
  fxRate: number | null;
  onNavigate: (p: Page) => void;
  onRefreshGoals: () => Promise<void>;
}

type Period = "1M" | "3M" | "6M" | "1Y" | "ALL";
type TabId = "summary" | "us" | "india" | "insights";

// ── formatters ────────────────────────────────────────────────────────────────

const fmtUsd = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
const fmtInr = (v: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(v);

// ── constants ─────────────────────────────────────────────────────────────────

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  taxable: "Taxable", roth_ira: "Roth IRA", ira: "IRA", "401k": "401(k)", hsa: "HSA",
};
const ACCOUNT_BAR_COLORS: Record<string, string> = {
  taxable: "bg-blue-500", roth_ira: "bg-violet-500", ira: "bg-indigo-500", "401k": "bg-emerald-500", hsa: "bg-amber-500",
};
const ACCOUNT_LABEL_COLORS: Record<string, string> = {
  taxable: "text-blue-400", roth_ira: "text-violet-400", ira: "text-indigo-400", "401k": "text-emerald-400", hsa: "text-amber-400",
};

const ASSET_CATEGORIES = [
  { id: "real_estate", label: "Real Estate", emoji: "🏠", bar: "bg-rose-400",     color: "text-rose-400"     },
  { id: "gold",        label: "Gold",         emoji: "🥇", bar: "bg-yellow-400",  color: "text-yellow-400"   },
  { id: "cash",        label: "Cash & FD",    emoji: "🏦", bar: "bg-sky-400",     color: "text-sky-400"      },
  { id: "ppf",         label: "PPF",          emoji: "📘", bar: "bg-blue-400",    color: "text-blue-400"     },
  { id: "epf",         label: "EPF",          emoji: "🏢", bar: "bg-indigo-400",  color: "text-indigo-400"   },
  { id: "nps",         label: "NPS",          emoji: "🌱", bar: "bg-emerald-400", color: "text-emerald-400"  },
  { id: "other",       label: "Other",        emoji: "📦", bar: "bg-gray-400",    color: "text-gray-400"     },
];

const LIABILITY_CATEGORIES = [
  { id: "mortgage",      label: "Mortgage",      emoji: "🏠", bar: "bg-red-400",    color: "text-red-400"    },
  { id: "car_loan",      label: "Car Loan",       emoji: "🚗", bar: "bg-rose-400",   color: "text-rose-400"   },
  { id: "student_loan",  label: "Student Loan",   emoji: "🎓", bar: "bg-pink-400",   color: "text-pink-400"   },
  { id: "personal_loan", label: "Personal Loan",  emoji: "💰", bar: "bg-orange-400", color: "text-orange-400" },
  { id: "credit_card",   label: "Credit Card",    emoji: "💳", bar: "bg-red-300",    color: "text-red-300"    },
  { id: "other",         label: "Other",          emoji: "📋", bar: "bg-gray-400",   color: "text-gray-400"   },
];

const TABS: { id: TabId; label: string }[] = [
  { id: "summary",  label: "Summary"  },
  { id: "us",       label: "US"       },
  { id: "india",    label: "India"    },
  { id: "insights", label: "Insights" },
];

// ── micro-components ──────────────────────────────────────────────────────────

function MiniSparkline({ data, positive, width = 56, height = 22 }: { data: number[]; positive: boolean; width?: number; height?: number }) {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - ((v - min) / range) * (height - 2) - 1;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0 opacity-70">
      <polyline fill="none" stroke={positive ? "#10b981" : "#ef4444"} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" points={pts} />
    </svg>
  );
}

function PnlBadge({ value, pct, currency = "usd" }: { value: number; pct?: string | null; currency?: "usd" | "inr" }) {
  const pos = value >= 0;
  const fmt = currency === "inr" ? fmtInr(Math.abs(value)) : fmtUsd(Math.abs(value));
  return (
    <span
      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold"
      style={{ background: pos ? "rgba(16,185,129,0.12)" : "rgba(239,68,68,0.12)", color: pos ? "#34d399" : "#f87171" }}
    >
      {pos ? "+" : "−"}{fmt}
      {pct && <span style={{ opacity: 0.55 }}>· {pct}%</span>}
    </span>
  );
}

function Bar({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="h-0.5 rounded-full overflow-hidden mt-1" style={{ background: "rgb(var(--fg) / 0.07)" }}>
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%`, transition: "width 0.7s ease" }} />
    </div>
  );
}

function ColLabel({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-3">
      <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: "rgb(var(--fg) / 0.5)" }}>
        {children}
      </p>
      {action}
    </div>
  );
}

function VDiv() {
  return <div className="ow-vdiv w-px shrink-0 self-stretch" style={{ background: "rgb(var(--fg) / 0.06)" }} />;
}

function HDivider() {
  return <div className="shrink-0" style={{ height: "1px", background: "rgb(var(--fg) / 0.06)" }} />;
}

function AllocationDonut({ usPct, indiaPct, size = 48 }: { usPct: number; indiaPct: number; size?: number }) {
  const cx = size / 2, cy = size / 2, r = (size - 8) / 2;
  const circ = 2 * Math.PI * r;
  const hasIndia = indiaPct > 1;
  const gap = hasIndia ? circ * 0.025 : 0;
  const usLen = Math.max(0, (usPct / 100) * circ - gap);
  const indLen = Math.max(0, (indiaPct / 100) * circ - gap);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <circle cx={cx} cy={cy} r={r} fill="none" strokeWidth="4" style={{ stroke: "rgb(var(--fg) / 0.06)" }} />
      {usPct > 0 && (
        <circle cx={cx} cy={cy} r={r} fill="none" strokeWidth="4" strokeLinecap="round"
          strokeDasharray={`${usLen} ${circ}`} transform={`rotate(-90 ${cx} ${cy})`}
          style={{ stroke: "rgb(var(--accent) / 0.85)" }} />
      )}
      {hasIndia && indLen > 0 && (
        <circle cx={cx} cy={cy} r={r} fill="none" strokeWidth="4" strokeLinecap="round"
          strokeDasharray={`${indLen} ${circ}`} strokeDashoffset={-(usLen + gap)}
          transform={`rotate(-90 ${cx} ${cy})`}
          style={{ stroke: "rgba(249,115,22,0.75)" }} />
      )}
    </svg>
  );
}

// ── SummaryTab ────────────────────────────────────────────────────────────────

function SummaryTab({
  usTotalUsd, usTotalInr, indiaTotalInr, indiaTotalUsd,
  accountEntries, indiaData, inrManualTotal, hasIndia,
  liabilitiesData, liabilityUsd, historyData,
  combinedUsd, grossUsd, usPct, indiaPct, fxRate, hasLiabilities,
  usHoldingsCount, onNavigate,
}: {
  usTotalUsd: number; usTotalInr: number; indiaTotalInr: number; indiaTotalUsd: number;
  accountEntries: [string, number][]; indiaData: IndiaNetWorthResponse | null;
  inrManualTotal: number; hasIndia: boolean; historyData: NetWorthSnapshot[];
  liabilitiesData: LiabilitiesResponse | null; liabilityUsd: number;
  combinedUsd: number; grossUsd: number; usPct: number; indiaPct: number;
  fxRate: number | null; hasLiabilities: boolean; usHoldingsCount: number;
  onNavigate: (p: Page) => void;
}) {
  const hasIndiaData = hasIndia || inrManualTotal > 0;
  const sortedLiabilities = [...(liabilitiesData?.liabilities ?? [])].sort((a, b) => b.balance - a.balance);

  const usSparkData  = historyData.slice(-20).map(s => s.us_total_usd);
  const indSparkData = historyData.slice(-20).map(s => s.india_total_inr);
  const usSparkPos   = usSparkData.length >= 2 && usSparkData[usSparkData.length - 1] >= usSparkData[0];
  const indSparkPos  = indSparkData.length >= 2 && indSparkData[indSparkData.length - 1] >= indSparkData[0];

  const indiaBreakdown = [
    { label: "Mutual Funds", value: indiaData?.mf_total_inr ?? 0, bar: "bg-orange-400", color: "text-orange-400" },
    { label: "Demat Equity", value: indiaData?.equity_total_inr ?? 0, bar: "bg-amber-400", color: "text-amber-400" },
    ...(inrManualTotal > 0 ? [{ label: "Other Assets", value: inrManualTotal, bar: "bg-gray-400", color: "text-gray-400" }] : []),
  ].filter(i => i.value > 0);

  return (
    <div className="ow-stack flex h-full min-h-0 gap-0">

      {/* ── US Portfolio ── */}
      <div data-card="us" className="flex-[5] pr-8 flex flex-col gap-3 min-w-0">
        <ColLabel action={
          <button onClick={() => onNavigate("us")} className="text-[10px] font-medium transition-colors" style={{ color: "rgb(var(--fg) / 0.45)" }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = "rgb(var(--accent-soft) / 0.7)"}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.45)"}>
            View all →
          </button>
        }>US Portfolio</ColLabel>

        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-2xl font-black text-fg num leading-none">{fmtUsd(usTotalUsd)}</p>
            {usTotalInr > 0 && (
              <p className="text-[11px] mt-1" style={{ color: "rgb(var(--accent-soft) / 0.65)" }}>{fmtInr(usTotalInr)}</p>
            )}
          </div>
          <MiniSparkline data={usSparkData} positive={usSparkPos} />
        </div>

        <div className="flex flex-col gap-2.5">
          {accountEntries.slice(0, 5).map(([type, val]) => {
            const pct = usTotalUsd > 0 ? (val / usTotalUsd) * 100 : 0;
            return (
              <div key={type}>
                <div className="flex justify-between text-[11px]">
                  <span className={`font-medium ${ACCOUNT_LABEL_COLORS[type] ?? "text-gray-400"}`}>{ACCOUNT_TYPE_LABELS[type] ?? type}</span>
                  <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{fmtUsd(val)} · {pct.toFixed(0)}%</span>
                </div>
                <Bar pct={pct} color={ACCOUNT_BAR_COLORS[type] ?? "bg-gray-500"} />
              </div>
            );
          })}
        </div>

        <p className="text-[10px] mt-auto" style={{ color: "rgb(var(--fg) / 0.45)" }}>
          {usHoldingsCount} position{usHoldingsCount !== 1 ? "s" : ""} · {accountEntries.length} account{accountEntries.length !== 1 ? "s" : ""}
        </p>
      </div>

      <VDiv />

      {/* ── India Portfolio ── */}
      <div data-card="india" className="flex-[4] px-4 md:px-8 flex flex-col gap-3 min-w-0">
        <ColLabel action={
          <button onClick={() => onNavigate("india")} className="text-[10px] font-medium transition-colors" style={{ color: "rgb(var(--fg) / 0.45)" }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = "rgba(253,186,116,0.7)"}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.45)"}>
            View all →
          </button>
        }>India Portfolio</ColLabel>

        {hasIndiaData ? (
          <>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-2xl font-black text-fg num leading-none">{fmtInr(indiaTotalInr)}</p>
                {indiaTotalUsd > 0 && (
                  <p className="text-[11px] mt-1" style={{ color: "rgba(253,186,116,0.65)" }}>{fmtUsd(indiaTotalUsd)}</p>
                )}
              </div>
              <MiniSparkline data={indSparkData} positive={indSparkPos} />
            </div>

            <div className="flex flex-col gap-2.5">
              {indiaBreakdown.map(item => {
                const pct = indiaTotalInr > 0 ? (item.value / indiaTotalInr) * 100 : 0;
                return (
                  <div key={item.label}>
                    <div className="flex justify-between text-[11px]">
                      <span className={`font-medium ${item.color}`}>{item.label}</span>
                      <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{pct.toFixed(0)}% · {fmtInr(item.value)}</span>
                    </div>
                    <Bar pct={pct} color={item.bar} />
                  </div>
                );
              })}
            </div>

            <p className="text-[10px] mt-auto" style={{ color: "rgb(var(--fg) / 0.45)" }}>
              {(indiaData?.mf_holdings.length ?? 0) + (indiaData?.equity_holdings.length ?? 0)} positions
            </p>
          </>
        ) : (
          <div className="flex flex-col gap-2 mt-1">
            <p className="text-sm" style={{ color: "rgba(253,186,116,0.65)" }}>No India holdings yet.</p>
            <button onClick={() => onNavigate("india")} className="text-xs text-orange-400 font-medium w-fit">
              Import CAS to get started →
            </button>
          </div>
        )}
      </div>

      <VDiv />

      {/* ── Overview ── */}
      <div data-card="overview" className="flex-[3] pl-8 flex flex-col gap-3 min-w-0">
        <ColLabel>Overview</ColLabel>

        <div className="flex flex-col gap-1.5">
          <div className="flex justify-between items-baseline">
            <span className="text-[11px]" style={{ color: "rgb(var(--fg) / 0.62)" }}>Gross Assets</span>
            <span className="text-sm font-bold text-fg num">{fmtUsd(grossUsd)}</span>
          </div>
          {hasLiabilities && (
            <div className="flex justify-between items-baseline">
              <span className="text-[11px]" style={{ color: "rgb(var(--fg) / 0.62)" }}>Liabilities</span>
              <span className="text-sm font-semibold num" style={{ color: "#f87171" }}>−{fmtUsd(liabilityUsd)}</span>
            </div>
          )}
          <div className="flex justify-between items-baseline pt-1.5" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
            <span className="text-[11px] font-semibold" style={{ color: "rgb(var(--fg) / 0.5)" }}>Net Worth</span>
            <span className="text-sm font-black text-fg num">{fmtUsd(combinedUsd)}</span>
          </div>
        </div>

        {grossUsd > 0 && (
          <div className="flex items-center gap-3 py-1">
            <AllocationDonut usPct={Math.round(usPct)} indiaPct={Math.round(indiaPct)} />
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "rgb(var(--accent) / 0.85)" }} />
                <span className="text-[11px] font-semibold text-indigo-300">{usPct.toFixed(0)}% US</span>
              </div>
              {indiaPct > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "rgba(249,115,22,0.75)" }} />
                  <span className="text-[11px] font-semibold text-orange-300">{indiaPct.toFixed(0)}% India</span>
                </div>
              )}
            </div>
          </div>
        )}

        {sortedLiabilities.length > 0 && (
          <div className="flex flex-col gap-1.5 pt-2" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
            {sortedLiabilities.slice(0, 3).map(l => (
              <div key={l.id} className="flex justify-between text-[11px]">
                <span className="truncate mr-2" style={{ color: "rgb(var(--fg) / 0.65)" }}>{l.name}</span>
                <span className="font-medium shrink-0" style={{ color: "#f87171" }}>
                  −{l.currency === "USD" ? fmtUsd(l.balance) : fmtInr(l.balance)}
                </span>
              </div>
            ))}
          </div>
        )}

        {fxRate && (
          <div className="flex justify-between text-[11px] mt-auto pt-2" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)", color: "rgb(var(--fg) / 0.5)" }}>
            <span>USD / INR</span>
            <span className="font-semibold" style={{ color: "rgb(var(--fg) / 0.7)" }}>₹{fxRate.toFixed(2)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── USTab ─────────────────────────────────────────────────────────────────────

function USTab({
  accountEntries, usTotal, topHoldings, holdingsWithCost,
  usCostBasis, usCurrentValue, usPnl, usPnlPct, hasUsPnlData,
  usData, assets, liabilitiesData, fxRate, onNavigate,
}: {
  accountEntries: [string, number][]; usTotal: number;
  topHoldings: import("../api/client").Holding[];
  holdingsWithCost: import("../api/client").Holding[];
  usCostBasis: number; usCurrentValue: number; usPnl: number; usPnlPct: string | null; hasUsPnlData: boolean;
  usData: NetWorthResponse | null; assets: ManualAsset[];
  liabilitiesData: LiabilitiesResponse | null; fxRate: number | null; onNavigate: (p: Page) => void;
}) {
  const fx = fxRate ?? 1;
  const usAssets = assets.filter(a => a.currency === "USD");
  const assetGrouped = ASSET_CATEGORIES.map(cat => {
    const items = usAssets.filter(a => a.category === cat.id);
    const total = items.reduce((s, a) => s + a.value, 0);
    return { ...cat, total };
  }).filter(g => g.total > 0);
  const assetTotal = assetGrouped.reduce((s, g) => s + g.total, 0);

  const usLiab = (liabilitiesData?.liabilities ?? []).filter(l => l.currency === "USD");
  const liabGrouped = LIABILITY_CATEGORIES.map(cat => {
    const items = usLiab.filter(l => l.category === cat.id);
    const total = items.reduce((s, l) => s + l.balance, 0);
    return { ...cat, total };
  }).filter(g => g.total > 0);
  const liabTotal = liabGrouped.reduce((s, g) => s + g.total, 0);

  return (
    <div className="flex flex-col gap-6">
      {/* Row 1 */}
      <div className="ow-stack flex gap-0">
        <div className="flex-1 pr-8 flex flex-col gap-2.5">
          <ColLabel>By Account Type</ColLabel>
          {accountEntries.length === 0 ? (
            <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.58)" }}>No data</p>
          ) : accountEntries.map(([type, val]) => {
            const pct = usTotal > 0 ? (val / usTotal) * 100 : 0;
            return (
              <div key={type}>
                <div className="flex justify-between text-[11px]">
                  <span className={`font-medium ${ACCOUNT_LABEL_COLORS[type] ?? "text-gray-400"}`}>{ACCOUNT_TYPE_LABELS[type] ?? type}</span>
                  <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{fmtUsd(val)} · {pct.toFixed(0)}%</span>
                </div>
                <Bar pct={pct} color={ACCOUNT_BAR_COLORS[type] ?? "bg-gray-500"} />
              </div>
            );
          })}
        </div>

        <VDiv />

        <div className="flex-1 px-4 md:px-8 flex flex-col gap-2.5">
          <ColLabel>Top Positions</ColLabel>
          {topHoldings.length === 0 ? (
            <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.58)" }}>No holdings</p>
          ) : topHoldings.map(h => {
            const pct = usTotal > 0 ? (h.value_usd / usTotal) * 100 : 0;
            return (
              <div key={h.id}>
                <div className="flex justify-between text-[11px]">
                  <span className="font-semibold text-fg">{h.ticker}</span>
                  <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{fmtUsd(h.value_usd)} · {pct.toFixed(0)}%</span>
                </div>
                <Bar pct={pct} color="bg-violet-500" />
              </div>
            );
          })}
        </div>

        <VDiv />

        <div className="flex-1 pl-8 flex flex-col gap-3">
          <ColLabel>Portfolio Return</ColLabel>
          {!hasUsPnlData ? (
            <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.58)" }}>Add avg cost to holdings to see P&amp;L.</p>
          ) : (
            <>
              <div>
                <p className="text-[10px] mb-1.5" style={{ color: "rgb(var(--fg) / 0.65)" }}>Total P&amp;L</p>
                <PnlBadge value={usPnl} pct={usPnlPct} />
              </div>
              <div className="flex flex-col gap-1.5 pt-2.5" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
                <div className="flex justify-between text-[11px]">
                  <span style={{ color: "rgb(var(--fg) / 0.62)" }}>Cost Basis</span>
                  <span className="font-medium text-fg/60">{fmtUsd(usCostBasis)}</span>
                </div>
                <div className="flex justify-between text-[11px]">
                  <span style={{ color: "rgb(var(--fg) / 0.62)" }}>Current Value</span>
                  <span className="font-medium text-fg/60">{fmtUsd(usCurrentValue)}</span>
                </div>
                <div className="flex justify-between text-[11px]">
                  <span style={{ color: "rgb(var(--fg) / 0.62)" }}>Tracked</span>
                  <span style={{ color: "rgb(var(--fg) / 0.62)" }}>{holdingsWithCost.length} / {usData?.holdings.length ?? 0}</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <HDivider />

      {/* Row 2 */}
      <div className="ow-stack flex gap-0">
        <div className="flex-1 pr-8 flex flex-col gap-2.5">
          <ColLabel action={
            <button onClick={() => onNavigate("us")} className="text-[10px] font-medium transition-colors" style={{ color: "rgb(var(--fg) / 0.45)" }}
              onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = "rgb(var(--accent-soft) / 0.6)"}
              onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.45)"}>
              Manage →
            </button>
          }>Other Assets (USD)</ColLabel>
          {assetGrouped.length === 0 ? (
            <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.58)" }}>No USD assets yet.</p>
          ) : (
            <>
              {assetGrouped.map(g => {
                const pct = assetTotal > 0 ? (g.total / assetTotal) * 100 : 0;
                return (
                  <div key={g.id}>
                    <div className="flex justify-between text-[11px]">
                      <span className={`font-medium flex items-center gap-1.5 ${g.color}`}><span>{g.emoji}</span>{g.label}</span>
                      <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{fmtUsd(g.total)}{fxRate ? ` · ${fmtInr(g.total * fx)}` : ""}</span>
                    </div>
                    <Bar pct={pct} color={g.bar} />
                  </div>
                );
              })}
              <div className="flex justify-between text-[11px] pt-2" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
                <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{assetGrouped.length} categories</span>
                <span className="font-semibold" style={{ color: "rgb(var(--fg) / 0.5)" }}>{fmtUsd(assetTotal)}</span>
              </div>
            </>
          )}
        </div>

        <VDiv />

        <div className="flex-1 pl-8 flex flex-col gap-2.5">
          <ColLabel action={
            <button onClick={() => onNavigate("us")} className="text-[10px] font-medium transition-colors" style={{ color: "rgb(var(--fg) / 0.45)" }}
              onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = "rgba(248,113,113,0.6)"}
              onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.45)"}>
              Manage →
            </button>
          }>Liabilities (USD)</ColLabel>
          {liabGrouped.length === 0 ? (
            <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.58)" }}>No USD liabilities.</p>
          ) : (
            <>
              {liabGrouped.map(g => {
                const pct = liabTotal > 0 ? (g.total / liabTotal) * 100 : 0;
                return (
                  <div key={g.id}>
                    <div className="flex justify-between text-[11px]">
                      <span className={`font-medium flex items-center gap-1.5 ${g.color}`}><span>{g.emoji}</span>{g.label}</span>
                      <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{fmtUsd(g.total)}</span>
                    </div>
                    <Bar pct={pct} color={g.bar} />
                  </div>
                );
              })}
              <div className="flex justify-between text-[11px] pt-2" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
                <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{liabGrouped.length} categories</span>
                <span className="font-semibold" style={{ color: "#f87171" }}>−{fmtUsd(liabTotal)}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── IndiaTab ──────────────────────────────────────────────────────────────────

function IndiaTab({
  mfPnl, eqPnl, totalIndiaPnl, hasIndia, mfHasPnlData, eqHasPnlData,
  assets, liabilitiesData, onNavigate,
}: {
  mfPnl: number; eqPnl: number; totalIndiaPnl: number; hasIndia: boolean;
  mfHasPnlData: boolean; eqHasPnlData: boolean;
  assets: ManualAsset[]; liabilitiesData: LiabilitiesResponse | null; onNavigate: (p: Page) => void;
}) {
  const indiaAssets = assets.filter(a => a.currency === "INR");
  const assetGrouped = ASSET_CATEGORIES.map(cat => {
    const total = indiaAssets.filter(a => a.category === cat.id).reduce((s, a) => s + a.value, 0);
    return { ...cat, total };
  }).filter(g => g.total > 0);
  const assetTotal = assetGrouped.reduce((s, g) => s + g.total, 0);

  const indiaLiab = (liabilitiesData?.liabilities ?? []).filter(l => l.currency === "INR");
  const liabGrouped = LIABILITY_CATEGORIES.map(cat => {
    const total = indiaLiab.filter(l => l.category === cat.id).reduce((s, l) => s + l.balance, 0);
    return { ...cat, total };
  }).filter(g => g.total > 0);
  const liabTotal = liabGrouped.reduce((s, g) => s + g.total, 0);

  return (
    <div className="ow-stack flex gap-0 min-h-0">
      <div className="flex-1 pr-8 flex flex-col gap-3">
        <ColLabel action={hasIndia ? (
          <button onClick={() => onNavigate("india")} className="text-[10px] font-medium" style={{ color: "rgb(var(--fg) / 0.45)" }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = "rgba(253,186,116,0.6)"}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.45)"}>
            View all →
          </button>
        ) : undefined}>India P&amp;L</ColLabel>

        {!hasIndia ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.58)" }}>No India holdings yet.</p>
            <button onClick={() => onNavigate("india")} className="text-xs text-orange-400 font-medium w-fit">Import CAS →</button>
          </div>
        ) : (
          <>
            <div>
              <p className="text-[10px] mb-1.5" style={{ color: "rgb(var(--fg) / 0.65)" }}>Overall</p>
              {(mfHasPnlData || eqHasPnlData)
                ? <PnlBadge value={totalIndiaPnl} currency="inr" />
                : <span className="text-xs" style={{ color: "rgb(var(--fg) / 0.45)" }}>— set avg cost to track</span>}
            </div>
            <div className="flex flex-col gap-1.5 pt-2.5" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
              <div className="flex justify-between items-center text-[11px]">
                <span style={{ color: "rgb(var(--fg) / 0.62)" }}>Mutual Funds</span>
                {mfHasPnlData
                  ? <PnlBadge value={mfPnl} currency="inr" />
                  : <span style={{ color: "rgb(var(--fg) / 0.45)" }}>—</span>}
              </div>
              <div className="flex justify-between items-center text-[11px]">
                <span style={{ color: "rgb(var(--fg) / 0.62)" }}>Demat Equity</span>
                {eqHasPnlData
                  ? <PnlBadge value={eqPnl} currency="inr" />
                  : <span style={{ color: "rgb(var(--fg) / 0.45)" }}>—</span>}
              </div>
            </div>
          </>
        )}
      </div>

      <VDiv />

      <div className="flex-1 px-4 md:px-8 flex flex-col gap-2.5">
        <ColLabel action={
          <button onClick={() => onNavigate("india")} className="text-[10px] font-medium" style={{ color: "rgb(var(--fg) / 0.45)" }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = "rgba(253,186,116,0.6)"}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.45)"}>
            Manage →
          </button>
        }>Other Assets (INR)</ColLabel>
        {assetGrouped.length === 0 ? (
          <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.58)" }}>No INR assets yet.</p>
        ) : (
          <>
            {assetGrouped.map(g => {
              const pct = assetTotal > 0 ? (g.total / assetTotal) * 100 : 0;
              return (
                <div key={g.id}>
                  <div className="flex justify-between text-[11px]">
                    <span className={`font-medium flex items-center gap-1.5 ${g.color}`}><span>{g.emoji}</span>{g.label}</span>
                    <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{pct.toFixed(0)}% · {fmtInr(g.total)}</span>
                  </div>
                  <Bar pct={pct} color={g.bar} />
                </div>
              );
            })}
            <div className="flex justify-between text-[11px] pt-2" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
              <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{assetGrouped.length} categories</span>
              <span className="font-semibold" style={{ color: "rgb(var(--fg) / 0.5)" }}>{fmtInr(assetTotal)}</span>
            </div>
          </>
        )}
      </div>

      <VDiv />

      <div className="flex-1 pl-8 flex flex-col gap-2.5">
        <ColLabel action={
          <button onClick={() => onNavigate("india")} className="text-[10px] font-medium" style={{ color: "rgb(var(--fg) / 0.45)" }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = "rgba(248,113,113,0.6)"}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.45)"}>
            Manage →
          </button>
        }>Liabilities (INR)</ColLabel>
        {liabGrouped.length === 0 ? (
          <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.58)" }}>No INR liabilities.</p>
        ) : (
          <>
            {liabGrouped.map(g => {
              const pct = liabTotal > 0 ? (g.total / liabTotal) * 100 : 0;
              return (
                <div key={g.id}>
                  <div className="flex justify-between text-[11px]">
                    <span className={`font-medium flex items-center gap-1.5 ${g.color}`}><span>{g.emoji}</span>{g.label}</span>
                    <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{pct.toFixed(0)}% · {fmtInr(g.total)}</span>
                  </div>
                  <Bar pct={pct} color={g.bar} />
                </div>
              );
            })}
            <div className="flex justify-between text-[11px] pt-2" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
              <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{liabGrouped.length} categories</span>
              <span className="font-semibold" style={{ color: "#f87171" }}>−{fmtInr(liabTotal)}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── InsightsTab ───────────────────────────────────────────────────────────────

function InsightsTab({
  usData, indiaData, assetsData, liabilitiesData, historyData, goalsData,
  fxRate, grossUsd, usTotalUsd, indiaTotalUsd, combinedUsd, onRefreshGoals,
}: {
  usData: NetWorthResponse | null; indiaData: IndiaNetWorthResponse | null;
  assetsData: AssetsResponse | null; liabilitiesData: LiabilitiesResponse | null;
  historyData: NetWorthSnapshot[]; goalsData: Goal[];
  fxRate: number | null; grossUsd: number; usTotalUsd: number;
  indiaTotalUsd: number; combinedUsd: number; onRefreshGoals: () => Promise<void>;
}) {
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<number | null>(null);
  const [goalForm, setGoalForm] = useState<GoalCreate>({ name: "", target_usd: 0 });
  const [savingGoal, setSavingGoal] = useState(false);

  function openAddGoal() {
    setEditingGoalId(null);
    setGoalForm({ name: "", target_usd: 0 });
    setShowGoalForm(true);
  }

  function openEditGoal(g: Goal) {
    setEditingGoalId(g.id);
    setGoalForm({ name: g.name, target_usd: g.target_usd, monthly_savings_usd: g.monthly_savings_usd ?? undefined });
    setShowGoalForm(true);
  }

  async function saveGoal() {
    if (!goalForm.name.trim() || goalForm.target_usd <= 0) return;
    setSavingGoal(true);
    try {
      if (editingGoalId !== null) {
        await api.updateGoal(editingGoalId, goalForm);
      } else {
        await api.createGoal(goalForm);
      }
      await onRefreshGoals();
      setShowGoalForm(false);
    } finally {
      setSavingGoal(false);
    }
  }

  async function deleteGoal(id: number) {
    if (!confirm("Delete this goal?")) return;
    await api.deleteGoal(id);
    await onRefreshGoals();
  }
  const fx = fxRate ?? 1;
  const allAssets = assetsData?.assets ?? [];
  const usHoldings = usData?.holdings ?? [];

  const usLiquidUsd = usHoldings.filter(h => h.account_type === "taxable").reduce((s, h) => s + h.value_usd, 0);
  const indiaMfEqUsd = (indiaData?.total_inr ?? 0) / fx;
  const cashUsd = allAssets.filter(a => a.category === "cash").reduce((s, a) => s + (a.currency === "USD" ? a.value : a.value / fx), 0);
  const goldUsd = allAssets.filter(a => a.category === "gold").reduce((s, a) => s + (a.currency === "USD" ? a.value : a.value / fx), 0);
  const liquidTotal = usLiquidUsd + indiaMfEqUsd + cashUsd + goldUsd;
  const retirementUsd = usHoldings.filter(h => ["roth_ira", "ira", "401k", "hsa"].includes(h.account_type)).reduce((s, h) => s + h.value_usd, 0);
  const illiquidUsd = allAssets.filter(a => ["real_estate", "ppf", "epf", "nps"].includes(a.category)).reduce((s, a) => s + (a.currency === "USD" ? a.value : a.value / fx), 0);
  const liquidPct = grossUsd > 0 ? (liquidTotal / grossUsd) * 100 : 0;
  const semiPct   = grossUsd > 0 ? (retirementUsd / grossUsd) * 100 : 0;
  const illiqPct  = grossUsd > 0 ? (illiquidUsd / grossUsd) * 100 : 0;

  let cagr: number | null = null;
  let monthlyGrowth: number | null = null;
  let monthlyRate: number | null = null;
  if (historyData.length >= 2) {
    const first = historyData[0];
    const last  = historyData[historyData.length - 1];
    const years = (new Date(last.date + "T00:00:00").getTime() - new Date(first.date + "T00:00:00").getTime()) / (365.25 * 86400_000);
    if (years >= 0.25 && first.total_usd > 0) {
      cagr = (Math.pow(last.total_usd / first.total_usd, 1 / years) - 1) * 100;
      monthlyRate = Math.pow(1 + cagr / 100, 1 / 12) - 1;
    }
    const oneMonthAgo = new Date(Date.now() - 30 * 86400_000);
    const mSnap = [...historyData].reverse().find(s => new Date(s.date + "T00:00:00") <= oneMonthAgo);
    if (mSnap && mSnap.total_usd > 0) {
      monthlyGrowth = ((last.total_usd - mSnap.total_usd) / mSnap.total_usd) * 100;
    }
  }

  const taxAdvPct = usTotalUsd > 0 ? (retirementUsd / usTotalUsd) * 100 : 0;
  const topHolding = grossUsd > 0 && usHoldings.length > 0 ? [...usHoldings].sort((a, b) => b.value_usd - a.value_usd)[0] : null;
  const topHoldPct = topHolding && grossUsd > 0 ? (topHolding.value_usd / grossUsd) * 100 : 0;
  const hasBothMarkets = indiaTotalUsd > 0 && usTotalUsd > 0;
  const primaryGoal = goalsData[0];
  const goalProgressPct = primaryGoal && combinedUsd > 0 ? Math.min(100, (combinedUsd / primaryGoal.target_usd) * 100) : null;

  const liqScore  = liquidPct > 40 ? 25 : liquidPct > 25 ? 20 : liquidPct > 12 ? 14 : 8;
  const divScore  = hasBothMarkets ? (topHoldPct < 10 ? 25 : topHoldPct < 20 ? 18 : 12) : (topHoldPct < 10 ? 17 : topHoldPct < 20 ? 12 : 8);
  const taxScore  = taxAdvPct > 60 ? 25 : taxAdvPct > 40 ? 20 : taxAdvPct > 20 ? 14 : taxAdvPct > 0 ? 8 : 12;
  const goalScore = goalProgressPct !== null ? (goalProgressPct > 75 ? 25 : goalProgressPct > 50 ? 20 : goalProgressPct > 25 ? 14 : 8) : 12;
  const healthScore = Math.min(100, liqScore + divScore + taxScore + goalScore);
  const healthColor = healthScore >= 80 ? "#10b981" : healthScore >= 60 ? "#f59e0b" : "#ef4444";
  const healthLabel = healthScore >= 80 ? "Excellent" : healthScore >= 60 ? "Good" : "Needs attention";

  const circ = 2 * Math.PI * 22;
  const arc  = (healthScore / 100) * circ;

  const subScores = [
    { label: "Liquidity",       score: liqScore,  max: 25, hint: `${liquidPct.toFixed(0)}% quick-access` },
    { label: "Diversification", score: divScore,  max: 25, hint: hasBothMarkets ? "US + India" : "Single market" },
    { label: "Tax Efficiency",  score: taxScore,  max: 25, hint: `${taxAdvPct.toFixed(0)}% tax-advantaged` },
    { label: "Goals",           score: goalScore, max: 25, hint: goalProgressPct !== null ? `${goalProgressPct.toFixed(0)}% toward goal` : "No goals set" },
  ];

  const fmtUsdC = (v: number) => {
    if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
    if (v >= 1_000) return `$${(v / 1_000).toFixed(0)}K`;
    return `$${v.toFixed(0)}`;
  };

  return (
    <div className="flex flex-col gap-0 min-h-0">
      <AllocationChart
        usData={usData} indiaData={indiaData}
        assetsData={assetsData} liabilitiesData={liabilitiesData}
        fxRate={fxRate}
      />
      <div className="ow-stack flex gap-0 min-h-0">
      {/* Portfolio Health */}
      <div className="flex-1 pr-8 flex flex-col gap-3">
        <ColLabel>Portfolio Health</ColLabel>
        <div className="flex items-center gap-4">
          <svg width="56" height="56" viewBox="0 0 52 52" className="shrink-0">
            <circle cx="26" cy="26" r="22" fill="none" strokeWidth="4" style={{ stroke: "rgb(var(--fg) / 0.07)" }} />
            <circle cx="26" cy="26" r="22" fill="none" stroke={healthColor} strokeWidth="4"
              strokeDasharray={`${arc} ${circ}`} strokeLinecap="round"
              transform="rotate(-90 26 26)" style={{ transition: "stroke-dasharray 1s ease-out" }} />
            <text x="26" y="30" textAnchor="middle" fontSize="11" fontWeight="800" fill={healthColor} fontFamily="system-ui">{healthScore}</text>
          </svg>
          <div>
            <p className="text-2xl font-black text-fg">{healthScore}<span className="text-xs font-normal ml-0.5" style={{ color: "rgb(var(--fg) / 0.65)" }}>/100</span></p>
            <p className="text-[11px] font-semibold mt-0.5" style={{ color: healthColor }}>{healthLabel}</p>
          </div>
        </div>
        <div className="flex flex-col gap-2.5 pt-1">
          {subScores.map(({ label, score, max, hint }) => {
            const pct = (score / max) * 100;
            const c = pct >= 80 ? "bg-emerald-400" : pct >= 56 ? "bg-amber-400" : "bg-red-400";
            return (
              <div key={label}>
                <div className="flex justify-between text-[11px] mb-0.5">
                  <span className="font-medium" style={{ color: "rgb(var(--fg) / 0.6)" }}>{label}</span>
                  <span style={{ color: "rgb(var(--fg) / 0.65)" }}>{hint}</span>
                </div>
                <Bar pct={pct} color={c} />
              </div>
            );
          })}
        </div>
      </div>

      <VDiv />

      {/* Liquidity Map */}
      <div className="flex-1 px-4 md:px-8 flex flex-col gap-3">
        <ColLabel>Liquidity Map</ColLabel>
        {grossUsd > 0 && (
          <div className="h-2.5 flex rounded-full overflow-hidden gap-px">
            {liquidPct > 0 && <div className="bg-emerald-400 rounded-l-full" style={{ width: `${liquidPct}%`, transition: "width 0.7s ease" }} />}
            {semiPct > 0 && <div className="bg-amber-400" style={{ width: `${semiPct}%`, transition: "width 0.7s ease" }} />}
            {illiqPct > 0 && <div className="bg-red-400 rounded-r-full" style={{ width: `${illiqPct}%`, transition: "width 0.7s ease" }} />}
            {(100 - liquidPct - semiPct - illiqPct) > 0 && <div className="flex-1 rounded-r-full" style={{ background: "rgb(var(--fg) / 0.07)" }} />}
          </div>
        )}
        <div className="flex flex-col gap-3">
          {[
            { label: "Liquid",       sub: "Stocks, MF, cash, gold",        value: liquidTotal,   pct: liquidPct, color: "#10b981" },
            { label: "Semi-liquid",  sub: "Retirement accounts",            value: retirementUsd, pct: semiPct,   color: "#f59e0b" },
            { label: "Illiquid",     sub: "Real estate, PPF, EPF, NPS",    value: illiquidUsd,   pct: illiqPct,  color: "#ef4444" },
          ].map(({ label, sub, value, pct, color }) => (
            <div key={label} className="flex gap-2.5 items-start">
              <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: color }} />
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-baseline">
                  <span className="text-[11px] font-bold" style={{ color: "rgb(var(--fg) / 0.6)" }}>{label}</span>
                  <span className="text-[11px] font-bold text-fg num">{fmtUsdC(value)} <span style={{ color: "rgb(var(--fg) / 0.58)", fontWeight: 400 }}>{pct.toFixed(0)}%</span></span>
                </div>
                <p className="text-[10px]" style={{ color: "rgb(var(--fg) / 0.65)" }}>{sub}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <VDiv />

      {/* Goals & Growth */}
      <div className="flex-1 pl-8 flex flex-col gap-3">
        <ColLabel action={
          <button onClick={openAddGoal} className="text-[10px] font-medium transition-colors"
            style={{ color: "rgb(var(--fg) / 0.45)" }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = "rgba(167,139,250,0.8)"}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.45)"}>
            + Add
          </button>
        }>Goals &amp; Growth</ColLabel>

        {(cagr !== null || monthlyGrowth !== null) && (
          <div className="flex gap-3">
            {cagr !== null && (
              <div className="flex-1 py-2.5 text-center rounded-lg" style={{ background: "rgb(var(--fg) / 0.04)", border: "1px solid rgb(var(--fg) / 0.07)" }}>
                <p className={`text-lg font-black num leading-none ${cagr >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {cagr >= 0 ? "+" : ""}{cagr.toFixed(1)}%
                </p>
                <p className="text-[9px] uppercase tracking-wider mt-1" style={{ color: "rgb(var(--fg) / 0.65)" }}>CAGR</p>
              </div>
            )}
            {monthlyGrowth !== null && (
              <div className="flex-1 py-2.5 text-center rounded-lg" style={{ background: "rgb(var(--fg) / 0.04)", border: "1px solid rgb(var(--fg) / 0.07)" }}>
                <p className={`text-lg font-black num leading-none ${monthlyGrowth >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {monthlyGrowth >= 0 ? "+" : ""}{monthlyGrowth.toFixed(1)}%
                </p>
                <p className="text-[9px] uppercase tracking-wider mt-1" style={{ color: "rgb(var(--fg) / 0.65)" }}>30-day</p>
              </div>
            )}
          </div>
        )}

        {showGoalForm && (
          <div className="rounded-xl p-3 flex flex-col gap-2.5" style={{ background: "rgb(var(--fg) / 0.04)", border: "1px solid rgb(var(--fg) / 0.1)" }}>
            <input
              type="text"
              value={goalForm.name}
              onChange={e => setGoalForm(f => ({ ...f, name: e.target.value }))}
              placeholder="Goal name (e.g. FIRE, House)"
              className="w-full text-sm text-fg bg-transparent focus:outline-none placeholder-white/30"
              style={{ borderBottom: "1px solid rgb(var(--fg) / 0.1)", paddingBottom: "5px" }}
            />
            <div className="flex gap-2">
              <input
                type="number" min={0}
                value={goalForm.target_usd || ""}
                onChange={e => setGoalForm(f => ({ ...f, target_usd: parseFloat(e.target.value) || 0 }))}
                placeholder="Target ($)"
                className="flex-1 text-xs text-fg bg-transparent focus:outline-none placeholder-white/30"
                style={{ borderBottom: "1px solid rgb(var(--fg) / 0.08)", paddingBottom: "4px" }}
              />
              <input
                type="number" min={0}
                value={goalForm.monthly_savings_usd ?? ""}
                onChange={e => setGoalForm(f => ({ ...f, monthly_savings_usd: e.target.value ? parseFloat(e.target.value) : undefined }))}
                placeholder="Monthly ($)"
                className="flex-1 text-xs text-fg bg-transparent focus:outline-none placeholder-white/30"
                style={{ borderBottom: "1px solid rgb(var(--fg) / 0.08)", paddingBottom: "4px" }}
              />
            </div>
            <div className="flex gap-2">
              <button
                onClick={saveGoal}
                disabled={savingGoal || !goalForm.name.trim() || goalForm.target_usd <= 0}
                className="flex-1 text-xs font-medium rounded-lg py-1.5 text-fg disabled:opacity-40 transition-colors"
                style={{ background: "rgba(139,92,246,0.7)" }}
              >
                {savingGoal ? "Saving…" : editingGoalId !== null ? "Update" : "Add Goal"}
              </button>
              <button
                onClick={() => setShowGoalForm(false)}
                className="px-3 text-xs rounded-lg py-1.5 transition-colors"
                style={{ color: "rgb(var(--fg) / 0.55)", border: "1px solid rgb(var(--fg) / 0.1)" }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {goalsData.length === 0 && !showGoalForm ? (
          <div className="py-4 text-center rounded-lg" style={{ border: "1px dashed rgb(var(--fg) / 0.08)" }}>
            <p className="text-xs" style={{ color: "rgb(var(--fg) / 0.58)" }}>No goals set yet</p>
            <button onClick={openAddGoal} className="text-[11px] mt-1 text-violet-400 hover:text-violet-300 transition-colors">
              + Add your first goal
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3.5">
            {goalsData.slice(0, 3).map(g => {
              const pct = Math.min(100, combinedUsd > 0 ? (combinedUsd / g.target_usd) * 100 : 0);
              let monthsLabel: string | null = null;
              if (monthlyRate !== null && monthlyRate > 0 && pct < 100 && combinedUsd > 0) {
                const n = Math.ceil(Math.log(g.target_usd / combinedUsd) / Math.log(1 + monthlyRate));
                if (n > 0 && n < 240) monthsLabel = n < 12 ? `${n}mo` : `${(n / 12).toFixed(1)}yr`;
              }
              return (
                <div key={g.id} className="group">
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="font-medium truncate mr-2" style={{ color: "rgb(var(--fg) / 0.6)" }}>{g.name}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {monthsLabel && <span className="text-[10px] font-bold text-violet-400">~{monthsLabel}</span>}
                      <span style={{ color: "rgb(var(--fg) / 0.58)" }}>{pct.toFixed(0)}%</span>
                      <button onClick={() => openEditGoal(g)} className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded"
                        style={{ color: "rgb(var(--fg) / 0.45)" }} title="Edit">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                      <button onClick={() => deleteGoal(g.id)} className="opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded"
                        style={{ color: "rgba(248,113,113,0.7)" }} title="Delete">
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          <path d="M10 11v6M14 11v6" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  <div className="h-1 rounded-full overflow-hidden mb-1" style={{ background: "rgb(var(--fg) / 0.07)" }}>
                    <div className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-400" : "bg-violet-500"}`} style={{ width: `${pct}%`, transition: "width 0.7s ease" }} />
                  </div>
                  <div className="flex justify-between text-[10px]" style={{ color: "rgb(var(--fg) / 0.65)" }}>
                    <span className="num">{fmtUsd(combinedUsd)}</span>
                    <span className="num">{fmtUsd(g.target_usd)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {goalsData.length > 0 && <FireWhatIf goal={goalsData[0]} current={combinedUsd} />}
      </div>
      </div>
    </div>
  );
}

// ── FIRE what-if ──────────────────────────────────────────────────────────────

function monthsTo(target: number, start: number, monthly: number, annualRet: number): number | null {
  if (start >= target) return 0;
  const r = Math.pow(1 + annualRet, 1 / 12) - 1;
  let bal = start;
  for (let m = 1; m <= 600; m++) {
    bal = bal * (1 + r) + monthly;
    if (bal >= target) return m;
  }
  return null;
}

function FireWhatIf({ goal, current }: { goal: Goal; current: number }) {
  const [extra, setExtra] = useState(0);
  const [ret, setRet] = useState(7);
  const base = goal.monthly_savings_usd ?? 0;
  const baseM = monthsTo(goal.target_usd, current, base, ret / 100);
  const newM = monthsTo(goal.target_usd, current, base + extra, ret / 100);
  const label = (m: number | null) => (m === null ? "50+ yrs" : m === 0 ? "reached" : m < 12 ? `${m} mo` : `${(m / 12).toFixed(1)} yrs`);
  const when = (m: number | null) => (m === null ? "" : new Date(Date.now() + m * 30.44 * 86400_000).toLocaleDateString("en-US", { month: "short", year: "numeric" }));
  const saved = baseM !== null && newM !== null ? baseM - newM : null;
  return (
    <div className="mt-4 rounded-xl p-3" style={{ background: "rgb(var(--fg) / 0.04)", border: "1px solid rgb(var(--fg) / 0.08)" }}>
      <p className="text-[10px] font-bold uppercase tracking-widest mb-2.5" style={{ color: "rgb(var(--fg) / 0.5)" }}>What if · {goal.name}</p>
      <label className="flex items-center justify-between text-[11px] mb-1" style={{ color: "rgb(var(--fg) / 0.65)" }}>
        <span>Save extra / month</span><span className="num font-semibold" style={{ color: "rgb(var(--fg) / 0.9)" }}>+{fmtUsd(extra)}</span>
      </label>
      <input type="range" min={0} max={10000} step={250} value={extra} onChange={(e) => setExtra(Number(e.target.value))} aria-label="Extra monthly savings" className="w-full accent-indigo-500 mb-2" />
      <label className="flex items-center justify-between text-[11px] mb-1" style={{ color: "rgb(var(--fg) / 0.65)" }}>
        <span>Expected return / yr</span><span className="font-semibold" style={{ color: "rgb(var(--fg) / 0.9)" }}>{ret}%</span>
      </label>
      <input type="range" min={0} max={15} step={0.5} value={ret} onChange={(e) => setRet(Number(e.target.value))} aria-label="Expected annual return" className="w-full accent-indigo-500" />
      <div className="mt-3 flex items-end justify-between">
        <div>
          <p className="text-[10px]" style={{ color: "rgb(var(--fg) / 0.5)" }}>Reach {fmtUsd(goal.target_usd)}</p>
          <p className="text-lg font-black num" style={{ color: "rgb(var(--fg))" }}>{label(newM)} <span className="text-[11px] font-medium" style={{ color: "rgb(var(--fg) / 0.5)" }}>{when(newM)}</span></p>
        </div>
        {saved !== null && saved > 0 && (
          <span className="text-[11px] font-bold rounded px-2 py-1" style={{ background: "rgba(16,185,129,0.12)", color: "#34d399" }}>
            {saved >= 12 ? `${(saved / 12).toFixed(1)} yrs` : `${saved} mo`} sooner
          </span>
        )}
      </div>
      {base === 0 && <p className="text-[10px] mt-1.5" style={{ color: "rgb(var(--fg) / 0.4)" }}>Tip: set a monthly savings amount on the goal for a better baseline.</p>}
    </div>
  );
}

// ── main export ───────────────────────────────────────────────────────────────

export default function Overview({ usData, indiaData, assetsData, liabilitiesData, historyData, goalsData, fxRate, onNavigate, onRefreshGoals }: Props) {
  const [activeTab, setActiveTab] = useState<TabId>("summary");
  const [period, setPeriod] = useState<Period>("ALL");
  const isLoading = usData === null && indiaData === null;

  const filteredHistory = useMemo(() => {
    if (period === "ALL") return historyData;
    const days = { "1M": 30, "3M": 90, "6M": 180, "1Y": 365 }[period];
    const cutoff = new Date(Date.now() - days * 86400_000);
    const filtered = historyData.filter(s => new Date(s.date + "T00:00:00") >= cutoff);
    return filtered.length >= 2 ? filtered : historyData.slice(-2);
  }, [historyData, period]);

  const assets = assetsData?.assets ?? [];
  const fx = fxRate ?? 1;
  const usdManualTotal = assets.filter(a => a.currency === "USD").reduce((s, a) => s + a.value, 0);
  const inrManualTotal = assets.filter(a => a.currency === "INR").reduce((s, a) => s + a.value, 0);

  const usTotalUsd    = (usData?.total_usd ?? 0) + usdManualTotal;
  const indiaTotalUsd = (indiaData?.total_usd ?? 0) + inrManualTotal / fx;
  const usTotalInr    = (usData?.total_inr ?? 0) + usdManualTotal * fx;
  const indiaTotalInr = (indiaData?.total_inr ?? 0) + inrManualTotal;

  const grossUsd    = usTotalUsd + indiaTotalUsd;
  const grossInr    = usTotalInr + indiaTotalInr;
  const liabilityUsd = (liabilitiesData?.total_usd ?? 0) + (liabilitiesData?.total_inr ?? 0) / fx;
  const liabilityInr = (liabilitiesData?.total_usd ?? 0) * fx + (liabilitiesData?.total_inr ?? 0);
  const hasLiabilities = liabilityUsd > 0;
  const combinedUsd = grossUsd - liabilityUsd;
  const combinedInr = grossInr - liabilityInr;
  const animatedUsd = useCountUp(combinedUsd);

  const usPct    = grossUsd > 0 ? (usTotalUsd / grossUsd) * 100 : 0;
  const indiaPct = grossUsd > 0 ? (indiaTotalUsd / grossUsd) * 100 : 0;

  const accountTotals = usData?.holdings.reduce<Record<string, number>>((acc, h) => {
    acc[h.account_type] = (acc[h.account_type] ?? 0) + h.value_usd;
    return acc;
  }, {}) ?? {};
  const accountEntries = Object.entries(accountTotals).sort((a, b) => b[1] - a[1]);
  const usTotal = usData?.total_usd ?? 0;
  const topHoldings = [...(usData?.holdings ?? [])].sort((a, b) => b.value_usd - a.value_usd).slice(0, 5);

  const mfPnl = indiaData?.mf_holdings.reduce((s, h) => s + (h.pnl_inr ?? 0), 0) ?? 0;
  const eqPnl = indiaData?.equity_holdings.reduce((s, h) => s + (h.pnl_inr ?? 0), 0) ?? 0;
  const mfHasPnlData = indiaData?.mf_holdings.some(h => h.pnl_inr !== null) ?? false;
  const eqHasPnlData = indiaData?.equity_holdings.some(h => h.pnl_inr !== null) ?? false;
  const hasIndia = (indiaData?.mf_holdings.length ?? 0) + (indiaData?.equity_holdings.length ?? 0) > 0;

  const holdingsWithCost = (usData?.holdings ?? []).filter(h => h.avg_cost_usd != null && h.avg_cost_usd > 0);
  const usCostBasis    = holdingsWithCost.reduce((s, h) => s + h.avg_cost_usd! * h.quantity, 0);
  const usCurrentValue = holdingsWithCost.reduce((s, h) => s + h.value_usd, 0);
  const usPnl          = usCurrentValue - usCostBasis;
  const usPnlPct       = usCostBasis > 0 ? ((usPnl / usCostBasis) * 100).toFixed(1) : null;
  const hasUsPnlData   = holdingsWithCost.length > 0;

  const [heroCur, setHeroCur] = useState<"usd" | "inr">(() => { try { return localStorage.getItem("ow_hero_cur") === "inr" ? "inr" : "usd"; } catch { return "usd"; } });
  const setCur = (c: "usd" | "inr") => { setHeroCur(c); try { localStorage.setItem("ow_hero_cur", c); } catch { /* ignore */ } };
  const showInr = heroCur === "inr" && !!fxRate;

  const heroFirst     = filteredHistory[0]?.total_usd ?? 0;
  const heroLast      = filteredHistory[filteredHistory.length - 1]?.total_usd ?? 0;
  const heroChange    = filteredHistory.length >= 2 ? heroLast - heroFirst : null;
  const heroChangePct = heroChange !== null && heroFirst > 0 ? ((heroChange / heroFirst) * 100).toFixed(1) : null;
  const heroPositive  = (heroChange ?? 0) >= 0;

  const periodChips = (() => {
    if (historyData.length < 2) return [];
    const last = historyData[historyData.length - 1];
    return (["1W", "1M", "3M"] as const).map(label => {
      const days = label === "1W" ? 7 : label === "1M" ? 30 : 90;
      const cutoff = new Date(Date.now() - days * 86400_000);
      const snap = [...historyData].reverse().find(s => new Date(s.date + "T00:00:00") <= cutoff);
      if (!snap || snap.total_usd === 0 || snap.date === last.date) return null;
      return { label, r: ((last.total_usd - snap.total_usd) / snap.total_usd) * 100 };
    }).filter(Boolean) as { label: string; r: number }[];
  })();

  return (
    <div className="ow-overview flex flex-col" style={{ height: "calc(100vh - 48px)" }}>

      {/* ── Hero ── */}
      <div className="shrink-0 px-4 md:px-8 pt-5 pb-3" style={{ borderBottom: "1px solid rgb(var(--fg) / 0.07)" }}>
        <div className="flex items-start justify-between flex-wrap gap-y-2 mb-3">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <p className="text-[9px] font-bold uppercase tracking-[0.22em]" style={{ color: "rgb(var(--fg) / 0.45)" }}>Net Worth</p>
              {fxRate && (
                <div className="flex rounded-md overflow-hidden" role="group" aria-label="Display currency" style={{ background: "rgb(var(--fg) / 0.06)" }}>
                  {(["usd", "inr"] as const).map((c) => (
                    <button key={c} onClick={() => setCur(c)} aria-pressed={heroCur === c} className="px-2 py-0.5 text-[10px] font-bold transition-colors"
                      style={{ background: heroCur === c ? "rgb(var(--accent) / 0.85)" : "transparent", color: heroCur === c ? "#fff" : "rgb(var(--fg) / 0.5)" }}>
                      {c === "usd" ? "$ USD" : "₹ INR"}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {isLoading ? (
              <div className="h-12 w-48 rounded-lg animate-pulse" style={{ background: "rgb(var(--fg) / 0.05)" }} />
            ) : (
              <p className="text-5xl font-black tracking-tighter num leading-none"
                style={{ background: "linear-gradient(135deg, rgb(var(--fg)) 0%, rgb(var(--fg)) 55%, rgb(var(--accent-soft)) 100%)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
                {showInr ? fmtInr(animatedUsd * (fxRate as number)) : fmtUsd(animatedUsd)}
              </p>
            )}

            {!isLoading && (
              <div className="flex items-center flex-wrap gap-x-4 gap-y-1 mt-2">
                {combinedInr > 0 && (
                  <span className="text-sm num" style={{ color: "rgb(var(--fg) / 0.65)" }}>{showInr ? fmtUsd(combinedUsd) : fmtInr(combinedInr)}</span>
                )}
                {fxRate && (
                  <span className="text-xs" style={{ color: "rgb(var(--fg) / 0.45)" }}>₹{fxRate.toFixed(2)}/USD</span>
                )}
                {hasLiabilities && (
                  <span className="text-xs" style={{ color: "rgb(var(--fg) / 0.45)" }}>
                    Gross <span style={{ color: "rgb(var(--fg) / 0.4)" }} className="font-medium">{fmtUsd(grossUsd)}</span>
                  </span>
                )}
                {heroChange !== null && (
                  <span
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold"
                    style={{ background: heroPositive ? "rgba(16,185,129,0.1)" : "rgba(239,68,68,0.1)", color: heroPositive ? "#34d399" : "#f87171" }}
                  >
                    {heroPositive ? "▲" : "▼"} {fmtUsd(Math.abs(heroChange))}
                    {heroChangePct && ` (${Math.abs(Number(heroChangePct))}%)`}
                  </span>
                )}
                {periodChips.map(({ label, r }) => (
                  <div key={label} className="flex items-center gap-1 rounded px-1.5 py-0.5" style={{ background: "rgb(var(--fg) / 0.05)" }}>
                    <span className="text-[9px] font-bold" style={{ color: "rgb(var(--fg) / 0.45)" }}>{label}</span>
                    <span className="text-[10px] font-bold" style={{ color: r >= 0 ? "#34d399" : "#f87171" }}>
                      {r >= 0 ? "+" : ""}{r.toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Period selector */}
          <div className="flex items-center gap-0.5 mt-1 shrink-0">
            {(["1M", "3M", "6M", "1Y", "ALL"] as Period[]).map(p => (
              <button
                key={p}
                onClick={() => setPeriod(p)}
                className="px-2 py-1 text-[10px] font-bold rounded transition-all"
                style={{
                  background: period === p ? "rgb(var(--fg) / 0.12)" : "transparent",
                  color: period === p ? "rgb(var(--fg) / 0.9)" : "rgb(var(--fg) / 0.5)",
                }}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <NetWorthChart snapshots={filteredHistory} height={72} dark hideBadge />
      </div>

      {/* ── Tab bar ── underline style */}
      <div className="shrink-0 flex items-end px-4 md:px-8 gap-0" style={{ borderBottom: "1px solid rgb(var(--fg) / 0.07)" }}>
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className="relative px-4 h-10 text-sm font-semibold transition-all"
            style={{ color: activeTab === t.id ? "rgb(var(--fg) / 0.9)" : "rgb(var(--fg) / 0.58)" }}
            onMouseEnter={e => { if (activeTab !== t.id) (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.6)"; }}
            onMouseLeave={e => { if (activeTab !== t.id) (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.58)"; }}
          >
            {t.label}
            {activeTab === t.id && (
              <span
                className="absolute bottom-0 left-2 right-2 h-0.5 rounded-t-sm"
                style={{ background: "rgb(var(--accent) / 0.8)" }}
              />
            )}
          </button>
        ))}
        {activeTab === "summary" && <CustomizeMenu />}
      </div>

      {/* ── Tab content ── fills remaining space */}
      <div className="ow-tabcontent flex-1 overflow-y-auto px-4 md:px-8 py-5">
        {isLoading ? (
          <div className="flex gap-0 h-40">
            {[0, 1, 2].map(i => (
              <div key={i} className={`flex-1 ${i > 0 ? "pl-8" : ""} ${i < 2 ? "pr-8" : ""}`}>
                <div className="h-3 w-20 rounded animate-pulse mb-4" style={{ background: "rgb(var(--fg) / 0.06)" }} />
                <div className="h-8 w-32 rounded animate-pulse mb-3" style={{ background: "rgb(var(--fg) / 0.06)" }} />
                {[0, 1, 2].map(j => (
                  <div key={j} className="h-2 rounded animate-pulse mb-2" style={{ background: "rgb(var(--fg) / 0.04)", width: `${75 - j * 12}%` }} />
                ))}
              </div>
            ))}
          </div>
        ) : (
          <div key={activeTab} className="animate-tab-in h-full">
            {activeTab === "summary" && (
              <SummaryTab
                usTotalUsd={usTotalUsd} usTotalInr={usTotalInr}
                indiaTotalInr={indiaTotalInr} indiaTotalUsd={indiaTotalUsd}
                accountEntries={accountEntries} indiaData={indiaData}
                inrManualTotal={inrManualTotal} hasIndia={hasIndia}
                liabilitiesData={liabilitiesData} liabilityUsd={liabilityUsd}
                historyData={historyData} combinedUsd={combinedUsd} grossUsd={grossUsd}
                usPct={usPct} indiaPct={indiaPct} fxRate={fxRate} hasLiabilities={hasLiabilities}
                usHoldingsCount={usData?.holdings.length ?? 0} onNavigate={onNavigate}
              />
            )}
            {activeTab === "us" && (
              <USTab
                accountEntries={accountEntries} usTotal={usTotal} topHoldings={topHoldings}
                holdingsWithCost={holdingsWithCost} usCostBasis={usCostBasis}
                usCurrentValue={usCurrentValue} usPnl={usPnl} usPnlPct={usPnlPct}
                hasUsPnlData={hasUsPnlData} usData={usData}
                assets={assets} liabilitiesData={liabilitiesData} fxRate={fxRate} onNavigate={onNavigate}
              />
            )}
            {activeTab === "india" && (
              <IndiaTab
                mfPnl={mfPnl} eqPnl={eqPnl} totalIndiaPnl={mfPnl + eqPnl}
                hasIndia={hasIndia} mfHasPnlData={mfHasPnlData} eqHasPnlData={eqHasPnlData}
                assets={assets} liabilitiesData={liabilitiesData} onNavigate={onNavigate}
              />
            )}
            {activeTab === "insights" && (
              <InsightsTab
                usData={usData} indiaData={indiaData}
                assetsData={assetsData} liabilitiesData={liabilitiesData}
                historyData={historyData} goalsData={goalsData}
                fxRate={fxRate} grossUsd={grossUsd}
                usTotalUsd={usTotalUsd} indiaTotalUsd={indiaTotalUsd} combinedUsd={combinedUsd}
                onRefreshGoals={onRefreshGoals}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
