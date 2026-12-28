import { fmtMain, numUsd, priceUsd } from "../lib/money";
import { useState } from "react";
import HoldingPerformance from "./HoldingPerformance";
import { Holding, HoldingUpdate, api } from "../api/client";
import { fuzzyMatch } from "./SearchBar";
import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPE_ORDER } from "../lib/accountTypes";
import { Delta, Segmented, WeightBar, usePersistedChoice } from "./tableKit";

interface Props {
  holdings: Holding[];
  onUpdate: (id: number, data: HoldingUpdate) => Promise<void>;
  onDelete: (id: number) => void;
  filterQuery?: string;
  onClearFilter?: () => void;
}

function EditHoldingModal({ holding, onSave, onClose }: {
  holding: Holding;
  onSave: (data: HoldingUpdate) => Promise<void>;
  onClose: () => void;
}) {
  const [ticker, setTicker] = useState(holding.ticker);
  const [quantity, setQuantity] = useState(holding.quantity.toString());
  const [avgCost, setAvgCost] = useState(holding.avg_cost_usd?.toString() ?? "");
  const [manualPrice, setManualPrice] = useState(holding.price_usd.toString());
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const qty = parseFloat(quantity);
    if (isNaN(qty) || qty <= 0) return;

    const update: HoldingUpdate = { ticker: ticker.trim().toUpperCase() };
    if (qty !== holding.quantity) update.quantity = qty;
    const ac = parseFloat(avgCost);
    if (!isNaN(ac) && ac > 0) update.avg_cost_usd = ac;
    const mp = parseFloat(manualPrice);
    if (!isNaN(mp) && mp > 0 && mp !== holding.price_usd) update.manual_price_usd = mp;

    setLoading(true);
    try { await onSave(update); onClose(); } finally { setLoading(false); }
  }

  return (
    <div className="fixed inset-0 flex items-center justify-center z-50 p-4" style={{ background: "rgb(var(--bg) / 0.6)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" }}>
      <div className="rounded-2xl w-full max-w-md p-6 flex flex-col gap-5" style={{ background: "rgb(var(--panel) / 0.95)", backdropFilter: "blur(40px)", WebkitBackdropFilter: "blur(40px)", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)" }}>
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-fg">Edit Holding</h2>
          <button onClick={onClose} className="text-fg/70 hover:text-fg/80 text-sm transition-colors">Close</button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-fg/70 mb-1">Ticker</label>
              <input
                className="w-full rounded-lg px-3 py-2 text-sm font-mono text-fg focus:outline-none focus:ring-2 focus:ring-indigo-400/50 uppercase"
                style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" }}
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-fg/70 mb-1">Quantity</label>
              <input
                type="number" min="0" step="any"
                className="w-full rounded-lg px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-indigo-400/50"
                style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" }}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-fg/70 mb-1">Avg Cost (USD)</label>
              <input
                type="number" min="0" step="any"
                className="w-full rounded-lg px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-indigo-400/50"
                style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" }}
                value={avgCost}
                onChange={(e) => setAvgCost(e.target.value)}
                placeholder="optional"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-fg/70 mb-1">Price Override (USD)</label>
              <input
                type="number" min="0" step="any"
                className="w-full rounded-lg px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-indigo-400/50"
                style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" }}
                value={manualPrice}
                onChange={(e) => setManualPrice(e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-fg/55 -mt-2">
            Price override is stored in the price cache and used for unlisted / synthetic tickers. It will be overwritten on next sync if a market price is found.
          </p>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-fg/70 hover:text-fg/70 transition-colors">
              Cancel
            </button>
            <button
              type="submit" disabled={loading}
              className="px-5 py-2 text-fg text-sm font-medium rounded-lg disabled:opacity-50 transition-colors"
              style={{ background: "rgb(var(--accent) / 0.8)", border: "1px solid rgb(var(--accent) / 0.4)" }}
            >
              {loading ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

const fmtQty = (q: number) => Number(q.toFixed(4)).toLocaleString("en-US", { maximumFractionDigits: 4 });

// ── data shaping ──────────────────────────────────────────────────────────────

type SortKey = "ticker" | "value" | "day" | "pnl";
type SortDir = "asc" | "desc";
type GroupBy = "account" | "ticker" | "flat";
type Quick = "all" | "gainers" | "losers" | "top10";

/** One display row: a single holding, or a ticker rolled up across accounts (with `children`). */
interface Row {
  key: string;
  ticker: string;
  sub: string;
  value: number;
  price: number | null;
  avgCost: number | null;
  day: number | null;
  dayPct: number | null;
  pnl: number | null;
  pnlPct: number | null;
  rsu: boolean;
  holding?: Holding;
  children?: Row[];
}

/** Cash and money-market positions have no price history to chart. */
const charts = (ticker: string) => ticker !== "ESPP contributions" && !/cash|\*\*$/i.test(ticker);

function rowOf(h: Holding, withAccount: boolean): Row {
  const cost = h.avg_cost_usd ? h.avg_cost_usd * h.quantity : null;
  const pnl = cost !== null ? h.value_usd - cost : null;
  const isEspp = h.ticker === "ESPP-CASH";
  return {
    key: String(h.id),
    ticker: isEspp ? "ESPP contributions" : h.ticker,
    sub: isEspp ? "Cash awaiting purchase" : `${fmtQty(h.quantity)} sh${withAccount && h.account_name ? ` · ${h.account_name}` : ""}`,
    value: h.value_usd,
    price: isEspp ? null : h.price_usd,
    avgCost: h.avg_cost_usd,
    day: h.day_change_usd ?? null,
    dayPct: h.day_change_pct ?? null,
    pnl,
    pnlPct: cost && cost > 0 ? (pnl! / cost) * 100 : null,
    rsu: h.is_rsu,
    holding: h,
  };
}

function rollUp(ticker: string, hs: Holding[]): Row {
  if (hs.length === 1) return rowOf(hs[0], true);
  const value = hs.reduce((s, h) => s + h.value_usd, 0);
  const qty = hs.reduce((s, h) => s + h.quantity, 0);
  const withCost = hs.filter((h) => h.avg_cost_usd);
  const costQty = withCost.reduce((s, h) => s + h.quantity, 0);
  const cost = withCost.reduce((s, h) => s + h.avg_cost_usd! * h.quantity, 0);
  const pnl = withCost.length ? withCost.reduce((s, h) => s + (h.value_usd - h.avg_cost_usd! * h.quantity), 0) : null;
  const days = hs.filter((h) => h.day_change_usd != null);
  const day = days.length ? days.reduce((s, h) => s + h.day_change_usd!, 0) : null;
  const dayBase = days.reduce((s, h) => s + (h.value_usd - h.day_change_usd!), 0);
  return {
    key: `t:${ticker}`, ticker,
    sub: `${fmtQty(qty)} sh · ${hs.length} accounts`,
    value, price: hs[0].price_usd,
    avgCost: costQty > 0 ? cost / costQty : null,
    day, dayPct: day !== null && dayBase > 0 ? (day / dayBase) * 100 : null,
    pnl, pnlPct: pnl !== null && cost > 0 ? (pnl / cost) * 100 : null,
    rsu: hs.some((h) => h.is_rsu),
    children: [...hs].sort((a, b) => b.value_usd - a.value_usd).map((h) => rowOf(h, true)),
  };
}

function sortRows(rows: Row[], key: SortKey, dir: SortDir): Row[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === "ticker") return sign * a.ticker.localeCompare(b.ticker);
    const av = key === "value" ? a.value : key === "day" ? a.day : a.pnl;
    const bv = key === "value" ? b.value : key === "day" ? b.day : b.pnl;
    if (av === null && bv === null) return 0;
    if (av === null) return 1;            // unknowns always last
    if (bv === null) return -1;
    return sign * (av - bv);
  });
}

// ── pieces ────────────────────────────────────────────────────────────────────

function SortHead({ label, k, sortKey, sortDir, onSort, align = "right" }: {
  label: string; k: SortKey; sortKey: SortKey; sortDir: SortDir; onSort: (k: SortKey) => void; align?: "left" | "right";
}) {
  const active = sortKey === k;
  return (
    <th className={`px-4 py-2 ${align === "left" ? "text-left" : "text-right"} font-semibold`} aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
      <button onClick={() => onSort(k)} className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-fg/80 ${align === "right" ? "flex-row-reverse" : ""}`}>
        {label}
        <svg width="8" height="11" viewBox="0 0 8 11" aria-hidden className={active ? "text-fg/80" : "text-fg/30"} fill="currentColor">
          <path d="M4 0l3.5 4.5h-7z" opacity={active && sortDir === "desc" ? 0.25 : 1} />
          <path d="M4 11L.5 6.5h7z" opacity={active && sortDir === "asc" ? 0.25 : 1} />
        </svg>
      </button>
    </th>
  );
}

function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
      <button onClick={onEdit} title="Edit holding" aria-label="Edit holding" className="p-1 text-fg/40 hover:text-indigo-400 transition-colors rounded">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
        </svg>
      </button>
      <button onClick={onDelete} title="Delete holding" aria-label="Delete holding" className="p-1 text-fg/40 hover:text-red-400 transition-colors rounded">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
        </svg>
      </button>
    </div>
  );
}

interface TableProps {
  rows: Row[]; total: number; sortKey: SortKey; sortDir: SortDir; onSort: (k: SortKey) => void;
  pad: string; onEdit: (h: Holding) => void; onDelete: (id: number) => void; sticky?: boolean; indent?: boolean;
}

function HoldingsGrid({ rows, total, sortKey, sortDir, onSort, pad, onEdit, onDelete, sticky }: TableProps) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const maxW = Math.max(0, ...rows.map((r) => (total > 0 ? (r.value / total) * 100 : 0)));
  const toggle = (k: string) => setOpen((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });

  const renderRow = (r: Row, child = false) => {
    const w = total > 0 ? (r.value / total) * 100 : 0;
    const expandable = !child && charts(r.ticker);
    const isOpen = open.has(r.key);
    return (
      <tr key={r.key} className={`group hover:bg-fg/5 transition-colors ${expandable ? "cursor-pointer" : ""}`} style={{ borderTop: "1px solid rgb(var(--fg) / 0.05)", background: child ? "rgb(var(--fg) / 0.02)" : isOpen ? "rgb(var(--fg) / 0.03)" : undefined }}
        onClick={expandable ? () => toggle(r.key) : undefined} aria-expanded={expandable ? isOpen : undefined}>
        <td className={`px-4 ${pad} ${child ? "pl-9" : ""}`}>
          <div className="flex items-center gap-2">
            {expandable && <span className={`text-fg/40 text-[10px] transition-transform ${isOpen ? "rotate-90" : ""}`}>▶</span>}
            <div className="min-w-0">
              <div className="font-semibold text-fg leading-tight">
                {child ? <span className="text-fg/70 font-medium">{r.holding?.account_name ?? r.ticker}</span> : r.ticker}
                {r.rsu && <span className="ml-1.5 text-[10px] text-violet-400 rounded px-1" style={{ background: "rgba(139,92,246,0.2)" }}>RSU</span>}
              </div>
              <div className="text-[11px] text-fg/45 leading-tight mt-0.5">{child ? `${fmtQty(r.holding!.quantity)} sh` : r.sub}</div>
            </div>
          </div>
        </td>
        <td className={`px-4 ${pad} text-right`}>
          <div className="tabular-nums text-sm text-fg/85 leading-tight">{r.price !== null ? priceUsd(r.price) : "—"}</div>
          <div className="tabular-nums text-[11px] text-fg/40 leading-tight mt-0.5">{r.avgCost ? `avg ${priceUsd(r.avgCost)}` : ""}</div>
        </td>
        <td className={`px-4 ${pad} text-right`}>
          <div className="tabular-nums text-sm font-semibold text-fg leading-tight">{fmtMain(r.value)}</div>
          <div className="mt-1"><WeightBar pct={w} max={maxW} /></div>
        </td>
        <td className={`px-4 ${pad} text-right`}><Delta amount={r.day} pct={r.dayPct} fmt={fmtMain} /></td>
        <td className={`px-4 ${pad} text-right`}><Delta amount={r.pnl} pct={r.pnlPct} fmt={fmtMain} /></td>
        <td className={`px-3 ${pad} w-16`} onClick={(e) => e.stopPropagation()}>
          {r.holding && <RowActions onEdit={() => onEdit(r.holding!)} onDelete={() => onDelete(r.holding!.id)} />}
        </td>
      </tr>
    );
  };

  const detailRow = (r: Row) => {
    const hs = r.children ? r.children.map((c) => c.holding!) : [r.holding!];
    const qty = hs.reduce((a, h) => a + h.quantity, 0);
    return (
      <tr key={`${r.key}:perf`}>
        <td colSpan={6} className="p-0">
          <HoldingPerformance
            noun="Price"
            load={() => api.getUsPerformance(hs[0].ticker)}
            fmt={priceUsd} conv={numUsd}
            avgCost={r.avgCost}
            position={[
              { label: "Shares", value: fmtQty(qty) },
              { label: "Value", value: fmtMain(r.value) },
              ...(r.avgCost ? [{ label: "Average cost", value: priceUsd(r.avgCost) }] : []),
              ...(r.pnl !== null ? [{ label: "Total P&L", value: `${r.pnl >= 0 ? "+" : "−"}${fmtMain(Math.abs(r.pnl))}${r.pnlPct !== null ? ` (${r.pnlPct >= 0 ? "+" : "−"}${Math.abs(r.pnlPct).toFixed(1)}%)` : ""}`, tone: (r.pnl >= 0 ? "up" : "down") as "up" | "down" }] : []),
              ...(r.children ? [{ label: "Held in", value: `${r.children.length} accounts` }] : []),
            ]}
          />
        </td>
      </tr>
    );
  };

  return (
    <table className="min-w-full text-sm">
      <thead className={`text-fg/55 text-[11px] ${sticky ? "sticky top-0 z-10" : ""}`} style={{ borderBottom: "1px solid rgb(var(--fg) / 0.07)", background: sticky ? "rgb(var(--panel) / 0.97)" : undefined }}>
        <tr>
          <SortHead label="Holding" k="ticker" align="left" {...{ sortKey, sortDir, onSort }} />
          <th className="px-4 py-2 text-right font-semibold uppercase tracking-wide">Price</th>
          <SortHead label="Value" k="value" {...{ sortKey, sortDir, onSort }} />
          <SortHead label="Today" k="day" {...{ sortKey, sortDir, onSort }} />
          <SortHead label="Total P&L" k="pnl" {...{ sortKey, sortDir, onSort }} />
          <th className="px-3 py-2 w-16" />
        </tr>
      </thead>
      <tbody>
        {rows.flatMap((r) => [
          renderRow(r),
          ...(open.has(r.key) ? [detailRow(r), ...(r.children ? r.children.map((c) => renderRow(c, true)) : [])] : []),
        ])}
      </tbody>
    </table>
  );
}

/** Phones: one compact card per holding instead of a wide table. */
function HoldingCards({ rows, onEdit }: { rows: Row[]; onEdit: (h: Holding) => void }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setOpen((p) => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n; });
  return (
    <ul className="flex flex-col">
      {rows.map((r) => {
        const hs = r.children ? r.children.map((c) => c.holding!) : r.holding ? [r.holding] : [];
        const canChart = hs.length > 0 && charts(r.ticker);
        return (
          <li key={r.key} style={{ borderTop: "1px solid rgb(var(--fg) / 0.06)" }}>
            <div className="flex items-center justify-between gap-3 px-4 py-3" onClick={() => r.holding && onEdit(r.holding)}>
              <div className="min-w-0">
                <div className="font-semibold text-fg text-sm truncate">{r.ticker}</div>
                <div className="text-[11px] text-fg/45 truncate">{r.sub}</div>
                {canChart && (
                  <button onClick={(e) => { e.stopPropagation(); toggle(r.key); }} aria-expanded={open.has(r.key)} className="mt-1 text-[11px] font-medium text-indigo-400">
                    {open.has(r.key) ? "Hide chart ▴" : "Chart & details ▾"}
                  </button>
                )}
              </div>
              <div className="text-right shrink-0">
                <div className="tabular-nums text-sm font-semibold text-fg">{fmtMain(r.value)}</div>
                <div className="flex justify-end gap-3 mt-0.5 text-[11px]">
                  {r.day !== null && <span className={`tabular-nums ${r.day >= 0 ? "text-emerald-400" : "text-red-400"}`}>{r.day >= 0 ? "+" : "−"}{fmtMain(Math.abs(r.day))} today</span>}
                  {r.pnl !== null && <span className={`tabular-nums ${r.pnl >= 0 ? "text-emerald-400/80" : "text-red-400/80"}`}>{r.pnl >= 0 ? "+" : "−"}{fmtMain(Math.abs(r.pnl))}</span>}
                </div>
              </div>
            </div>
            {canChart && open.has(r.key) && (
              <HoldingPerformance noun="Price" load={() => api.getUsPerformance(hs[0].ticker)} fmt={priceUsd} conv={numUsd} avgCost={r.avgCost}
                position={[
                  { label: "Shares", value: fmtQty(hs.reduce((a, h) => a + h.quantity, 0)) },
                  { label: "Value", value: fmtMain(r.value) },
                  ...(r.avgCost ? [{ label: "Average cost", value: priceUsd(r.avgCost) }] : []),
                ]} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface AccountGroup {
  key: string; brokerage: string; accountName: string; accountType: string;
  totalUsd: number; dayUsd: number | null; holdings: Holding[];
}

function groupByAccount(holdings: Holding[]): AccountGroup[] {
  const map = new Map<string, AccountGroup>();
  for (const h of holdings) {
    const name = h.account_name ?? h.brokerage;
    const key = `${h.brokerage}::${name}`;
    if (!map.has(key)) map.set(key, { key, brokerage: h.brokerage, accountName: name, accountType: h.account_type, totalUsd: 0, dayUsd: null, holdings: [] });
    const g = map.get(key)!;
    g.totalUsd += h.value_usd;
    if (h.day_change_usd != null) g.dayUsd = (g.dayUsd ?? 0) + h.day_change_usd;
    g.holdings.push(h);
  }
  return Array.from(map.values()).sort((a, b) => {
    const bc = a.brokerage.localeCompare(b.brokerage);
    return bc !== 0 ? bc : (ACCOUNT_TYPE_ORDER[a.accountType] ?? 9) - (ACCOUNT_TYPE_ORDER[b.accountType] ?? 9);
  });
}

const pnlOf = (h: Holding) => (h.avg_cost_usd ? h.value_usd - h.avg_cost_usd * h.quantity : null);
const CARD_STYLE: React.CSSProperties = { background: "rgb(var(--fg) / 0.03)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--fg) / 0.08)" };

export default function HoldingsTable({ holdings, onUpdate, onDelete, filterQuery, onClearFilter }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<SortKey>("value");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [editing, setEditing] = useState<Holding | null>(null);
  const [groupBy, setGroupBy] = usePersistedChoice<GroupBy>("ow_holdings_group", "account", ["account", "ticker", "flat"]);
  const [density, setDensity] = usePersistedChoice<"comfortable" | "compact">("ow_table_density", "comfortable", ["comfortable", "compact"]);
  const [quick, setQuick] = useState<Quick>("all");
  const [q, setQ] = useState("");
  const pad = density === "compact" ? "py-1.5" : "py-3";

  if (holdings.length === 0) {
    return (
      <div className="text-center py-12 text-gray-400 text-sm">
        No holdings yet. Add your first position above or import a Positions CSV.
      </div>
    );
  }

  function handleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(key); setSortDir(key === "ticker" ? "asc" : "desc"); }
  }
  const toggle = (key: string) => setExpanded((p) => { const n = new Set(p); n.has(key) ? n.delete(key) : n.add(key); return n; });

  // ── filtering: nav search, this table's search box, and the quick chips
  const terms = [filterQuery ?? "", q].map((t) => t.trim()).filter(Boolean);
  let list = holdings.filter((h) => terms.every((t) => fuzzyMatch(h.ticker, t) || fuzzyMatch(h.brokerage, t) || fuzzyMatch(h.account_name ?? "", t)));
  if (quick === "gainers") list = list.filter((h) => (pnlOf(h) ?? 0) > 0);
  else if (quick === "losers") list = list.filter((h) => (pnlOf(h) ?? 0) < 0);
  else if (quick === "top10") list = [...list].sort((a, b) => b.value_usd - a.value_usd).slice(0, 10);

  const portfolioTotal = holdings.reduce((s, h) => s + h.value_usd, 0);
  const shownTotal = list.reduce((s, h) => s + h.value_usd, 0);
  const shownDay = list.some((h) => h.day_change_usd != null) ? list.reduce((s, h) => s + (h.day_change_usd ?? 0), 0) : null;
  const view: GroupBy = filterQuery ? "flat" : groupBy;     // a nav search always shows a flat result list
  const rowsFlat = list.map((h) => rowOf(h, true));
  const byTicker = new Map<string, Holding[]>();
  for (const h of list) byTicker.set(h.ticker, [...(byTicker.get(h.ticker) ?? []), h]);
  const rowsTicker = Array.from(byTicker, ([t, hs]) => rollUp(t, hs));
  const groups = groupByAccount(list);
  const tableProps = { total: portfolioTotal, sortKey, sortDir, onSort: handleSort, pad, onEdit: setEditing, onDelete };

  const FilterBanner = filterQuery && onClearFilter ? (
    <div className="flex items-center gap-2 mb-3 px-3 py-1.5 rounded-lg text-xs"
      style={{ background: "rgb(var(--accent) / 0.1)", border: "1px solid rgb(var(--accent) / 0.2)" }}>
      <span style={{ color: "rgb(var(--fg) / 0.7)" }}>Filtered: <strong>{filterQuery}</strong></span>
      <button onClick={onClearFilter} className="ml-auto text-base leading-none" style={{ color: "rgb(var(--fg) / 0.45)" }}>×</button>
    </div>
  ) : null;

  const controls = (
    <div className="flex flex-wrap items-center gap-2 mb-3">
      <div className="relative">
        <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg/40" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search ticker or account" aria-label="Search holdings"
          className="pl-8 pr-3 py-1.5 w-52 rounded-lg text-xs outline-none text-fg placeholder:text-fg/35"
          style={{ background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.1)" }} />
      </div>
      <Segmented label="Group by" value={groupBy} onChange={setGroupBy} options={[{ id: "account", label: "Account" }, { id: "ticker", label: "Ticker" }, { id: "flat", label: "Flat list" }]} />
      <Segmented label="Quick filter" value={quick} onChange={setQuick} options={[{ id: "all", label: "All" }, { id: "gainers", label: "Gainers" }, { id: "losers", label: "Losers" }, { id: "top10", label: "Top 10" }]} />
      <Segmented label="Row density" value={density} onChange={setDensity} options={[{ id: "comfortable", label: "Comfortable" }, { id: "compact", label: "Compact" }]} />
      {view === "account" && (
        <button onClick={() => setExpanded(expanded.size ? new Set() : new Set(groups.map((g) => g.key)))}
          className="px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-fg/10 transition-colors" style={{ color: "rgb(var(--fg) / 0.6)", border: "1px solid rgb(var(--fg) / 0.1)" }}>
          {expanded.size ? "Collapse all" : "Expand all"}
        </button>
      )}
      <div className="ml-auto text-xs tabular-nums flex items-center gap-3" style={{ color: "rgb(var(--fg) / 0.55)" }}>
        <span>{list.length} of {holdings.length}</span>
        <span className="text-fg/80 font-semibold">{fmtMain(shownTotal)}</span>
        {shownDay !== null && <span className={shownDay >= 0 ? "text-emerald-400" : "text-red-400"}>{shownDay >= 0 ? "▲ +" : "▼ −"}{fmtMain(Math.abs(shownDay))} today</span>}
      </div>
    </div>
  );

  const flatLike = (rows: Row[]) => (
    rows.length === 0 ? (
      <div className="text-center py-12 text-fg/40 text-sm">Nothing matches these filters.</div>
    ) : (
      <div className="rounded-xl overflow-hidden" style={CARD_STYLE}>
        <div className="hidden md:block max-h-[68vh] overflow-auto">
          <HoldingsGrid rows={sortRows(rows, sortKey, sortDir)} sticky {...tableProps} />
        </div>
        <div className="md:hidden"><HoldingCards rows={sortRows(rows, sortKey, sortDir)} onEdit={setEditing} /></div>
      </div>
    )
  );

  return (
    <>
      {FilterBanner}
      {controls}

      {view === "flat" && flatLike(rowsFlat)}
      {view === "ticker" && flatLike(rowsTicker)}

      {view === "account" && (
        groups.length === 0 ? <div className="text-center py-12 text-fg/40 text-sm">Nothing matches these filters.</div> : (
          <div className="flex flex-col gap-3">
            {groups.map((group) => {
              const isOpen = expanded.has(group.key);
              const rows = sortRows(group.holdings.map((h) => rowOf(h, false)), sortKey, sortDir);
              return (
                <div key={group.key} className="rounded-xl overflow-hidden" style={CARD_STYLE}>
                  <div className="w-full flex items-center hover:bg-fg/5 transition-colors"
                    style={{ borderBottom: isOpen ? "1px solid rgb(var(--fg) / 0.07)" : "none" }}>
                    <button onClick={() => toggle(group.key)} aria-expanded={isOpen} className="flex-1 min-w-0 flex items-center gap-2 pl-4 py-3 text-left">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                        className={`shrink-0 text-fg/60 transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`}><polyline points="9 18 15 12 9 6" /></svg>
                      <span className="text-xs font-medium rounded px-2 py-0.5 capitalize shrink-0 text-fg/60" style={{ background: "rgb(var(--fg) / 0.08)" }}>{group.brokerage}</span>
                      <span className="font-semibold text-fg/80 text-sm truncate">{group.accountName}</span>
                      <span className="text-xs text-fg/50 shrink-0">· {group.holdings.length}</span>
                    </button>
                    <span className="text-xs text-fg/50 shrink-0 mx-2">{ACCOUNT_TYPE_LABELS[group.accountType] ?? group.accountType}</span>
                    <button onClick={() => toggle(group.key)} tabIndex={-1} aria-hidden className="text-right shrink-0 pr-4 py-2 leading-tight">
                      <div className="font-semibold text-fg text-sm tabular-nums">{fmtMain(group.totalUsd)}</div>
                      {group.dayUsd !== null && (
                        <div className={`text-[11px] tabular-nums ${group.dayUsd >= 0 ? "text-emerald-400" : "text-red-400"}`}>{group.dayUsd >= 0 ? "▲ +" : "▼ −"}{fmtMain(Math.abs(group.dayUsd))} today</div>
                      )}
                    </button>
                  </div>
                  {isOpen && (
                    <>
                      <div className="hidden md:block overflow-x-auto"><HoldingsGrid rows={rows} {...tableProps} /></div>
                      <div className="md:hidden"><HoldingCards rows={rows} onEdit={setEditing} /></div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {editing && (
        <EditHoldingModal holding={editing} onSave={(data) => onUpdate(editing.id, data)} onClose={() => setEditing(null)} />
      )}
    </>
  );
}
