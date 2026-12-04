import { useEffect, useRef, useState } from "react";

const KEY = "ow_summary_layout";
const CARDS = [
  { id: "us", label: "US Portfolio" },
  { id: "india", label: "India Portfolio" },
  { id: "overview", label: "Overview" },
];

interface Layout { order: string[]; hidden: string[] }

function load(): Layout {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (l && Array.isArray(l.order) && Array.isArray(l.hidden)) return { order: CARDS.map((c) => c.id).sort((a, b) => l.order.indexOf(a) - l.order.indexOf(b)), hidden: l.hidden };
  } catch { /* ignore */ }
  return { order: CARDS.map((c) => c.id), hidden: [] };
}

export default function CustomizeMenu() {
  const [layout, setLayout] = useState<Layout>(load);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* ignore */ }
    let el = document.getElementById("ow-layout-style");
    if (!el) { el = document.createElement("style"); el.id = "ow-layout-style"; document.head.appendChild(el); }
    el.textContent = layout.order.map((id, i) => `[data-card="${id}"]{order:${i}}${layout.hidden.includes(id) ? `[data-card="${id}"]{display:none}` : ""}`).join("");
  }, [layout]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);

  function move(id: string, d: -1 | 1) {
    setLayout((l) => {
      const o = [...l.order]; const i = o.indexOf(id); const j = i + d;
      if (j < 0 || j >= o.length) return l;
      [o[i], o[j]] = [o[j], o[i]];
      return { ...l, order: o };
    });
  }
  const toggle = (id: string) => setLayout((l) => ({ ...l, hidden: l.hidden.includes(id) ? l.hidden.filter((h) => h !== id) : [...l.hidden, id] }));

  return (
    <div ref={ref} className="relative ml-auto mb-1.5">
      <button onClick={() => setOpen((o) => !o)} aria-label="Customize layout" title="Customize layout"
        className="flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-md hover:bg-fg/5 transition-colors" style={{ color: "rgb(var(--fg) / 0.55)" }}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="6" x2="20" y2="6" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="18" x2="20" y2="18" /><circle cx="9" cy="6" r="2" fill="currentColor" /><circle cx="15" cy="12" r="2" fill="currentColor" /><circle cx="7" cy="18" r="2" fill="currentColor" /></svg>
        <span className="hidden sm:inline">Customize</span>
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 w-60 rounded-xl p-1.5 z-40" style={{ background: "rgb(var(--panel) / 0.98)", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 16px 48px rgb(0 0 0 / 0.35)" }}>
          <p className="px-2.5 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-widest" style={{ color: "rgb(var(--fg) / 0.4)" }}>Summary sections</p>
          {layout.order.map((id, i) => {
            const c = CARDS.find((x) => x.id === id)!; const hidden = layout.hidden.includes(id);
            return (
              <div key={id} className="flex items-center gap-1 px-1.5 py-1 rounded-lg">
                <button onClick={() => toggle(id)} aria-label={`${hidden ? "Show" : "Hide"} ${c.label}`} className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-fg/5" style={{ color: hidden ? "rgb(var(--fg) / 0.3)" : "rgb(var(--accent-soft))" }}>
                  {hidden ? "○" : "●"}
                </button>
                <span className="flex-1 text-sm" style={{ color: hidden ? "rgb(var(--fg) / 0.35)" : "rgb(var(--fg) / 0.85)" }}>{c.label}</span>
                <button disabled={i === 0} onClick={() => move(id, -1)} aria-label={`Move ${c.label} earlier`} className="w-7 h-7 rounded-md hover:bg-fg/5 disabled:opacity-20" style={{ color: "rgb(var(--fg) / 0.6)" }}>↑</button>
                <button disabled={i === layout.order.length - 1} onClick={() => move(id, 1)} aria-label={`Move ${c.label} later`} className="w-7 h-7 rounded-md hover:bg-fg/5 disabled:opacity-20" style={{ color: "rgb(var(--fg) / 0.6)" }}>↓</button>
              </div>
            );
          })}
          <button onClick={() => setLayout({ order: CARDS.map((c) => c.id), hidden: [] })} className="w-full text-[11px] py-1.5 mt-1 rounded-md hover:bg-fg/5" style={{ color: "rgb(var(--fg) / 0.5)" }}>Reset layout</button>
        </div>
      )}
    </div>
  );
}
