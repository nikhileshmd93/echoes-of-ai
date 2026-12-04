import { useState } from "react";
import { AssetsResponse, HoldingCreate, HoldingUpdate, LiabilitiesResponse, NetWorthResponse } from "../api/client";
import AddHoldingForm from "../components/AddHoldingForm";
import CollapsibleSection from "../components/CollapsibleSection";
import HoldingsTable from "../components/HoldingsTable";
import LiabilitiesSection from "../components/LiabilitiesSection";
import ManualAssetsSection from "../components/ManualAssetsSection";
import { SkeletonCard, SkeletonTableGroup } from "../components/Skeleton";
import USImportModal from "../components/USImportModal";

interface Props {
  usData: NetWorthResponse | null;
  loadUS: () => Promise<void>;
  onAdd: (form: HoldingCreate) => Promise<void>;
  onUpdate: (id: number, data: HoldingUpdate) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
  assetsData: AssetsResponse | null;
  loadAssets: () => Promise<void>;
  liabilitiesData: LiabilitiesResponse | null;
  loadLiabilities: () => Promise<void>;
  filterQuery?: string;
  onClearFilter?: () => void;
}

const fmtUsd = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  taxable: "Taxable", roth_ira: "Roth IRA", ira: "IRA", "401k": "401(k)", hsa: "HSA",
};
const ACCOUNT_TYPE_LABEL_COLOR: Record<string, string> = {
  taxable: "text-blue-400",
  roth_ira: "text-violet-400",
  ira: "text-indigo-400",
  "401k": "text-emerald-400",
  hsa: "text-amber-400",
};
const ACCOUNT_TYPE_BAR: Record<string, string> = {
  taxable: "bg-blue-500", roth_ira: "bg-violet-500", ira: "bg-indigo-500",
  "401k": "bg-emerald-500", hsa: "bg-amber-500",
};
const ACCOUNT_TYPE_ACCENT: Record<string, string> = {
  taxable: "bg-blue-500", roth_ira: "bg-violet-500", ira: "bg-indigo-500",
  "401k": "bg-emerald-500", hsa: "bg-amber-500",
};

export default function USPage({ usData, loadUS, onAdd, onUpdate, onDelete, assetsData, loadAssets, liabilitiesData, loadLiabilities, filterQuery, onClearFilter }: Props) {
  const [showImport, setShowImport] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const isLoading = usData === null;

  const accountTotals = usData?.holdings.reduce<Record<string, number>>((acc, h) => {
    acc[h.account_type] = (acc[h.account_type] ?? 0) + h.value_usd;
    return acc;
  }, {}) ?? {};
  const accountEntries = Object.entries(accountTotals).sort((a, b) => b[1] - a[1]);
  const holdingsTotal = usData?.total_usd ?? 0;

  const nonRealEstateUsd = (assetsData?.assets ?? [])
    .filter((a) => a.currency === "USD")
    .reduce((s, a) => s + a.value, 0);
  const totalUsd = holdingsTotal + nonRealEstateUsd;

  const holdingsWithCost = (usData?.holdings ?? []).filter((h) => h.avg_cost_usd != null && h.avg_cost_usd > 0);
  const usCostBasis = holdingsWithCost.reduce((s, h) => s + h.avg_cost_usd! * h.quantity, 0);
  const usCurrentValue = holdingsWithCost.reduce((s, h) => s + h.value_usd, 0);
  const usPnl = usCurrentValue - usCostBasis;
  const usPnlPct = usCostBasis > 0 ? ((usPnl / usCostBasis) * 100).toFixed(1) : null;
  const hasUsPnlData = holdingsWithCost.length > 0;

  return (
    <div className="px-4 md:px-8 py-8 flex flex-col gap-6">

      {/* Page header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-fg tracking-tight">US Holdings</h1>
          {usData && (
            <p className="text-sm text-fg/70 mt-0.5">
              {usData.holdings.length} positions across {accountEntries.length} account{accountEntries.length !== 1 ? "s" : ""}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setShowAdd((x) => !x)}
            className="flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg transition-colors"
            style={{ background: showAdd ? "rgb(var(--fg) / 0.12)" : "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.12)", color: "rgb(var(--fg) / 0.8)" }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Add Holding
          </button>
          <button
            onClick={() => setShowImport(true)}
            className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-fg rounded-lg transition-colors"
            style={{ background: "rgb(var(--accent) / 0.8)", border: "1px solid rgb(var(--accent) / 0.4)" }}
            onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.background = "rgb(var(--accent) / 1)"; }}
            onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.background = "rgb(var(--accent) / 0.8)"; }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
            Import Positions
          </button>
        </div>
      </div>

      {/* Add holding form */}
      <AddHoldingForm
        onAdd={onAdd}
        existingHoldings={usData?.holdings ?? []}
        externalOpen={showAdd}
        onExternalClose={() => setShowAdd(false)}
      />

      {/* Stats hero */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2"><SkeletonCard lines={2} /></div>
          <SkeletonCard lines={2} />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Total portfolio card — indigo glass */}
          <div className="md:col-span-2 rounded-2xl p-6 text-fg relative overflow-hidden"
            style={{ background: "rgb(var(--accent) / 0.1)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--accent) / 0.25)", boxShadow: "0 8px 40px rgb(var(--accent) / 0.18), inset 0 1px 0 rgb(var(--accent) / 0.3)" }}>
            <div className="absolute -right-8 -bottom-8 w-48 h-48 rounded-full" style={{ background: "rgb(var(--accent) / 0.1)" }} />
            <div className="absolute -right-4 -top-4 w-32 h-32 rounded-full" style={{ background: "rgba(139,92,246,0.08)" }} />
            <p className="text-xs font-bold text-indigo-300/60 uppercase tracking-widest mb-2">Total US Portfolio</p>
            <p className="text-4xl font-black tracking-tighter num leading-none">{fmtUsd(totalUsd)}</p>
            {nonRealEstateUsd > 0 && (
              <p className="text-sm text-indigo-300/70 mt-1">
                {fmtUsd(holdingsTotal)} holdings + {fmtUsd(nonRealEstateUsd)} other assets
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-indigo-200/70">
              <span>{usData!.holdings.length} positions</span>
              <span>·</span>
              <span>{accountEntries.length} account{accountEntries.length !== 1 ? "s" : ""}</span>
              {usData!.holdings.length > 0 && (
                <>
                  <span>·</span>
                  <span>Largest: {[...usData!.holdings].sort((a, b) => b.value_usd - a.value_usd)[0]?.ticker}</span>
                </>
              )}
            </div>
          </div>

          {/* P&L card */}
          <div className="rounded-2xl p-6"
            style={{ background: "rgb(var(--fg) / 0.04)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--fg) / 0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.35)" }}>
            <p className="text-xs font-bold text-fg/60 uppercase tracking-widest mb-3">Portfolio P&amp;L</p>
            {!hasUsPnlData ? (
              <div className="flex flex-col gap-1.5 mt-2">
                <p className="text-sm text-fg/70">No cost basis data</p>
                <p className="text-xs text-fg/55">Edit holdings to add avg cost</p>
              </div>
            ) : (
              <>
                <p className={`text-3xl font-black tracking-tight num leading-none ${usPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {usPnl >= 0 ? "+" : "−"}{fmtUsd(Math.abs(usPnl))}
                </p>
                {usPnlPct && (
                  <p className={`text-sm font-semibold mt-1 ${usPnl >= 0 ? "text-emerald-400/70" : "text-red-400/70"}`}>
                    {usPnl >= 0 ? "▲" : "▼"} {Math.abs(Number(usPnlPct))}% return
                  </p>
                )}
                <p className="text-xs text-fg/55 mt-3 pt-3" style={{ borderTop: "1px solid rgb(var(--fg) / 0.08)" }}>
                  {holdingsWithCost.length} of {usData!.holdings.length} tracked
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Account type breakdown */}
      {isLoading ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} lines={2} />)}
        </div>
      ) : accountEntries.length > 0 && (
        <div className={`grid gap-4 ${accountEntries.length <= 2 ? "grid-cols-2" : accountEntries.length === 3 ? "grid-cols-3" : "grid-cols-2 md:grid-cols-4"}`}>
          {accountEntries.map(([type, total]) => {
            const pct = holdingsTotal > 0 ? (total / holdingsTotal) * 100 : 0;
            const posCount = usData!.holdings.filter((h) => h.account_type === type).length;
            return (
              <div key={type} className="relative rounded-2xl hover:-translate-y-0.5 transition-all duration-200 p-5 overflow-hidden"
                style={{ background: "rgb(var(--fg) / 0.04)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--fg) / 0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.3)" }}>
                <div className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-2xl ${ACCOUNT_TYPE_ACCENT[type] ?? "bg-gray-400"}`} />
                <div className="pl-2">
                  <div className="flex items-center justify-between mb-2">
                    <p className={`text-xs font-bold uppercase tracking-wide ${ACCOUNT_TYPE_LABEL_COLOR[type] ?? "text-fg/50"}`}>
                      {ACCOUNT_TYPE_LABELS[type] ?? type}
                    </p>
                    <span className="text-xs text-fg/55 font-medium">{posCount} pos</span>
                  </div>
                  <p className="text-2xl font-bold text-fg num">{fmtUsd(total)}</p>
                  <div className="mt-3 h-1.5 rounded-full overflow-hidden" style={{ background: "rgb(var(--fg) / 0.08)" }}>
                    <div className={`h-full rounded-full transition-all duration-700 ${ACCOUNT_TYPE_BAR[type] ?? "bg-gray-400"}`} style={{ width: `${pct}%` }} />
                  </div>
                  <p className="text-xs text-fg/60 mt-1.5 font-medium">{pct.toFixed(1)}% of portfolio</p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* All Positions */}
      <CollapsibleSection
        title="All Positions"
        summary={usData ? `· ${usData.holdings.length} positions` : undefined}
        defaultOpen={false}
        forceOpen={!!filterQuery}
      >
        {isLoading
          ? <div className="flex flex-col gap-3">{Array.from({ length: 3 }).map((_, i) => <SkeletonTableGroup key={i} />)}</div>
          : <HoldingsTable holdings={usData?.holdings ?? []} onUpdate={onUpdate} onDelete={onDelete} filterQuery={filterQuery} onClearFilter={onClearFilter} />
        }
      </CollapsibleSection>

      {/* Manual USD assets */}
      <CollapsibleSection title="Other Assets" defaultOpen={false}>
        <ManualAssetsSection
          assets={(assetsData?.assets ?? []).filter((a) => a.currency === "USD")}
          currency="USD"
          fxRate={assetsData?.fx_rate_usd_inr ?? null}
          onRefresh={loadAssets}
        />
      </CollapsibleSection>

      {/* USD liabilities */}
      <CollapsibleSection title="Liabilities" defaultOpen={false}>
        <LiabilitiesSection
          liabilities={liabilitiesData?.liabilities ?? []}
          currency="USD"
          fxRate={liabilitiesData?.fx_rate_usd_inr ?? null}
          onRefresh={loadLiabilities}
        />
      </CollapsibleSection>

      {showImport && (
        <USImportModal onImported={loadUS} onClose={() => setShowImport(false)} />
      )}
    </div>
  );
}
