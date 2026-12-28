import { altNative, fmtNative } from "../lib/money";
import { useState } from "react";
import { api, Liability, LiabilityCreate } from "../api/client";
import { useToast } from "./Toast";

interface Props {
  liabilities: Liability[];
  currency: "USD" | "INR";
  fxRate: number | null;
  onRefresh: () => Promise<void>;
}

const CATEGORIES = [
  { value: "mortgage",      label: "Mortgage / Home Loan", emoji: "🏠" },
  { value: "car_loan",      label: "Car Loan",             emoji: "🚗" },
  { value: "student_loan",  label: "Student Loan",         emoji: "🎓" },
  { value: "personal_loan", label: "Personal Loan",        emoji: "💰" },
  { value: "credit_card",   label: "Credit Card",          emoji: "💳" },
  { value: "other",         label: "Other",                emoji: "📋" },
];

const CAT_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.value, c]));

const EMPTY_FORM: Omit<LiabilityCreate, "currency"> = {
  name: "", category: "mortgage", balance: 0, interest_rate: undefined, notes: undefined,
};

function LiabilityModal({ initial, currency, onSave, onClose }: {
  initial: Partial<LiabilityCreate> | null;
  currency: "USD" | "INR";
  onSave: (data: LiabilityCreate) => Promise<void>;
  onClose: () => void;
}) {
  const [form, setForm] = useState<Omit<LiabilityCreate, "currency">>({
    ...EMPTY_FORM,
    ...(initial ?? {}),
    balance: initial?.balance ?? 0,
  });
  const [saving, setSaving] = useState(false);

  function set<K extends keyof typeof form>(k: K, v: typeof form[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  async function handleSave() {
    if (!form.name.trim() || form.balance <= 0) return;
    setSaving(true);
    await onSave({ ...form, currency });
    setSaving(false);
    onClose();
  }

  const isEdit = initial != null && "balance" in initial;

  const inputCls = "rounded-lg px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-red-400/50";
  const inputStyle = { background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.12)" };
  const labelCls = "text-xs font-medium text-fg/40";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto"
      style={{ background: "rgb(var(--bg) / 0.6)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)" }}
      onClick={onClose}>
      <div className="rounded-2xl p-6 w-full max-w-sm mx-auto my-auto flex flex-col gap-4"
        style={{ background: "rgb(var(--panel) / 0.95)", backdropFilter: "blur(40px)", WebkitBackdropFilter: "blur(40px)", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 24px 80px rgba(0,0,0,0.6)" }}
        onClick={(e) => e.stopPropagation()}>
        <h3 className="font-semibold text-fg text-sm">{isEdit ? "Edit Liability" : "Add Liability"}</h3>
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className={labelCls}>Category</span>
            <select value={form.category} onChange={(e) => set("category", e.target.value)}
              className={inputCls} style={{ ...inputStyle, colorScheme: "dark" }}>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.emoji} {c.label}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelCls}>Name</span>
            <input type="text" value={form.name} onChange={(e) => set("name", e.target.value)}
              placeholder={form.category === "mortgage" ? "e.g. HDFC Home Loan" : form.category === "car_loan" ? "e.g. Honda City Loan" : "Loan name"}
              className={inputCls} style={inputStyle} />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelCls}>Outstanding Balance ({currency === "USD" ? "$" : "₹"})</span>
            <input type="number" min="0" value={form.balance || ""} onChange={(e) => set("balance", parseFloat(e.target.value) || 0)}
              className={inputCls} style={inputStyle} />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelCls}>Interest Rate % <span className="font-normal text-fg/25">(optional)</span></span>
            <input type="number" min="0" step="0.01" value={form.interest_rate ?? ""} onChange={(e) => set("interest_rate", e.target.value ? parseFloat(e.target.value) : undefined)}
              placeholder="e.g. 7.25"
              className={inputCls} style={inputStyle} />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelCls}>Monthly payment (EMI) <span className="font-normal text-fg/25">(optional)</span></span>
            <input type="number" min="0" step="any" value={form.emi ?? ""} onChange={(e) => set("emi", e.target.value ? parseFloat(e.target.value) : undefined)}
              placeholder="e.g. 45000"
              className={inputCls} style={inputStyle} />
            <span className="text-[11px] text-fg/35">With a rate and an EMI, the balance goes down by itself every month. Type a new balance any time to correct it.</span>
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelCls}>Notes <span className="font-normal text-fg/25">(optional)</span></span>
            <input type="text" value={form.notes ?? ""} onChange={(e) => set("notes", e.target.value || undefined)}
              placeholder="e.g. 20yr floating"
              className={inputCls} style={inputStyle} />
          </label>
        </div>
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 px-4 py-2 text-sm text-fg/40 hover:text-fg/70 rounded-lg transition-colors" style={{ border: "1px solid rgb(var(--fg) / 0.1)" }}>Cancel</button>
          <button onClick={handleSave} disabled={saving || !form.name.trim() || form.balance <= 0}
            className="flex-1 px-4 py-2 text-sm font-medium text-fg rounded-lg disabled:opacity-40 transition-colors"
            style={{ background: "rgba(239,68,68,0.75)", border: "1px solid rgba(239,68,68,0.3)" }}>
            {saving ? "Saving…" : isEdit ? "Save" : "Add"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function LiabilitiesSection({ liabilities, currency, fxRate, onRefresh }: Props) {
  const { toast } = useToast();
  const [modal, setModal] = useState<{ editing: Liability | null } | null>(null);

  const filtered = liabilities.filter((l) => l.currency === currency);
  const total = filtered.reduce((s, l) => s + l.balance, 0);
  const fxRateVal = fxRate ?? 1;

  async function handleSave(data: LiabilityCreate) {
    const isEdit = !!modal?.editing;
    if (isEdit) {
      await api.updateLiability(modal!.editing!.id, data);
    } else {
      await api.createLiability(data);
    }
    await onRefresh();
    toast(isEdit ? "Liability updated" : `${data.name} added`);
  }

  async function handleDelete(l: Liability) {
    if (!confirm(`Delete "${l.name}"?`)) return;
    await api.deleteLiability(l.id);
    await onRefresh();
    toast(`${l.name} removed`);
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-sm font-semibold text-fg/50 uppercase tracking-wide">Liabilities</h2>
          {filtered.length > 0 && (
            <p className="text-xs text-red-400 mt-0.5 font-medium">{fmtNative(total, currency)} outstanding</p>
          )}
        </div>
        <button
          onClick={() => setModal({ editing: null })}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-400 rounded-lg transition-colors"
          style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.2)" }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Add Liability
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-8 rounded-xl" style={{ border: "2px dashed rgb(var(--fg) / 0.08)" }}>
          <p className="text-sm text-fg/40">No {currency} liabilities — great!</p>
          <button onClick={() => setModal({ editing: null })} className="mt-2 text-xs text-red-400 hover:text-red-300 font-medium">
            Add one
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {filtered.map((l) => {
            const cat = CAT_MAP[l.category];
            const altValue = fxRateVal > 1 ? altNative(l.balance, currency) : null;

            return (
              <div key={l.id} className="group flex items-center justify-between rounded-xl px-4 py-3"
                style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.15)" }}>
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-xl shrink-0">{cat?.emoji ?? "📋"}</span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-fg/90 truncate">{l.name}</p>
                    <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                      <span className="text-xs text-fg/50">{cat?.label ?? l.category}</span>
                      {l.interest_rate != null && (
                        <span className="text-xs font-medium text-red-400 rounded-full px-1.5 py-0.5" style={{ background: "rgba(239,68,68,0.15)" }}>
                          {l.interest_rate}% APR
                        </span>
                      )}
                      {l.emi ? <span className="text-xs text-fg/45">EMI {fmtNative(l.emi, l.currency)} · auto-reducing</span> : null}
                      {l.notes && <span className="text-xs text-fg/35 truncate">{l.notes}</span>}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0 ml-3">
                  <div className="text-right">
                    <p className="text-sm font-semibold text-red-400">−{fmtNative(l.balance, currency)}</p>
                    {altValue && <p className="text-xs text-fg/40">{altValue}</p>}
                  </div>
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button onClick={() => setModal({ editing: l })} className="p-1.5 rounded text-fg/40 hover:text-red-400 transition-colors" title="Edit">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                      </svg>
                    </button>
                    <button onClick={() => handleDelete(l)} className="p-1.5 rounded text-fg/40 hover:text-red-400 transition-colors" title="Delete">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                        <path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Total row */}
          <div className="flex justify-between items-center px-4 py-2 mt-1" style={{ borderTop: "1px solid rgba(239,68,68,0.15)" }}>
            <span className="text-xs font-semibold text-fg/40 uppercase tracking-wide">Total Liabilities</span>
            <span className="text-sm font-bold text-red-400">−{fmtNative(total, currency)}</span>
          </div>
        </div>
      )}

      {modal != null && (
        <LiabilityModal
          initial={modal.editing ? { name: modal.editing.name, category: modal.editing.category, balance: modal.editing.balance, interest_rate: modal.editing.interest_rate ?? undefined, emi: modal.editing.emi ?? undefined, notes: modal.editing.notes ?? undefined } : null}
          currency={currency}
          onSave={handleSave}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
}
