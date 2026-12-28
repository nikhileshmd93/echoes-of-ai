import { useEffect, useState } from "react";
import { api } from "../api/client";
import { fmtMain } from "../lib/money";
import { BenchmarkCard } from "./MarketCards";
import { IncomeCard } from "./PerformanceTab";

const GOOD = "#34d399", BAD = "#f87171";
const L = "text-[10px] font-bold uppercase tracking-[0.18em]";
const day = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const mon = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-US", { month: "short", year: "2-digit" });
type Row = { date: string; invested: number; value: number; net: number | null };

/** Back of the US summary card: how much you add, dividends, and how you compare with the market. */
export default function USInsights() {
  const [h, setH] = useState<Row[] | null>(null);
  const [hov, setHov] = useState<number | null>(null);
  const [pin, setPin] = useState<number | null>(null);
  const sel = hov ?? pin;
  useEffect(() => { api.getUsInvestingHistory().then(setH).catch(() => setH([])); }, []);
  const rows = (h ?? []).filter((r) => r.net !== null);
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.net!)));
  const first = h && h.length > 1 ? h[0] : null, last = h && h.length > 1 ? h[h.length - 1] : null;
  const netTotal = rows.reduce((t, r) => t + r.net!, 0);
  const days = first && last ? Math.max(1, (new Date(last.date).getTime() - new Date(first.date).getTime()) / 864e5) : 0;
  const perMonth = first && last ? (netTotal / days) * 30.4 : null;
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="min-w-0">
        <p className={L} style={{ color: "rgb(var(--fg) / 0.55)" }}>How much you add</p>
        {h === null ? <div className="h-24 mt-3 rounded-lg animate-pulse" style={{ background: "rgb(var(--fg) / 0.05)" }} />
          : rows.length === 0 ? <p className="text-sm mt-3" style={{ color: "rgb(var(--fg) / 0.6)" }}>Import your Fidelity positions file at least twice and the change between uploads shows here.</p>
          : (
            <>
              {perMonth !== null && (
                <p className="text-3xl font-black num mt-2" style={{ color: perMonth >= 0 ? GOOD : BAD }}>
                  {perMonth >= 0 ? "+" : "−"}{fmtMain(Math.abs(perMonth))}<span className="text-sm font-semibold" style={{ color: "rgb(var(--fg) / 0.45)" }}> /month</span>
                </p>
              )}
              <p className="text-[11px] mt-1" style={{ color: "rgb(var(--fg) / 0.45)" }}>Net, from the change in what you have invested between uploads</p>
              <div className="flex items-end gap-1 h-20 mt-4" role="img" aria-label="Net added between uploads" onMouseLeave={() => setHov(null)}>
                {rows.map((r, i) => (
                  <div key={r.date} className="flex-1 min-w-[6px] h-full flex items-end cursor-default" onMouseEnter={() => setHov(i)} onClick={() => setPin(pin === i ? null : i)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPin(pin === i ? null : i); } }} tabIndex={0} role="button" aria-pressed={pin === i}>
                    <div className="w-full rounded-sm transition-opacity"
                      style={{ height: `${Math.max(4, (Math.abs(r.net!) / max) * 100)}%`, background: r.net! >= 0 ? "rgb(var(--accent) / 0.7)" : BAD, opacity: sel === null || sel === i ? 1 : 0.4 }} />
                  </div>
                ))}
              </div>
              <p className="text-[11px] mt-2 h-4 num" style={{ color: sel === null ? "rgb(var(--fg) / 0.4)" : "rgb(var(--fg) / 0.9)" }}>
                {sel === null
                  ? `${mon(rows[0].date)} to ${mon(rows[rows.length - 1].date)}, ${rows.length} uploads. Hover or click a bar for details`
                  : <>{day(rows[sel].date)}: <b style={{ color: rows[sel].net! >= 0 ? GOOD : BAD }}>{rows[sel].net! >= 0 ? "+" : "−"}{fmtMain(Math.abs(rows[sel].net!))}</b> {rows[sel].net! >= 0 ? "added" : "taken out"}</>}
              </p>
            </>
          )}
      </div>
      <IncomeCard />
      <BenchmarkCard />
    </div>
  );
}
