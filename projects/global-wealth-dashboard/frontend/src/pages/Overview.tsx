import { useEffect, useMemo, useState } from "react";
import { api, AssetsResponse, CashFlow, Forecast, Goal, GoalCreate, IndiaNetWorthResponse, LiabilitiesResponse, ManualAsset, NetWorthResponse, NetWorthSnapshot } from "../api/client";
import { Page } from "../App";
import AllocationChart from "../components/AllocationChart";
import CustomizeMenu from "../components/CustomizeMenu";
import PerformanceTab from "../components/PerformanceTab";
import NetWorthChart from "../components/NetWorthChart";
import { useCountUp } from "../hooks/useCountUp";
import { altFromInr, compactMain, fmtAlt, fmtMain, fmtNative, fromInr, timeAgo } from "../lib/money";
import type { Alert } from "../lib/alerts";

interface Props {
  alerts?: Alert[];
  onOpenAlert?: (a: Alert) => void;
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

type Period = "1W" | "1M" | "3M" | "6M" | "1Y" | "ALL";
import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPE_BAR as ACCOUNT_BAR_COLORS, ACCOUNT_TYPE_TEXT as ACCOUNT_LABEL_COLORS } from "../lib/accountTypes";
type TabId = "summary" | "us" | "india" | "insights" | "performance";

// ── formatters ────────────────────────────────────────────────────────────────


// ── constants ─────────────────────────────────────────────────────────────────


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
  { id: "us",       label: "US summary"    },
  { id: "india",    label: "India summary" },
  { id: "insights", label: "Insights" },
  { id: "performance", label: "Performance" },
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
  const fmt = currency === "inr" ? fromInr(Math.abs(value)) : fmtMain(Math.abs(value));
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
      <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: "rgb(var(--fg) / 0.55)" }}>
        {children}
      </p>
      {action}
    </div>
  );
}

const PANEL_STYLE = { background: "rgb(var(--fg) / 0.035)", border: "1px solid rgb(var(--fg) / 0.09)" };

/** A rounded card, the container for each block on the Summary / US / India tabs. */
function Panel({ children, className = "", ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={`rounded-2xl p-5 min-w-0 ${className}`} style={PANEL_STYLE}>{children}</div>;
}

function Meter({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="h-1.5 rounded-full overflow-hidden mt-1.5" style={{ background: "rgb(var(--fg) / 0.07)" }}>
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, pct)}%`, transition: "width 0.7s ease" }} />
    </div>
  );
}

/** One line of a breakdown: swatch + name on the left, value and share on the right, a meter underneath. */
function Breakdown({ label, labelClass, icon, value, pct, bar, showPct = true }: {
  label: string; labelClass?: string; icon?: React.ReactNode; value: string; pct: number; bar: string; showPct?: boolean;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className={`flex items-center gap-2 min-w-0 font-medium ${labelClass ?? "text-fg/80"}`}>
          {icon ?? <span className={`h-2 w-2 rounded-[3px] shrink-0 ${bar}`} />}
          <span className="truncate">{label}</span>
        </span>
        <span className="shrink-0 num"><span className="font-semibold text-fg">{value}</span>{showPct && <span className="ml-1.5 text-fg/45">{pct.toFixed(0)}%</span>}</span>
      </div>
      <Meter pct={pct} color={bar} />
    </div>
  );
}

/** A category total with a small footer line, used for the assets and liabilities cards. */
function CardFoot({ left, right, rightColor }: { left: string; right: string; rightColor?: string }) {
  return (
    <div className="flex justify-between text-xs pt-3 mt-auto" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
      <span className="text-fg/55">{left}</span>
      <span className="font-bold num" style={{ color: rightColor ?? "rgb(var(--fg) / 0.85)" }}>{right}</span>
    </div>
  );
}

function ViewLink({ onClick, children = "View all →", hover = "rgb(var(--accent-soft))" }: { onClick: () => void; children?: React.ReactNode; hover?: string }) {
  return (
    <button onClick={onClick} className="text-[11px] font-medium transition-colors" style={{ color: "rgb(var(--fg) / 0.5)" }}
      onMouseEnter={(e) => ((e.currentTarget as HTMLElement).style.color = hover)}
      onMouseLeave={(e) => ((e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.5)")}>
      {children}
    </button>
  );
}

function VDiv() {
  return <div className="ow-vdiv w-px shrink-0 self-stretch" style={{ background: "rgb(var(--fg) / 0.06)" }} />;
}

function HDivider() {
  return <div className="shrink-0" style={{ height: "1px", background: "rgb(var(--fg) / 0.06)" }} />;
}

function AllocationDonut({ usPct, indiaPct, manualPct = 0, size = 48 }: { usPct: number; indiaPct: number; manualPct?: number; size?: number }) {
  const cx = size / 2, cy = size / 2, r = (size - 8) / 2;
  const circ = 2 * Math.PI * r;
  const slices = [
    { pct: usPct, stroke: "rgb(var(--accent) / 0.85)" },
    { pct: indiaPct, stroke: "rgba(249,115,22,0.75)" },
    { pct: manualPct, stroke: "rgb(var(--fg) / 0.4)" },
  ].filter((x) => x.pct > 1);
  const gap = slices.length > 1 ? circ * 0.025 : 0;
  let offset = 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <circle cx={cx} cy={cy} r={r} fill="none" strokeWidth="4" style={{ stroke: "rgb(var(--fg) / 0.06)" }} />
      {slices.map((sl, k) => {
        const full = (sl.pct / 100) * circ;
        const len = Math.max(0, full - gap);
        const el = (
          <circle key={k} cx={cx} cy={cy} r={r} fill="none" strokeWidth="4" strokeLinecap="round"
            strokeDasharray={`${len} ${circ}`} strokeDashoffset={-offset}
            transform={`rotate(-90 ${cx} ${cy})`} style={{ stroke: sl.stroke }} />
        );
        offset += full;
        return el;
      })}
    </svg>
  );
}

// ── SummaryTab ────────────────────────────────────────────────────────────────

function SummaryTab({
  usTotalUsd, usTotalInr, indiaTotalInr, indiaTotalUsd,
  accountEntries, indiaData, inrManualTotal, hasIndia,
  liabilitiesData, liabilityUsd, historyData,
  combinedUsd, grossUsd, usPct, indiaPct, manualUsd, fxRate, hasLiabilities,
  usHoldingsCount, onNavigate,
}: {
  usTotalUsd: number; usTotalInr: number; indiaTotalInr: number; indiaTotalUsd: number;
  accountEntries: [string, number][]; indiaData: IndiaNetWorthResponse | null;
  inrManualTotal: number; hasIndia: boolean; historyData: NetWorthSnapshot[];
  liabilitiesData: LiabilitiesResponse | null; liabilityUsd: number;
  combinedUsd: number; grossUsd: number; usPct: number; indiaPct: number; manualUsd: number;
  fxRate: number | null; hasLiabilities: boolean; usHoldingsCount: number;
  onNavigate: (p: Page) => void;
}) {
  const hasIndiaData = hasIndia;
  const sortedLiabilities = [...(liabilitiesData?.liabilities ?? [])].sort((a, b) => b.balance - a.balance);

  const usSparkData  = historyData.slice(-20).map(s => s.us_total_usd);
  const indSparkData = historyData.slice(-20).map(s => s.india_total_inr);
  const usSparkPos   = usSparkData.length >= 2 && usSparkData[usSparkData.length - 1] >= usSparkData[0];
  const indSparkPos  = indSparkData.length >= 2 && indSparkData[indSparkData.length - 1] >= indSparkData[0];

  const indiaBreakdown = [
    { label: "Mutual Funds", value: indiaData?.mf_total_inr ?? 0, bar: "bg-orange-400", color: "text-orange-400" },
    { label: "Demat Equity", value: indiaData?.equity_total_inr ?? 0, bar: "bg-amber-400", color: "text-amber-400" },
  ].filter(i => i.value > 0);

  const usAccounts = accountEntries.filter(([t]) => t !== "espp").slice(0, 8);
  const indiaPositions = (indiaData?.mf_holdings.length ?? 0) + (indiaData?.equity_holdings.length ?? 0);

  return (
    <div className="ow-cards flex gap-4 items-stretch">

      {/* ── US Portfolio ── */}
      <Panel data-card="us" className="flex-[5] flex flex-col gap-4">
        <ColLabel action={<ViewLink onClick={() => onNavigate("us")} />}>US Portfolio</ColLabel>

        <div className="flex items-end justify-between gap-3 -mt-2">
          <div>
            <p className="text-3xl font-black text-fg num leading-none">{fmtMain(usTotalUsd)}</p>
            {usTotalInr > 0 && <p className="text-xs mt-1.5 num" style={{ color: "rgb(var(--accent-soft) / 0.7)" }}>{fmtAlt(usTotalUsd)}</p>}
          </div>
          <MiniSparkline data={usSparkData} positive={usSparkPos} width={72} height={28} />
        </div>

        <div className="flex flex-col gap-3.5">
          {usAccounts.map(([type, val]) => (
            <Breakdown key={type} label={ACCOUNT_TYPE_LABELS[type] ?? type} labelClass={ACCOUNT_LABEL_COLORS[type]}
              value={fmtMain(val)} pct={usTotalUsd > 0 ? (val / usTotalUsd) * 100 : 0} bar={ACCOUNT_BAR_COLORS[type] ?? "bg-gray-500"} />
          ))}
        </div>

        <CardFoot left={`${usHoldingsCount} position${usHoldingsCount !== 1 ? "s" : ""} · ${accountEntries.length} account${accountEntries.length !== 1 ? "s" : ""}`} right="" />
      </Panel>

      {/* ── India Portfolio ── */}
      <Panel data-card="india" className="flex-[4] flex flex-col gap-4">
        <ColLabel action={<ViewLink onClick={() => onNavigate("india")} hover="rgba(253,186,116,0.9)" />}>India Portfolio</ColLabel>

        {hasIndiaData ? (
          <>
            <div className="flex items-end justify-between gap-3 -mt-2">
              <div>
                <p className="text-3xl font-black text-fg num leading-none">{fromInr(indiaTotalInr)}</p>
                {indiaTotalUsd > 0 && <p className="text-xs mt-1.5 num" style={{ color: "rgba(253,186,116,0.7)" }}>{altFromInr(indiaTotalInr)}</p>}
              </div>
              <MiniSparkline data={indSparkData} positive={indSparkPos} width={72} height={28} />
            </div>

            <div className="flex flex-col gap-3.5">
              {indiaBreakdown.map((item) => (
                <Breakdown key={item.label} label={item.label} labelClass={item.color} value={fromInr(item.value)}
                  pct={indiaTotalInr > 0 ? (item.value / indiaTotalInr) * 100 : 0} bar={item.bar} />
              ))}
            </div>

            <CardFoot left={`${indiaPositions} position${indiaPositions !== 1 ? "s" : ""}`} right="" />
          </>
        ) : (
          <div className="flex flex-col gap-2 mt-1">
            <p className="text-sm" style={{ color: "rgba(253,186,116,0.7)" }}>No India holdings yet.</p>
            <button onClick={() => onNavigate("india")} className="text-xs text-orange-400 font-medium w-fit">Import CAS to get started →</button>
          </div>
        )}
      </Panel>

      {/* ── Overview ── */}
      <Panel data-card="overview" className="flex-[3] flex flex-col gap-4">
        <ColLabel>Net Worth</ColLabel>

        <div className="-mt-2">
          <p className="text-3xl font-black text-fg num leading-none">{fmtMain(combinedUsd)}</p>
          {fxRate && <p className="text-xs mt-1.5 num text-fg/50">{fmtAlt(combinedUsd)}</p>}
        </div>

        <div className="flex flex-col gap-2 text-xs">
          <div className="flex justify-between items-baseline">
            <span className="text-fg/60">Gross assets</span>
            <span className="font-semibold text-fg num">{fmtMain(grossUsd)}</span>
          </div>
          {manualUsd > 0 && (
            <div className="flex justify-between items-baseline">
              <span className="pl-3 text-fg/45">incl. other assets</span>
              <span className="num text-fg/60">{fmtMain(manualUsd)}</span>
            </div>
          )}
          {hasLiabilities && (
            <div className="flex justify-between items-baseline">
              <span className="text-fg/60">Liabilities</span>
              <span className="font-semibold num" style={{ color: "#f87171" }}>−{fmtMain(liabilityUsd)}</span>
            </div>
          )}
        </div>

        {grossUsd > 0 && (
          <div className="flex items-center gap-4 rounded-xl px-3 py-3" style={{ background: "rgb(var(--fg) / 0.04)" }}>
            <AllocationDonut usPct={usPct} indiaPct={indiaPct} size={56} />
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-[3px] shrink-0" style={{ background: "rgb(var(--accent) / 0.85)" }} />
                <span className="text-xs font-semibold text-indigo-300">{usPct.toFixed(0)}% US</span>
              </div>
              {indiaPct > 0 && (
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-[3px] shrink-0" style={{ background: "rgba(249,115,22,0.75)" }} />
                  <span className="text-xs font-semibold text-orange-300">{indiaPct.toFixed(0)}% India</span>
                </div>
              )}
            </div>
          </div>
        )}

        {sortedLiabilities.length > 0 && (
          <div className="flex flex-col gap-1.5 pt-3 text-xs" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
            {sortedLiabilities.slice(0, 3).map((l) => (
              <div key={l.id} className="flex justify-between">
                <span className="truncate mr-2 text-fg/65">{l.name}</span>
                <span className="font-medium shrink-0 num" style={{ color: "#f87171" }}>−{fmtNative(l.balance, l.currency)}</span>
              </div>
            ))}
          </div>
        )}

        {fxRate && <CardFoot left="USD / INR" right={`₹${fxRate.toFixed(2)}`} />}
      </Panel>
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

  const empty = (text: string) => <p className="text-sm text-fg/55">{text}</p>;
  const catRows = (groups: { id: string; label: string; emoji: string; color: string; bar: string; total: number }[], total: number, fmt: (v: number) => string) =>
    groups.map((g) => (
      <Breakdown key={g.id} label={g.label} labelClass={g.color} icon={<span>{g.emoji}</span>} value={fmt(g.total)} pct={total > 0 ? (g.total / total) * 100 : 0} bar={g.bar} />
    ));

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Panel className="flex flex-col gap-3.5">
          <ColLabel>By Account Type</ColLabel>
          {accountEntries.length === 0 ? empty("No data") : accountEntries.map(([type, val]) => (
            <Breakdown key={type} label={ACCOUNT_TYPE_LABELS[type] ?? type} labelClass={ACCOUNT_LABEL_COLORS[type]}
              value={fmtMain(val)} pct={usTotal > 0 ? (val / usTotal) * 100 : 0} bar={ACCOUNT_BAR_COLORS[type] ?? "bg-gray-500"} />
          ))}
        </Panel>

        <Panel className="flex flex-col gap-3.5">
          <ColLabel>Top Positions</ColLabel>
          {topHoldings.length === 0 ? empty("No holdings") : topHoldings.map((h) => (
            <Breakdown key={h.id} label={h.ticker} labelClass="text-fg" value={fmtMain(h.value_usd)}
              pct={usTotal > 0 ? (h.value_usd / usTotal) * 100 : 0} bar="bg-violet-500" />
          ))}
        </Panel>

        <Panel className="flex flex-col gap-4">
          <ColLabel>Portfolio Return</ColLabel>
          {!hasUsPnlData ? empty("Add avg cost to holdings to see P&L.") : (
            <>
              <div className="-mt-2">
                <p className={`text-3xl font-black num leading-none ${usPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>{usPnl >= 0 ? "+" : "−"}{fmtMain(Math.abs(usPnl))}</p>
                {usPnlPct && (
                  <span className={`inline-block mt-2 rounded-full px-2.5 py-0.5 text-xs font-semibold num ${usPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}
                    style={{ background: usPnl >= 0 ? "rgba(16,185,129,0.12)" : "rgba(239,68,68,0.12)" }}>
                    {usPnl >= 0 ? "▲" : "▼"} {Math.abs(Number(usPnlPct))}% return
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-2 text-xs mt-auto pt-3" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
                <div className="flex justify-between"><span className="text-fg/60">Cost basis</span><span className="font-semibold text-fg/80 num">{fmtMain(usCostBasis)}</span></div>
                <div className="flex justify-between"><span className="text-fg/60">Current value</span><span className="font-semibold text-fg/80 num">{fmtMain(usCurrentValue)}</span></div>
                <div className="flex justify-between"><span className="text-fg/60">Positions tracked</span><span className="text-fg/60 num">{holdingsWithCost.length} / {usData?.holdings.length ?? 0}</span></div>
              </div>
            </>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel className="flex flex-col gap-3.5">
          <ColLabel action={<ViewLink onClick={() => onNavigate("us")}>Manage →</ViewLink>}>Other Assets (USD)</ColLabel>
          {assetGrouped.length === 0 ? empty("No USD assets yet.") : (
            <>
              {catRows(assetGrouped, assetTotal, (v) => fmtMain(v))}
              <CardFoot left={`${assetGrouped.length} categor${assetGrouped.length === 1 ? "y" : "ies"}`} right={fmtMain(assetTotal)} />
            </>
          )}
        </Panel>

        <Panel className="flex flex-col gap-3.5">
          <ColLabel action={<ViewLink onClick={() => onNavigate("us")} hover="#f87171">Manage →</ViewLink>}>Liabilities (USD)</ColLabel>
          {liabGrouped.length === 0 ? empty("No USD liabilities.") : (
            <>
              {catRows(liabGrouped, liabTotal, (v) => fmtMain(v))}
              <CardFoot left={`${liabGrouped.length} categor${liabGrouped.length === 1 ? "y" : "ies"}`} right={`−${fmtMain(liabTotal)}`} rightColor="#f87171" />
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}

// ── IndiaTab ──────────────────────────────────────────────────────────────────

function IndiaTab({
  mfPnl, eqPnl, totalIndiaPnl, hasIndia, mfHasPnlData, eqHasPnlData, cost, value, pricedCount, holdingCount,
  assets, liabilitiesData, onNavigate,
}: {
  cost: number; value: number; pricedCount: number; holdingCount: number;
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

  const empty = (text: string) => <p className="text-sm text-fg/55">{text}</p>;
  const catRows = (groups: { id: string; label: string; emoji: string; color: string; bar: string; total: number }[], total: number) =>
    groups.map((g) => (
      <Breakdown key={g.id} label={g.label} labelClass={g.color} icon={<span>{g.emoji}</span>} value={fromInr(g.total)} pct={total > 0 ? (g.total / total) * 100 : 0} bar={g.bar} />
    ));
  const hasPnl = mfHasPnlData || eqHasPnlData;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <Panel className="flex flex-col gap-4">
        <ColLabel action={hasIndia ? <ViewLink onClick={() => onNavigate("india")} hover="rgba(253,186,116,0.9)" /> : undefined}>Portfolio Return</ColLabel>

        {!hasIndia ? (
          <div className="flex flex-col gap-2">
            {empty("No India holdings yet.")}
            <button onClick={() => onNavigate("india")} className="text-xs text-orange-400 font-medium w-fit">Import CAS →</button>
          </div>
        ) : (
          <>
            <div className="-mt-2">
              {hasPnl ? (
                <p className={`text-3xl font-black num leading-none ${totalIndiaPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {totalIndiaPnl >= 0 ? "+" : "−"}{fromInr(Math.abs(totalIndiaPnl))}
                </p>
              ) : <p className="text-sm text-fg/55">Set avg cost to track P&amp;L</p>}
              {hasPnl && cost > 0 && (
                <span className={`inline-block mt-2 rounded-full px-2.5 py-0.5 text-xs font-semibold num ${totalIndiaPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}
                  style={{ background: totalIndiaPnl >= 0 ? "rgba(16,185,129,0.12)" : "rgba(239,68,68,0.12)" }}>
                  {totalIndiaPnl >= 0 ? "▲" : "▼"} {Math.abs((totalIndiaPnl / cost) * 100).toFixed(1)}% return
                </span>
              )}
            </div>
            <div className="flex flex-col gap-2.5 mt-auto pt-3" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
              {hasPnl && (
                <>
                  <div className="flex justify-between text-xs"><span className="text-fg/60">Cost basis</span><span className="font-semibold text-fg/80 num">{fromInr(cost)}</span></div>
                  <div className="flex justify-between text-xs"><span className="text-fg/60">Current value</span><span className="font-semibold text-fg/80 num">{fromInr(value)}</span></div>
                  <div className="flex justify-between text-xs"><span className="text-fg/60">Holdings tracked</span><span className="text-fg/60 num">{pricedCount} / {holdingCount}</span></div>
                  <div style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }} />
                </>
              )}
              {([["Mutual Funds", mfPnl, mfHasPnlData], ["Demat Equity", eqPnl, eqHasPnlData]] as const).map(([label, v, has]) => (
                <div key={label} className="flex justify-between items-center text-xs">
                  <span className="text-fg/60">{label}</span>
                  {has ? <PnlBadge value={v} currency="inr" /> : <span className="text-fg/40">—</span>}
                </div>
              ))}
            </div>
          </>
        )}
      </Panel>

      <Panel className="flex flex-col gap-3.5">
        <ColLabel action={<ViewLink onClick={() => onNavigate("india")} hover="rgba(253,186,116,0.9)">Manage →</ViewLink>}>Other Assets (INR)</ColLabel>
        {assetGrouped.length === 0 ? empty("No INR assets yet.") : (
          <>
            {catRows(assetGrouped, assetTotal)}
            <CardFoot left={`${assetGrouped.length} categor${assetGrouped.length === 1 ? "y" : "ies"}`} right={fromInr(assetTotal)} />
          </>
        )}
      </Panel>

      <Panel className="flex flex-col gap-3.5">
        <ColLabel action={<ViewLink onClick={() => onNavigate("india")} hover="#f87171">Manage →</ViewLink>}>Liabilities (INR)</ColLabel>
        {liabGrouped.length === 0 ? empty("No INR liabilities.") : (
          <>
            {catRows(liabGrouped, liabTotal)}
            <CardFoot left={`${liabGrouped.length} categor${liabGrouped.length === 1 ? "y" : "ies"}`} right={`−${fromInr(liabTotal)}`} rightColor="#f87171" />
          </>
        )}
      </Panel>
    </div>
  );
}

// ── Liquidity panel ───────────────────────────────────────────────────────────

interface LiquidityGroup { key: string; title: string; tagline: string; color: string; items: { label: string; value: number }[] }

function LiquidityPanel({ groups, total, fmt }: { groups: LiquidityGroup[]; total: number; fmt: (v: number) => string }) {
  const [active, setActive] = useState<string | null>(null);
  const sum = (g: LiquidityGroup) => g.items.reduce((s, i) => s + i.value, 0);
  const pctOf = (v: number) => (total > 0 ? (v / total) * 100 : 0);
  const shown = groups.filter((g) => sum(g) > 0);
  const liquid = groups[0];
  const liquidVal = sum(liquid);

  // where the hovered section sits along the bar, so its popover can line up under it
  let start = 0; const spans = shown.map((g) => { const w = pctOf(sum(g)); const r = { key: g.key, start, w }; start += w; return r; });
  const activeGroup = shown.find((g) => g.key === active) ?? null;
  const span = spans.find((x) => x.key === active);
  const centre = span ? span.start + span.w / 2 : 50;
  const popPos: React.CSSProperties = centre < 22 ? { left: 0 } : centre > 78 ? { right: 0 } : { left: `${centre}%`, transform: "translateX(-50%)" };

  return (
    <div className="flex flex-col gap-4" onMouseLeave={() => setActive(null)} onClick={() => setActive(null)}>
      {/* headline */}
      <div>
        <p className="flex items-baseline gap-3 flex-wrap">
          <span className="text-2xl font-black text-fg num leading-none">{fmt(liquidVal)}</span>
          <span className="text-sm font-bold num" style={{ color: liquid.color }}>{pctOf(liquidVal).toFixed(0)}% quickly available</span>
        </p>
        <p className="text-xs mt-1" style={{ color: "rgb(var(--fg) / 0.55)" }}>
          of your {fmt(total)} in assets could be turned into cash within days. The rest is restricted or locked in.
        </p>
      </div>

      {/* the chart: hover (or tap / focus) a section for what it means and what's in it */}
      {/* fixed height: the popover and the hint swap in this space, so hovering never changes the page height
          (a changing height clamped the scroll position back up while you scrolled with the pointer over the bar) */}
      <div className="relative min-h-[290px]">
        <div className="flex h-9 rounded-lg overflow-hidden gap-0.5" role="group" aria-label="Liquidity breakdown">
          {shown.map((g) => {
            const v = sum(g); const pc = pctOf(v);
            const dim = active !== null && active !== g.key;
            return (
              <button key={g.key} type="button"
                onMouseEnter={() => setActive(g.key)} onFocus={() => setActive(g.key)} onBlur={() => setActive(null)}
                onClick={(e) => { e.stopPropagation(); setActive(g.key); }}
                aria-label={`${g.title}: ${fmt(v)}, ${pc.toFixed(0)} percent`}
                className="flex items-center justify-center gap-1.5 text-white overflow-hidden whitespace-nowrap outline-none focus-visible:ring-2 ring-white/70 transition-all duration-200 cursor-pointer"
                style={{ width: `${pc}%`, minWidth: 6, background: g.color, opacity: dim ? 0.35 : 1, transform: undefined }}>
                {pc >= 12 && (<>
                  <span className="text-xs font-semibold">{g.title}</span>
                  <span className="text-xs font-black num">{pc.toFixed(0)}%</span>
                </>)}
                {pc >= 5 && pc < 12 && <span className="text-[11px] font-black num">{pc.toFixed(0)}%</span>}
              </button>
            );
          })}
        </div>

        {activeGroup ? (
          <div role="tooltip" className="absolute z-20 w-72 rounded-xl px-4 py-3 pointer-events-none"
            style={{ top: 44, ...popPos, background: "rgb(var(--panel) / 0.98)", border: "1px solid rgb(var(--fg) / 0.14)", borderTop: `3px solid ${activeGroup.color}`, boxShadow: "0 16px 40px rgb(0 0 0 / 0.4)" }}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-bold" style={{ color: "rgb(var(--fg) / 0.95)" }}>{activeGroup.title}</span>
              <span className="text-xs font-semibold num" style={{ color: activeGroup.color }}>{pctOf(sum(activeGroup)).toFixed(1)}%</span>
            </div>
            <p className="text-xl font-black text-fg num mt-0.5">{fmt(sum(activeGroup))}</p>
            <p className="text-[11px] mt-0.5 mb-2" style={{ color: "rgb(var(--fg) / 0.55)" }}>{activeGroup.tagline}</p>
            <ul className="flex flex-col gap-1 pt-2" style={{ borderTop: "1px solid rgb(var(--fg) / 0.08)" }}>
              {activeGroup.items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value).map((i) => (
                <li key={i.label} className="flex justify-between text-xs">
                  <span style={{ color: "rgb(var(--fg) / 0.7)" }}>{i.label}</span>
                  <span className="font-medium num" style={{ color: "rgb(var(--fg) / 0.9)" }}>{fmt(i.value)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-[11px] mt-3 text-center" style={{ color: "rgb(var(--fg) / 0.35)" }}>Hover a section to see what's in it</p>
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
  const [fireRet, setFireRet] = useState(7);   // expected return: shared by the goal bar ETA and the what-if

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

  const usLiquidUsd = usHoldings.filter(h => h.account_type === "taxable" || h.account_type === "espp").reduce((s, h) => s + h.value_usd, 0);
  const indiaMfEqUsd = (indiaData?.total_inr ?? 0) / fx;
  const cashUsd = allAssets.filter(a => a.category === "cash").reduce((s, a) => s + (a.currency === "USD" ? a.value : a.value / fx), 0);
  const goldUsd = allAssets.filter(a => a.category === "gold").reduce((s, a) => s + (a.currency === "USD" ? a.value : a.value / fx), 0);
  const liquidTotal = usLiquidUsd + indiaMfEqUsd + cashUsd + goldUsd;
  const retirementUsd = usHoldings.filter(h => ["roth_ira", "ira", "401k", "hsa"].includes(h.account_type)).reduce((s, h) => s + h.value_usd, 0);
  const illiquidUsd = allAssets.filter(a => ["real_estate", "ppf", "epf", "nps"].includes(a.category)).reduce((s, a) => s + (a.currency === "USD" ? a.value : a.value / fx), 0);
  const liquidPct = grossUsd > 0 ? (liquidTotal / grossUsd) * 100 : 0;
  const semiPct   = grossUsd > 0 ? (retirementUsd / grossUsd) * 100 : 0;
  const illiqPct  = grossUsd > 0 ? (illiquidUsd / grossUsd) * 100 : 0;

  const assetUsd = (cats: string[]) => allAssets.filter(a => cats.includes(a.category)).reduce((s, a) => s + (a.currency === "USD" ? a.value : a.value / fx), 0);
  const heldIn = (types: string[]) => usHoldings.filter(h => types.includes(h.account_type)).reduce((s, h) => s + h.value_usd, 0);
  const liquidityGroups: LiquidityGroup[] = [
    { key: "liquid", title: "Liquid", color: "#10b981", tagline: "Can be sold or withdrawn within days", items: [
      { label: "US brokerage & ESPP", value: usLiquidUsd }, { label: "India mutual funds & stocks", value: indiaMfEqUsd },
      { label: "Cash & FD", value: cashUsd }, { label: "Gold", value: goldUsd } ] },
    { key: "semi", title: "Semi-liquid", color: "#f59e0b", tagline: "Reachable, but with penalties, taxes or rules", items: [
      { label: "401(k)", value: heldIn(["401k"]) }, { label: "IRA & Roth IRA", value: heldIn(["ira", "roth_ira"]) }, { label: "HSA", value: heldIn(["hsa"]) } ] },
    { key: "illiquid", title: "Illiquid", color: "#ef4444", tagline: "Locked in or slow to sell", items: [
      { label: "Real estate", value: assetUsd(["real_estate"]) }, { label: "PPF", value: assetUsd(["ppf"]) },
      { label: "EPF", value: assetUsd(["epf"]) }, { label: "NPS", value: assetUsd(["nps"]) } ] },
  ];
  const classified = liquidityGroups.reduce((s, g) => s + g.items.reduce((a, i) => a + i.value, 0), 0);
  if (grossUsd - classified > 1) {
    liquidityGroups.push({ key: "other", title: "Other", color: "#9ca3af", tagline: "Not counted in the groups above", items: [{ label: "Other assets & accounts", value: grossUsd - classified }] });
  }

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

  const fmtUsdC = (v: number) => compactMain(v);

  return (
    <div className="flex flex-col gap-0 min-h-0 md:h-full">
      <AllocationChart
        usData={usData} indiaData={indiaData}
        assetsData={assetsData} liabilitiesData={liabilitiesData}
        fxRate={fxRate}
        extraPages={[
          { id: "health", title: "Portfolio Health", badge: `${healthScore}`, badgeTone: healthScore >= 80 ? "good" : healthScore >= 60 ? "warn" : "bad", node: (
      <div className="flex flex-col md:flex-row md:items-center gap-6 md:gap-12">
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
        <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-3.5">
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

          ) },
          { id: "liquidity", title: "Liquidity", badge: `${liquidPct.toFixed(0)}% liquid`, badgeTone: "muted", node: (
            <LiquidityPanel groups={liquidityGroups} total={grossUsd} fmt={fmtUsdC} />
          ) },
          { id: "goals", title: "Goals & Growth", badge: goalProgressPct !== null ? `${goalProgressPct.toFixed(0)}%` : goalsData.length === 0 ? "none" : undefined, badgeTone: "muted", node: (
      <div className="flex flex-col gap-3">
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
              // Same model as the what-if below (your monthly savings, the expected return), so the two never disagree.
              let monthsLabel: string | null = null;
              if (pct < 100 && combinedUsd > 0) {
                const n = monthsTo(g.target_usd, combinedUsd, g.monthly_savings_usd ?? 0, fireRet / 100);
                if (n !== null && n > 0 && n < 600) monthsLabel = n < 12 ? `${n}mo` : `${(n / 12).toFixed(1)}yr`;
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
                    <span className="num">{fmtMain(combinedUsd)}</span>
                    <span className="num">{fmtMain(g.target_usd)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {goalsData.length > 0 && <FireWhatIf goal={goalsData[0]} current={combinedUsd} ret={fireRet} setRet={setFireRet} />}
      </div>
          ) },
        ]}
      />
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

function FireForecast({ goal, current, ret, extra }: { goal: Goal; current: number; ret: number; extra: number }) {
  const [f, setF] = useState<Forecast | null>(null);
  const [measured, setMeasured] = useState<number | null>(null);
  const base = goal.monthly_savings_usd && goal.monthly_savings_usd > 0 ? goal.monthly_savings_usd : measured;
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      api.getForecast(Math.round(current), goal.target_usd, ret, Math.max(0, (base ?? 0) + extra)).then((r) => {
        if (!live) return;
        setF(r);
        if (measured === null && r.measured) setMeasured(r.measured.monthly_usd);
      }).catch(() => live && setF(null));
    }, 350);
    return () => { live = false; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, goal.target_usd, ret, extra, base]);
  if (!f) return null;
  const yrs = (v: number | null) => (v === null ? "40+ yrs" : `${v} yrs`);
  const pts = f.bands.filter((b) => b.year <= Math.min(f.years_p90 ?? 40, 40) + 2);
  const max = Math.max(goal.target_usd * 1.05, ...pts.map((b) => b.p50));
  const W = 260, H = 54, x = (y: number) => (y / Math.max(1, pts[pts.length - 1].year)) * W, yy = (v: number) => H - Math.min(v / max, 1) * H;
  const band = pts.map((b) => `${x(b.year)},${yy(b.p90)}`).concat([...pts].reverse().map((b) => `${x(b.year)},${yy(b.p10)}`)).join(" ");
  const mid = pts.map((b) => `${x(b.year)},${yy(b.p50)}`).join(" ");
  return (
    <div className="mt-3 pt-3" style={{ borderTop: "1px solid rgb(var(--fg) / 0.08)" }}>
      <p className="text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "rgb(var(--fg) / 0.5)" }}>Likely range · 1,000 simulated markets</p>
      <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.85)" }}>
        Most likely <b>{yrs(f.years_median)}</b>; a good run <b>{yrs(f.years_p10)}</b>, a poor one <b>{yrs(f.years_p90)}</b>.
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full mt-2" style={{ height: 54 }} role="img" aria-label="Spread of possible portfolio values over the years">
        <line x1={0} x2={W} y1={yy(goal.target_usd)} y2={yy(goal.target_usd)} stroke="rgb(var(--fg) / 0.35)" strokeDasharray="3 3" />
        <polygon points={band} fill="rgb(var(--accent) / 0.22)" />
        <polyline points={mid} fill="none" stroke="rgb(var(--accent))" strokeWidth={1.6} />
      </svg>
      <p className="text-[10px] mt-1.5 leading-snug" style={{ color: "rgb(var(--fg) / 0.45)" }}>
        Saving {fmtMain(f.monthly_used)} a month{!(goal.monthly_savings_usd && goal.monthly_savings_usd > 0) && f.measured ? ", worked out from your uploads" : ""}. Reaches the target in {f.reached_pct}% of the simulated markets within 40 years.
      </p>
    </div>
  );
}

function FireWhatIf({ goal, current, ret, setRet }: { goal: Goal; current: number; ret: number; setRet: (r: number) => void }) {
  const [extra, setExtra] = useState(0);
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
        <span>Save extra / month</span><span className="num font-semibold" style={{ color: "rgb(var(--fg) / 0.9)" }}>+{fmtMain(extra)}</span>
      </label>
      <input type="range" min={0} max={10000} step={250} value={extra} onChange={(e) => setExtra(Number(e.target.value))} aria-label="Extra monthly savings" className="w-full accent-indigo-500 mb-2" />
      <label className="flex items-center justify-between text-[11px] mb-1" style={{ color: "rgb(var(--fg) / 0.65)" }}>
        <span>Expected return / yr</span><span className="font-semibold" style={{ color: "rgb(var(--fg) / 0.9)" }}>{ret}%</span>
      </label>
      <input type="range" min={0} max={15} step={0.5} value={ret} onChange={(e) => setRet(Number(e.target.value))} aria-label="Expected annual return" className="w-full accent-indigo-500" />
      <div className="mt-3 flex items-end justify-between">
        <div>
          <p className="text-[10px]" style={{ color: "rgb(var(--fg) / 0.5)" }}>Reach {fmtMain(goal.target_usd)}</p>
          <p className="text-lg font-black num" style={{ color: "rgb(var(--fg))" }}>{label(newM)} <span className="text-[11px] font-medium" style={{ color: "rgb(var(--fg) / 0.5)" }}>{when(newM)}</span></p>
        </div>
        {saved !== null && saved > 0 && (
          <span className="text-[11px] font-bold rounded px-2 py-1" style={{ background: "rgba(16,185,129,0.12)", color: "#34d399" }}>
            {saved >= 12 ? `${(saved / 12).toFixed(1)} yrs` : `${saved} mo`} sooner
          </span>
        )}
      </div>
      <FireForecast goal={goal} current={current} ret={ret} extra={extra} />
      {base === 0 && <p className="text-[10px] mt-1.5" style={{ color: "rgb(var(--fg) / 0.4)" }}>Tip: set a monthly savings amount on the goal for a better baseline.</p>}
    </div>
  );
}

// ── main export ───────────────────────────────────────────────────────────────

export default function Overview({ alerts = [], onOpenAlert, usData, indiaData, assetsData, liabilitiesData, historyData, goalsData, fxRate, onNavigate, onRefreshGoals }: Props) {
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    try { const t = localStorage.getItem("ow_overview_tab"); if (t && ["summary", "us", "india", "insights", "performance"].includes(t)) return t as TabId; } catch { /* ignore */ }
    return "summary";
  });
  useEffect(() => { try { localStorage.setItem("ow_overview_tab", activeTab); } catch { /* ignore */ } }, [activeTab]);
  const [flows, setFlows] = useState<CashFlow[]>([]);
  useEffect(() => { api.getCashflows().then(setFlows).catch(() => {}); }, [activeTab]);
  const [dismissed, setDismissed] = useState(() => { try { return sessionStorage.getItem("ow_attn_dismissed") || ""; } catch { return ""; } });
  const [period, setPeriod] = useState<Period>("ALL");
  useEffect(() => {
    const tabs: TabId[] = ["summary", "us", "india", "insights", "performance"];
    const apply = (t?: string | null) => { if (t && (tabs as string[]).includes(t)) setActiveTab(t as TabId); };
    let pending: string | null = null;
    try { pending = sessionStorage.getItem("ow_pending_tab"); sessionStorage.removeItem("ow_pending_tab"); } catch { /* ignore */ }
    apply(pending);                                           // we were just opened with a tab in mind
    const onTab = (e: Event) => apply((e as CustomEvent<string | undefined>).detail);
    window.addEventListener("ow:overview-tab", onTab);
    return () => window.removeEventListener("ow:overview-tab", onTab);
  }, []);
  useEffect(() => {
    const home = () => { setActiveTab("summary"); setPeriod("ALL"); };
    window.addEventListener("ow:home", home);
    return () => window.removeEventListener("ow:home", home);
  }, []);
  const isLoading = usData === null && indiaData === null;

  const filteredHistory = useMemo(() => {
    if (period === "ALL") return historyData;
    const days = { "1W": 7, "1M": 30, "3M": 90, "6M": 180, "1Y": 365 }[period];
    const cutoff = new Date(Date.now() - days * 86400_000);
    const filtered = historyData.filter(s => new Date(s.date + "T00:00:00") >= cutoff);
    return filtered.length >= 2 ? filtered : historyData.slice(-2);
  }, [historyData, period]);

  const assets = assetsData?.assets ?? [];
  const fx = fxRate ?? 1;
  const usdManualTotal = assets.filter(a => a.currency === "USD").reduce((s, a) => s + a.value, 0);
  const inrManualTotal = assets.filter(a => a.currency === "INR").reduce((s, a) => s + a.value, 0);

  // US and India cover securities only (same as the Insights tab); manual assets are their own bucket.
  const usTotalUsd    = usData?.total_usd ?? 0;
  const indiaTotalUsd = indiaData?.total_usd ?? 0;
  const usTotalInr    = usData?.total_inr ?? 0;
  const indiaTotalInr = indiaData?.total_inr ?? 0;
  const manualUsd     = usdManualTotal + inrManualTotal / fx;
  const manualInr     = usdManualTotal * fx + inrManualTotal;

  const grossUsd    = usTotalUsd + indiaTotalUsd + manualUsd;
  const grossInr    = usTotalInr + indiaTotalInr + manualInr;
  const liabilityUsd = (liabilitiesData?.total_usd ?? 0) + (liabilitiesData?.total_inr ?? 0) / fx;
  const liabilityInr = (liabilitiesData?.total_usd ?? 0) * fx + (liabilitiesData?.total_inr ?? 0);
  const hasLiabilities = liabilityUsd > 0;
  const combinedUsd = grossUsd - liabilityUsd;
  const combinedInr = grossInr - liabilityInr;
  const animatedUsd = useCountUp(combinedUsd);

  // The US / India split is by geography, so manual assets follow their currency (USD -> US, INR -> India)
  const usPct    = grossUsd > 0 ? ((usTotalUsd + usdManualTotal) / grossUsd) * 100 : 0;
  const indiaPct = grossUsd > 0 ? ((indiaTotalUsd + inrManualTotal / fx) / grossUsd) * 100 : 0;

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
  const indiaPriced = [...(indiaData?.mf_holdings ?? []), ...(indiaData?.equity_holdings ?? [])].filter((h) => h.pnl_inr != null && h.value_inr != null);
  const indiaValue = indiaPriced.reduce((s, h) => s + h.value_inr!, 0);
  const indiaCost = indiaValue - indiaPriced.reduce((s, h) => s + h.pnl_inr!, 0);
  const indiaHoldingCount = (indiaData?.mf_holdings.length ?? 0) + (indiaData?.equity_holdings.length ?? 0);

  const holdingsWithCost = (usData?.holdings ?? []).filter(h => h.avg_cost_usd != null && h.avg_cost_usd > 0);
  const usCostBasis    = holdingsWithCost.reduce((s, h) => s + h.avg_cost_usd! * h.quantity, 0);
  const usCurrentValue = holdingsWithCost.reduce((s, h) => s + h.value_usd, 0);
  const usPnl          = usCurrentValue - usCostBasis;
  const usPnlPct       = usCostBasis > 0 ? ((usPnl / usCostBasis) * 100).toFixed(1) : null;
  const hasUsPnlData   = holdingsWithCost.length > 0;

  const heroFirst     = filteredHistory[0]?.total_usd ?? 0;
  const heroLast      = filteredHistory[filteredHistory.length - 1]?.total_usd ?? 0;
  const heroChange    = filteredHistory.length >= 2 ? heroLast - heroFirst : null;
  const heroChangePct = heroChange !== null && heroFirst > 0 ? ((heroChange / heroFirst) * 100).toFixed(1) : null;
  const heroPositive  = (heroChange ?? 0) >= 0;

  const todayPct = usData?.day_change_pct ?? null;
  const todayUsd = usData?.day_change_usd ?? null;
  const priceTimes = (usData?.holdings ?? []).map(h => h.price_last_updated).filter(Boolean) as string[];
  const newestPrice = priceTimes.length ? priceTimes.reduce((x, y) => (new Date(x) > new Date(y) ? x : y)) : null;
  const priceAge = timeAgo(newestPrice);
  const priceStale = newestPrice ? Date.now() - new Date(newestPrice).getTime() > 36 * 3600_000 : false;
  const attention = alerts.filter(x => x.level !== "info").slice(0, 2);
  const attentionKey = attention.map(x => x.id).join("|");

  return (
    <div className="ow-overview flex flex-col" style={{ height: "calc(100vh - 48px)" }}>

      {/* ── Hero ── */}
      <div className="shrink-0 px-4 md:px-8 pt-5 pb-3" style={{ borderBottom: "1px solid rgb(var(--fg) / 0.07)" }}>
        <div className="flex items-start justify-between flex-wrap gap-y-2 mb-3">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <p className="text-[9px] font-bold uppercase tracking-[0.22em]" style={{ color: "rgb(var(--fg) / 0.45)" }}>Net Worth</p>
            </div>

            {isLoading ? (
              <div className="h-12 w-48 rounded-lg animate-pulse" style={{ background: "rgb(var(--fg) / 0.05)" }} />
            ) : (
              <p className="text-5xl font-black tracking-tighter num leading-none"
                style={{ background: "linear-gradient(135deg, rgb(var(--fg)) 0%, rgb(var(--fg)) 55%, rgb(var(--accent-soft)) 100%)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent", backgroundClip: "text" }}>
                {fmtMain(animatedUsd)}
              </p>
            )}

            {!isLoading && (
              <div className="flex items-center flex-wrap gap-x-4 gap-y-1 mt-2">
                {combinedInr > 0 && (
                  <span className="text-sm num" style={{ color: "rgb(var(--fg) / 0.65)" }}>{fmtAlt(combinedUsd)}</span>
                )}
                {fxRate && (
                  <span className="text-xs" style={{ color: "rgb(var(--fg) / 0.45)" }}>₹{fxRate.toFixed(2)}/USD</span>
                )}
                {hasLiabilities && (
                  <span className="text-xs" style={{ color: "rgb(var(--fg) / 0.45)" }}>
                    Gross <span style={{ color: "rgb(var(--fg) / 0.4)" }} className="font-medium">{fmtMain(grossUsd)}</span>
                  </span>
                )}
                {heroChange !== null && (
                  <span
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold"
                    style={{ background: heroPositive ? "rgba(16,185,129,0.1)" : "rgba(239,68,68,0.1)", color: heroPositive ? "#34d399" : "#f87171" }}
                  >
                    {heroPositive ? "▲" : "▼"} {fmtMain(Math.abs(heroChange))}
                    {heroChangePct && ` (${Math.abs(Number(heroChangePct))}%)`}
                  </span>
                )}
                {todayUsd !== null && todayPct !== null && (
                  <span title="US holdings against yesterday's close. India isn't included." className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold"
                    style={{ background: "rgb(var(--fg) / 0.05)", color: todayUsd >= 0 ? "#34d399" : "#f87171" }}>
                    <span className="text-[9px] font-bold" style={{ color: "rgb(var(--fg) / 0.5)" }}>TODAY · US</span>
                    {todayUsd >= 0 ? "▲" : "▼"} {fmtMain(Math.abs(todayUsd))} ({Math.abs(todayPct).toFixed(1)}%)
                  </span>
                )}
                {priceAge && (
                  <span className="text-[10px]" style={{ color: priceStale ? "#fbbf24" : "rgb(var(--fg) / 0.4)" }} title="When the newest US price was fetched. Hit Sync to refresh.">
                    {priceStale ? "⚠ " : ""}Prices {priceAge}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Period selector */}
          <div className="flex items-center gap-0.5 mt-1 shrink-0">
            {(["1W", "1M", "3M", "6M", "1Y", "ALL"] as Period[]).map(p => (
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

        <NetWorthChart snapshots={filteredHistory} height={120} dark hideBadge flows={flows} />
      </div>

      {/* ── Needs attention ── */}
      {attention.length > 0 && dismissed !== attentionKey && (
        <div className="shrink-0 flex items-center gap-3 px-4 md:px-8 py-1.5 text-[12px]" role="status" style={{ background: "rgba(251,191,36,0.07)", borderBottom: "1px solid rgb(var(--fg) / 0.07)" }}>
          <span aria-hidden style={{ color: attention.some(x => x.level === "bad") ? "#f87171" : "#fbbf24" }}>●</span>
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 min-w-0 flex-1">
            {attention.map(x => (
              <button key={x.id} onClick={() => onOpenAlert?.(x)} className="text-left hover:underline underline-offset-2 truncate max-w-full" style={{ color: "rgb(var(--fg) / 0.82)" }}>{x.title}</button>
            ))}
            {alerts.length > attention.length && <span style={{ color: "rgb(var(--fg) / 0.45)" }}>+{alerts.length - attention.length} more in the bell</span>}
          </div>
          <button aria-label="Dismiss for this session" onClick={() => { setDismissed(attentionKey); try { sessionStorage.setItem("ow_attn_dismissed", attentionKey); } catch { /* ignore */ } }}
            className="px-1.5 rounded hover:bg-fg/10" style={{ color: "rgb(var(--fg) / 0.5)" }}>✕</button>
        </div>
      )}

      {/* ── Tab bar ── underline style */}
      <div className="shrink-0 flex items-end pl-2 pr-4 md:px-8 gap-0" style={{ borderBottom: "1px solid rgb(var(--fg) / 0.07)" }}>
        <div className="ow-tabbar flex items-end min-w-0 overflow-x-auto overflow-y-hidden">
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className="relative shrink-0 px-3 md:px-4 h-10 text-sm font-semibold transition-all"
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
        </div>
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
                usPct={usPct} indiaPct={indiaPct} manualUsd={manualUsd} fxRate={fxRate} hasLiabilities={hasLiabilities}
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
                cost={indiaCost} value={indiaValue} pricedCount={indiaPriced.length} holdingCount={indiaHoldingCount}
                assets={assets} liabilitiesData={liabilitiesData} onNavigate={onNavigate}
              />
            )}
            {activeTab === "performance" && <PerformanceTab latestUsd={combinedUsd} />}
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
