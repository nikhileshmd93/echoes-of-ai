import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, MFAnalytics, MFFromFiles } from "../api/client";
import { fromInr } from "../lib/money";
import { useToast } from "./Toast";
import { Pager } from "./AllocationChart";

const GOOD = "#34d399", BAD = "#f87171";
const pct = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}%`;
const mon = (m: string) => new Date(m + "-01T00:00:00").toLocaleDateString("en-US", { month: "short", year: "2-digit" });
const day = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-US", { month: "short", year: "numeric" });
const L = "text-[10px] font-bold uppercase tracking-[0.18em]";

/** Exact mutual-fund returns, SIPs and a tax estimate, from a detailed statement (CAS). */
export default function MFInsights({ onChanged }: { onChanged?: () => void }) {
  const { toast } = useToast();
  const [a, setA] = useState<MFAnalytics | null | undefined>(undefined);
  const [ff, setFf] = useState<MFFromFiles | null>(null);
  const [showFunds, setShowFunds] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState("");
  const [open, setOpen] = useState(false);
  const [hov, setHov] = useState<number | null>(null);
  const [allSips, setAllSips] = useState(false);
  const [pin, setPin] = useState<number | null>(null);
  const sel = hov ?? pin;
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => { api.getMFAnalytics().then((r) => { setA(r.analytics); setFf(r.from_files); }).catch(() => setA(null)); }, []);
  useEffect(() => { load(); }, [load]);

  async function upload(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    try {
      const r = await api.importMFTransactions(f, pw);
      toast(`Read ${r.transactions_found} transactions from ${r.funds} funds (${r.transactions_added} new)`);
      load(); onChanged?.();
    } catch (e) { toast(e instanceof Error ? e.message : "Could not read that file"); }
    finally { setBusy(false); if (fileRef.current) fileRef.current.value = ""; }
  }

  const picker = (
    <div className="flex items-center gap-2 flex-wrap">
      <input ref={fileRef} type="file" accept="application/pdf" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
      <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="PDF password (if any)" aria-label="PDF password"
        className="rounded-md px-2.5 py-1.5 text-xs w-44" style={{ background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.1)", color: "rgb(var(--fg))" }} />
      <button onClick={() => fileRef.current?.click()} disabled={busy} className="rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
        style={{ background: "rgb(var(--accent) / 0.25)", color: "rgb(var(--accent-soft))" }}>{busy ? "Reading…" : a ? "Add another statement" : "Import detailed statement"}</button>
    </div>
  );

  const files = ff && (
    <div className="rounded-xl p-4 md:p-5" style={{ background: "rgb(var(--fg) / 0.03)", border: "1px solid rgb(var(--fg) / 0.08)" }}>
      <p className={L} style={{ color: "rgb(var(--fg) / 0.55)" }}>From your monthly MF Central files</p>
      <p className="text-[11px] mt-1" style={{ color: "rgb(var(--fg) / 0.45)" }}>{ff.uploads} uploads, {day(ff.from)} to {day(ff.to)}. Every fund you hold is covered; returns are for this period only</p>
      <div className="grid gap-5 md:grid-cols-3 mt-4">
        <div>
          <p className={L} style={{ color: "rgb(var(--fg) / 0.45)" }}>Return over the period</p>
          {ff.return_pct !== null && <p className="text-3xl font-black num mt-1" style={{ color: ff.return_pct >= 0 ? GOOD : BAD }}>{pct(ff.return_pct)}</p>}
          <p className="text-[11px] mt-1 num" style={{ color: "rgb(var(--fg) / 0.5)" }}>
            {ff.gain >= 0 ? "+" : "−"}{fromInr(Math.abs(ff.gain))} gain{ff.xirr_pct !== null ? ` · about ${pct(ff.xirr_pct)} a year` : ""}
          </p>
          <p className="text-[11px] mt-1 num" style={{ color: "rgb(var(--fg) / 0.5)" }}>You added {fromInr(ff.net_added)} in this time</p>
        </div>
        <div className="md:col-span-2 min-w-0">
          <p className={L} style={{ color: "rgb(var(--fg) / 0.45)" }}>Best and weakest funds</p>
          {(() => {
            const r = ff.funds.filter((f) => f.return_pct !== null).sort((x, y) => y.return_pct! - x.return_pct!);
            const rows = [...r.slice(0, 3), ...r.slice(-2)].filter((f, i, arr) => arr.indexOf(f) === i);
            return (
              <div className="mt-1.5 flex flex-col">
                {rows.map((f) => (
                  <div key={f.scheme_name + f.value} className="flex items-center gap-2 py-1 text-[12px]" style={{ borderTop: "1px solid rgb(var(--fg) / 0.05)" }}>
                    <span className="flex-1 min-w-0 truncate" style={{ color: "rgb(var(--fg) / 0.8)" }} title={f.scheme_name}>{f.scheme_name}</span>
                    <span className="num font-semibold shrink-0" style={{ color: f.return_pct! >= 0 ? GOOD : BAD }}>{pct(f.return_pct!)}</span>
                  </div>
                ))}
                <button onClick={() => setShowFunds(true)} className="self-start text-[11px] pt-1.5 font-medium underline-offset-2 hover:underline" style={{ color: "rgb(var(--accent-soft))" }}>All {ff.funds.length} funds ›</button>
              </div>
            );
          })()}
        </div>
      </div>
      {showFunds && createPortal(
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowFunds(false); }} onKeyDown={(e) => { if (e.key === "Escape") setShowFunds(false); }}>
          <div role="dialog" aria-label="All funds" className="w-full max-w-2xl max-h-[85dvh] flex flex-col rounded-2xl p-5" style={{ background: "rgb(var(--panel))", border: "1px solid rgb(var(--fg) / 0.12)" }}>
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-bold text-fg text-base">Fund returns, {day(ff.from)} to {day(ff.to)}</h3>
              <button autoFocus onClick={() => setShowFunds(false)} aria-label="Close" className="text-fg/60 hover:text-fg text-xl leading-none px-2">×</button>
            </div>
            <p className="text-[11px] mb-3" style={{ color: "rgb(var(--fg) / 0.5)" }}>Worked out from the change between your monthly files. Added = money put in over the period; a monthly SIP amount is shown where there is a regular pattern.</p>
            <div className="overflow-y-auto flex flex-col pr-3 -mr-1" style={{ scrollbarGutter: "stable", scrollbarWidth: "thin" }}>
              {ff.funds.map((f, i) => (
                <div key={i} className="flex items-center gap-3 py-1.5 text-[12px]" style={{ borderTop: "1px solid rgb(var(--fg) / 0.06)" }}>
                  <span className="flex-1 min-w-0" style={{ color: "rgb(var(--fg) / 0.85)" }}>{f.scheme_name}{f.sip ? <span className="text-[10px] ml-1.5" style={{ color: "rgb(var(--fg) / 0.45)" }}>SIP ~{fromInr(f.sip.amount)}/mo</span> : null}</span>
                  <span className="num shrink-0 text-right w-20" style={{ color: "rgb(var(--fg) / 0.6)" }}>{fromInr(f.value)}</span>
                  <span className="num shrink-0 text-right w-16 font-semibold" style={{ color: f.return_pct === null ? "rgb(var(--fg) / 0.4)" : f.return_pct >= 0 ? GOOD : BAD }}>{f.return_pct === null ? "—" : pct(f.return_pct)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>, document.body)}
    </div>
  );

  const shell = "rounded-xl p-4 md:p-5";
  const box = { background: "rgb(var(--fg) / 0.03)", border: "1px solid rgb(var(--fg) / 0.08)" };
  if (a === undefined) return null;
  if (a === null) {
    const empty = (<div className={shell} style={box}>
        <p className={L} style={{ color: "rgb(var(--fg) / 0.55)" }}>Fund returns, SIPs &amp; tax</p>
        <p className="text-sm mt-2 mb-3" style={{ color: "rgb(var(--fg) / 0.65)" }}>
          Import a <b>detailed</b> Consolidated Account Statement (the CDSL / NSDL one that lists every purchase and SIP, not the summary) to see your exact return, every SIP and an estimate of the tax if you sold.
        </p>
        {picker}
      </div>);
    return ff ? <Pager pages={[{ id: "files", title: "From your monthly files", node: files }, { id: "statement", title: "Fund returns, SIPs & tax", node: empty }]} /> : empty;
  }
  const maxM = Math.max(1, ...a.monthly.map((m) => Math.abs(m.net)));
  const sips = a.funds.filter((f) => f.sip).sort((x, y) => (y.sip!.amount) - (x.sip!.amount));
  const t = a.tax;
  const statement = (
    <div className={shell} style={box}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <p className={L} style={{ color: "rgb(var(--fg) / 0.55)" }}>Fund returns, SIPs &amp; tax</p>
          <p className="text-[11px] mt-1" style={{ color: "rgb(var(--fg) / 0.45)" }}>From a statement covering {day(a.period.from)} to {day(a.period.to)}{a.period.stale ? ". Out of date: import a newer one to refresh" : ""}</p>
        </div>
        {picker}
      </div>

      <div className="grid gap-5 md:grid-cols-3 mt-4">
        <div>
          <p className={L} style={{ color: "rgb(var(--fg) / 0.45)" }}>Your return (XIRR)</p>
          {a.xirr_pct !== null ? <p className="text-3xl font-black num mt-1" style={{ color: a.xirr_pct >= 0 ? GOOD : BAD }}>{pct(a.xirr_pct)}<span className="text-sm font-semibold" style={{ color: "rgb(var(--fg) / 0.45)" }}> /yr</span></p>
            : <p className="text-sm mt-1" style={{ color: "rgb(var(--fg) / 0.55)" }}>Not enough complete funds</p>}
          <p className="text-[11px] mt-1 leading-snug" style={{ color: "rgb(var(--fg) / 0.45)" }}>
            Counted for {a.funds_with_returns} of {a.funds_total} funds. The others held units from before this statement, so their return can't be worked out exactly.
          </p>
          <div className="mt-3 flex items-end gap-[3px] h-12" role="img" aria-label="Net money put into funds each month" onMouseLeave={() => setHov(null)}>
            {a.monthly.map((m, i) => (
              <div key={m.month} className="flex-1 flex flex-col justify-end h-full cursor-default" data-noswipe onMouseEnter={() => setHov(i)} onClick={() => setPin(pin === i ? null : i)}>
                <div style={{ height: `${Math.max(4, (Math.abs(m.net) / maxM) * 100)}%`, background: m.net >= 0 ? "rgb(var(--accent) / 0.6)" : BAD, borderRadius: "3px 3px 0 0", opacity: sel === null || sel === i ? 1 : 0.4 }} />
              </div>
            ))}
          </div>
          <p className="text-[11px] mt-1 h-4 num" style={{ color: sel === null ? "rgb(var(--fg) / 0.4)" : "rgb(var(--fg) / 0.9)" }}>
            {sel === null ? `Money added per month (${mon(a.monthly[0].month)} to ${mon(a.monthly[a.monthly.length - 1].month)}). Hover or click a bar` : <>{mon(a.monthly[sel].month)}: <b style={{ color: a.monthly[sel].net >= 0 ? GOOD : BAD }}>{a.monthly[sel].net >= 0 ? "+" : "−"}{fromInr(Math.abs(a.monthly[sel].net))}</b></>}
          </p>
        </div>

        <div>
          <p className={L} style={{ color: "rgb(var(--fg) / 0.45)" }}>Your SIPs</p>
          <div className="mt-1.5 flex flex-col">
            {sips.length === 0 ? <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.55)" }}>No SIPs found.</p> : sips.slice(0, 8).map((f) => (
              <div key={f.isin} className="flex items-center gap-2 py-1 text-[12px]" style={{ borderTop: "1px solid rgb(var(--fg) / 0.05)" }}>
                <span className="flex-1 min-w-0 truncate" style={{ color: "rgb(var(--fg) / 0.8)" }} title={f.scheme_name}>{f.scheme_name}</span>
                <span className="num font-semibold shrink-0" style={{ color: "rgb(var(--fg) / 0.85)" }}>{fromInr(f.sip!.amount)}</span>
                <span className="text-[10px] shrink-0 text-right whitespace-nowrap" style={{ color: "rgb(var(--fg) / 0.4)" }} title={`${f.sip!.count} instalments, last ${day(f.sip!.last)}`}>until {mon(f.sip!.last.slice(0, 7))}</span>
              </div>
            ))}
            {sips.length > 8 && (
              <button onClick={() => setAllSips(true)} className="self-start text-[11px] pt-1.5 font-medium underline-offset-2 hover:underline" style={{ color: "rgb(var(--accent-soft))" }}>+ {sips.length - 8} more ›</button>
            )}
            {allSips && createPortal(
              <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" style={{ background: "rgba(0,0,0,0.6)" }}
                onClick={(e) => { if (e.target === e.currentTarget) setAllSips(false); }} onKeyDown={(e) => { if (e.key === "Escape") setAllSips(false); }}>
                <div role="dialog" aria-label="All SIPs" className="w-full max-w-lg max-h-[85dvh] flex flex-col rounded-2xl p-5"
                  style={{ background: "rgb(var(--panel))", border: "1px solid rgb(var(--fg) / 0.12)" }}>
                  <div className="flex items-center justify-between mb-1">
                    <h3 className="font-bold text-fg text-base">Your SIPs</h3>
                    <button autoFocus onClick={() => setAllSips(false)} aria-label="Close" className="text-fg/60 hover:text-fg text-xl leading-none px-2">×</button>
                  </div>
                  <p className="text-[11px] mb-3 num" style={{ color: "rgb(var(--fg) / 0.5)" }}>{sips.length} SIPs · {fromInr(sips.reduce((t, f) => t + f.sip!.amount, 0))} a month in total</p>
                  <div className="overflow-y-auto flex flex-col pr-3 -mr-1" style={{ scrollbarGutter: "stable", scrollbarWidth: "thin" }}>
                    {sips.map((f) => (
                      <div key={f.isin} className="flex items-center gap-2 py-1.5 text-[13px]" style={{ borderTop: "1px solid rgb(var(--fg) / 0.06)" }}>
                        <span className="flex-1 min-w-0" style={{ color: "rgb(var(--fg) / 0.85)" }}>{f.scheme_name}</span>
                        <span className="num font-semibold shrink-0" style={{ color: "rgb(var(--fg) / 0.9)" }}>{fromInr(f.sip!.amount)}</span>
                        <span className="text-[11px] shrink-0 text-right whitespace-nowrap" style={{ color: "rgb(var(--fg) / 0.45)" }}>{f.sip!.count} instalments · until {mon(f.sip!.last.slice(0, 7))}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>, document.body)}
          </div>
        </div>

        <div>
          <p className={L} style={{ color: "rgb(var(--fg) / 0.45)" }}>If you sold today (estimate)</p>
          <div className="mt-1.5 flex flex-col text-[12px]">
            <TaxRow label="Gain held under a year" value={t.short_term_gain} />
            <TaxRow label="Gain held over a year" value={t.long_term_gain} />
            {t.debt_gain !== 0 && <TaxRow label="Debt funds (your slab rate)" value={t.debt_gain} muted />}
            <div className="flex justify-between py-1.5 mt-1" style={{ borderTop: "1px solid rgb(var(--fg) / 0.1)" }}>
              <span className="font-semibold" style={{ color: "rgb(var(--fg) / 0.85)" }}>Estimated tax</span>
              <span className="num font-bold" style={{ color: "rgb(var(--fg))" }}>{fromInr(t.total_tax)}</span>
            </div>
          </div>
          <button onClick={() => setOpen((x) => !x)} className="text-[10px] mt-1" style={{ color: "rgb(var(--accent-soft))" }}>{open ? "Hide how" : "How is this worked out?"}</button>
          {open && <p className="text-[10px] mt-1 leading-snug" style={{ color: "rgb(var(--fg) / 0.5)" }}>{t.note} Only the {a.funds_total} funds in the statement are included. This is not tax advice.</p>}
        </div>
      </div>
    </div>
  );
  return ff ? <Pager pages={[{ id: "files", title: "From your monthly files", node: files }, { id: "statement", title: "Fund returns, SIPs & tax", node: statement }]} /> : statement;
}

function TaxRow({ label, value, muted }: { label: string; value: number; muted?: boolean }) {
  return (
    <div className="flex justify-between py-1" style={{ borderTop: "1px solid rgb(var(--fg) / 0.05)" }}>
      <span style={{ color: "rgb(var(--fg) / 0.6)" }}>{label}</span>
      <span className="num font-semibold" style={{ color: muted ? "rgb(var(--fg) / 0.6)" : value >= 0 ? GOOD : BAD }}>{value >= 0 ? "+" : "−"}{fromInr(Math.abs(value))}</span>
    </div>
  );
}
