import { useState } from "react";
import { Holding, HoldingCreate } from "../api/client";

interface Props {
  onAdd: (data: HoldingCreate) => Promise<void>;
  existingHoldings: Holding[];
  externalOpen?: boolean;
  onExternalClose?: () => void;
}

const BROKERAGES = ["fidelity", "robinhood", "merrill", "other"];
const ACCOUNT_TYPES: { value: string; label: string }[] = [
  { value: "taxable", label: "Taxable" },
  { value: "ira", label: "IRA" },
  { value: "roth_ira", label: "Roth IRA" },
  { value: "401k", label: "401(k)" },
  { value: "hsa", label: "HSA" },
];

const empty: HoldingCreate = {
  ticker: "",
  quantity: 0,
  avg_cost_usd: undefined,
  brokerage: "fidelity",
  account_type: "taxable",
  account_name: "",
  is_rsu: false,
};

export default function AddHoldingForm({ onAdd, existingHoldings, externalOpen, onExternalClose }: Props) {
  const [form, setForm] = useState<HoldingCreate>(empty);
  const [loading, setLoading] = useState(false);
  const [internalOpen, setInternalOpen] = useState(false);
  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  function close() { onExternalClose ? onExternalClose() : setInternalOpen(false); }

  function set<K extends keyof HoldingCreate>(key: K, value: HoldingCreate[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  // Unique accounts for the selected brokerage, sorted by total value desc
  const accountsForBrokerage = [
    ...new Map(
      existingHoldings
        .filter((h) => h.brokerage === form.brokerage && h.account_name)
        .map((h) => [h.account_name, { name: h.account_name!, type: h.account_type }])
    ).values(),
  ];

  function handleBrokerageChange(b: string) {
    set("brokerage", b);
    set("account_name", "");
  }

  function handleAccountSelect(name: string, type: string) {
    set("account_name", name);
    set("account_type", type);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.ticker || form.quantity <= 0) return;
    setLoading(true);
    try {
      await onAdd({
        ...form,
        ticker: form.ticker.toUpperCase().trim(),
        avg_cost_usd: form.avg_cost_usd || undefined,
        account_name: form.account_name?.trim() || undefined,
      });
      setForm(empty);
      close();
    } finally {
      setLoading(false);
    }
  }

  if (!open) {
    if (externalOpen !== undefined) return null;
    return (
      <button
        onClick={() => setInternalOpen(true)}
        className="self-start px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors"
      >
        + Add Holding
      </button>
    );
  }

  const inputCls = "w-full border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700/50 text-gray-900 dark:text-fg placeholder-gray-400 dark:placeholder-gray-500 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400 dark:focus:ring-indigo-500";
  const labelCls = "block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1";

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-6 flex flex-col gap-4"
    >
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-gray-900 dark:text-fg">Add Holding</h3>
        <button type="button" onClick={close} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-sm">
          Cancel
        </button>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div>
          <label className={labelCls}>Ticker *</label>
          <input
            className={`${inputCls} uppercase`}
            placeholder="AAPL"
            value={form.ticker}
            onChange={(e) => set("ticker", e.target.value)}
            required
          />
        </div>

        <div>
          <label className={labelCls}>Quantity *</label>
          <input
            type="number" min="0" step="any"
            className={inputCls}
            placeholder="10"
            value={form.quantity || ""}
            onChange={(e) => set("quantity", parseFloat(e.target.value))}
            required
          />
        </div>

        <div>
          <label className={labelCls}>Avg Cost (USD)</label>
          <input
            type="number" min="0" step="any"
            className={inputCls}
            placeholder="150.00"
            value={form.avg_cost_usd || ""}
            onChange={(e) => set("avg_cost_usd", parseFloat(e.target.value))}
          />
        </div>

        <div>
          <label className={labelCls}>Brokerage *</label>
          <select
            className={inputCls}
            value={form.brokerage}
            onChange={(e) => handleBrokerageChange(e.target.value)}
          >
            {BROKERAGES.map((b) => (
              <option key={b} value={b}>{b.charAt(0).toUpperCase() + b.slice(1)}</option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelCls}>Account</label>
          {accountsForBrokerage.length > 0 ? (
            <select
              className={inputCls}
              value={form.account_name ?? ""}
              onChange={(e) => {
                const selected = accountsForBrokerage.find((a) => a.name === e.target.value);
                if (selected) handleAccountSelect(selected.name, selected.type);
                else set("account_name", e.target.value);
              }}
            >
              <option value="">— new account —</option>
              {accountsForBrokerage.map((a) => (
                <option key={a.name} value={a.name}>{a.name}</option>
              ))}
            </select>
          ) : (
            <input
              className={inputCls}
              placeholder="Account name (optional)"
              value={form.account_name ?? ""}
              onChange={(e) => set("account_name", e.target.value)}
            />
          )}
        </div>

        <div>
          <label className={labelCls}>Account Type *</label>
          <select
            className={inputCls}
            value={form.account_type}
            onChange={(e) => set("account_type", e.target.value)}
          >
            {ACCOUNT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
        </div>

        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_rsu}
              onChange={(e) => set("is_rsu", e.target.checked)}
              className="rounded"
            />
            RSU
          </label>
        </div>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="self-start px-5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
      >
        {loading ? "Adding…" : "Add Holding"}
      </button>
    </form>
  );
}
