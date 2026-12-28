import { useEffect, useState } from "react";
import { api, BenchmarkResult, FxEffectResult } from "../api/client";
import { fmtMain, fromInr } from "../lib/money";

const PERIODS = [{ id: "6M", days: 180 }, { id: "1Y", days: 365 }, { id: "2Y", days: 730 }] as const;
const GOOD = "#34d399", BAD = "#f87171";
const pct = (v: number, d = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}%`;
const niceDate = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-US", { month: "short", year: "numeric" });

function Head({ title, period, onPeriod }: { title: string; period: number; onPeriod: (d: number) => void }) {
  return (
    <div className="flex items-center justify-between mb-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: "rgb(var(--fg) / 0.55)" }}>{title}</p>
      <div role="group" aria-label="Period" className="inline-flex rounded-md p-0.5" style={{ background: "rgb(var(--fg) / 0.06)" }}>
        {PERIODS.map((p) => (
          <button key={p.id} onClick={() => onPeriod(p.days)} aria-pressed={period === p.days} className="px-2 py-0.5 rounded text-[10px] font-semibold"
            style={{ background: period === p.days ? "rgb(var(--fg) / 0.14)" : "transparent", color: period === p.days ? "rgb(var(--fg) / 0.95)" : "rgb(var(--fg) / 0.5)" }}>{p.id}</button>
        ))}
      </div>
    </div>
  );
}

/** Your return next to the S&P 500 and Nifty 50 over the same dates, as bars on one scale. */
export function BenchmarkCard() {
  const [days, setDays] = useState<number>(365);
  const [d, setD] = useState<BenchmarkResult | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { let live = true; setD(null); setErr(false); api.getBenchmark(days).then((r) => live && setD(r)).catch(() => live && setErr(true)); return () => { live = false; }; }, [days]);

  const r = d?.result;
  const rows = r ? [{ name: "You", pct: r.you_pct, you: true }, ...r.benchmarks.map((b) => ({ ...b, you: false }))].filter((x) => x.pct !== null) as { name: string; pct: number; you: boolean }[] : [];
  const max = Math.max(1, ...rows.map((x) => Math.abs(x.pct)));
  return (
    <div className="min-w-0">
      <Head title="Versus the market" period={days} onPeriod={setDays} />
      {err ? <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.55)" }}>Couldn't load market data.</p>
        : !d ? <div className="h-24 rounded-lg animate-pulse" style={{ background: "rgb(var(--fg) / 0.05)" }} />
        : !r ? <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.55)" }}>Not enough history yet.</p>
        : (
          <>
            <div className="flex flex-col gap-2.5">
              {rows.map((x) => (
                <div key={x.name}>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span style={{ color: "rgb(var(--fg) / 0.8)", fontWeight: x.you ? 700 : 500 }}>{x.name}</span>
                    <span className="num font-semibold" style={{ color: x.pct >= 0 ? GOOD : BAD }}>{pct(x.pct)}</span>
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgb(var(--fg) / 0.07)" }}>
                    <div className="h-full rounded-full" style={{ width: `${Math.max(3, (Math.abs(x.pct) / max) * 100)}%`, background: x.you ? "rgb(var(--accent))" : "rgb(var(--fg) / 0.35)" }} />
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[10px] mt-3 leading-snug" style={{ color: "rgb(var(--fg) / 0.4)" }}>
              {niceDate(r.start_date)} to {niceDate(r.end_date)}. Your figure is your whole net worth in dollars after money you logged as added or taken out; the S&amp;P is in dollars and the Nifty in rupees, so it is a rough yardstick, not a like-for-like contest.
            </p>
          </>
        )}
    </div>
  );
}

/** What the rupee/dollar move did to what you hold today. */
export function FxCard() {
  const [days, setDays] = useState<number>(365);
  const [d, setD] = useState<FxEffectResult | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { let live = true; setD(null); setErr(false); api.getFxEffect(days).then((r) => live && setD(r)).catch(() => live && setErr(true)); return () => { live = false; }; }, [days]);
  const r = d?.result;
  return (
    <div className="min-w-0">
      <Head title="Currency effect" period={days} onPeriod={setDays} />
      {err ? <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.55)" }}>Couldn't load exchange-rate history.</p>
        : !d ? <div className="h-24 rounded-lg animate-pulse" style={{ background: "rgb(var(--fg) / 0.05)" }} />
        : !r ? <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.55)" }}>Not enough history yet.</p>
        : (
          <>
            <p className="text-[13px] leading-snug" style={{ color: "rgb(var(--fg) / 0.75)" }}>
              The dollar went from <b className="num">₹{r.usdinr_start}</b> to <b className="num">₹{r.usdinr_end}</b> ({r.rupee_change_pct <= 0 ? "rupee stronger" : "rupee weaker"} by {Math.abs(r.rupee_change_pct).toFixed(1)}%).
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <Row label="Your India assets, in dollars" value={r.india_usd_effect} fmt={(v) => fmtMain(Math.abs(v))} />
              <Row label="Your US assets, in rupees" value={r.us_inr_effect} fmt={(v) => fromInr(Math.abs(v))} />
            </div>
            <p className="text-[10px] mt-3 leading-snug" style={{ color: "rgb(var(--fg) / 0.4)" }}>
              Today's holdings valued at the rate from {niceDate(r.start_date)} versus today's rate. Positive means the exchange rate helped.
            </p>
          </>
        )}
    </div>
  );
}

function Row({ label, value, fmt }: { label: string; value: number; fmt: (v: number) => string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[12px] py-1" style={{ borderTop: "1px solid rgb(var(--fg) / 0.05)" }}>
      <span style={{ color: "rgb(var(--fg) / 0.6)" }}>{label}</span>
      <span className="num font-semibold" style={{ color: value >= 0 ? GOOD : BAD }}>{value >= 0 ? "+" : "−"}{fmt(value)}</span>
    </div>
  );
}
