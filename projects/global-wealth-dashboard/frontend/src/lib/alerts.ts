import type { AssetsResponse, IndiaNetWorthResponse, NetWorthResponse } from "../api/client";

export interface Alert {
  id: string;
  level: "bad" | "warn" | "info";
  title: string;
  detail: string;
  page?: "overview" | "us" | "india";
  query?: string;
}

const TARGETS = { "US stocks": 50, "India MF": 20, "India equity": 10, "Manual assets": 20 };

export function computeAlerts(
  us: NetWorthResponse | null,
  india: IndiaNetWorthResponse | null,
  assets: AssetsResponse | null,
  fx: number | null,
): Alert[] {
  const out: Alert[] = [];
  const holdings = us?.holdings ?? [];

  // Concentration: one ticker > 25% of US holdings
  const byTicker = new Map<string, number>();
  for (const h of holdings) byTicker.set(h.ticker, (byTicker.get(h.ticker) ?? 0) + h.value_usd);
  const usTotal = [...byTicker.values()].reduce((a, b) => a + b, 0);
  if (usTotal > 0) {
    const [top, v] = [...byTicker.entries()].sort((a, b) => b[1] - a[1])[0];
    const pct = (v / usTotal) * 100;
    if (pct > 25) {
      out.push({ id: `conc-${top}`, level: "warn", title: `${top} is ${pct.toFixed(0)}% of US holdings`, detail: "High single-stock concentration. Consider trimming or diversifying.", page: "us", query: top });
    }
  }

  // Deep losers with meaningful cost basis
  for (const h of holdings) {
    if (h.avg_cost_usd && h.avg_cost_usd > 0) {
      const cost = h.avg_cost_usd * h.quantity;
      const pnlPct = ((h.value_usd - cost) / cost) * 100;
      if (cost >= 1000 && pnlPct <= -50) {
        out.push({ id: `loss-${h.id}`, level: "bad", title: `${h.ticker} is down ${Math.abs(pnlPct).toFixed(0)}%`, detail: `Cost $${cost.toFixed(0)} → now $${h.value_usd.toFixed(0)}.`, page: "us", query: h.ticker });
      }
    }
  }

  // Allocation drift
  const rate = fx && fx > 0 ? fx : null;
  if (rate) {
    const manual = (assets?.assets ?? []).reduce((s, a) => s + (a.currency === "USD" ? a.value : a.value / rate), 0);
    const seg: Record<string, number> = {
      "US stocks": us?.total_usd ?? 0,
      "India MF": (india?.mf_total_inr ?? 0) / rate,
      "India equity": (india?.equity_total_inr ?? 0) / rate,
      "Manual assets": manual,
    };
    const gross = Object.values(seg).reduce((a, b) => a + b, 0);
    if (gross > 0) {
      for (const [k, v] of Object.entries(seg)) {
        const diff = (v / gross) * 100 - TARGETS[k as keyof typeof TARGETS];
        if (Math.abs(diff) >= 15) {
          out.push({ id: `drift-${k}`, level: "info", title: `${k} ${diff > 0 ? "overweight" : "underweight"} by ${Math.abs(diff).toFixed(0)} pts`, detail: `Target ${TARGETS[k as keyof typeof TARGETS]}%. See Insights → Rebalancing.`, page: "overview" });
        }
      }
    }
  }

  // Stale prices
  const now = Date.now();
  const stale = holdings.filter((h) => h.price_last_updated && now - new Date(h.price_last_updated).getTime() > 3 * 86400_000);
  if (stale.length > 0) {
    out.push({ id: "stale", level: "info", title: `${stale.length} price${stale.length > 1 ? "s" : ""} older than 3 days`, detail: "Hit Sync to refresh prices.", page: "us" });
  }
  return out;
}
