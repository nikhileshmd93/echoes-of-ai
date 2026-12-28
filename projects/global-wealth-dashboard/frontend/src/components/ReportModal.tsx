import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { api, AssetsResponse, Goal, IncomeSummary, IndiaNetWorthResponse, LiabilitiesResponse, NetWorthResponse, NetWorthSnapshot, PeriodReturns } from "../api/client";
import { BUCKETS, bucketValues } from "../lib/allocation";

export const REPORT_EVENT = "ow:report";

const usd = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
const inr = (v: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(v);
const sgn = (v: number) => `${v >= 0 ? "+" : "−"}${usd(Math.abs(v))}`;

interface Props {
  usData: NetWorthResponse | null; indiaData: IndiaNetWorthResponse | null; assetsData: AssetsResponse | null;
  liabilitiesData: LiabilitiesResponse | null; historyData: NetWorthSnapshot[]; goalsData: Goal[]; fxRate: number | null;
  standalone?: boolean;   // true in the report's own browser tab
}

// A printed page is always black on white, whatever theme the app is in.
const INK = "#111827", MUTED = "#6b7280", RULE = "#e5e7eb";
const th = { textAlign: "left" as const, fontSize: 10, textTransform: "uppercase" as const, letterSpacing: ".08em", color: MUTED, padding: "4px 6px", borderBottom: `1px solid ${RULE}` };
const td = { fontSize: 12, padding: "5px 6px", borderBottom: `1px solid ${RULE}`, color: INK };
const R = { textAlign: "right" as const };

function H({ children }: { children: React.ReactNode }) {
  return <h2 style={{ fontSize: 13, fontWeight: 700, margin: "22px 0 6px", color: INK, breakAfter: "avoid" }}>{children}</h2>;
}

function Line({ data }: { data: NetWorthSnapshot[] }) {
  if (data.length < 2) return <p style={{ fontSize: 12, color: MUTED }}>History builds up as prices sync on different days.</p>;
  const W = 680, Ht = 124, vals = data.map((d) => d.total_usd);
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || hi * 0.01 || 1;
  const pts = data.map((d, i) => `${(i / (data.length - 1)) * W},${Ht - 28 - ((d.total_usd - lo) / span) * (Ht - 40)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${Ht}`} width="100%" height={Ht} role="img" aria-label={`Net worth from ${usd(vals[0])} to ${usd(vals[vals.length - 1])}`}>
      <polyline points={pts} fill="none" stroke="#4f46e5" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <text x="0" y={Ht - 4} fontSize="9" fill={MUTED}>{data[0].date} · {usd(vals[0])}</text>
      <text x={W} y={Ht - 4} fontSize="9" fill={MUTED} textAnchor="end">{data[data.length - 1].date} · {usd(vals[vals.length - 1])}</text>
    </svg>
  );
}

/** Where the report lives: its own tab, so the dashboard stays as it was. */
export const REPORT_URL = "/#report";

export default function ReportModal({ usData, indiaData, assetsData, liabilitiesData, historyData, goalsData, fxRate, standalone = false }: Props) {
  const [open, setOpen] = useState(standalone);
  const [all, setAll] = useState<PeriodReturns | null>(null);
  const [year, setYear] = useState<PeriodReturns | null>(null);
  const [inc, setInc] = useState<IncomeSummary | null>(null);

  useEffect(() => {
    if (standalone) return;                         // the report tab has nothing to listen for
    const on = () => { window.open(REPORT_URL, "_blank"); };
    window.addEventListener(REPORT_EVENT, on);
    return () => window.removeEventListener(REPORT_EVENT, on);
  }, [standalone]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    api.getReturns(0).then((r) => live && setAll(r.result)).catch(() => {});
    api.getReturns(365).then((r) => live && setYear(r.result)).catch(() => {});
    api.getIncome().then((r) => live && setInc(r)).catch(() => {});
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", key);
    return () => { live = false; document.removeEventListener("keydown", key); };
  }, [open]);

  const fx = fxRate ?? 0;
  const calc = useMemo(() => {
    const rate = fx || 1;
    const seg = bucketValues(usData, indiaData, assetsData, rate);
    const gross = Object.values(seg).reduce((a, b) => a + b, 0);
    const liab = (liabilitiesData?.total_usd ?? 0) + (liabilitiesData?.total_inr ?? 0) / rate;
    return { seg, gross, liab, net: gross - liab };
  }, [usData, indiaData, assetsData, liabilitiesData, fx]);

  useEffect(() => {
    if (!standalone) return;
    const prev = document.title;                      // the browser suggests this as the PDF's file name
    document.title = `Net worth report ${new Date().toISOString().slice(0, 10)}`;
    return () => { document.title = prev; };
  }, [standalone]);

  if (!open) return null;

  const us = [...(usData?.holdings ?? [])].sort((a, b) => b.value_usd - a.value_usd).slice(0, 10);
  const mf = [...(indiaData?.mf_holdings ?? [])].sort((a, b) => (b.value_inr ?? 0) - (a.value_inr ?? 0)).slice(0, 6);
  const eq = [...(indiaData?.equity_holdings ?? [])].sort((a, b) => (b.value_inr ?? 0) - (a.value_inr ?? 0)).slice(0, 6);
  const today = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const retRow = (label: string, r: PeriodReturns | null) => r && (
    <tr key={label}>
      <td style={td}>{label} <span style={{ color: MUTED }}>({r.start_date} → {r.end_date})</span></td>
      <td style={{ ...td, ...R }}>{sgn(r.change_usd)}</td>
      <td style={{ ...td, ...R }}>{sgn(r.net_contributions_usd)}</td>
      <td style={{ ...td, ...R }}>{sgn(r.market_usd)}</td>
      <td style={{ ...td, ...R }}>{r.dietz_pct === null ? "—" : `${r.dietz_pct.toFixed(1)}%`}</td>
    </tr>
  );

  return createPortal(
    <div className="ow-report fixed inset-0 z-[90] overflow-y-auto" style={{ background: "#e5e7eb" }}>
      <div className="no-print sticky top-0 z-10 flex items-center justify-between gap-3 px-4 py-2.5" style={{ background: "#111827", color: "#fff" }}>
        <span style={{ fontSize: 13 }}>Choose <b>Save as PDF</b> in the print dialog to keep a copy.</span>
        <span className="flex gap-2 shrink-0">
          <button onClick={() => window.print()} style={{ background: "#4f46e5", color: "#fff", borderRadius: 8, padding: "6px 14px", fontSize: 13, fontWeight: 600 }}>Print / Save PDF</button>
          <button onClick={() => { if (standalone) { window.close(); setTimeout(() => { window.location.href = "/"; }, 150); } else setOpen(false); }} style={{ background: "rgba(255,255,255,.12)", color: "#fff", borderRadius: 8, padding: "6px 12px", fontSize: 13 }}>Close</button>
        </span>
      </div>

      <article className="mx-auto my-6 print:my-0" style={{ background: "#fff", color: INK, maxWidth: 780, padding: "40px 44px", boxShadow: "0 4px 24px rgba(0,0,0,.12)", fontFamily: "system-ui, -apple-system, sans-serif" }}>
        <p style={{ fontSize: 10, letterSpacing: ".2em", textTransform: "uppercase", color: MUTED, fontWeight: 700 }}>Net worth report</p>
        <p style={{ fontSize: 11, color: MUTED }}>{today}</p>
        <p style={{ fontSize: 38, fontWeight: 800, letterSpacing: "-.02em", margin: "10px 0 0" }}>{usd(calc.net)}</p>
        <p style={{ fontSize: 13, color: MUTED }}>{fx ? `${inr(calc.net * fx)} at ₹${fx.toFixed(2)} per USD` : "Exchange rate not synced yet"}{calc.liab > 0 ? ` · gross ${usd(calc.gross)}, liabilities ${usd(calc.liab)}` : ""}</p>

        <H>Net worth over time</H>
        <Line data={historyData} />

        <H>Where it is</H>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th style={th}>Bucket</th><th style={{ ...th, ...R }}>Value</th><th style={{ ...th, ...R }}>Share</th></tr></thead>
          <tbody>
            {BUCKETS.filter((b) => calc.seg[b.label] > 0).map((b) => (
              <tr key={b.label}>
                <td style={td}><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: b.color, marginRight: 8 }} />{b.label}</td>
                <td style={{ ...td, ...R }}>{usd(calc.seg[b.label])}</td>
                <td style={{ ...td, ...R }}>{calc.gross > 0 ? `${((calc.seg[b.label] / calc.gross) * 100).toFixed(1)}%` : "—"}</td>
              </tr>
            ))}
            {calc.liab > 0 && <tr><td style={td}>Liabilities</td><td style={{ ...td, ...R, color: "#b91c1c" }}>−{usd(calc.liab)}</td><td style={td} /></tr>}
          </tbody>
        </table>

        {(all || year) && (
          <>
            <H>What changed</H>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>Period</th><th style={{ ...th, ...R }}>Change</th><th style={{ ...th, ...R }}>You added</th><th style={{ ...th, ...R }}>Markets &amp; other</th><th style={{ ...th, ...R }}>Return</th></tr></thead>
              <tbody>{retRow("Last 12 months", year)}{all && (!year || all.start_date !== year.start_date) && retRow("Since tracking began", all)}</tbody>
            </table>
            {all && all.flows_count === 0 && <p style={{ fontSize: 10, color: MUTED, marginTop: 4 }}>No deposits or withdrawals were logged, so every change counts as market movement.</p>}
          </>
        )}

        {us.length > 0 && (
          <>
            <H>Largest US holdings</H>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>Ticker</th><th style={{ ...th, ...R }}>Shares</th><th style={{ ...th, ...R }}>Price</th><th style={{ ...th, ...R }}>Value</th><th style={{ ...th, ...R }}>Gain / loss</th></tr></thead>
              <tbody>{us.map((h) => {
                const cost = h.avg_cost_usd ? h.avg_cost_usd * h.quantity : null;
                const g = cost ? ((h.value_usd - cost) / cost) * 100 : null;
                return (
                  <tr key={h.id}>
                    <td style={{ ...td, fontWeight: 600 }}>{h.ticker}</td>
                    <td style={{ ...td, ...R }}>{h.quantity.toLocaleString("en-US", { maximumFractionDigits: 3 })}</td>
                    <td style={{ ...td, ...R }}>{usd(h.price_usd)}</td>
                    <td style={{ ...td, ...R }}>{usd(h.value_usd)}</td>
                    <td style={{ ...td, ...R, color: g === null ? MUTED : g >= 0 ? "#047857" : "#b91c1c" }}>{g === null ? "—" : `${g >= 0 ? "+" : "−"}${Math.abs(g).toFixed(1)}%`}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </>
        )}

        {(mf.length > 0 || eq.length > 0) && (
          <>
            <H>Largest India holdings</H>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>Holding</th><th style={th}>Type</th><th style={{ ...th, ...R }}>Value</th><th style={{ ...th, ...R }}>Gain / loss</th></tr></thead>
              <tbody>
                {[...mf.map((m) => ({ n: m.scheme_name, t: "Mutual fund", v: m.value_inr ?? 0, p: m.pnl_inr, c: m.cost_inr })), ...eq.map((e) => ({ n: e.security_name, t: "Equity", v: e.value_inr ?? 0, p: e.pnl_inr, c: e.cost_inr }))]
                  .sort((a, b) => b.v - a.v).slice(0, 10).map((x, i) => (
                    <tr key={i}>
                      <td style={{ ...td, maxWidth: 330, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{x.n}</td>
                      <td style={{ ...td, color: MUTED }}>{x.t}</td>
                      <td style={{ ...td, ...R }}>{inr(x.v)}</td>
                      <td style={{ ...td, ...R, color: x.p == null ? MUTED : x.p >= 0 ? "#047857" : "#b91c1c" }}>{x.p == null || !x.c ? "—" : `${x.p >= 0 ? "+" : "−"}${Math.abs((x.p / x.c) * 100).toFixed(1)}%`}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </>
        )}

        {goalsData.length > 0 && (
          <>
            <H>Goals</H>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>Goal</th><th style={{ ...th, ...R }}>Target</th><th style={{ ...th, ...R }}>Progress</th></tr></thead>
              <tbody>{goalsData.map((g) => (
                <tr key={g.id}><td style={td}>{g.name}</td><td style={{ ...td, ...R }}>{usd(g.target_usd)}</td><td style={{ ...td, ...R }}>{Math.min(100, (calc.net / g.target_usd) * 100).toFixed(0)}%</td></tr>
              ))}</tbody>
            </table>
          </>
        )}

        {inc && inc.payer_count > 0 && (
          <>
            <H>Dividend income (US, estimated)</H>
            <p style={{ fontSize: 12 }}>About <b>{usd(inc.annual_usd)}</b> a year{inc.portfolio_yield_pct !== null ? ` (${inc.portfolio_yield_pct.toFixed(2)}% yield)` : ""}, from {inc.payer_count} payer{inc.payer_count === 1 ? "" : "s"}; largest: {inc.payers.slice(0, 3).map((p) => `${p.ticker} ${usd(p.annual_usd)}`).join(", ")}. Based on the last 12 months of payouts.</p>
          </>
        )}

        {(liabilitiesData?.liabilities.length ?? 0) > 0 && (
          <>
            <H>Liabilities</H>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>Name</th><th style={{ ...th, ...R }}>Rate</th><th style={{ ...th, ...R }}>Balance</th></tr></thead>
              <tbody>{liabilitiesData!.liabilities.map((l) => (
                <tr key={l.id}><td style={td}>{l.name}</td><td style={{ ...td, ...R }}>{l.interest_rate != null ? `${l.interest_rate}%` : "—"}</td><td style={{ ...td, ...R }}>{l.currency === "USD" ? usd(l.balance) : inr(l.balance)}</td></tr>
              ))}</tbody>
            </table>
          </>
        )}

        <p style={{ fontSize: 10, color: MUTED, marginTop: 28, paddingTop: 10, borderTop: `1px solid ${RULE}`, lineHeight: 1.5 }}>
          Generated from data in Global Wealth Dashboard on {today}. Values use the most recent synced prices and exchange rate and are estimates, not statements from your brokers or banks. This is not financial advice.
        </p>
      </article>
    </div>,
    document.body,
  );
}
