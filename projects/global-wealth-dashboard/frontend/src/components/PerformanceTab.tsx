import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, CashFlow, IncomeSummary, PeriodReturns } from "../api/client";
import { useToast } from "./Toast";
import { BenchmarkCard, FxCard } from "./MarketCards";
import { Pager } from "./AllocationChart";

import { fmtMain, fmtNative, priceUsd } from "../lib/money";
const usd0 = (v: number) => fmtMain(v);
const usd2 = (v: number) => priceUsd(v);
const signed = (v: number) => `${v >= 0 ? "+" : "−"}${usd0(Math.abs(v))}`;
const pct = (v: number, d = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}%`;
const GOOD = "#34d399", BAD = "#f87171";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PERIODS = [{ id: "1M", days: 30 }, { id: "3M", days: 90 }, { id: "6M", days: 180 }, { id: "1Y", days: 365 }, { id: "All", days: 0 }] as const;

const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const niceDate = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function Label({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-3 min-h-[20px]">
      <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: "rgb(var(--fg) / 0.5)" }}>{children}</p>
      {right}
    </div>
  );
}

function Stat({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-semibold" style={{ color: "rgb(var(--fg) / 0.5)" }}>{label}</p>
      <p className="text-lg font-bold num leading-tight" style={{ color: color ?? "rgb(var(--fg) / 0.92)" }}>{value}</p>
      {sub && <p className="text-[10px] leading-snug" style={{ color: "rgb(var(--fg) / 0.42)" }}>{sub}</p>}
    </div>
  );
}

// ── returns ───────────────────────────────────────────────────────────────────

function ReturnsCard({ refreshKey, onAddFlow }: { refreshKey: string; onAddFlow: () => void }) {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]["id"]>(() => { try { return (localStorage.getItem("ow_perf_period") as never) || "All"; } catch { return "All"; } });
  const [data, setData] = useState<{ snapshots: number; result: PeriodReturns | null } | null>(null);
  const [err, setErr] = useState(false);
  const days = PERIODS.find((p) => p.id === period)?.days ?? 0;

  useEffect(() => {
    let live = true;
    setErr(false);
    api.getReturns(days).then((d) => { if (live) setData(d); }).catch(() => { if (live) setErr(true); });
    return () => { live = false; };
  }, [days, refreshKey]);

  const r = data?.result ?? null;
  const total = r ? Math.abs(r.net_contributions_usd) + Math.abs(r.market_usd) : 0;
  const contribW = r && total > 0 ? (Math.abs(r.net_contributions_usd) / total) * 100 : 0;
  const mktColor = r && r.market_usd >= 0 ? GOOD : BAD;

  return (
    <div className="min-w-0">
      <Label right={
        <div className="flex gap-0.5" role="group" aria-label="Return period">
          {PERIODS.map((p) => (
            <button key={p.id} aria-pressed={period === p.id} onClick={() => { setPeriod(p.id); try { localStorage.setItem("ow_perf_period", p.id); } catch { /* ignore */ } }}
              className="px-1.5 py-0.5 text-[10px] font-bold rounded transition-colors"
              style={{ background: period === p.id ? "rgb(var(--fg) / 0.12)" : "transparent", color: period === p.id ? "rgb(var(--fg) / 0.9)" : "rgb(var(--fg) / 0.5)" }}>{p.id}</button>
          ))}
        </div>
      }>What changed</Label>

      {err ? (
        <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.55)" }}>Couldn't load returns — is the backend running?</p>
      ) : !data ? (
        <div className="h-24 rounded-lg animate-pulse" style={{ background: "rgb(var(--fg) / 0.05)" }} />
      ) : !r ? (
        <p className="text-sm leading-relaxed" style={{ color: "rgb(var(--fg) / 0.55)" }}>
          Returns need at least two daily snapshots{data.snapshots === 1 ? " (there's one so far)" : ""}. A snapshot is saved each time prices sync, so check back after a sync on another day.
        </p>
      ) : (
        <>
          <p className="text-3xl font-black num tracking-tight leading-none" style={{ color: r.change_usd >= 0 ? GOOD : BAD }}>{signed(r.change_usd)}</p>
          <p className="text-[11px] mt-1" style={{ color: "rgb(var(--fg) / 0.45)" }}>{niceDate(r.start_date)} → {niceDate(r.end_date)} · {r.days} day{r.days === 1 ? "" : "s"}</p>

          <div className="mt-4" role="img" aria-label={`Of the ${signed(r.change_usd)} change, ${signed(r.net_contributions_usd)} is money you moved and ${signed(r.market_usd)} is market and other movement.`}>
            <div className="flex h-2.5 rounded-full overflow-hidden gap-[2px]" style={{ background: "rgb(var(--fg) / 0.06)" }}>
              {contribW > 0 && <div style={{ width: `${contribW}%`, background: "rgb(var(--accent-soft))", borderRadius: 999 }} />}
              {100 - contribW > 0 && total > 0 && <div style={{ width: `${100 - contribW}%`, background: mktColor, borderRadius: 999 }} />}
            </div>
            <div className="flex justify-between gap-3 mt-2">
              <div className="min-w-0">
                <p className="text-[10px] flex items-center gap-1.5" style={{ color: "rgb(var(--fg) / 0.55)" }}><span className="w-2 h-2 rounded-sm shrink-0" style={{ background: "rgb(var(--accent-soft))" }} />You added</p>
                <p className="text-sm font-semibold num" style={{ color: "rgb(var(--fg) / 0.85)" }}>{signed(r.net_contributions_usd)}</p>
              </div>
              <div className="min-w-0 text-right">
                <p className="text-[10px] flex items-center gap-1.5 justify-end" style={{ color: "rgb(var(--fg) / 0.55)" }}><span className="w-2 h-2 rounded-sm shrink-0" style={{ background: mktColor }} />Markets & other</p>
                <p className="text-sm font-semibold num" style={{ color: mktColor }}>{signed(r.market_usd)}</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 mt-4 pt-3" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
            <Stat label="Return" value={r.dietz_pct === null ? "—" : pct(r.dietz_pct)} color={r.dietz_pct === null ? undefined : r.dietz_pct >= 0 ? GOOD : BAD}
              sub="Gain ÷ money invested, ignoring what you added" />
            <Stat label="Per year (XIRR)" value={r.xirr_pct === null ? "—" : pct(r.xirr_pct)} color={r.xirr_pct === null ? undefined : r.xirr_pct >= 0 ? GOOD : BAD}
              sub={r.xirr_pct === null ? "Needs 30+ days of history" : r.days < 365 ? "Annualised from a short period, so it exaggerates" : "Annualised, timing of deposits included"} />
          </div>
          {r.flows_count === 0 && (
            <p className="text-[11px] mt-3 leading-snug" style={{ color: "rgb(var(--fg) / 0.5)" }}>
              No deposits or withdrawals logged in this period, so all of it counts as market movement.{" "}
              <button onClick={onAddFlow} className="underline-offset-2 hover:underline" style={{ color: "rgb(var(--accent-soft))" }}>Log one</button>
            </p>
          )}
        </>
      )}
    </div>
  );
}

// ── cash flow log ─────────────────────────────────────────────────────────────

function CashFlowCard({ flows, onChanged, formRef }: { flows: CashFlow[] | null; onChanged: () => void; formRef: React.RefObject<HTMLInputElement> }) {
  const { toast } = useToast();
  const [kind, setKind] = useState<"deposit" | "withdrawal">("deposit");
  const [amount, setAmount] = useState("");
  const [cur, setCur] = useState<"USD" | "INR">("USD");
  const [date, setDate] = useState(todayLocal());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const n = parseFloat(amount.replace(/,/g, ""));
  const ok = n > 0 && !!date;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true); setErr(null);
    try {
      await api.addCashflow({ date, kind, amount: n, currency: cur, note: note.trim() || undefined });
      setAmount(""); setNote(""); onChanged(); toast(kind === "deposit" ? "Deposit logged" : "Withdrawal logged");
    } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
    finally { setBusy(false); }
  }
  async function remove(id: number) {
    await api.deleteCashflow(id); onChanged(); toast("Removed");
  }

  const net = (flows ?? []).reduce((s, f) => s + (f.kind === "deposit" ? f.amount_usd : -f.amount_usd), 0);
  const inp = "rounded-md px-2 py-1.5 text-[12px] outline-none text-fg placeholder:text-fg/30 min-w-0";
  const inpStyle = { background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.1)" };

  return (
    <div className="min-w-0">
      <Label right={flows && flows.length > 0 ? <span className="text-[10px] num" style={{ color: "rgb(var(--fg) / 0.5)" }}>Net {signed(net)}</span> : undefined}>Money in &amp; out</Label>
      <form onSubmit={add} className="flex flex-col gap-1.5">
        <div className="flex gap-1.5">
          <div className="flex rounded-md overflow-hidden shrink-0" role="group" aria-label="Type" style={{ background: "rgb(var(--fg) / 0.06)" }}>
            {(["deposit", "withdrawal"] as const).map((k) => (
              <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)} className="px-2 py-1.5 text-[11px] font-semibold"
                style={{ background: kind === k ? "rgb(var(--accent) / 0.85)" : "transparent", color: kind === k ? "#fff" : "rgb(var(--fg) / 0.55)" }}>{k === "deposit" ? "Added" : "Took out"}</button>
            ))}
          </div>
          <input ref={formRef} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-label="Amount" placeholder="Amount" className={`${inp} flex-1 min-w-0`} style={inpStyle} />
          <select value={cur} onChange={(e) => setCur(e.target.value as "USD" | "INR")} aria-label="Currency" className={`${inp} w-[62px] shrink-0`} style={inpStyle}>
            <option value="USD">USD</option><option value="INR">INR</option>
          </select>
        </div>
        <div className="flex gap-1.5">
          <input type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} aria-label="Date" className={`${inp} w-[128px] shrink-0`} style={{ ...inpStyle, colorScheme: "dark light" }} />
          <input value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" placeholder="Note (optional)" maxLength={80} className={`${inp} flex-1 min-w-0`} style={inpStyle} />
          <button type="submit" disabled={!ok || busy} className="px-3 rounded-md text-xs font-semibold disabled:opacity-30 shrink-0" style={{ background: "rgb(var(--accent) / 0.25)", color: "rgb(var(--accent-soft))" }}>{busy ? "…" : "Add"}</button>
        </div>
        {err && <p className="text-[11px]" role="alert" style={{ color: BAD }}>{err}</p>}
      </form>
      <p className="text-[10px] mt-1.5 leading-snug" style={{ color: "rgb(var(--fg) / 0.38)" }}>Log money you move in or out of your investments, such as salary savings or a house down payment, so it isn't counted as a market gain. Amounts in rupees are converted at today's rate.</p>

      <div className="mt-3 flex flex-col">
        {flows === null ? <div className="h-16 rounded-lg animate-pulse" style={{ background: "rgb(var(--fg) / 0.05)" }} />
          : flows.length === 0 ? <p className="text-[12px]" style={{ color: "rgb(var(--fg) / 0.45)" }}>Nothing logged yet.</p>
          : flows.slice(0, 7).map((f) => (
            <div key={f.id} className="group flex items-center gap-2 py-1.5 text-[12px]" style={{ borderTop: "1px solid rgb(var(--fg) / 0.05)" }}>
              <span className="w-[68px] shrink-0 tabular-nums" style={{ color: "rgb(var(--fg) / 0.5)" }}>{new Date(f.date + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" })}</span>
              <span className="flex-1 min-w-0 truncate" style={{ color: "rgb(var(--fg) / 0.7)" }}>{f.note || (f.kind === "deposit" ? "Added" : "Took out")}</span>
              <span className="font-semibold num shrink-0" style={{ color: f.kind === "deposit" ? GOOD : BAD }}>
                {f.kind === "deposit" ? "+" : "−"}{fmtNative(f.amount, f.currency)}
              </span>
              <button onClick={() => remove(f.id)} aria-label={`Delete ${f.kind} of ${usd0(f.amount_usd)}`} className="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity p-0.5 rounded hover:bg-fg/10" style={{ color: "rgb(var(--fg) / 0.5)" }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
          ))}
        {flows && flows.length > 7 && <p className="text-[10px] pt-1" style={{ color: "rgb(var(--fg) / 0.38)" }}>+ {flows.length - 7} older</p>}
      </div>
    </div>
  );
}

// ── dividend income ───────────────────────────────────────────────────────────

function downloadIncome(inc: IncomeSummary) {
  const rows = [
    ["Ticker", "Annual dividend (USD)", "Dividend per share (USD)", "Yield %"],
    ...inc.payers.map((p) => [p.ticker, p.annual_usd.toFixed(2), p.per_share.toFixed(4), p.yield_pct === null ? "" : p.yield_pct.toFixed(2)]),
    ["Total", inc.annual_usd.toFixed(2), "", inc.portfolio_yield_pct === null ? "" : inc.portfolio_yield_pct.toFixed(2)],
    [],
    ["Month", "Estimated dividends (USD)"],
    ...inc.monthly_usd.map((v, i) => [MONTHS[i], v.toFixed(2)]),
  ];
  const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = `dividend-income-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function IncomeCard() {
  const [inc, setInc] = useState<IncomeSummary | null>(null);
  const [err, setErr] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    api.getIncome().then((d) => { if (live) setInc(d); }).catch(() => { if (live) setErr(true); });
    return () => { live = false; };
  }, []);

  const max = useMemo(() => Math.max(...(inc?.monthly_usd ?? [0]), 0.01), [inc]);
  const curMonth = new Date().getMonth();

  return (
    <div className="min-w-0">
      <Label right={inc && inc.portfolio_yield_pct !== null ? <span className="text-[10px]" style={{ color: "rgb(var(--fg) / 0.5)" }}>{inc.portfolio_yield_pct.toFixed(2)}% yield</span> : undefined}>Dividend income</Label>
      {err ? <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.55)" }}>Couldn't load dividends.</p>
        : !inc ? <div className="h-24 rounded-lg animate-pulse" style={{ background: "rgb(var(--fg) / 0.05)" }} />
        : inc.payer_count === 0 ? (
          <p className="text-sm leading-relaxed" style={{ color: "rgb(var(--fg) / 0.55)" }}>
            None of your {inc.holdings_checked} US holdings paid a dividend in the last 12 months.{inc.pending.length > 0 && ` ${inc.pending.length} couldn't be looked up: ${inc.pending.slice(0, 4).join(", ")}.`}
          </p>
        ) : (
          <>
            <p className="text-3xl font-black num tracking-tight leading-none" style={{ color: "rgb(var(--fg) / 0.92)" }}>{usd0(inc.annual_usd)}<span className="text-sm font-semibold" style={{ color: "rgb(var(--fg) / 0.45)" }}> /yr</span></p>
            <p className="text-[11px] mt-1 num" style={{ color: "rgb(var(--fg) / 0.45)" }}>≈ {usd0(inc.annual_usd / 12)} a month · based on the last 12 months of payouts</p>

            <div className="mt-4 flex items-end gap-[3px] h-14" role="img" aria-label={`Estimated dividends by month. Highest: ${usd0(max)}.`} onMouseLeave={() => setHover(null)}>
              {inc.monthly_usd.map((v, i) => (
                <div key={i} className="flex-1 flex flex-col justify-end h-full relative" onMouseEnter={() => setHover(i)} title={`${MONTHS[i]}: ${usd2(v)}`}>
                  <div style={{ height: v > 0 ? `${Math.max(6, (v / max) * 100)}%` : 2, background: v > 0 ? (i === curMonth ? "rgb(var(--accent-soft))" : "rgb(var(--accent) / 0.55)") : "rgb(var(--fg) / 0.1)", borderRadius: "3px 3px 0 0", opacity: hover === null || hover === i ? 1 : 0.5, transition: "opacity .15s" }} />
                </div>
              ))}
            </div>
            <div className="flex gap-[3px] mt-1">
              {MONTHS.map((m, i) => <span key={m} className="flex-1 text-center text-[9px]" style={{ color: i === curMonth ? "rgb(var(--fg) / 0.8)" : "rgb(var(--fg) / 0.38)", fontWeight: i === curMonth ? 700 : 400 }}>{m[0]}</span>)}
            </div>
            <p className="text-[11px] h-4 mt-1 num" style={{ color: "rgb(var(--fg) / 0.6)" }}>{hover !== null ? `${MONTHS[hover]} · ${usd2(inc.monthly_usd[hover])}` : ""}</p>

            <div className="mt-1 flex flex-col">
              {inc.payers.slice(0, 5).map((p) => (
                <div key={p.ticker} className="flex items-center gap-2 py-1 text-[12px]" style={{ borderTop: "1px solid rgb(var(--fg) / 0.05)" }}>
                  <span className="font-semibold w-14 shrink-0" style={{ color: "rgb(var(--fg) / 0.8)" }}>{p.ticker}</span>
                  <span className="flex-1 text-[10px]" style={{ color: "rgb(var(--fg) / 0.42)" }}>{p.yield_pct !== null ? `${p.yield_pct.toFixed(2)}% yield` : ""}</span>
                  <span className="font-semibold num" style={{ color: "rgb(var(--fg) / 0.8)" }}>{usd0(p.annual_usd)}</span>
                </div>
              ))}
              {(
                <button onClick={() => setAll(true)} className="self-start text-[11px] pt-1.5 font-medium underline-offset-2 hover:underline" style={{ color: "rgb(var(--accent-soft))" }}>
                  {inc.payer_count > 5 ? `+ ${inc.payer_count - 5} more payers ›` : "All payers & download ›"}
                </button>
              )}
            </div>
            {all && createPortal(
              <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }}
                onClick={(e) => { if (e.target === e.currentTarget) setAll(false); }} onKeyDown={(e) => { if (e.key === "Escape") setAll(false); }}>
                <div role="dialog" aria-label="All dividend payers" className="w-full max-w-md max-h-[85dvh] flex flex-col rounded-2xl p-5"
                  style={{ background: "rgb(var(--panel))", border: "1px solid rgb(var(--fg) / 0.12)" }}>
                  <div className="flex items-center justify-between mb-1">
                    <h3 className="font-bold text-fg text-base">Dividend payers</h3>
                    <button onClick={() => downloadIncome(inc)} className="ml-auto mr-2 text-[11px] font-medium rounded-md px-2 py-1" style={{ background: "rgb(var(--fg) / 0.08)", color: "rgb(var(--fg) / 0.75)" }}>Download CSV</button>
                    <button autoFocus onClick={() => setAll(false)} aria-label="Close" className="text-fg/60 hover:text-fg text-xl leading-none px-2">×</button>
                  </div>
                  <p className="text-[11px] mb-3 num" style={{ color: "rgb(var(--fg) / 0.5)" }}>{inc.payer_count} payers · {usd0(inc.annual_usd)} a year, from the last 12 months of payouts</p>
                  <div className="overflow-y-auto flex flex-col pr-3 -mr-1" style={{ scrollbarGutter: "stable", scrollbarWidth: "thin" }}>
                    {inc.payers.map((p) => (
                      <div key={p.ticker} className="flex items-center gap-2 py-1.5 text-[13px]" style={{ borderTop: "1px solid rgb(var(--fg) / 0.06)" }}>
                        <span className="font-semibold w-20 shrink-0" style={{ color: "rgb(var(--fg) / 0.85)" }}>{p.ticker}</span>
                        <span className="flex-1 text-[11px]" style={{ color: "rgb(var(--fg) / 0.45)" }}>{p.yield_pct !== null ? `${p.yield_pct.toFixed(2)}% yield` : ""} · {usd2(p.per_share)}/share</span>
                        <span className="font-semibold num" style={{ color: "rgb(var(--fg) / 0.85)" }}>{usd0(p.annual_usd)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>, document.body)}
            {inc.pending.length > 0 && <p className="text-[10px] mt-1.5" style={{ color: "rgb(var(--fg) / 0.38)" }}>Couldn't look up: {inc.pending.slice(0, 4).join(", ")}{inc.pending.length > 4 ? "…" : ""}. US holdings only.</p>}
          </>
        )}
    </div>
  );
}

// ── tab ───────────────────────────────────────────────────────────────────────

export default function PerformanceTab({ latestUsd }: { latestUsd: number }) {
  const [flows, setFlows] = useState<CashFlow[] | null>(null);
  const [rev, setRev] = useState(0);
  const amountRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => { api.getCashflows().then(setFlows).catch(() => setFlows([])); }, []);
  useEffect(() => { load(); }, [load]);
  const changed = () => { load(); setRev((r) => r + 1); };

  const wrap = (n: React.ReactNode) => <div className="md:max-w-3xl">{n}</div>;
  const pages = [
    { id: "returns", title: "Returns", node: wrap(<ReturnsCard refreshKey={`${rev}:${Math.round(latestUsd)}`} onAddFlow={() => amountRef.current?.focus()} />) },
    { id: "flows", title: "Money in & out", node: wrap(<CashFlowCard flows={flows} onChanged={changed} formRef={amountRef} />) },
    { id: "income", title: "Dividend income", node: wrap(<IncomeCard />) },
    { id: "market", title: "Versus the market", node: wrap(<BenchmarkCard />) },
    { id: "fx", title: "Currency effect", node: wrap(<FxCard />) },
  ];

  // Same swipeable pages as Insights: two-finger swipe, tabs or arrow keys.
  return (
    <div className="flex flex-col gap-0 min-h-0 md:h-full">
      <div className="rounded-2xl p-5 md:h-full md:flex md:flex-col" style={{ background: "rgb(var(--fg) / 0.03)", border: "1px solid rgb(var(--accent) / 0.15)" }}>
        <Pager pages={pages} />
      </div>
    </div>
  );
}
