import { useEffect, useRef, useState } from "react";
import type { Alert } from "../lib/alerts";

const COLOR = { bad: "#f87171", warn: "#fbbf24", info: "rgb(var(--accent-soft))" } as const;

export default function AlertsBell({ alerts, onOpenAlert }: { alerts: Alert[]; onOpenAlert: (a: Alert) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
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
          <p className="px-2.5 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-widest" style={{ color: "rgb(var(--fg) / 0.4)" }}>Alerts</p>
          {alerts.length === 0 ? (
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
