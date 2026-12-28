import { fmtMain } from "../lib/money";
import { useState } from "react";
import { api, AssetsResponse, HoldingCreate, HoldingUpdate, LiabilitiesResponse, NetWorthResponse } from "../api/client";
import AddHoldingForm from "../components/AddHoldingForm";
import CollapsibleSection from "../components/CollapsibleSection";
import SummaryCard, { FlipCard } from "../components/Kpi";
import USInsights from "../components/USInsights";
import HoldingsTable from "../components/HoldingsTable";
import LiabilitiesSection from "../components/LiabilitiesSection";
import ManualAssetsSection from "../components/ManualAssetsSection";
import { SkeletonCard, SkeletonTableGroup } from "../components/Skeleton";
import USImportModal from "../components/USImportModal";
import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPE_BAR } from "../lib/accountTypes";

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



export default function USPage({ usData, loadUS, onAdd, onUpdate, onDelete, assetsData, loadAssets, liabilitiesData, loadLiabilities, filterQuery, onClearFilter }: Props) {
  const [showImport, setShowImport] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [detail, setDetail] = useState(false);
  const isLoading = usData === null;

  const accountTotals = usData?.holdings.reduce<Record<string, number>>((acc, h) => {
    acc[h.account_type] = (acc[h.account_type] ?? 0) + h.value_usd;
    return acc;
  }, {}) ?? {};
  const accountEntries = Object.entries(accountTotals).sort((a, b) => b[1] - a[1]);
  // ESPP is listed as a bucket under All Positions only, not as a KPI card
  const cardEntries = accountEntries.filter(([t]) => t !== "espp");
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

  const dayRows = (usData?.holdings ?? []).filter((h) => h.day_change_usd != null);
  const dayChange = dayRows.reduce((s, h) => s + h.day_change_usd!, 0);
  const dayBase = dayRows.reduce((s, h) => s + h.value_usd, 0) - dayChange;
  const signed = (v: number) => `${v >= 0 ? "+" : "−"}${fmtMain(Math.abs(v))}`;

  return (
    <div className="px-4 md:px-8 py-8 flex flex-col gap-6">

      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="text-2xl font-bold text-fg tracking-tight">US Holdings</h1>
          {usData && (
            <p className="text-sm text-fg/70 mt-0.5">
              {usData.holdings.length} positions across {accountEntries.length} account{accountEntries.length !== 1 ? "s" : ""}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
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

      {/* KPIs */}
      {isLoading ? (
        <SkeletonCard lines={4} />
      ) : (
          <FlipCard flipped={detail}
            back={
              <section className="rounded-3xl p-5 md:p-7"
                style={{ background: "radial-gradient(120% 90% at 100% 0%, rgb(var(--accent) / 0.13), transparent 55%), linear-gradient(180deg, rgb(var(--fg) / 0.055), rgb(var(--fg) / 0.02))", border: "1px solid rgb(var(--fg) / 0.1)", boxShadow: "0 24px 48px -28px rgba(0,0,0,0.55)" }}>
                <div className="flex items-center justify-between gap-3 mb-5">
                  <h2 className="font-bold text-fg text-base">US details</h2>
                  <button onClick={() => setDetail(false)} className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold"
                    style={{ background: "rgb(var(--accent) / 0.2)", color: "rgb(var(--accent-soft))", border: "1px solid rgb(var(--accent) / 0.3)" }}>‹ Back to summary</button>
                </div>
                {detail && <USInsights />}
              </section>
            }
            front={
          <SummaryCard action={{ label: "Investing, dividends & market", onClick: () => setDetail(true), icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/></svg> }} stats={[
            { label: "Total US portfolio", value: fmtMain(totalUsd),
              foot: nonRealEstateUsd > 0 ? `incl. ${fmtMain(nonRealEstateUsd)} other assets` : `${usData!.holdings.length} positions` },
            dayRows.length > 0
              ? { label: "Today", up: dayChange >= 0, value: signed(dayChange),
                  chip: dayBase > 0 ? `${dayChange >= 0 ? "▲" : "▼"} ${Math.abs((dayChange / dayBase) * 100).toFixed(2)}%` : undefined, foot: "vs last close" }
              : { label: "Today", value: "—", foot: "Sync to get price changes" },
            hasUsPnlData
              ? { label: "Total profit & loss", up: usPnl >= 0, value: signed(usPnl),
                  chip: usPnlPct ? `${usPnl >= 0 ? "▲" : "▼"} ${Math.abs(Number(usPnlPct))}%` : undefined, foot: "all time" }
              : { label: "Total profit & loss", value: "—", foot: "Add avg cost to your holdings" },
            { label: "Invested", value: hasUsPnlData ? fmtMain(usCostBasis) : "—",
              foot: `${holdingsWithCost.length} of ${usData!.holdings.length} positions have a cost` },
          ]} accounts={cardEntries.map(([type, total]) => {
              const count = usData!.holdings.filter((h) => h.account_type === type).length;
              const priced = holdingsWithCost.filter((h) => h.account_type === type);
              const cost = priced.reduce((s, h) => s + h.avg_cost_usd! * h.quantity, 0);
              const diff = priced.reduce((s, h) => s + h.value_usd, 0) - cost;
              return {
                key: type,
                label: ACCOUNT_TYPE_LABELS[type] ?? type,
                value: fmtMain(total),
                note: `${count} position${count === 1 ? "" : "s"}`,
                pct: holdingsTotal > 0 ? (total / holdingsTotal) * 100 : 0,
                bar: ACCOUNT_TYPE_BAR[type] ?? "bg-gray-400",
                gain: cost > 0 ? { up: diff >= 0, text: `${signed(diff)} (${Math.abs((diff / cost) * 100).toFixed(1)}%)` } : undefined,
              };
            })} />
            } />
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
