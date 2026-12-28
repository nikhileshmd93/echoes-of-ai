import { fmtMain } from "./money";
import type { AssetsResponse, IndiaNetWorthResponse, NetWorthResponse } from "../api/client";
import { BUCKETS, bucketValues, loadTargets } from "./allocation";

/** Thresholds the user can change from the bell. */
export interface AlertConfig {
  concentration: number;   // one US ticker above this % of US holdings
  drift: number;           // an allocation bucket this many points off its target
  loss: number;            // a holding down more than this % from its cost
  dayMove: number;         // whole US portfolio moved more than this % today
  holdingMove: number;     // a single holding moved more than this % today
}
export const DEFAULT_ALERT_CONFIG: AlertConfig = { concentration: 25, drift: 15, loss: 50, dayMove: 3, holdingMove: 8 };
const CFG_KEY = "ow_alert_cfg";
export const ALERT_CONFIG_EVENT = "ow:alerts-config";

export function loadAlertConfig(): AlertConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(CFG_KEY) || "{}");
    const out = { ...DEFAULT_ALERT_CONFIG };
    for (const k of Object.keys(out) as (keyof AlertConfig)[]) if (typeof raw[k] === "number" && raw[k] > 0 && raw[k] <= 100) out[k] = raw[k];
    return out;
  } catch { return { ...DEFAULT_ALERT_CONFIG }; }
}
export function saveAlertConfig(c: AlertConfig) {
  try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); } catch { /* ignore */ }
  window.dispatchEvent(new Event(ALERT_CONFIG_EVENT));
}

export interface Alert {
  id: string;
  level: "bad" | "warn" | "info";
  title: string;
  detail: string;
  page?: "overview" | "us" | "india";
  query?: string;
}

export function computeAlerts(
  us: NetWorthResponse | null,
  india: IndiaNetWorthResponse | null,
  assets: AssetsResponse | null,
  fx: number | null,
): Alert[] {
  const out: Alert[] = [];
  const cfg = loadAlertConfig();
  const holdings = us?.holdings ?? [];

  // Concentration: one ticker > 25% of US holdings
  const byTicker = new Map<string, number>();
  for (const h of holdings) byTicker.set(h.ticker, (byTicker.get(h.ticker) ?? 0) + h.value_usd);
  const usTotal = [...byTicker.values()].reduce((a, b) => a + b, 0);
  if (usTotal > 0) {
    const [top, v] = [...byTicker.entries()].sort((a, b) => b[1] - a[1])[0];
    const pct = (v / usTotal) * 100;
    if (pct > cfg.concentration) {
      out.push({ id: `conc-${top}`, level: "warn", title: `${top} is ${pct.toFixed(0)}% of US holdings`, detail: "High single-stock concentration. Consider trimming or diversifying.", page: "us", query: top });
    }
  }

  // Deep losers with meaningful cost basis
  for (const h of holdings) {
    if (h.avg_cost_usd && h.avg_cost_usd > 0) {
      const cost = h.avg_cost_usd * h.quantity;
      const pnlPct = ((h.value_usd - cost) / cost) * 100;
      if (cost >= 1000 && pnlPct <= -cfg.loss) {
        out.push({ id: `loss-${h.id}`, level: "bad", title: `${h.ticker} is down ${Math.abs(pnlPct).toFixed(0)}%`, detail: `Cost ${fmtMain(cost)} → now ${fmtMain(h.value_usd)}.`, page: "us", query: h.ticker });
      }
    }
  }

  // Allocation drift
  const rate = fx && fx > 0 ? fx : null;
  if (rate) {
    const seg = bucketValues(us, india, assets, rate);
    const targets = loadTargets();
    const gross = Object.values(seg).reduce((x, y) => x + y, 0);
    if (gross > 0) {
      for (const b of BUCKETS) {
        const diff = (seg[b.label] / gross) * 100 - targets[b.label];
        if (Math.abs(diff) >= cfg.drift) {
          out.push({ id: `drift-${b.label}`, level: "info", title: `${b.label} ${diff > 0 ? "overweight" : "underweight"} by ${Math.abs(diff).toFixed(0)} pts`, detail: `Target ${targets[b.label]}%. See Insights → Rebalancing.`, page: "overview" });
        }
      }
    }
  }

  // Unusual moves today (from the previous close)
  const dayPct = us?.day_change_pct;
  if (typeof dayPct === "number" && Math.abs(dayPct) >= cfg.dayMove) {
    const amt = us?.day_change_usd ?? 0;
    out.push({ id: "day-portfolio", level: dayPct < 0 ? "warn" : "info", title: `US portfolio ${dayPct < 0 ? "down" : "up"} ${Math.abs(dayPct).toFixed(1)}% today`, detail: `${amt < 0 ? "−" : "+"}${fmtMain(Math.abs(amt))} since the last close.`, page: "us" });
  }
  const movers = new Map<string, { pct: number; value: number }>();
  for (const h of holdings) {
    if (typeof h.day_change_pct !== "number" || Math.abs(h.day_change_pct) < cfg.holdingMove || usTotal <= 0 || h.value_usd / usTotal < 0.01) continue;
    const prev = movers.get(h.ticker);
    movers.set(h.ticker, { pct: h.day_change_pct, value: (prev?.value ?? 0) + h.value_usd });
  }
  [...movers.entries()].sort((a, b) => Math.abs(b[1].pct) - Math.abs(a[1].pct)).slice(0, 3).forEach(([t, m]) => {
    out.push({ id: `move-${t}`, level: m.pct < 0 ? "warn" : "info", title: `${t} ${m.pct < 0 ? "fell" : "rose"} ${Math.abs(m.pct).toFixed(1)}% today`, detail: `Position worth ${fmtMain(m.value)}.`, page: "us", query: t });
  });

  // Stale prices
  const now = Date.now();
  const stale = holdings.filter((h) => h.price_last_updated && now - new Date(h.price_last_updated).getTime() > 3 * 86400_000);
  if (stale.length > 0) {
    out.push({ id: "stale", level: "info", title: `${stale.length} price${stale.length > 1 ? "s" : ""} older than 3 days`, detail: "Hit Sync to refresh prices.", page: "us" });
  }
  return out;
}
