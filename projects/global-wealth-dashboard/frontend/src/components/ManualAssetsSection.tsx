import { useEffect, useState } from "react";
import { api, GoldPrice, ManualAsset, ManualAssetCreate } from "../api/client";
import { useToast } from "./Toast";

interface Props {
  assets: ManualAsset[];
  currency: "INR" | "USD";
  fxRate: number | null;
  onRefresh: () => Promise<void>;
}

const fmtInr = (v: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(v);
const fmtUsd = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);

const ALL_CATEGORIES: { id: string; label: string; emoji: string; accent: string; labelColor: string; forCurrency: "both" | "INR" | "USD" }[] = [
  { id: "real_estate", label: "Real Estate",    emoji: "🏠", accent: "border-t-rose-400",    labelColor: "text-rose-600",   forCurrency: "both" },
  { id: "gold",        label: "Gold",           emoji: "🥇", accent: "border-t-yellow-400",  labelColor: "text-yellow-600", forCurrency: "both" },
  { id: "cash",        label: "Cash & FD",      emoji: "🏦", accent: "border-t-sky-400",     labelColor: "text-sky-600",    forCurrency: "both" },
  { id: "ppf",         label: "PPF",            emoji: "📘", accent: "border-t-blue-400",    labelColor: "text-blue-600",   forCurrency: "INR"  },
  { id: "epf",         label: "EPF",            emoji: "🏢", accent: "border-t-indigo-400",  labelColor: "text-indigo-600", forCurrency: "INR"  },
  { id: "nps",         label: "NPS",            emoji: "🌱", accent: "border-t-emerald-400", labelColor: "text-emerald-600",forCurrency: "INR"  },
  { id: "other",       label: "Other",          emoji: "📦", accent: "border-t-gray-400",    labelColor: "text-gray-600",   forCurrency: "both" },
];

const CATEGORY_MAP = Object.fromEntries(ALL_CATEGORIES.map((c) => [c.id, c]));

function EditModal({ asset, onSave, onClose }: { asset: ManualAsset; onSave: (v: number) => Promise<void>; onClose: () => void }) {
  const [value, setValue] = useState(asset.value.toString());
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = parseFloat(value);
    if (isNaN(n) || n < 0) return;
    setLoading(true);
    try { await onSave(n); onClose(); } finally { setLoading(false); }
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl w-full max-w-sm p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-gray-900 dark:text-fg">Update Value</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 text-sm">Close</button>
        </div>
        <p className="text-sm text-gray-500 dark:text-gray-400 -mt-2">{asset.name}</p>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <input
            type="number" min="0" step="any" autoFocus
            className="w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-700 dark:text-fg rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required
          />
          <button type="submit" disabled={loading}
            className="px-5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors">
            {loading ? "Saving…" : "Update"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function ManualAssetsSection({ assets, currency, fxRate, onRefresh }: Props) {
  const { toast } = useToast();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<ManualAsset | null>(null);
  const [loading, setLoading] = useState(false);
  const [goldPrice, setGoldPrice] = useState<GoldPrice | null>(null);
  const [goldPriceLoading, setGoldPriceLoading] = useState(false);
  const [valueAutoCalc, setValueAutoCalc] = useState(false);

  const fmt = currency === "INR" ? fmtInr : fmtUsd;
  const categories = ALL_CATEGORIES.filter((c) => c.forCurrency === "both" || c.forCurrency === currency);

  const [form, setForm] = useState<Omit<ManualAssetCreate, "currency">>({
    category: categories[0]?.id ?? "cash",
    name: "",
    value: 0,
  });

  function setF<K extends keyof typeof form>(k: K, v: (typeof form)[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  useEffect(() => {
    if (form.category !== "gold") {
      setGoldPrice(null);
      setValueAutoCalc(false);
      return;
    }
    if (goldPrice) return;
    setGoldPriceLoading(true);
    api.getGoldPrice()
      .then(setGoldPrice)
      .catch(() => setGoldPrice(null))
      .finally(() => setGoldPriceLoading(false));
  }, [form.category]);

  function handleQuantityChange(qty: number) {
    setF("quantity", qty);
    if (form.category === "gold" && goldPrice && qty > 0) {
      const pricePerGram = currency === "INR"
        ? goldPrice.price_per_gram_inr
        : goldPrice.price_per_gram_usd;
      if (pricePerGram) {
        setF("value", Math.round(qty * pricePerGram));
        setValueAutoCalc(true);
      }
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name || form.value <= 0) return;
    setLoading(true);
    try {
      await api.createAsset({ ...form, currency });
      await onRefresh();
      toast(`${form.name} added`);
      setForm({ category: categories[0]?.id ?? "cash", name: "", value: 0 });
      setValueAutoCalc(false);
      setShowForm(false);
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(id: number) {
    if (!confirm("Delete this asset?")) return;
    await api.deleteAsset(id);
    await onRefresh();
    toast("Asset removed");
  }

  async function handleUpdate(id: number, value: number) {
    await api.updateAsset(id, { value });
    await onRefresh();
    toast("Asset updated");
  }

  const total = assets.reduce((s, a) => s + a.value, 0);
  const showQuantity = form.category === "gold" || form.category === "real_estate";

  const grouped = categories
    .map((cat) => ({ ...cat, items: assets.filter((a) => a.category === cat.id) }))
    .filter((g) => g.items.length > 0);

  return (
    <div>
      {/* Section header */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Other Assets</h2>
          {assets.length > 0 && (
            <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">{fmt(total)}</span>
          )}
        </div>
        <button
          onClick={() => setShowForm((x) => !x)}
          className="text-xs font-medium text-indigo-600 hover:text-indigo-800 flex items-center gap-1"
        >
          {showForm ? "Cancel" : "+ Add"}
        </button>
      </div>

      {/* Add form */}
      {showForm && (
        <form onSubmit={handleAdd} className="bg-gray-50 dark:bg-gray-800/60 rounded-xl border border-gray-200 dark:border-gray-700 p-4 mb-5 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Category</label>
              <select
                className="w-full border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 dark:text-fg rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
                value={form.category}
                onChange={(e) => setF("category", e.target.value)}
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.emoji} {c.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Name *</label>
              <input
                className="w-full border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 dark:text-fg rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
                placeholder={form.category === "real_estate" ? "Pune Apartment" : form.category === "ppf" ? "SBI PPF" : "HDFC Savings"}
                value={form.name}
                onChange={(e) => setF("name", e.target.value)}
                required
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-gray-500">Current Value ({currency})</label>
                {form.category === "gold" && valueAutoCalc && (
                  <span className="text-xs text-yellow-600 font-medium">auto-calculated</span>
                )}
                {form.category === "gold" && goldPriceLoading && (
                  <span className="text-xs text-gray-400">fetching price…</span>
                )}
                {form.category === "gold" && goldPrice && !goldPriceLoading && (
                  <span className="text-xs text-gray-400">
                    22K: {currency === "INR"
                      ? fmtInr(goldPrice.price_per_gram_inr ?? 0)
                      : fmtUsd(goldPrice.price_per_gram_usd)}/g
                  </span>
                )}
              </div>
              <input
                type="number" min="0" step="any"
                className="w-full border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 dark:text-fg rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
                placeholder={currency === "INR" ? "5000000" : "50000"}
                value={form.value || ""}
                onChange={(e) => { setValueAutoCalc(false); setF("value", parseFloat(e.target.value)); }}
                required
              />
            </div>

            {showQuantity ? (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{form.category === "gold" ? "Weight (g)" : "Area"}</label>
                  <input
                    type="number" min="0" step="any"
                    className="w-full border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 dark:text-fg rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    placeholder={form.category === "gold" ? "50" : "1200"}
                    value={form.quantity || ""}
                    onChange={(e) => handleQuantityChange(parseFloat(e.target.value))}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Unit</label>
                  <input
                    className="w-full border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 dark:text-fg rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
                    placeholder={form.category === "gold" ? "g" : "sqft"}
                    value={form.unit || ""}
                    onChange={(e) => setF("unit", e.target.value)}
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Notes</label>
                <input
                  className="w-full border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 dark:text-fg rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-400"
                  placeholder="Optional"
                  value={form.notes || ""}
                  onChange={(e) => setF("notes", e.target.value)}
                />
              </div>
            )}
          </div>

          <button
            type="submit" disabled={loading || !form.name || form.value <= 0}
            className="self-start px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {loading ? "Saving…" : "Add Asset"}
          </button>
        </form>
      )}

      {/* Asset list */}
      {grouped.length > 0 ? (
        <div className="flex flex-col gap-5">
          {grouped.map((g) => (
            <div key={g.id}>
              <div className="flex items-center gap-2 mb-2">
                <span className="text-sm">{g.emoji}</span>
                <span className={`text-xs font-semibold uppercase tracking-wide ${g.labelColor}`}>{g.label}</span>
                <span className="text-xs text-gray-400 dark:text-gray-500">· {fmt(g.items.reduce((s, a) => s + a.value, 0))}</span>
              </div>
              <div className="flex flex-col gap-2">
                {g.items.map((a) => (
                  <div key={a.id} className="group bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 shadow-sm px-4 py-3 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-gray-800 dark:text-gray-100 text-sm">{a.name}</p>
                      {(a.quantity || a.notes) && (
                        <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                          {a.quantity && a.unit ? `${a.quantity} ${a.unit}` : ""}
                          {a.quantity && a.notes ? " · " : ""}
                          {a.notes ?? ""}
                        </p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-bold text-gray-900 dark:text-fg text-sm">{fmt(a.value)}</p>
                      {currency === "INR" && fxRate && (
                        <p className="text-xs text-gray-400 dark:text-gray-500">{fmtUsd(a.value / fxRate)}</p>
                      )}
                      {currency === "USD" && fxRate && (
                        <p className="text-xs text-gray-400 dark:text-gray-500">{fmtInr(a.value * fxRate)}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => setEditing(a)}
                        title="Edit asset"
                        className="p-1 text-gray-400 hover:text-indigo-500 transition-colors rounded"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                      <button
                        onClick={() => handleDelete(a.id)}
                        title="Delete asset"
                        className="p-1 text-gray-400 hover:text-red-400 transition-colors rounded"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          <path d="M10 11v6M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : !showForm ? (
        <p className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">
          No {currency === "INR" ? "India" : "US"} assets yet.{" "}
          <button onClick={() => setShowForm(true)} className="text-indigo-500 hover:underline">Add one</button>
        </p>
      ) : null}

      {editing && (
        <EditModal
          asset={editing}
          onSave={(v) => handleUpdate(editing.id, v)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
