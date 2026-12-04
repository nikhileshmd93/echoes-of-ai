import { useEffect, useRef, useState } from "react";
import { api, AssetsResponse, IndiaNetWorthResponse, LiabilitiesResponse } from "../api/client";
import { useToast } from "../components/Toast";
import CollapsibleSection from "../components/CollapsibleSection";
import IndiaEquityTable from "../components/IndiaEquityTable";
import IndiaImportModal from "../components/IndiaImportModal";
import IndiaMFTable from "../components/IndiaMFTable";
import LiabilitiesSection from "../components/LiabilitiesSection";
import ManualAssetsSection from "../components/ManualAssetsSection";
import { SkeletonCard } from "../components/Skeleton";

interface Props {
  indiaData: IndiaNetWorthResponse | null;
  loadIndia: () => Promise<void>;
  fxRate: number | null;
  assetsData: AssetsResponse | null;
  loadAssets: () => Promise<void>;
  liabilitiesData: LiabilitiesResponse | null;
  loadLiabilities: () => Promise<void>;
  filterQuery?: string;
  onClearFilter?: () => void;
}

const fmtInr = (v: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(v);
const fmtUsd = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);

function importAge(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null;
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const days = Math.floor(diffMs / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

function ImportAgeBadge({ isoDate, staleAfterDays = 35 }: { isoDate: string | null | undefined; staleAfterDays?: number }) {
  const label = importAge(isoDate);
  if (!label) return null;
  const days = isoDate ? Math.floor((Date.now() - new Date(isoDate).getTime()) / 86_400_000) : 0;
  const stale = days >= staleAfterDays;
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
      stale
        ? "text-amber-400"
        : "text-fg/60"
    }`} style={stale ? { background: "rgba(245,158,11,0.15)", border: "1px solid rgba(245,158,11,0.25)" } : { background: "rgb(var(--fg) / 0.07)" }}>
      {label}
    </span>
  );
}

function PnlPill({ value }: { value: number }) {
  const pos = value >= 0;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${pos ? "bg-green-50 dark:bg-green-900/40 text-green-700 dark:text-green-400" : "bg-red-50 dark:bg-red-900/40 text-red-600 dark:text-red-400"}`}>
      {pos ? "+" : "−"}{fmtInr(Math.abs(value))}
    </span>
  );
}

type ImportSource = "cdsl" | "mfcentral";

function ImportDropdown({ onSelect }: { onSelect: (s: ImportSource) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((x) => !x)}
        className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg transition-colors"
        style={{ background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.12)", color: "rgb(var(--fg) / 0.75)" }}
      >
        Import CAS
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          className={`transition-transform duration-150 ${open ? "rotate-180" : ""}`}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 rounded-xl z-20 py-1.5 min-w-[210px]"
          style={{ background: "rgb(var(--panel) / 0.92)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--fg) / 0.1)", boxShadow: "0 16px 48px rgba(0,0,0,0.5)" }}>
          <button
            onClick={() => { onSelect("cdsl"); setOpen(false); }}
            className="w-full text-left px-4 py-2.5 transition-colors hover:bg-fg/5"
          >
            <p className="text-sm font-medium text-fg/90">CDSL CAS</p>
            <p className="text-xs text-fg/70 mt-0.5">Demat equity holdings</p>
          </button>
          <div className="my-1" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }} />
          <button
            onClick={() => { onSelect("mfcentral"); setOpen(false); }}
            className="w-full text-left px-4 py-2.5 transition-colors hover:bg-fg/5"
          >
            <p className="text-sm font-medium text-fg/90">MF Central</p>
            <p className="text-xs text-fg/70 mt-0.5">Mutual fund schemes</p>
          </button>
        </div>
      )}
    </div>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
      strokeLinecap="round" strokeLinejoin="round"
      className={`shrink-0 text-fg/60 transition-transform duration-150 ${open ? "rotate-90" : ""}`}>
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );
}

export default function IndiaPage({ indiaData, loadIndia, fxRate, assetsData, loadAssets, liabilitiesData, loadLiabilities, filterQuery, onClearFilter }: Props) {
  const { toast } = useToast();
  const [showImport, setShowImport] = useState(false);
  const [importSource, setImportSource] = useState<ImportSource>("cdsl");
  const [mfOpen, setMfOpen] = useState(false);
  const [equityOpen, setEquityOpen] = useState(false);
  const isMfOpen = filterQuery ? true : mfOpen;
  const isEquityOpen = filterQuery ? true : equityOpen;
  const isLoading = indiaData === null;
  const hasIndia = (indiaData?.mf_holdings.length ?? 0) + (indiaData?.equity_holdings.length ?? 0) > 0;

  const mfPnl = indiaData?.mf_holdings.reduce((s, h) => s + (h.pnl_inr ?? 0), 0) ?? 0;
  const eqPnl = indiaData?.equity_holdings.reduce((s, h) => s + (h.pnl_inr ?? 0), 0) ?? 0;

  const nonRealEstateInr = (assetsData?.assets ?? [])
    .filter((a) => a.currency === "INR")
    .reduce((s, a) => s + a.value, 0);
  const totalInr = (indiaData?.total_inr ?? 0) + nonRealEstateInr;
  const totalUsd = fxRate && totalInr > 0 ? totalInr / fxRate : (indiaData?.total_usd ?? 0);

  function openImport(source: ImportSource) {
    setImportSource(source);
    setShowImport(true);
  }

  return (
    <div className="px-4 md:px-8 py-8 flex flex-col gap-6">

      {/* Page header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-fg tracking-tight">India Holdings</h1>
          {indiaData && hasIndia && (
            <p className="text-sm text-fg/70 mt-0.5">
              <span className="text-fg/80 font-semibold num">{fmtInr(totalInr)}</span>
              {totalUsd > 0 && <span className="ml-1.5">{fmtUsd(totalUsd)}</span>}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {(indiaData?.last_mf_imported_at || indiaData?.last_equity_imported_at) && (
            <div className="flex items-center gap-1.5 text-xs text-fg/60">
              <span>Last import</span>
              <ImportAgeBadge
                isoDate={
                  [indiaData.last_mf_imported_at, indiaData.last_equity_imported_at]
                    .filter(Boolean)
                    .sort()
                    .at(0)
                }
              />
            </div>
          )}
          <ImportDropdown onSelect={openImport} />
          {hasIndia && (
            <button
              onClick={async () => {
                if (!confirm("Clear all India holdings?")) return;
                await fetch("http://localhost:8000/india/holdings", { method: "DELETE" });
                await loadIndia();
                toast("Holdings cleared");
              }}
              className="p-2 text-white/55 hover:text-red-400 transition-colors rounded-lg hover:bg-red-500/10"
              title="Clear all India holdings"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                <path d="M10 11v6M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
              </svg>
            </button>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2"><SkeletonCard lines={2} /></div>
            <SkeletonCard lines={2} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <SkeletonCard lines={2} /><SkeletonCard lines={2} />
          </div>
        </div>
      ) : !hasIndia ? (
        <div className="text-center py-20 flex flex-col items-center gap-4">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-3xl font-bold text-orange-400" style={{ background: "rgba(249,115,22,0.12)", border: "1px solid rgba(249,115,22,0.2)" }}>₹</div>
          <p className="text-fg/70 text-sm">No India holdings yet.</p>
          <div className="flex gap-3">
            <button onClick={() => openImport("cdsl")} className="px-4 py-2 bg-orange-500 text-fg text-sm font-medium rounded-lg hover:bg-orange-600 transition-colors">
              Import CDSL CAS
            </button>
            <button onClick={() => openImport("mfcentral")} className="px-4 py-2 border border-orange-300 dark:border-orange-700 text-orange-600 dark:text-orange-400 text-sm font-medium rounded-lg hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors">
              Import MF Central
            </button>
          </div>
          <p className="text-xs text-gray-400">Password is usually your PAN number</p>
        </div>
      ) : (
        <>
          {/* Stats hero */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Total — orange glass card */}
            <div className="md:col-span-2 rounded-2xl p-6 text-fg relative overflow-hidden"
              style={{ background: "rgba(249,115,22,0.1)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgba(249,115,22,0.25)", boxShadow: "0 8px 40px rgba(249,115,22,0.18), inset 0 1px 0 rgba(249,115,22,0.3)" }}>
              <div className="absolute -right-8 -bottom-8 w-48 h-48 rounded-full" style={{ background: "rgba(249,115,22,0.1)" }} />
              <div className="absolute -right-4 -top-4 w-32 h-32 rounded-full" style={{ background: "rgba(251,146,60,0.08)" }} />
              <p className="text-xs font-bold text-orange-300/60 uppercase tracking-widest mb-2">Total India Portfolio</p>
              <p className="text-4xl font-black tracking-tighter num leading-none">{fmtInr(totalInr)}</p>
              {nonRealEstateInr > 0 && (
                <p className="text-sm text-orange-300/70 mt-1">
                  {fmtInr(indiaData!.total_inr)} holdings + {fmtInr(nonRealEstateInr)} other assets
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-orange-200/70">
                {totalUsd > 0 && <span>{fmtUsd(totalUsd)}</span>}
                {fxRate && <><span>·</span><span>₹{fxRate.toFixed(2)} / USD</span></>}
                <span>·</span>
                <span>{indiaData!.mf_holdings.length + indiaData!.equity_holdings.length} holdings</span>
              </div>
            </div>

            {/* P&L card */}
            <div className="rounded-2xl p-6"
              style={{ background: "rgb(var(--fg) / 0.04)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--fg) / 0.1)", boxShadow: "0 8px 32px rgba(0,0,0,0.35)" }}>
              <p className="text-xs font-bold text-fg/60 uppercase tracking-widest mb-3">Total P&amp;L</p>
              {(mfPnl + eqPnl) === 0 ? (
                <p className="text-sm text-fg/70 mt-2">No P&amp;L data available</p>
              ) : (
                <>
                  <p className={`text-3xl font-black tracking-tight num leading-none ${(mfPnl + eqPnl) >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                    {(mfPnl + eqPnl) >= 0 ? "+" : "−"}{fmtInr(Math.abs(mfPnl + eqPnl))}
                  </p>
                  <div className="mt-3 pt-3 flex flex-col gap-1.5 text-xs" style={{ borderTop: "1px solid rgb(var(--fg) / 0.08)" }}>
                    {mfPnl !== 0 && (
                      <div className="flex justify-between">
                        <span className="text-fg/70">Mutual Funds</span>
                        <span className={`font-semibold ${mfPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                          {mfPnl >= 0 ? "+" : "−"}{fmtInr(Math.abs(mfPnl))}
                        </span>
                      </div>
                    )}
                    {eqPnl !== 0 && (
                      <div className="flex justify-between">
                        <span className="text-fg/70">Demat Equity</span>
                        <span className={`font-semibold ${eqPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                          {eqPnl >= 0 ? "+" : "−"}{fmtInr(Math.abs(eqPnl))}
                        </span>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* MF vs Equity breakdown cards */}
          {(indiaData!.mf_total_inr > 0 || indiaData!.equity_total_inr > 0) && (() => {
            const totalForPct = indiaData!.mf_total_inr + indiaData!.equity_total_inr;
            const mfPct = totalForPct > 0 ? (indiaData!.mf_total_inr / totalForPct) * 100 : 0;
            const eqPct = totalForPct > 0 ? (indiaData!.equity_total_inr / totalForPct) * 100 : 0;
            return (
              <div className="grid grid-cols-2 gap-4">
                {indiaData!.mf_total_inr > 0 && (
                  <div className="relative rounded-2xl hover:-translate-y-0.5 transition-all duration-200 p-5 overflow-hidden"
                    style={{ background: "rgba(249,115,22,0.07)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgba(249,115,22,0.2)", boxShadow: "0 8px 32px rgba(249,115,22,0.1), inset 0 1px 0 rgba(249,115,22,0.2)" }}>
                    <div className="pl-1">
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-xs font-bold uppercase tracking-wide text-orange-400/70">Mutual Funds</p>
                        <span className="text-xs text-fg/55 font-medium">{indiaData!.mf_holdings.length} schemes</span>
                      </div>
                      <p className="text-2xl font-bold text-fg num">{fmtInr(indiaData!.mf_total_inr)}</p>
                      {fxRate && <p className="text-xs text-fg/60 mt-0.5">{fmtUsd(indiaData!.mf_total_inr / fxRate)}</p>}
                      <div className="mt-3 h-1.5 rounded-full overflow-hidden" style={{ background: "rgb(var(--fg) / 0.08)" }}>
                        <div className="h-full rounded-full bg-orange-400 transition-all duration-700" style={{ width: `${mfPct}%` }} />
                      </div>
                      <p className="text-xs text-fg/60 mt-1.5 font-medium">{mfPct.toFixed(1)}% of India portfolio</p>
                    </div>
                  </div>
                )}
                {indiaData!.equity_total_inr > 0 && (
                  <div className="relative rounded-2xl hover:-translate-y-0.5 transition-all duration-200 p-5 overflow-hidden"
                    style={{ background: "rgba(245,158,11,0.07)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgba(245,158,11,0.2)", boxShadow: "0 8px 32px rgba(245,158,11,0.1), inset 0 1px 0 rgba(245,158,11,0.2)" }}>
                    <div className="pl-1">
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-xs font-bold uppercase tracking-wide text-amber-400/70">Demat Equity</p>
                        <span className="text-xs text-fg/55 font-medium">{indiaData!.equity_holdings.length} holdings</span>
                      </div>
                      <p className="text-2xl font-bold text-fg num">{fmtInr(indiaData!.equity_total_inr)}</p>
                      {fxRate && <p className="text-xs text-fg/60 mt-0.5">{fmtUsd(indiaData!.equity_total_inr / fxRate)}</p>}
                      <div className="mt-3 h-1.5 rounded-full overflow-hidden" style={{ background: "rgb(var(--fg) / 0.08)" }}>
                        <div className="h-full rounded-full bg-amber-400 transition-all duration-700" style={{ width: `${eqPct}%` }} />
                      </div>
                      <p className="text-xs text-fg/60 mt-1.5 font-medium">{eqPct.toFixed(1)}% of India portfolio</p>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* MF accordion */}
          {indiaData!.mf_holdings.length > 0 && (
            <div className="rounded-xl overflow-hidden" style={{ background: "rgb(var(--fg) / 0.03)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--fg) / 0.08)" }}>
              <button
                onClick={() => setMfOpen((x) => !x)}
                className="w-full flex items-center justify-between px-4 py-3.5 transition-colors hover:bg-fg/5"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Chevron open={isMfOpen} />
                  <span className="text-xs font-medium rounded px-2 py-0.5 shrink-0" style={{ background: "rgba(249,115,22,0.2)", color: "rgba(253,186,116,0.9)" }}>MF Central</span>
                  <span className="font-semibold text-fg/80 text-sm">Mutual Fund Holdings</span>
                  <span className="text-xs text-fg/60 shrink-0">· {indiaData!.mf_holdings.length} schemes</span>
                  <ImportAgeBadge isoDate={indiaData!.last_mf_imported_at} />
                </div>
                <div className="flex items-center gap-3 shrink-0 ml-4">
                  <button
                    onClick={(e) => { e.stopPropagation(); openImport("mfcentral"); }}
                    className="text-xs text-fg/60 hover:text-indigo-400 font-medium transition-colors"
                  >
                    Re-import
                  </button>
                  <span className="font-semibold text-fg text-sm num">{fmtInr(indiaData!.mf_total_inr)}</span>
                </div>
              </button>
              <div
                className="overflow-hidden transition-all duration-250 ease-in-out"
                style={{ maxHeight: isMfOpen ? 520 : 0 }}
              >
                <div className="max-h-[480px] overflow-y-auto" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
                  <IndiaMFTable holdings={indiaData!.mf_holdings} onRefresh={loadIndia} filterQuery={filterQuery} onClearFilter={onClearFilter} />
                </div>
              </div>
            </div>
          )}

          {/* Equity accordion */}
          {indiaData!.equity_holdings.length > 0 && (
            <div className="rounded-xl overflow-hidden" style={{ background: "rgb(var(--fg) / 0.03)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--fg) / 0.08)" }}>
              <button
                onClick={() => setEquityOpen((x) => !x)}
                className="w-full flex items-center justify-between px-4 py-3.5 transition-colors hover:bg-fg/5"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Chevron open={isEquityOpen} />
                  <span className="text-xs font-medium rounded px-2 py-0.5 shrink-0" style={{ background: "rgba(245,158,11,0.2)", color: "rgba(252,211,77,0.9)" }}>CDSL</span>
                  <span className="font-semibold text-fg/80 text-sm">Demat Equity</span>
                  <span className="text-xs text-fg/60 shrink-0">· {indiaData!.equity_holdings.length} holdings</span>
                  <ImportAgeBadge isoDate={indiaData!.last_equity_imported_at} />
                </div>
                <div className="flex items-center gap-3 shrink-0 ml-4">
                  <button
                    onClick={(e) => { e.stopPropagation(); openImport("cdsl"); }}
                    className="text-xs text-fg/60 hover:text-indigo-400 font-medium transition-colors"
                  >
                    Re-import
                  </button>
                  <span className="font-semibold text-fg text-sm num">{fmtInr(indiaData!.equity_total_inr)}</span>
                </div>
              </button>
              <div
                className="overflow-hidden transition-all duration-250 ease-in-out"
                style={{ maxHeight: isEquityOpen ? 520 : 0 }}
              >
                <div className="max-h-[480px] overflow-y-auto" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
                  <IndiaEquityTable holdings={indiaData!.equity_holdings} onRefresh={loadIndia} filterQuery={filterQuery} onClearFilter={onClearFilter} />
                </div>
              </div>
            </div>
          )}

        </>
      )}

      {/* Manual INR assets */}
      <CollapsibleSection title="Other Assets" defaultOpen={false}>
        <ManualAssetsSection
          assets={(assetsData?.assets ?? []).filter((a) => a.currency === "INR")}
          currency="INR"
          fxRate={assetsData?.fx_rate_usd_inr ?? null}
          onRefresh={loadAssets}
        />
      </CollapsibleSection>

      {/* INR liabilities */}
      <CollapsibleSection title="Liabilities" defaultOpen={false}>
        <LiabilitiesSection
          liabilities={liabilitiesData?.liabilities ?? []}
          currency="INR"
          fxRate={liabilitiesData?.fx_rate_usd_inr ?? null}
          onRefresh={loadLiabilities}
        />
      </CollapsibleSection>

      {showImport && (
        <IndiaImportModal
          onImported={loadIndia}
          onClose={() => setShowImport(false)}
          initialSource={importSource}
        />
      )}
    </div>
  );
}
