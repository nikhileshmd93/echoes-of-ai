import { useState } from "react";
import { api, Goal, GoalCreate } from "../api/client";

interface Props {
  goals: Goal[];
  currentNetWorthUsd: number;
  onRefresh: () => void;
}

const fmtUsd = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);

function monthsToReach(target: number, current: number, monthly: number): number | null {
  if (monthly <= 0 || current >= target) return null;
  return Math.ceil((target - current) / monthly);
}

const BLANK: GoalCreate = { name: "", target_usd: 0 };

export default function FireTracker({ goals, currentNetWorthUsd, onRefresh }: Props) {
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<GoalCreate>(BLANK);
  const [saving, setSaving] = useState(false);

  function openAdd() {
    setEditingId(null);
    setForm(BLANK);
    setShowForm(true);
  }

  function openEdit(g: Goal) {
    setEditingId(g.id);
    setForm({ name: g.name, target_usd: g.target_usd, monthly_savings_usd: g.monthly_savings_usd ?? undefined, notes: g.notes ?? undefined });
    setShowForm(true);
  }

  function cancel() {
    setShowForm(false);
    setEditingId(null);
    setForm(BLANK);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId !== null) {
        await api.updateGoal(editingId, form);
      } else {
        await api.createGoal(form);
      }
      cancel();
      onRefresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    await api.deleteGoal(id);
    onRefresh();
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 border-t-[3px] border-t-amber-400 p-6">
      <div className="flex items-center justify-between mb-5">
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Goals &amp; FIRE</p>
        <button onClick={openAdd} className="text-xs font-medium text-amber-600 hover:text-amber-800">
          + Add Goal
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="mb-5 p-4 bg-amber-50 rounded-xl flex flex-col gap-3">
          <input
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-amber-300 bg-white"
            placeholder="Goal name (e.g. FIRE, House down payment)"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            required
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={0}
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm flex-1 focus:outline-none focus:ring-2 focus:ring-amber-300 bg-white"
              placeholder="Target ($)"
              value={form.target_usd || ""}
              onChange={(e) => setForm((f) => ({ ...f, target_usd: parseFloat(e.target.value) || 0 }))}
              required
            />
            <input
              type="number"
              min={0}
              className="border border-gray-200 rounded-lg px-3 py-2 text-sm flex-1 focus:outline-none focus:ring-2 focus:ring-amber-300 bg-white"
              placeholder="Monthly savings ($)"
              value={form.monthly_savings_usd ?? ""}
              onChange={(e) => setForm((f) => ({ ...f, monthly_savings_usd: e.target.value ? parseFloat(e.target.value) : undefined }))}
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 bg-amber-500 text-fg rounded-lg py-2 text-sm font-medium hover:bg-amber-600 disabled:opacity-50"
            >
              {saving ? "Saving…" : editingId !== null ? "Update" : "Add Goal"}
            </button>
            <button
              type="button"
              onClick={cancel}
              className="flex-1 bg-gray-100 text-gray-600 rounded-lg py-2 text-sm font-medium hover:bg-gray-200"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {goals.length === 0 && !showForm ? (
        <p className="text-sm text-gray-400">No goals yet — add a target to track your FIRE progress.</p>
      ) : (
        <div className="flex flex-col gap-5">
          {goals.map((g) => {
            const pct = g.target_usd > 0 ? Math.min(100, (currentNetWorthUsd / g.target_usd) * 100) : 0;
            const months = g.monthly_savings_usd ? monthsToReach(g.target_usd, currentNetWorthUsd, g.monthly_savings_usd) : null;
            const reached = currentNetWorthUsd >= g.target_usd;

            return (
              <div key={g.id}>
                <div className="flex items-start justify-between mb-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-800 truncate">{g.name}</p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {fmtUsd(currentNetWorthUsd)} / {fmtUsd(g.target_usd)}
                      {reached && <span className="ml-2 text-emerald-600 font-semibold">Reached!</span>}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 ml-3">
                    {months !== null && (
                      <span className="text-xs bg-amber-50 text-amber-700 rounded-full px-2 py-0.5 font-medium whitespace-nowrap">
                        ~{months} mo
                      </span>
                    )}
                    <button onClick={() => openEdit(g)} className="text-gray-300 hover:text-gray-600 transition-colors" title="Edit">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                      </svg>
                    </button>
                    <button onClick={() => handleDelete(g.id)} className="text-gray-300 hover:text-red-400 transition-colors" title="Delete">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                        <path d="M10 11v6M14 11v6" />
                        <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                      </svg>
                    </button>
                  </div>
                </div>
                <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${reached ? "bg-emerald-500" : "bg-amber-400"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="text-xs text-right text-gray-400 mt-1">{pct.toFixed(1)}%</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
