import { useState } from "react";
import { BUCKETS, loadTargets, saveTargets } from "../lib/allocation";
import { addNote, saveCredit } from "../lib/assistantPrefs";

interface Action {
  id: string; action: "navigate" | "sync" | "set_targets" | "save_note" | "set_credit"; title: string; usd?: number;
  page?: "overview" | "us" | "india"; tab?: string | null; detail?: string; targets?: Record<string, number>; total?: number; text?: string;
}

const KEY = "ow_actions";
type Status = "pending" | "done" | "dismissed";
const loadAll = (): Record<string, Status> => { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; } };
const saveOne = (id: string, s: Status) => { try { const a = loadAll(); a[id] = s; localStorage.setItem(KEY, JSON.stringify(a)); } catch { /* ignore */ } };

const VERB: Record<Action["action"], { go: string; done: string }> = {
  navigate: { go: "Open", done: "Opened" },
  sync: { go: "Run sync", done: "Sync started" },
  set_targets: { go: "Apply targets", done: "Targets applied" },
  save_note: { go: "Remember", done: "Remembered" },
  set_credit: { go: "Remember balance", done: "Balance saved" },
};

/** A card the assistant suggests; nothing happens until you click it. */
export default function ActionCard({ raw }: { raw: string }) {
  let a: Action | null = null;
  try { const j = JSON.parse(raw); if (j && j.id && j.action) a = j; } catch { /* still streaming */ }
  const [status, setStatus] = useState<Status>(() => (a ? loadAll()[a.id] ?? "pending" : "pending"));
  if (!a) return <div className="my-2 h-14 rounded-xl animate-pulse" style={{ background: "rgb(var(--fg) / 0.05)" }} />;
  const act = a;

  function run() {
    if (act.action === "navigate") window.dispatchEvent(new CustomEvent("ow:navigate", { detail: { page: act.page, tab: act.tab ?? undefined } }));
    else if (act.action === "sync") window.dispatchEvent(new Event("ow:sync"));
    else if (act.action === "set_targets" && act.targets) {
      saveTargets({ ...loadTargets(), ...act.targets });
      window.dispatchEvent(new Event("ow:targets-changed"));
      window.dispatchEvent(new Event("ow:data-changed"));
    } else if (act.action === "save_note" && act.text) addNote(act.text);
    else if (act.action === "set_credit" && typeof act.usd === "number") saveCredit({ usd: act.usd, at: new Date().toISOString() });
    setStatus("done"); saveOne(act.id, "done");
  }
  const dismiss = () => { setStatus("dismissed"); saveOne(act.id, "dismissed"); };
  const done = status !== "pending";

  return (
    <div className="my-3 rounded-xl overflow-hidden" style={{ border: `1px solid ${done ? "rgb(var(--fg) / 0.1)" : "rgb(var(--accent-soft) / 0.35)"}`, background: "rgb(var(--fg) / 0.04)", opacity: status === "dismissed" ? 0.55 : 1 }}>
      <div className="px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: "rgb(var(--accent) / 0.18)", color: "rgb(var(--accent-soft))" }}>Suggestion</span>
          <span className="text-[12px] font-semibold" style={{ color: "rgb(var(--fg))" }}>{act.title}</span>
        </div>
        {act.action === "set_targets" && act.targets && (
          <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[11px]" style={{ color: "rgb(var(--fg) / 0.7)" }}>
            {BUCKETS.filter((b) => act.targets![b.label] !== undefined).map((b) => (
              <li key={b.label} className="flex justify-between"><span>{b.label}</span><span className="tabular-nums"><span style={{ color: "rgb(var(--fg) / 0.4)" }}>{loadTargets()[b.label]}% → </span>{act.targets![b.label]}%</span></li>
            ))}
            {Math.round(act.total ?? 100) !== 100 && <li className="col-span-2" style={{ color: "#d97706" }}>These add up to {act.total}%, not 100%.</li>}
          </ul>
        )}
        {act.action === "save_note" && <p className="mt-1.5 text-[12px]" style={{ color: "rgb(var(--fg) / 0.75)" }}>“{act.text}”</p>}
        {act.action === "set_credit" && typeof act.usd === "number" && <p className="mt-1.5 text-[13px] font-semibold tabular-nums" style={{ color: "rgb(var(--fg) / 0.85)" }}>${act.usd.toFixed(2)}</p>}
        {act.detail && <p className="mt-1 text-[11px]" style={{ color: "rgb(var(--fg) / 0.55)" }}>{act.detail}</p>}
      </div>
      <div className="flex items-center gap-2 px-3 py-2" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
        {status === "pending" ? (
          <>
            <button onClick={run} className="px-3 py-1 rounded-lg text-xs font-semibold text-white" style={{ background: "rgb(var(--accent))" }}>{VERB[act.action].go}</button>
            <button onClick={dismiss} className="px-3 py-1 rounded-lg text-xs hover:bg-fg/10" style={{ color: "rgb(var(--fg) / 0.6)" }}>Dismiss</button>
          </>
        ) : (
          <span className="text-[11px]" style={{ color: status === "done" ? "#34d399" : "rgb(var(--fg) / 0.5)" }}>{status === "done" ? `✓ ${VERB[act.action].done}` : "Dismissed"}</span>
        )}
      </div>
    </div>
  );
}
