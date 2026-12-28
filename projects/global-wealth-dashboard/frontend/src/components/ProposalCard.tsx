import { useState } from "react";
import { api } from "../api/client";

interface Change { field: string; before: unknown; after: unknown }
interface Proposal {
  id: string;
  entity: "asset" | "liability" | "goal" | "holding";
  action: "create" | "update" | "delete";
  target_id: number | null;
  title: string;
  currency: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  changes: Change[];
}

type Status = "pending" | "applied" | "cancelled" | "undone";
interface Stored { status: Status; undo?: Undo }
type Undo =
  | { kind: "delete"; entity: Proposal["entity"]; id: number }
  | { kind: "update"; entity: Proposal["entity"]; id: number; fields: Record<string, unknown> }
  | { kind: "create"; entity: Proposal["entity"]; body: Record<string, unknown> };

const KEY = "ow_proposals";
function loadAll(): Record<string, Stored> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { return {}; }
}
function save(id: string, v: Stored) {
  try { const all = loadAll(); all[id] = v; localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* ignore */ }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const API: Record<Proposal["entity"], { create: (b: any) => Promise<any>; update: (id: number, b: any) => Promise<any>; remove: (id: number) => Promise<any> }> = {
  asset: { create: api.createAsset, update: api.updateAsset, remove: api.deleteAsset },
  liability: { create: api.createLiability, update: api.updateLiability, remove: api.deleteLiability },
  goal: { create: api.createGoal, update: api.updateGoal, remove: api.deleteGoal },
  holding: { create: api.addHolding, update: api.updateHolding, remove: api.deleteHolding },
};

const LABEL: Record<string, string> = {
  category: "Category", name: "Name", currency: "Currency", value: "Value", quantity: "Quantity", unit: "Unit", notes: "Notes",
  balance: "Balance", interest_rate: "Interest rate", target_usd: "Target", monthly_savings_usd: "Monthly savings",
  ticker: "Ticker", avg_cost_usd: "Avg cost", brokerage: "Brokerage", account_type: "Account type", account_name: "Account",
};
const MONEY = new Set(["value", "balance", "target_usd", "monthly_savings_usd", "avg_cost_usd"]);

function fmt(field: string, v: unknown, currency: string, entity: string): string {
  if (v === null || v === undefined || v === "") return "—";
  if (MONEY.has(field) && typeof v === "number") {
    const cur = field === "target_usd" || field === "monthly_savings_usd" || field === "avg_cost_usd" || entity === "goal" || entity === "holding" ? "USD" : currency;
    return new Intl.NumberFormat(cur === "INR" ? "en-IN" : "en-US", { style: "currency", currency: cur, maximumFractionDigits: 2 }).format(v);
  }
  if (field === "interest_rate" && typeof v === "number") return `${v}%`;
  if (field === "category" && typeof v === "string") return v.replace(/_/g, " ");
  return String(v);
}

const TONE = {
  create: { label: "Add", color: "#34d399", bg: "rgba(16,185,129,0.14)" },
  update: { label: "Update", color: "#fbbf24", bg: "rgba(245,158,11,0.14)" },
  delete: { label: "Delete", color: "#f87171", bg: "rgba(239,68,68,0.14)" },
} as const;

export default function ProposalCard({ raw }: { raw: string }) {
  let p: Proposal | null = null;
  try { const j = JSON.parse(raw); if (j && j.id && Array.isArray(j.changes)) p = j; } catch { /* streaming */ }

  const [stored, setStored] = useState<Stored>(() => (p ? loadAll()[p.id] ?? { status: "pending" } : { status: "pending" }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!p) {
    return <div className="my-2 h-20 rounded-xl animate-pulse flex items-center justify-center text-[11px]" style={{ background: "rgb(var(--fg) / 0.05)", color: "rgb(var(--fg) / 0.55)" }}>Preparing change…</div>;
  }
  const prop = p;
  const tone = TONE[prop.action];
  const update = (s: Stored) => { setStored(s); save(prop.id, s); };
  const changed = () => window.dispatchEvent(new Event("ow:data-changed"));

  async function apply() {
    setBusy(true); setErr(null);
    try {
      const a = API[prop.entity];
      let undo: Undo;
      if (prop.action === "create") {
        const row = await a.create(prop.after);
        undo = { kind: "delete", entity: prop.entity, id: row.id };
      } else if (prop.action === "update") {
        await a.update(prop.target_id as number, prop.after);
        undo = { kind: "update", entity: prop.entity, id: prop.target_id as number, fields: Object.fromEntries(Object.entries(prop.before ?? {}).filter(([, v]) => v !== null)) };
      } else {
        await a.remove(prop.target_id as number);
        undo = { kind: "create", entity: prop.entity, body: Object.fromEntries(Object.entries(prop.before ?? {}).filter(([, v]) => v !== null)) };
      }
      update({ status: "applied", undo });
      changed();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  async function undoIt() {
    const u = stored.undo; if (!u) return;
    setBusy(true); setErr(null);
    try {
      const a = API[u.entity];
      if (u.kind === "delete") await a.remove(u.id);
      else if (u.kind === "update") await a.update(u.id, u.fields);
      else await a.create(u.body);
      update({ status: "undone" });
      changed();
    } catch (e) {
      setErr(`Undo failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally { setBusy(false); }
  }

  const done = stored.status !== "pending";
  return (
    <div className="my-3 rounded-xl overflow-hidden" style={{ border: `1px solid ${done ? "rgb(var(--fg) / 0.1)" : "rgb(var(--accent-soft) / 0.35)"}`, background: "rgb(var(--fg) / 0.04)", opacity: stored.status === "cancelled" || stored.status === "undone" ? 0.6 : 1 }}>
      <div className="flex items-center gap-2 px-3 py-2" style={{ background: "rgb(var(--accent) / 0.1)", borderBottom: "1px solid rgb(var(--fg) / 0.07)" }}>
        <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ background: tone.bg, color: tone.color }}>{tone.label}</span>
        <span className="text-[12px] font-semibold truncate" style={{ color: "rgb(var(--fg))" }}>{prop.title.replace(/^(Add|Update|Delete) /, "")}</span>
        <span className="ml-auto text-[10px] uppercase tracking-wider" style={{ color: "rgb(var(--fg) / 0.45)" }}>{done ? stored.status : "needs your OK"}</span>
      </div>
      <div className="px-3 py-2 space-y-1" data-sensitive>
        {prop.changes.map((c) => (
          <div key={c.field} className="flex items-baseline gap-2 text-[12px]">
            <span className="w-28 shrink-0" style={{ color: "rgb(var(--fg) / 0.5)" }}>{LABEL[c.field] ?? c.field}</span>
            {prop.action === "update" ? (
              <span className="min-w-0">
                <span className="line-through" style={{ color: "rgb(var(--fg) / 0.4)" }}>{fmt(c.field, c.before, prop.currency, prop.entity)}</span>
                <span style={{ color: "rgb(var(--fg) / 0.4)" }}> → </span>
                <span className="font-medium" style={{ color: "rgb(var(--fg))" }}>{fmt(c.field, c.after, prop.currency, prop.entity)}</span>
              </span>
            ) : (
              <span className={`min-w-0 ${prop.action === "delete" ? "line-through" : "font-medium"}`} style={{ color: prop.action === "delete" ? "rgb(var(--fg) / 0.5)" : "rgb(var(--fg))" }}>
                {fmt(c.field, prop.action === "delete" ? c.before : c.after, prop.currency, prop.entity)}
              </span>
            )}
          </div>
        ))}
      </div>
      {err && <p className="px-3 pb-2 text-[11px]" role="alert" style={{ color: "#f87171" }}>{err}</p>}
      <div className="flex items-center gap-2 px-3 py-2" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
        {stored.status === "pending" && (
          <>
            <button onClick={apply} disabled={busy} className="text-[12px] font-semibold px-3 py-1.5 rounded-lg text-white disabled:opacity-50 active:scale-95 transition-transform"
              style={{ background: prop.action === "delete" ? "#dc2626" : "linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent2)))" }}>
              {busy ? "Saving…" : prop.action === "delete" ? "Delete" : "Apply"}
            </button>
            <button onClick={() => update({ status: "cancelled" })} disabled={busy} className="text-[12px] px-3 py-1.5 rounded-lg hover:bg-fg/10" style={{ color: "rgb(var(--fg) / 0.65)" }}>Cancel</button>
            {prop.action === "delete" && <span className="text-[10.5px] ml-auto" style={{ color: "#f87171" }}>Removes it from your net worth</span>}
          </>
        )}
        {stored.status === "applied" && (
          <>
            <span className="text-[12px] font-medium" style={{ color: "#34d399" }}>✓ Saved to your data</span>
            <button onClick={undoIt} disabled={busy} className="ml-auto text-[12px] px-2.5 py-1 rounded-lg hover:bg-fg/10 disabled:opacity-50" style={{ color: "rgb(var(--fg) / 0.7)" }}>{busy ? "…" : "Undo"}</button>
          </>
        )}
        {stored.status === "cancelled" && <span className="text-[12px]" style={{ color: "rgb(var(--fg) / 0.5)" }}>Cancelled — nothing was changed</span>}
        {stored.status === "undone" && <span className="text-[12px]" style={{ color: "rgb(var(--fg) / 0.5)" }}>Undone — change reverted</span>}
      </div>
    </div>
  );
}
