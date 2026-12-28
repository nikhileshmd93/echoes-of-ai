import { useEffect, useRef, useState } from "react";
import { Alert, AlertConfig, DEFAULT_ALERT_CONFIG, loadAlertConfig, saveAlertConfig } from "../lib/alerts";

const CFG_FIELDS: { key: keyof AlertConfig; label: string; hint: string }[] = [
  { key: "concentration", label: "One stock above", hint: "% of US holdings" },
  { key: "drift", label: "Allocation off target by", hint: "points" },
  { key: "loss", label: "Holding down more than", hint: "% from cost" },
  { key: "dayMove", label: "US portfolio moves", hint: "% in a day" },
  { key: "holdingMove", label: "A holding moves", hint: "% in a day" },
];
const COLOR = { bad: "#f87171", warn: "#fbbf24", info: "rgb(var(--accent-soft))" } as const;

export default function AlertsBell({ alerts, onOpenAlert }: { alerts: Alert[]; onOpenAlert: (a: Alert) => void }) {
  const [open, setOpen] = useState(false);
  const [tuning, setTuning] = useState(false);
  const [cfg, setCfg] = useState<AlertConfig>(loadAlertConfig);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) { setOpen(false); setTuning(false); } };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); setTuning(false); } };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  const worst = alerts.some((a) => a.level === "bad") ? "bad" : alerts.some((a) => a.level === "warn") ? "warn" : "info";

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        title="Alerts"
        aria-label={`Alerts (${alerts.length})`}
        className="relative p-1.5 rounded-md transition-colors hover:bg-fg/5"
        style={{ color: "rgb(var(--fg) / 0.5)" }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {alerts.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full text-[9px] font-bold flex items-center justify-center text-white" style={{ background: COLOR[worst] === "rgb(var(--accent-soft))" ? "rgb(var(--accent))" : COLOR[worst] }}>
            {alerts.length}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-80 max-w-[calc(100vw-24px)] rounded-xl p-1.5 z-[60]" style={{ background: "rgb(var(--panel) / 0.97)", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 16px 48px rgb(0 0 0 / 0.35)", backdropFilter: "blur(16px)" }}>
          <div className="flex items-center justify-between px-2.5 pt-1.5 pb-1">
            <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "rgb(var(--fg) / 0.4)" }}>{tuning ? "When to alert me" : "Alerts"}</p>
            <button onClick={() => setTuning((t) => !t)} aria-pressed={tuning} className="text-[11px] px-1.5 py-0.5 rounded hover:bg-fg/5" style={{ color: "rgb(var(--accent-soft))" }}>{tuning ? "Done" : "Settings"}</button>
          </div>
          {tuning ? (
            <div className="px-2.5 pb-2 pt-1 flex flex-col gap-2">
              {CFG_FIELDS.map((f) => (
                <label key={f.key} className="flex items-center gap-2 text-[12px]" style={{ color: "rgb(var(--fg) / 0.75)" }}>
                  <span className="flex-1">{f.label}</span>
                  <input type="number" min={1} max={100} step={1} value={cfg[f.key]} aria-label={`${f.label} (${f.hint})`}
                    onChange={(e) => { const v = parseFloat(e.target.value); if (v > 0 && v <= 100) { const next = { ...cfg, [f.key]: v }; setCfg(next); saveAlertConfig(next); } else setCfg({ ...cfg, [f.key]: e.target.value as unknown as number }); }}
                    onBlur={() => setCfg(loadAlertConfig())}
                    className="w-14 rounded-md px-1.5 py-1 text-[12px] text-right outline-none text-fg" style={{ background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.1)" }} />
                  <span className="w-[72px] text-[10px]" style={{ color: "rgb(var(--fg) / 0.4)" }}>{f.hint}</span>
                </label>
              ))}
              <button onClick={() => { setCfg({ ...DEFAULT_ALERT_CONFIG }); saveAlertConfig({ ...DEFAULT_ALERT_CONFIG }); }} className="self-start text-[11px] hover:underline underline-offset-2" style={{ color: "rgb(var(--fg) / 0.5)" }}>Reset to defaults</button>
              <p className="text-[10px] leading-snug" style={{ color: "rgb(var(--fg) / 0.38)" }}>Alerts appear here and on the bell while the dashboard is open. They aren't sent to your phone.</p>
            </div>
          ) : alerts.length === 0 ? (
            <p className="px-3 py-4 text-sm text-center" style={{ color: "rgb(var(--fg) / 0.5)" }}>All clear — nothing needs attention.</p>
          ) : alerts.map((a) => (
            <button key={a.id} onClick={() => { setOpen(false); onOpenAlert(a); }} className="w-full text-left flex gap-2.5 px-2.5 py-2 rounded-lg hover:bg-fg/5 transition-colors">
              <span className="mt-1.5 w-2 h-2 rounded-full shrink-0" style={{ background: COLOR[a.level] }} />
              <span className="min-w-0">
                <span className="block text-[13px] font-medium" style={{ color: "rgb(var(--fg) / 0.9)" }}>{a.title}</span>
                <span className="block text-[11px] leading-snug mt-0.5" style={{ color: "rgb(var(--fg) / 0.5)" }}>{a.detail}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
