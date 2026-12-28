import { useEffect, useRef, useState } from "react";

/** The download icon in the header: get your data out of the dashboard (spreadsheet, printable report, encrypted backup). */
export default function ExportMenu({ onExport }: { onExport: () => void }) {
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

  const run = (fn: () => void) => () => { setOpen(false); fn(); };
  const item = "w-full text-left px-3 py-2 rounded-lg hover:bg-fg/5";

  return (
    <div ref={ref} className="relative hidden md:block">
      <button onClick={() => setOpen((o) => !o)} aria-label="Export and backup" aria-haspopup="menu" aria-expanded={open} title="Export & backup"
        className="p-1.5 rounded-md transition-colors hover:bg-fg/5" style={{ color: open ? "rgb(var(--fg) / 0.8)" : "rgb(var(--fg) / 0.45)" }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
        </svg>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full mt-2 w-64 rounded-xl p-1.5 z-[60]" style={{ background: "rgb(var(--panel))", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 16px 48px rgb(0 0 0 / 0.45)" }}>
          <button role="menuitem" onClick={run(onExport)} className={item}>
            <span className="block text-sm" style={{ color: "rgb(var(--fg) / 0.88)" }}>Export holdings (CSV)</span>
            <span className="block text-[11px]" style={{ color: "rgb(var(--fg) / 0.45)" }}>For a spreadsheet</span>
          </button>
          <button role="menuitem" onClick={run(() => window.dispatchEvent(new Event("ow:report")))} className={`${item} flex items-center gap-2`} aria-label="Net worth report (PDF), opens in a new tab">
            <span className="flex-1 min-w-0">
              <span className="block text-sm" style={{ color: "rgb(var(--fg) / 0.88)" }}>Net worth report (PDF)</span>
              <span className="block text-[11px]" style={{ color: "rgb(var(--fg) / 0.45)" }}>A printable summary to keep or share</span>
            </span>
            <svg aria-hidden width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0" style={{ color: "rgb(var(--fg) / 0.5)" }}>
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
            </svg>
          </button>
          <button role="menuitem" onClick={run(() => window.dispatchEvent(new Event("ow:backup")))} className={item}>
            <span className="block text-sm" style={{ color: "rgb(var(--fg) / 0.88)" }}>Backup &amp; restore</span>
            <span className="block text-[11px]" style={{ color: "rgb(var(--fg) / 0.45)" }}>Encrypted copy of all your data</span>
          </button>
        </div>
      )}
    </div>
  );
}
