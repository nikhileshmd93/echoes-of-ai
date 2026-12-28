import { useEffect, useRef, useState } from "react";
import { api, ChatUsageInfo } from "../api/client";
import { SpendBaseline } from "../lib/assistantPrefs";

const money = (v: number) => (v < 0.01 ? (v === 0 ? "$0.00" : "<$0.01") : `$${v.toFixed(2)}`);
const niceDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");
/** "claude-haiku-5-5" -> "Haiku 5.5" */
const prettyModel = (id: string) => { const [name, ...v] = id.replace(/^claude-/, "").split("-"); return `${name.charAt(0).toUpperCase()}${name.slice(1)}${v.length ? ` ${v.join(".")}` : ""}`; };

function Breakdown({ rows }: { rows: { model: string; cost: number; note?: string }[] }) {
  if (rows.length === 0) return null;
  return (
    <ul className="mt-1.5 flex flex-col gap-0.5">
      {rows.slice(0, 6).map((r) => (
        <li key={r.model} className="flex justify-between text-[11px] tabular-nums" style={{ color: "rgb(var(--fg) / 0.6)" }}>
          <span>{prettyModel(r.model)}{r.note ? <span style={{ color: "rgb(var(--fg) / 0.35)" }}> · {r.note}</span> : null}</span>
          <span>{money(r.cost)}</span>
        </li>
      ))}
    </ul>
  );
}

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint: string }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className="w-full flex items-start gap-3 text-left rounded-lg px-2 py-2 hover:bg-fg/5 transition-colors">
      <span className="mt-0.5 shrink-0 w-8 h-[18px] rounded-full relative transition-colors" style={{ background: on ? "rgb(var(--accent))" : "rgb(var(--fg) / 0.2)" }}>
        <span className="absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white transition-all" style={{ left: on ? 16 : 2 }} />
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold" style={{ color: "rgb(var(--fg) / 0.9)" }}>{label}</span>
        <span className="block text-[11px] leading-snug mt-0.5" style={{ color: "rgb(var(--fg) / 0.5)" }}>{hint}</span>
      </span>
    </button>
  );
}

export default function AssistantSettings({ webSearch, onWebSearch, redact, onRedact, notes, onNotes, usage, onOpen, baseline, onBaseline, credit, onCredit }: {
  webSearch: boolean; onWebSearch: (v: boolean) => void; redact: boolean; onRedact: (v: boolean) => void;
  notes: string[]; onNotes: (n: string[]) => void; usage: ChatUsageInfo | null; onOpen?: () => void;
  baseline: SpendBaseline | null; onBaseline: (b: SpendBaseline | null) => void;
  credit: SpendBaseline | null; onCredit: (c: SpendBaseline | null) => void;
}) {
  const [creditDraft, setCreditDraft] = useState("");
  const [editingCredit, setEditingCredit] = useState(false);
  const [baseDraft, setBaseDraft] = useState("");
  const [editingBase, setEditingBase] = useState(false);
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvMsg, setCsvMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLDivElement>(null);


  useEffect(() => {
    if (!open) return;
    onOpen?.();
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const active = (webSearch ? 1 : 0) + (redact ? 1 : 0) + (notes.length ? 1 : 0);
  const add = () => { const t = draft.trim(); if (!t) return; if (!notes.includes(t)) onNotes([...notes, t.slice(0, 200)]); setDraft(""); };
  const label = "rgb(var(--fg) / 0.4)";

  const csvBlock = (
    <>
                        <label className="inline-block text-[11px] cursor-pointer underline-offset-2 hover:underline" style={{ color: "rgb(var(--accent-soft))" }}>
                          {csvBusy ? "Reading…" : "or import a usage CSV from the Console"}
                          <input type="file" accept=".csv,text/csv" className="hidden" disabled={csvBusy} aria-label="Console usage CSV"
                            onChange={async (e) => {
                              const f = e.target.files?.[0]; e.target.value = "";
                              if (!f) return;
                              setCsvBusy(true); setCsvMsg(null);
                              try { const r = await api.importConsoleCsv(f); onBaseline({ usd: r.total_usd, at: r.through }); setCsvMsg({ ok: true, text: `Added up ${r.rows} rows from "${r.cost_column}".` }); }
                              catch (x) { setCsvMsg({ ok: false, text: x instanceof Error ? x.message : String(x) }); }
                              finally { setCsvBusy(false); }
                            }} />
                        </label>
                        {csvMsg && <p className="text-[11px] mt-1" role={csvMsg.ok ? "status" : "alert"} style={{ color: csvMsg.ok ? "#34d399" : "#f87171" }}>{csvMsg.text}</p>}
    </>
  );

  return (
    <div ref={ref}>
      <button onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open} aria-label="Assistant settings" title="Web search, privacy, memory and spend"
        className="relative flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium hover:bg-fg/10 transition-colors" style={{ color: "rgb(var(--fg) / 0.5)" }}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <line x1="4" y1="6" x2="20" y2="6" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="18" x2="20" y2="18" /><circle cx="9" cy="6" r="2" fill="currentColor" /><circle cx="15" cy="12" r="2" fill="currentColor" /><circle cx="7" cy="18" r="2" fill="currentColor" />
        </svg>
        Settings{active > 0 && <span className="ml-0.5 px-1 rounded-full text-[10px] font-bold" style={{ background: "rgb(var(--accent) / 0.3)", color: "rgb(var(--accent-soft))" }}>{active}</span>}
      </button>

      {open && (
        <div role="dialog" aria-label="Assistant settings" className="absolute left-0 right-0 bottom-full mb-2 rounded-xl p-3 z-50 text-left max-h-[70vh] overflow-y-auto"
          style={{ background: "rgb(var(--panel) / 0.99)", border: "1px solid rgb(var(--fg) / 0.14)", boxShadow: "0 16px 48px rgb(0 0 0 / 0.45)" }}>
          <p className="text-[10px] font-bold uppercase tracking-widest mb-1" style={{ color: label }}>What gets shared</p>
          <Toggle on={redact} onChange={onRedact} label="Privacy mode"
            hint="Replaces the names of your accounts, assets, loans and goals with generic labels before anything is sent. Amounts and tickers are still sent. Attached files are not changed." />
          <Toggle on={webSearch} onChange={onWebSearch} label="Web search"
            hint="Lets Claude look up public news, like why a stock moved. About $0.01 per search. It is told never to put your holdings or amounts in a search." />

          <p className="text-[10px] font-bold uppercase tracking-widest mt-3 mb-1.5" style={{ color: label }}>Claude remembers</p>
          {notes.length === 0 && <p className="text-[11px] px-1 mb-1.5" style={{ color: "rgb(var(--fg) / 0.45)" }}>Nothing yet. Add short preferences like “I prefer low-cost index funds”. They're sent with every message.</p>}
          <ul className="flex flex-col gap-1 mb-1.5">
            {notes.map((n, i) => (
              <li key={n} className="flex items-start gap-2 rounded-md px-2 py-1 text-[12px]" style={{ background: "rgb(var(--fg) / 0.05)", color: "rgb(var(--fg) / 0.8)" }}>
                <span className="flex-1">{n}</span>
                <button onClick={() => onNotes(notes.filter((_, k) => k !== i))} aria-label="Forget this" title="Forget this" className="shrink-0 opacity-50 hover:opacity-100">×</button>
              </li>
            ))}
          </ul>
          <div className="flex gap-1.5">
            <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} maxLength={200}
              placeholder="Add something to remember" aria-label="Add something to remember"
              className="flex-1 min-w-0 rounded-md px-2 py-1.5 text-[12px] outline-none placeholder:text-fg/30 text-fg"
              style={{ background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.1)" }} />
            <button onClick={add} disabled={!draft.trim()} className="px-2.5 rounded-md text-xs font-semibold disabled:opacity-30" style={{ background: "rgb(var(--accent) / 0.25)", color: "rgb(var(--accent-soft))" }}>Add</button>
          </div>

          <div className="mt-3 pt-2.5" style={{ borderTop: "1px solid rgb(var(--fg) / 0.08)" }}>
            <p className="text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: label }}>Spend</p>
            {!usage ? <p className="text-[12px]" style={{ color: "rgb(var(--fg) / 0.45)" }}>Loading…</p> : (
              <>
                <div className="rounded-lg px-2.5 py-2" style={{ background: "rgb(var(--fg) / 0.04)" }}>
                  <p className="text-[11px]" style={{ color: "rgb(var(--fg) / 0.55)" }}>This dashboard · all time</p>
                  <p className="text-lg font-bold tabular-nums" style={{ color: "rgb(var(--fg) / 0.92)" }}>{money(usage.all_time.cost_usd)}
                    <span className="text-[11px] font-normal ml-2" style={{ color: "rgb(var(--fg) / 0.45)" }}>{usage.all_time.replies} repl{usage.all_time.replies === 1 ? "y" : "ies"}{usage.all_time.since ? ` since ${niceDate(usage.all_time.since)}` : ""}</span>
                  </p>
                  <p className="text-[11px] tabular-nums" style={{ color: "rgb(var(--fg) / 0.55)" }}>Today {money(usage.today.cost_usd)} · {usage.month} {money(usage.this_month.cost_usd)}</p>
                  <Breakdown rows={usage.by_model.map((m) => ({ model: m.model, cost: m.cost_usd, note: `${m.replies}` }))} />
                </div>

                <div className="rounded-lg px-2.5 py-2 mt-2" style={{ background: "rgb(var(--fg) / 0.04)" }}>
                  <p className="text-[11px]" style={{ color: "rgb(var(--fg) / 0.55)" }}>API credit balance</p>
                  {credit && !editingCredit ? (
                    <>
                      <p className="text-lg font-bold tabular-nums" style={{ color: "rgb(var(--fg) / 0.92)" }}>≈ {money(Math.max(credit.usd - (usage.credit_since_cost ?? 0), 0))}</p>
                      <p className="text-[11px] leading-snug" style={{ color: "rgb(var(--fg) / 0.55)" }}>
                        {money(credit.usd)} on {niceDate(credit.at)} minus {money(usage.credit_since_cost ?? 0)} spent here since. Ask the assistant "what's my credit balance?".
                      </p>
                      <p className="mt-1 text-[11px]">
                        <button onClick={() => { setCreditDraft(String(credit.usd)); setEditingCredit(true); }} className="underline-offset-2 hover:underline" style={{ color: "rgb(var(--accent-soft))" }}>Update it</button>
                        <span style={{ color: "rgb(var(--fg) / 0.3)" }}> · </span>
                        <button onClick={() => onCredit(null)} className="underline-offset-2 hover:underline" style={{ color: "rgb(var(--fg) / 0.5)" }}>Clear</button>
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-[11px] leading-snug mt-1" style={{ color: "rgb(var(--fg) / 0.5)" }}>
                        Anthropic doesn't let apps read this. Type the balance shown in the Console (top right) and it will be tracked down as the dashboard spends.
                      </p>
                      <div className="flex gap-1.5 mt-1.5">
                        <span className="self-center text-[12px]" style={{ color: "rgb(var(--fg) / 0.5)" }}>$</span>
                        <input value={creditDraft} onChange={(e) => setCreditDraft(e.target.value)} inputMode="decimal" aria-label="Credit balance from the Console" placeholder="e.g. 17.19"
                          onKeyDown={(e) => { if (e.key === "Enter") (e.currentTarget.nextElementSibling as HTMLButtonElement | null)?.click(); }}
                          className="flex-1 min-w-0 rounded-md px-2 py-1.5 text-[12px] outline-none placeholder:text-fg/30 text-fg" style={{ background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.1)" }} />
                        <button disabled={!(parseFloat(creditDraft.replace(/[$,\s]/g, "")) >= 0)}
                          onClick={() => { const v = parseFloat(creditDraft.replace(/[$,\s]/g, "")); if (v >= 0) { onCredit({ usd: v, at: new Date().toISOString() }); setEditingCredit(false); setCreditDraft(""); } }}
                          className="px-2.5 rounded-md text-xs font-semibold disabled:opacity-30" style={{ background: "rgb(var(--accent) / 0.25)", color: "rgb(var(--accent-soft))" }}>Save</button>
                      </div>
                    </>
                  )}
                </div>

                <div className="rounded-lg px-2.5 py-2 mt-2" style={{ background: "rgb(var(--fg) / 0.04)" }}>
                  <p className="text-[11px]" style={{ color: "rgb(var(--fg) / 0.55)" }}>Your Anthropic account (same as the console)</p>
                  {usage.anthropic.configured && usage.anthropic.ok ? (
                    <>
                      <p className="text-lg font-bold tabular-nums" style={{ color: "rgb(var(--fg) / 0.92)" }}>{money(usage.anthropic.total_usd ?? 0)}
                        <span className="text-[11px] font-normal ml-2" style={{ color: "rgb(var(--fg) / 0.45)" }}>since {niceDate(usage.anthropic.since)}</span>
                      </p>
                      <p className="text-[11px] tabular-nums" style={{ color: "rgb(var(--fg) / 0.55)" }}>{usage.month} {money(usage.anthropic.month_usd ?? 0)}{usage.anthropic.as_of ? ` · updated ${niceDate(usage.anthropic.as_of)}` : ""}</p>
                      <Breakdown rows={(usage.anthropic.by_model ?? []).map((m) => ({ model: m.model, cost: m.cost_usd }))} />
                    </>
                  ) : usage.anthropic.loading ? (
                    <p className="text-[11px] mt-1" style={{ color: "rgb(var(--fg) / 0.5)" }}>Checking… If your Mac asks to let the backend read the key from Keychain, choose Allow.</p>
                  ) : usage.anthropic.configured ? (
                    <p className="text-[11px] mt-1" style={{ color: "#f87171" }}>Couldn't read it: {usage.anthropic.error}</p>
                  ) : (
                    <>
                    {baseline && !editingBase ? (
                      <>
                        <p className="text-lg font-bold tabular-nums" style={{ color: "rgb(var(--fg) / 0.92)" }}>≈ {money(baseline.usd + (usage.since_cost ?? 0))}</p>
                        <p className="text-[11px] leading-snug" style={{ color: "rgb(var(--fg) / 0.55)" }}>
                          {money(baseline.usd)} you read off the Console on {niceDate(baseline.at)} + {money(usage.since_cost ?? 0)} spent here since. Other apps' spending after that date isn't included.
                        </p>
                        <p className="mt-1 text-[11px]">
                          <button onClick={() => { setBaseDraft(String(baseline.usd)); setEditingBase(true); }} className="underline-offset-2 hover:underline" style={{ color: "rgb(var(--accent-soft))" }}>Update it</button>
                          <span style={{ color: "rgb(var(--fg) / 0.3)" }}> · </span>
                          <button onClick={() => onBaseline(null)} className="underline-offset-2 hover:underline" style={{ color: "rgb(var(--fg) / 0.5)" }}>Clear</button>
                        </p>
                        <p className="mt-1 text-[11px]">{csvBlock}</p>
                      </>
                    ) : (
                      <>
                        <p className="text-[11px] leading-snug mt-1" style={{ color: "rgb(var(--fg) / 0.5)" }}>
                          Anthropic doesn't let individual accounts read their total automatically. Type the total shown at platform.claude.com/spending today and this keeps adding what the dashboard spends from then on.
                        </p>
                        <div className="flex gap-1.5 mt-1.5">
                          <span className="self-center text-[12px]" style={{ color: "rgb(var(--fg) / 0.5)" }}>$</span>
                          <input value={baseDraft} onChange={(e) => setBaseDraft(e.target.value)} inputMode="decimal" aria-label="Account total from the Console"
                            onKeyDown={(e) => { if (e.key === "Enter") (e.currentTarget.nextElementSibling as HTMLButtonElement | null)?.click(); }}
                            placeholder="e.g. 12.40" className="flex-1 min-w-0 rounded-md px-2 py-1.5 text-[12px] outline-none placeholder:text-fg/30 text-fg"
                            style={{ background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.1)" }} />
                          <button disabled={!(parseFloat(baseDraft.replace(/[$,\s]/g, "")) >= 0)}
                            onClick={() => { const v = parseFloat(baseDraft.replace(/[$,\s]/g, "")); if (v >= 0) { onBaseline({ usd: v, at: new Date().toISOString() }); setEditingBase(false); setBaseDraft(""); } }}
                            className="px-2.5 rounded-md text-xs font-semibold disabled:opacity-30" style={{ background: "rgb(var(--accent) / 0.25)", color: "rgb(var(--accent-soft))" }}>Save</button>
                        </div>
                        {csvBlock}
                      </>
                    )}
                    <p className="text-[10.5px] leading-snug mt-1.5" style={{ color: "rgb(var(--fg) / 0.35)" }}>
                      An organization Admin API key would automate this (Keychain service <code>ANTHROPIC_ADMIN_KEY</code> or <code>backend/.env</code>).
                    </p>
                    </>
                  )}
                </div>
              </>
            )}
            <p className="text-[10.5px] mt-2 leading-snug" style={{ color: "rgb(var(--fg) / 0.35)" }}>
              Dashboard totals are estimates and only count chats made here since tracking began. Each message sends a summary of your portfolio to Anthropic so Claude can answer. Settings are saved on this device.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
