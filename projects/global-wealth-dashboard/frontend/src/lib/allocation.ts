import type { AssetsResponse, IndiaNetWorthResponse, NetWorthResponse } from "../api/client";

/** Every bucket shown in Asset Allocation and Rebalancing: investments first, then the asset categories. */
export const BUCKETS: { label: string; color: string; assetCategory?: string }[] = [
  { label: "US Stocks",    color: "#6366f1" },
  { label: "India MF",     color: "#14b8a6" },
  { label: "India Equity", color: "#f97316" },
  { label: "Real Estate",  color: "#b45309", assetCategory: "real_estate" },
  { label: "Gold",         color: "#eab308", assetCategory: "gold" },
  { label: "Cash & FD",    color: "#16a34a", assetCategory: "cash" },
  { label: "PPF",          color: "#ec4899", assetCategory: "ppf" },
  { label: "EPF",          color: "#38bdf8", assetCategory: "epf" },
  { label: "NPS",          color: "#c084fc", assetCategory: "nps" },
  { label: "Other",        color: "#9ca3af", assetCategory: "other" },
];

/** A balanced-growth starting point (adds up to 100). Editable on the Rebalancing page. */
export const DEFAULT_TARGETS: Record<string, number> = {
  "US Stocks": 50, "India MF": 20, "India Equity": 10,
  "Real Estate": 8, "Cash & FD": 5, "Gold": 4, "PPF": 1, "EPF": 1, "NPS": 1, "Other": 0,
};

const KEY = "ow_alloc_targets";

export function loadTargets(): Record<string, number> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (saved && typeof saved === "object") {
      const out = { ...DEFAULT_TARGETS };
      for (const k of Object.keys(DEFAULT_TARGETS)) if (typeof saved[k] === "number" && saved[k] >= 0 && saved[k] <= 100) out[k] = saved[k];
      return out;
    }
  } catch { /* ignore */ }
  return { ...DEFAULT_TARGETS };
}

export function saveTargets(t: Record<string, number>) {
  try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* ignore */ }
}

/** Value of each bucket in USD. Unknown asset categories count as "Other". */
export function bucketValues(
  us: NetWorthResponse | null, india: IndiaNetWorthResponse | null, assets: AssetsResponse | null, fx: number,
): Record<string, number> {
  const v: Record<string, number> = {};
  for (const b of BUCKETS) v[b.label] = 0;
  v["US Stocks"] = us?.total_usd ?? 0;
  v["India MF"] = (india?.mf_total_inr ?? 0) / fx;
  v["India Equity"] = (india?.equity_total_inr ?? 0) / fx;
  for (const a of assets?.assets ?? []) {
    const bucket = BUCKETS.find((b) => b.assetCategory === a.category) ?? BUCKETS[BUCKETS.length - 1];
    v[bucket.label] += a.currency === "USD" ? a.value : a.value / fx;
  }
  return v;
}
