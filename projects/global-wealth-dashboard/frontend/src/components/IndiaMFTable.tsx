import { fromInr, priceInr, numInr } from "../lib/money";
import { Fragment, useMemo, useState } from "react";
import { api, IndiaMFHolding } from "../api/client";

import { fuzzyMatch } from "./SearchBar";
import { Delta, WeightBar } from "./tableKit";
import HoldingPerformance from "./HoldingPerformance";

interface Props {
  holdings: IndiaMFHolding[];
  onRefresh: () => Promise<void>;
  filterQuery?: string;
  onClearFilter?: () => void;
}

function fmtUnits(v: number) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(v);
}

type SortKey = "scheme_name" | "units" | "nav_inr" | "value_inr" | "pnl_inr";
type SortDir = "asc" | "desc";

function SortIcon({ active, dir }: { active: boolean; dir: SortDir }) {
  return (
    <span className={`ml-1 inline-flex flex-col gap-px transition-opacity ${active ? "opacity-100" : "opacity-30"}`}>
      <span className={`block w-0 h-0 border-x-[3px] border-x-transparent border-b-[4px] ${active && dir === "asc" ? "border-b-orange-400" : "border-b-gray-400"}`} />
      <span className={`block w-0 h-0 border-x-[3px] border-x-transparent border-t-[4px] ${active && dir === "desc" ? "border-t-orange-400" : "border-t-gray-400"}`} />
    </span>
  );
}

function EditModal({ holding, onClose, onSave }: {
  holding: IndiaMFHolding;
  onClose: () => void;
  onSave: (data: { units: number; avg_cost_inr: number | null; nav_inr: number | null }) => Promise<void>;
}) {
  const [units, setUnits] = useState(holding.units.toString());
  const [avgCost, setAvgCost] = useState(holding.avg_cost_inr?.toString() ?? "");
  const [nav, setNav] = useState(holding.nav_inr?.toString() ?? "");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    await onSave({
      units: parseFloat(units),
      avg_cost_inr: avgCost ? parseFloat(avgCost) : null,
      nav_inr: nav ? parseFloat(nav) : null,
    });
    setSaving(false);
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgb(var(--bg) / 0.6)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" }} onClick={onClose}>
      <div className="rounded-2xl p-6 w-full max-w-sm mx-4" style={{ background: "rgb(var(--panel) / 0.95)", backdropFilter: "blur(40px)", WebkitBackdropFilter: "blur(40px)", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)" }} onClick={(e) => e.stopPropagation()}>
        <h3 className="font-semibold text-fg mb-1 text-sm leading-tight">{holding.scheme_name}</h3>
        {holding.folio_no && <p className="text-xs text-fg/65 mb-4">Folio {holding.folio_no}</p>}
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg/40">Units</span>
            <input type="number" value={units} onChange={(e) => setUnits(e.target.value)}
              className="rounded-lg px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-orange-400/50"
              style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" }} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-fg/40">Avg Cost / Unit (₹)</span>
            <input type="number" value={avgCost} onChange={(e) => setAvgCost(e.target.value)} placeholder="—"
              className="rounded-lg px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-orange-400/50"
              style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" }} />
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            <span className="text-xs font-medium text-fg/40">Manual NAV (₹)
              <span className="text-fg/50 font-normal ml-1">— overwritten on next sync</span>
            </span>
            <input type="number" value={nav} onChange={(e) => setNav(e.target.value)} placeholder="auto"
              className="rounded-lg px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-orange-400/50"
              style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" }} />
          </label>
        </div>
        <div className="flex gap-2 mt-5">
          <button onClick={onClose} className="flex-1 px-4 py-2 text-sm text-fg/40 hover:text-fg/70 rounded-lg transition-colors" style={{ border: "1px solid rgb(var(--fg) / 0.1)" }}>Cancel</button>
          <button onClick={handleSave} disabled={saving}
            className="flex-1 px-4 py-2 text-sm font-medium text-fg rounded-lg disabled:opacity-50 transition-colors"
            style={{ background: "rgba(249,115,22,0.8)", border: "1px solid rgba(249,115,22,0.3)" }}>
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function IndiaMFTable({ holdings, onRefresh, filterQuery, onClearFilter }: Props) {
  const [open, setOpen] = useState<Set<number>>(new Set());
  const toggle = (id: number) => setOpen((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [editing, setEditing] = useState<IndiaMFHolding | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("value_inr");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [q, setQ] = useState("");

  async function handleDelete(h: IndiaMFHolding) {
    if (!confirm(`Delete ${h.scheme_name}?`)) return;
    await api.deleteMFHolding(h.id);
    await onRefresh();
  }

  async function handleSave(id: number, data: Parameters<typeof api.updateMFHolding>[1]) {
    await api.updateMFHolding(id, data);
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
        case "scheme_name": av = a.scheme_name; bv = b.scheme_name; break;
        case "units": av = a.units; bv = b.units; break;
        case "nav_inr": av = a.nav_inr ?? 0; bv = b.nav_inr ?? 0; break;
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
        fuzzyMatch(h.scheme_name, filterQuery) ||
        fuzzyMatch(h.isin ?? "", filterQuery) ||
        fuzzyMatch(h.folio_no ?? "", filterQuery)
      )
    : sorted;

  if (holdings.length === 0) {
    return (
      <div className="text-center py-10 text-gray-400 text-sm">
        No MF holdings. Import your MF Central CAS to get started.
      </div>
    );
  }

  const shown = q.trim() ? displayed.filter((h) => fuzzyMatch(h.scheme_name, q) || fuzzyMatch(h.isin ?? "", q) || fuzzyMatch(h.folio_no ?? "", q)) : displayed;
  const total = holdings.reduce((s, h) => s + (h.value_inr ?? 0), 0);
  const maxW = Math.max(0, ...shown.map((h) => (total > 0 ? ((h.value_inr ?? 0) / total) * 100 : 0)));

  return (
    <>
      {filterQuery && onClearFilter && (
        <div className="flex items-center gap-2 mx-4 mt-3 px-3 py-1.5 rounded-lg text-xs"
          style={{ background: "rgb(var(--accent) / 0.1)", border: "1px solid rgb(var(--accent) / 0.2)" }}>
          <span style={{ color: "rgb(var(--fg) / 0.7)" }}>Filtered: <strong>{filterQuery}</strong></span>
          <button onClick={onClearFilter} className="ml-auto text-base leading-none" style={{ color: "rgb(var(--fg) / 0.45)" }}>×</button>
        </div>
      )}
      <div className="flex items-center gap-3 px-4 pt-3 pb-2">
        <div className="relative">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg/40" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search holdings"
            className="pl-8 pr-3 py-1.5 w-52 rounded-lg text-xs outline-none text-fg placeholder:text-fg/35"
            style={{ background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.1)" }} />
        </div>
        <span className="ml-auto text-xs tabular-nums" style={{ color: "rgb(var(--fg) / 0.5)" }}>{shown.length} of {holdings.length}</span>
      </div>
      <div className="hidden md:block overflow-auto max-h-[68vh]">
        <table className="min-w-full text-sm">
          <thead className="text-fg/55 uppercase text-[11px] tracking-wide sticky top-0 z-10" style={{ borderBottom: "1px solid rgb(var(--fg) / 0.07)", background: "rgb(var(--panel) / 0.97)" }}>
            <tr>
              <th className="px-4 py-3 text-left">
                <button onClick={() => handleSort("scheme_name")} className="flex items-center hover:text-fg/85 uppercase">
                  Scheme <SortIcon active={sortKey === "scheme_name"} dir={sortDir} />
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button onClick={() => handleSort("units")} className="flex items-center ml-auto hover:text-fg/85 uppercase">
                  Units <SortIcon active={sortKey === "units"} dir={sortDir} />
                </button>
              </th>
              <th className="px-4 py-3 text-right">
                <button onClick={() => handleSort("nav_inr")} className="flex items-center ml-auto hover:text-fg/85 uppercase">
                  NAV <SortIcon active={sortKey === "nav_inr"} dir={sortDir} />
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
            {shown.map((h) => {
              const pnlPct =
                h.pnl_inr !== null && h.cost_inr
                  ? ((h.pnl_inr / h.cost_inr) * 100).toFixed(1)
                  : null;

              return (
                <Fragment key={h.id}>
                <tr className="group hover:bg-fg/5 transition-colors cursor-pointer" aria-expanded={open.has(h.id)} onClick={() => toggle(h.id)} style={{ borderTop: "1px solid rgb(var(--fg) / 0.05)", background: open.has(h.id) ? "rgb(var(--fg) / 0.03)" : undefined }}>
                  <td className="px-4 py-3">
                    <div className="flex items-start gap-2">
                    <span className={`text-fg/40 text-[10px] mt-1 transition-transform ${open.has(h.id) ? "rotate-90" : ""}`}>▶</span>
                    <div className="min-w-0">
                    <p className="font-medium text-fg/90 leading-tight">{h.scheme_name}</p>
                    <p className="text-[11px] text-fg/45 mt-0.5">{[h.folio_no ? `Folio ${h.folio_no}` : null, h.isin].filter(Boolean).join(" · ")}</p>
                    </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right text-fg/75">{fmtUnits(h.units)}</td>
                  <td className="px-4 py-3 text-right text-fg/75">
                    {h.nav_inr !== null ? priceInr(h.nav_inr, 4) : "—"}
                    {h.nav_date && <span className="block text-xs text-fg/25">{h.nav_date}</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="font-semibold text-fg tabular-nums leading-tight">{h.value_inr !== null ? fromInr(h.value_inr) : "—"}</div>
                    {h.value_inr !== null && <div className="mt-1"><WeightBar pct={total > 0 ? (h.value_inr / total) * 100 : 0} max={maxW} /></div>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Delta amount={h.pnl_inr} pct={pnlPct !== null ? parseFloat(pnlPct) : null} fmt={fromInr} />
                  </td>
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button onClick={() => setEditing(h)} className="p-1.5 rounded hover:bg-orange-50 text-gray-400 hover:text-orange-600 transition-colors" title="Edit">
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
                {open.has(h.id) && (
                  <tr><td colSpan={6} className="p-0">
                    <HoldingPerformance noun="NAV" load={() => api.getIndiaMFPerformance(h.id)} fmt={(v) => priceInr(v, 4)} conv={numInr} avgCost={h.avg_cost_inr}
            position={[
              { label: "Units", value: fmtUnits(h.units) },
              ...(h.value_inr !== null ? [{ label: "Value", value: fromInr(h.value_inr) }] : []),
              ...(h.cost_inr ? [{ label: "Invested", value: fromInr(h.cost_inr) }] : []),
              ...(h.avg_cost_inr ? [{ label: "Average cost (NAV)", value: priceInr(h.avg_cost_inr, 4) }] : []),
              ...(h.pnl_inr !== null ? [{ label: "Total P&L", value: `${h.pnl_inr >= 0 ? "+" : "−"}${fromInr(Math.abs(h.pnl_inr))}${h.cost_inr ? ` (${h.pnl_inr >= 0 ? "+" : "−"}${Math.abs(h.pnl_inr / h.cost_inr * 100).toFixed(1)}%)` : ""}`, tone: (h.pnl_inr >= 0 ? "up" : "down") as "up" | "down" }] : []),
            ]} />
                  </td></tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="md:hidden">
        {shown.map((h) => (
          <li key={h.id} style={{ borderTop: "1px solid rgb(var(--fg) / 0.06)" }}>
            <div onClick={() => setEditing(h)} className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <div className="font-medium text-fg text-sm truncate">{h.scheme_name}</div>
              <div className="text-[11px] text-fg/45 truncate">{`${fmtUnits(h.units)} units`}</div>
              <button onClick={(e) => { e.stopPropagation(); toggle(h.id); }} aria-expanded={open.has(h.id)} className="mt-1 text-[11px] font-medium text-indigo-400">{open.has(h.id) ? "Hide chart ▴" : "Chart & details ▾"}</button>
            </div>
            <div className="text-right shrink-0">
              <div className="tabular-nums text-sm font-semibold text-fg">{h.value_inr !== null ? fromInr(h.value_inr) : "—"}</div>
              {h.pnl_inr !== null && <div className={`text-[11px] tabular-nums ${h.pnl_inr >= 0 ? "text-emerald-400" : "text-red-400"}`}>{h.pnl_inr >= 0 ? "+" : "−"}{fromInr(Math.abs(h.pnl_inr))}</div>}
            </div>
            </div>
            {open.has(h.id) && (
              <HoldingPerformance noun="NAV" load={() => api.getIndiaMFPerformance(h.id)} fmt={(v) => priceInr(v, 4)} conv={numInr} avgCost={h.avg_cost_inr}
                position={[
                  { label: "Units", value: fmtUnits(h.units) },
                  ...(h.value_inr !== null ? [{ label: "Value", value: fromInr(h.value_inr) }] : []),
                  ...(h.avg_cost_inr ? [{ label: "Average cost", value: priceInr(h.avg_cost_inr, 4) }] : []),
                ]} />
            )}
          </li>
        ))}
      </ul>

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
