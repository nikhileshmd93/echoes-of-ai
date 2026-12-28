import { useState } from "react";

/** Small building blocks shared by the US and India tables so they look and behave the same. */

export function Delta({ amount, pct, fmt }: { amount: number | null | undefined; pct?: number | null; fmt: (v: number) => string }) {
  if (amount == null) return <span className="text-fg/35 text-xs">—</span>;
  const pos = amount >= 0;
  const c = pos ? "text-emerald-400" : "text-red-400";
  return (
    <div className="flex flex-col items-end leading-tight">
      <span className={`tabular-nums text-sm font-semibold ${c}`}>{pos ? "+" : "−"}{fmt(Math.abs(amount))}</span>
      {pct != null && <span className={`tabular-nums text-[11px] opacity-80 ${c}`}>{pos ? "▲" : "▼"} {Math.abs(pct).toFixed(2)}%</span>}
    </div>
  );
}

/** Thin bar showing a row's share; the bar is scaled to the biggest row so small ones stay readable. */
export function WeightBar({ pct, max, color = "rgb(var(--accent) / 0.8)" }: { pct: number; max: number; color?: string }) {
  const width = max > 0 ? Math.max(2, (pct / max) * 100) : 0;
  return (
    <div className="flex items-center gap-1.5 justify-end" title={`${pct.toFixed(1)}% of total`}>
      <div className="h-1 w-14 rounded-full overflow-hidden" style={{ background: "rgb(var(--fg) / 0.08)" }}>
        <div className="h-full rounded-full" style={{ width: `${width}%`, background: color }} />
      </div>
      <span className="text-[11px] tabular-nums text-fg/50 w-9 text-right">{pct < 0.1 ? "<0.1" : pct.toFixed(1)}%</span>
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg p-0.5" style={{ background: "rgb(var(--fg) / 0.06)" }}>
      {options.map((o) => (
        <button key={o.id} onClick={() => onChange(o.id)} aria-pressed={value === o.id}
          className="px-2.5 py-1 rounded-md text-xs font-medium transition-colors"
          style={{ background: value === o.id ? "rgb(var(--fg) / 0.14)" : "transparent", color: value === o.id ? "rgb(var(--fg) / 0.95)" : "rgb(var(--fg) / 0.55)" }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Remembered per browser: "comfortable" or "compact". */
export function usePersistedChoice<T extends string>(key: string, initial: T, allowed: readonly T[]): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try { const s = localStorage.getItem(key) as T | null; if (s && allowed.includes(s)) return s; } catch { /* ignore */ }
    return initial;
  });
  return [v, (n: T) => { setV(n); try { localStorage.setItem(key, n); } catch { /* ignore */ } }];
}
