import { useState } from "react";
import { Holding, HoldingUpdate } from "../api/client";
import { fuzzyMatch } from "./SearchBar";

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

function fmtUsd(v: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
}
function fmtPrice(v: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
}

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  taxable: "Taxable", roth_ira: "Roth IRA", ira: "IRA", "401k": "401(k)", hsa: "HSA",
};

type SortKey = "ticker" | "value" | "pnl";
type SortDir = "asc" | "desc";

interface AccountGroup {
  key: string;
  brokerage: string;
  accountName: string;
  accountType: string;
  totalUsd: number;
  holdings: Holding[];
}

function groupByAccount(holdings: Holding[]): AccountGroup[] {
  const map = new Map<string, AccountGroup>();
  for (const h of holdings) {
    const displayName = h.account_name ?? h.brokerage;
    const key = `${h.brokerage}::${displayName}`;
    if (!map.has(key)) {
      map.set(key, { key, brokerage: h.brokerage, accountName: displayName, accountType: h.account_type, totalUsd: 0, holdings: [] });
    }
    const group = map.get(key)!;
    group.totalUsd += h.value_usd;
    group.holdings.push(h);
  }
  const typeOrder: Record<string, number> = { taxable: 0, hsa: 1, ira: 2, roth_ira: 3, "401k": 4 };
  return Array.from(map.values()).sort((a, b) => {
    const bc = a.brokerage.localeCompare(b.brokerage);
    return bc !== 0 ? bc : (typeOrder[a.accountType] ?? 9) - (typeOrder[b.accountType] ?? 9);
  });
}

function sortHoldings(holdings: Holding[], key: SortKey, dir: SortDir): Holding[] {
  return [...holdings].sort((a, b) => {
    let av: number | string, bv: number | string;
    if (key === "ticker") { av = a.ticker; bv = b.ticker; }
    else if (key === "value") { av = a.value_usd; bv = b.value_usd; }
    else {
      av = a.avg_cost_usd ? a.value_usd - a.avg_cost_usd * a.quantity : -Infinity;
      bv = b.avg_cost_usd ? b.value_usd - b.avg_cost_usd * b.quantity : -Infinity;
    }
    if (typeof av === "string") return dir === "asc" ? av.localeCompare(bv as string) : (bv as string).localeCompare(av);
    return dir === "asc" ? av - (bv as number) : (bv as number) - av;
  });
}

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  return (
    <span className={`ml-1 inline-flex flex-col gap-px transition-opacity ${active ? "opacity-100" : "opacity-30"}`}>
      <span className={`block w-0 h-0 border-x-[3px] border-x-transparent border-b-[4px] ${active && dir === "asc" ? "border-b-indigo-500" : "border-b-gray-400"}`} />
      <span className={`block w-0 h-0 border-x-[3px] border-x-transparent border-t-[4px] ${active && dir === "desc" ? "border-t-indigo-500" : "border-t-gray-400"}`} />
    </span>
  );
}

function PnlPill({ pnl, pct }: { pnl: number; pct: string | null }) {
  const pos = pnl >= 0;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${pos ? "text-emerald-400" : "text-red-400"}`}
      style={{ background: pos ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)" }}>
      {pos ? "+" : "−"}{fmtUsd(Math.abs(pnl))}
      {pct && <span className="opacity-70">· {pct}%</span>}
    </span>
  );
}

function HoldingRow({ h, onEdit, onDelete }: { h: Holding; onEdit: () => void; onDelete: () => void }) {
  const costBasis = h.avg_cost_usd ? h.avg_cost_usd * h.quantity : null;
  const pnl = costBasis !== null ? h.value_usd - costBasis : null;
  const pnlPct = costBasis && costBasis > 0 ? ((pnl! / costBasis) * 100).toFixed(1) : null;
  return (
    <tr className="group hover:bg-fg/5 transition-colors" style={{ borderTop: "1px solid rgb(var(--fg) / 0.05)" }}>
      <td className="px-4 py-2.5 font-semibold text-fg">
        {h.ticker}
        {h.is_rsu && <span className="ml-1 text-xs text-violet-400 rounded px-1" style={{ background: "rgba(139,92,246,0.2)" }}>RSU</span>}
      </td>
      <td className="px-4 py-2.5 text-right text-fg/70 tabular-nums text-xs">{h.quantity}</td>
      <td className="px-4 py-2.5 text-right text-fg/70 tabular-nums text-xs">{fmtPrice(h.price_usd)}</td>
      <td className="px-4 py-2.5 text-right font-semibold text-fg tabular-nums">{fmtUsd(h.value_usd)}</td>
      <td className="px-4 py-2.5 text-right text-fg/60 tabular-nums text-xs">
        {h.avg_cost_usd ? fmtPrice(h.avg_cost_usd) : "—"}
      </td>
      <td className="px-4 py-2.5 text-right">
        {pnl !== null ? <PnlPill pnl={pnl} pct={pnlPct} /> : <span className="text-fg/50 text-xs">—</span>}
      </td>
      <td className="px-4 py-2.5 text-right">
        <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          <button onClick={onEdit} title="Edit holding"
            className="p-1 text-gray-400 hover:text-indigo-500 transition-colors rounded">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
            </svg>
          </button>
          <button onClick={onDelete} title="Delete holding"
            className="p-1 text-gray-400 hover:text-red-400 transition-colors rounded">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              <path d="M10 11v6M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
            </svg>
          </button>
        </div>
      </td>
    </tr>
  );
}

function TableHead({ sortKey, sortDir, onSort }: { sortKey: SortKey; sortDir: SortDir; onSort: (k: SortKey) => void }) {
  return (
    <thead className="text-fg/60 text-xs tracking-wide" style={{ borderBottom: "1px solid rgb(var(--fg) / 0.07)" }}>
      <tr>
        <th className="px-4 py-2 text-left">
          <button onClick={() => onSort("ticker")} className="flex items-center hover:text-fg/60 uppercase">
            Ticker <SortIcon active={sortKey === "ticker"} dir={sortDir} />
          </button>
        </th>
        <th className="px-4 py-2 text-right uppercase">Qty</th>
        <th className="px-4 py-2 text-right uppercase">Price</th>
        <th className="px-4 py-2 text-right">
          <button onClick={() => onSort("value")} className="flex items-center ml-auto hover:text-fg/60 uppercase">
            Value <SortIcon active={sortKey === "value"} dir={sortDir} />
          </button>
        </th>
        <th className="px-4 py-2 text-right uppercase">Avg Cost</th>
        <th className="px-4 py-2 text-right">
          <button onClick={() => onSort("pnl")} className="flex items-center ml-auto hover:text-fg/60 uppercase">
            P&amp;L <SortIcon active={sortKey === "pnl"} dir={sortDir} />
          </button>
        </th>
        <th className="px-4 py-2" />
      </tr>
    </thead>
  );
}

export default function HoldingsTable({ holdings, onUpdate, onDelete, filterQuery, onClearFilter }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [sortKey, setSortKey] = useState<SortKey>("value");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [editing, setEditing] = useState<Holding | null>(null);

  const filteredHoldings = filterQuery
    ? holdings.filter((h) =>
        fuzzyMatch(h.ticker, filterQuery) ||
        fuzzyMatch(h.brokerage, filterQuery) ||
        fuzzyMatch(h.account_name ?? "", filterQuery)
      )
    : null;

  if (holdings.length === 0) {
    return (
      <div className="text-center py-12 text-gray-400 text-sm">
        No holdings yet. Add your first position above or import a Positions CSV.
      </div>
    );
  }

  function handleSort(key: SortKey) {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(key); setSortDir("desc"); }
  }

  function toggle(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  }

  const FilterBanner = () => filterQuery && onClearFilter ? (
    <div className="flex items-center gap-2 mb-3 px-3 py-1.5 rounded-lg text-xs"
      style={{ background: "rgb(var(--accent) / 0.1)", border: "1px solid rgb(var(--accent) / 0.2)" }}>
      <span style={{ color: "rgb(var(--fg) / 0.7)" }}>Filtered: <strong>{filterQuery}</strong></span>
      <button onClick={onClearFilter} className="ml-auto text-base leading-none" style={{ color: "rgb(var(--fg) / 0.45)" }}>×</button>
    </div>
  ) : null;

  // Filtered flat view
  if (filteredHoldings !== null) {
    const sorted = sortHoldings(filteredHoldings, sortKey, sortDir);
    return (
      <>
        <FilterBanner />
        {filteredHoldings.length === 0 ? (
          <div className="text-center py-12 text-gray-400 text-sm">No holdings match "{filterQuery}".</div>
        ) : (
          <div className="rounded-xl overflow-hidden" style={{ background: "rgb(var(--fg) / 0.03)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--fg) / 0.08)" }}>
            <table className="min-w-full text-sm">
              <TableHead sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
              <tbody className="divide-y" style={{ "--tw-divide-opacity": 1 } as React.CSSProperties}>
                {sorted.map((h) => (
                  <HoldingRow key={h.id} h={h} onEdit={() => setEditing(h)} onDelete={() => onDelete(h.id)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        {editing && (
          <EditHoldingModal
            holding={editing}
            onSave={(data) => onUpdate(editing.id, data)}
            onClose={() => setEditing(null)}
          />
        )}
      </>
    );
  }

  // Normal grouped view
  return (
    <>
      <div className="flex flex-col gap-3">
        {groupByAccount(holdings).map((group) => {
          const isOpen = expanded.has(group.key);
          const sorted = isOpen ? sortHoldings(group.holdings, sortKey, sortDir) : group.holdings;

          return (
            <div key={group.key} className="rounded-xl overflow-hidden" style={{ background: "rgb(var(--fg) / 0.03)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--fg) / 0.08)" }}>
              <button
                onClick={() => toggle(group.key)}
                className="w-full flex items-center justify-between px-4 py-3 hover:bg-fg/5 transition-colors"
                style={{ borderBottom: isOpen ? "1px solid rgb(var(--fg) / 0.07)" : "none" }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                    strokeLinecap="round" strokeLinejoin="round"
                    className={`shrink-0 text-fg/60 transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`}>
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                  <span className="text-xs font-medium rounded px-2 py-0.5 capitalize shrink-0 text-fg/60" style={{ background: "rgb(var(--fg) / 0.08)" }}>
                    {group.brokerage}
                  </span>
                  <span className="font-semibold text-fg/80 text-sm truncate">{group.accountName}</span>
                  <span className="text-xs text-fg/60 shrink-0">{ACCOUNT_TYPE_LABELS[group.accountType] ?? group.accountType}</span>
                  <span className="text-xs text-fg/50 shrink-0">· {group.holdings.length}</span>
                </div>
                <span className="font-semibold text-fg text-sm shrink-0 ml-4">{fmtUsd(group.totalUsd)}</span>
              </button>

              {isOpen && (
                <table className="min-w-full text-sm">
                  <TableHead sortKey={sortKey} sortDir={sortDir} onSort={handleSort} />
                  <tbody className="divide-y" style={{ "--tw-divide-opacity": 1 } as React.CSSProperties}>
                    {sorted.map((h) => (
                      <HoldingRow key={h.id} h={h} onEdit={() => setEditing(h)} onDelete={() => onDelete(h.id)} />
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          );
        })}
      </div>

      {editing && (
        <EditHoldingModal
          holding={editing}
          onSave={(data) => onUpdate(editing.id, data)}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
