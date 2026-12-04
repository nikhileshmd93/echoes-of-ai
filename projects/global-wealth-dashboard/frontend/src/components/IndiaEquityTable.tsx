import { useMemo, useState } from "react";
import { api, IndiaEquityHolding } from "../api/client";

import { fuzzyMatch } from "./SearchBar";

interface Props {
  holdings: IndiaEquityHolding[];
  onRefresh: () => Promise<void>;
  filterQuery?: string;
  onClearFilter?: () => void;
}

function fmtInr(v: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(v);
}

type SortKey = "security_name" | "quantity" | "price_inr" | "value_inr" | "pnl_inr";
type SortDir = "asc" | "desc";

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  return (
    <span className={`ml-1 inline-flex flex-col gap-px transition-opacity ${active ? "opacity-100" : "opacity-30"}`}>
      <span className={`block w-0 h-0 border-x-[3px] border-x-transparent border-b-[4px] ${active && dir === "asc" ? "border-b-amber-400" : "border-b-gray-400"}`} />
      <span className={`block w-0 h-0 border-x-[3px] border-x-transparent border-t-[4px] ${active && dir === "desc" ? "border-t-amber-400" : "border-t-gray-400"}`} />
    </span>
  );
}

function EditModal({ holding, onClose, onSave }: {
  holding: IndiaEquityHolding;
  onClose: () => void;
  onSave: (data: { quantity: number; avg_cost_inr: number | null; price_inr: number | null }) => Promise<void>;
}) {
  const [quantity, setQuantity] = useState(holding.quantity.toString());
  const [avgCost, setAvgCost] = useState(holding.avg_cost_inr?.toString() ?? "");
  const [price, setPrice] = useState(holding.price_inr?.toString() ?? "");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    await onSave({
      quantity: parseFloat(quantity),
      avg_cost_inr: avgCost ? parseFloat(avgCost) : null,
      price_inr: price ? parseFloat(price) : null,
    });
    setSaving(false);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgb(var(--bg) / 0.6)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" }} onClick={onClose}>
      <div className="rounded-2xl p-6 w-full max-w-sm mx-4" style={{ background: "rgb(var(--panel) / 0.95)", backdropFilter: "blur(40px)", WebkitBackdropFilter: "blur(40px)", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)" }} onClick={(e) => e.stopPropagation()}>
        <h3 className="font-semibold text-fg mb-1 text-sm leading-tight">{holding.security_name}</h3>
        <p className="text-xs text-fg/65 mb-4">{holding.isin}</p>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg/40">Quantity</span>
            <input type="number" value={quantity} onChange={(e) => setQuantity(e.target.value)}
              className="rounded-lg px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" }} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg/40">Avg Cost (₹)</span>
            <input type="number" value={avgCost} onChange={(e) => setAvgCost(e.target.value)} placeholder="—"
              className="rounded-lg px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" }} />
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className="text-xs font-medium text-fg/40">Manual Price (₹)
              <span className="text-fg/50 font-normal ml-1">— overwritten on next sync</span>
            </span>
            <input type="number" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="auto"
              className="rounded-lg px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-amber-400/50"
              style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" }} />
          </label>
        </div>
        <div className="flex gap-2 mt-5">
          <button onClick={onClose} className="flex-1 px-4 py-2 text-sm text-fg/40 hover:text-fg/70 rounded-lg transition-colors" style={{ border: "1px solid rgb(var(--fg) / 0.1)" }}>Cancel</button>
          <button onClick={handleSave} disabled={saving}
            className="flex-1 px-4 py-2 text-sm font-medium text-fg rounded-lg disabled:opacity-50 transition-colors"
            style={{ background: "rgba(245,158,11,0.8)", border: "1px solid rgba(245,158,11,0.3)" }}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function IndiaEquityTable({ holdings, onRefresh, filterQuery, onClearFilter }: Props) {
  const [editing, setEditing] = useState<IndiaEquityHolding | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("value_inr");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  async function handleDelete(h: IndiaEquityHolding) {
    if (!confirm(`Delete ${h.security_name}?`)) return;
    await api.deleteEquityHolding(h.id);
    await onRefresh();
  }

  async function handleSave(id: number, data: Parameters<typeof api.updateEquityHolding>[1]) {
    await api.updateEquityHolding(id, data);
    await onRefresh();
  }

  function handleSort(key: SortKey) {
    if (sortKey === key) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(key); setSortDir("desc"); }
  }

  const sorted = useMemo(() => {
    return [...holdings].sort((a, b) => {
      let av: number | string, bv: number | string;
      switch (sortKey) {
        case "security_name": av = a.security_name; bv = b.security_name; break;
        case "quantity": av = a.quantity; bv = b.quantity; break;
        case "price_inr": av = a.price_inr ?? 0; bv = b.price_inr ?? 0; break;
        case "value_inr": av = a.value_inr ?? 0; bv = b.value_inr ?? 0; break;
        case "pnl_inr": av = a.pnl_inr ?? -Infinity; bv = b.pnl_inr ?? -Infinity; break;
        default: av = 0; bv = 0;
      }
      if (typeof av === "string") return sortDir === "asc" ? av.localeCompare(bv as string) : (bv as string).localeCompare(av);
      return sortDir === "asc" ? (av as number) - (bv as number) : (bv as number) - (av as number);
    });
  }, [holdings, sortKey, sortDir]);

  const displayed = filterQuery
    ? sorted.filter((h) =>
        fuzzyMatch(h.security_name, filterQuery) ||
        fuzzyMatch(h.isin, filterQuery)
      )
    : sorted;

  if (holdings.length === 0) {
    return (
      <div className="text-center py-10 text-gray-400 text-sm">
        No India demat equity holdings found in the CAS.
      </div>
    );
  }

  return (
    <>
      {filterQuery && onClearFilter && (
        <div className="flex items-center gap-2 mx-4 mt-3 px-3 py-1.5 rounded-lg text-xs"
          style={{ background: "rgb(var(--accent) / 0.1)", border: "1px solid rgb(var(--accent) / 0.2)" }}>
          <span style={{ color: "rgb(var(--fg) / 0.7)" }}>Filtered: <strong>{filterQuery}</strong></span>
          <button onClick={onClearFilter} className="ml-auto text-base leading-none" style={{ color: "rgb(var(--fg) / 0.45)" }}>×</button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="text-fg/75 uppercase text-xs tracking-wide" style={{ borderBottom: "1px solid rgb(var(--fg) / 0.07)" }}>
            <tr>
              <th className="px-4 py-3 text-left">
                <button onClick={() => handleSort("security_name")} className="flex items-center hover:text-fg/85 uppercase">
                  Security <SortIcon active={sortKey === "security_name"} dir={sortDir} />
                </button>
              </th>
              <th className="px-4 py-3 text-left">ISIN</th>
              <th className="px-4 py-3 text-right">
                <button onClick={() => handleSort("quantity")} className="flex items-center ml-auto hover:text-fg/85 uppercase">
                  Qty <SortIcon active={sortKey === "quantity"} dir={sortDir} />
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button onClick={() => handleSort("price_inr")} className="flex items-center ml-auto hover:text-fg/85 uppercase">
                  Price (INR) <SortIcon active={sortKey === "price_inr"} dir={sortDir} />
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button onClick={() => handleSort("value_inr")} className="flex items-center ml-auto hover:text-fg/85 uppercase">
                  Value (INR) <SortIcon active={sortKey === "value_inr"} dir={sortDir} />
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button onClick={() => handleSort("pnl_inr")} className="flex items-center ml-auto hover:text-fg/85 uppercase">
                  P&amp;L <SortIcon active={sortKey === "pnl_inr"} dir={sortDir} />
                </button>
              </th>
              <th className="px-4 py-3 w-16" />
            </tr>
          </thead>
          <tbody>
            {displayed.map((h) => {
              const pnlPct =
                h.pnl_inr !== null && h.cost_inr
                  ? ((h.pnl_inr / h.cost_inr) * 100).toFixed(1)
                  : null;

              return (
                <tr key={h.id} className="group hover:bg-fg/5 transition-colors" style={{ borderTop: "1px solid rgb(var(--fg) / 0.05)" }}>
                  <td className="px-4 py-3 font-medium text-fg/90">{h.security_name}</td>
                  <td className="px-4 py-3 text-xs text-fg/75">{h.isin}</td>
                  <td className="px-4 py-3 text-right text-fg/75">{h.quantity}</td>
                  <td className="px-4 py-3 text-right text-fg/75">
                    {h.price_inr !== null ? `₹${h.price_inr.toLocaleString("en-IN")}` : "—"}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-fg">
                    {h.value_inr !== null ? fmtInr(h.value_inr) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {h.pnl_inr !== null ? (
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${h.pnl_inr >= 0 ? "text-emerald-400" : "text-red-400"}`}
                        style={{ background: h.pnl_inr >= 0 ? "rgba(16,185,129,0.15)" : "rgba(239,68,68,0.15)" }}>
                        {h.pnl_inr >= 0 ? "+" : "−"}{fmtInr(Math.abs(h.pnl_inr))}
                        {pnlPct && <span className="opacity-70">· {pnlPct}%</span>}
                      </span>
                    ) : <span className="text-fg/50 text-xs">—</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={() => setEditing(h)} className="p-1.5 rounded hover:bg-amber-50 text-gray-400 hover:text-amber-600 transition-colors" title="Edit">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                      <button onClick={() => handleDelete(h)} className="p-1.5 rounded hover:bg-red-50 text-gray-400 hover:text-red-500 transition-colors" title="Delete">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          <path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                        </svg>
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editing && (
        <EditModal
          holding={editing}
          onClose={() => setEditing(null)}
          onSave={(data) => handleSave(editing.id, data)}
        />
      )}
    </>
  );
}
