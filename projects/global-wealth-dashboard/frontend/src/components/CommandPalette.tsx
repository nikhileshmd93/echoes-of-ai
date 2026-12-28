import { useEffect, useMemo, useRef, useState } from "react";
import { THEMES } from "../hooks/useTheme";

export interface PaletteTicker { label: string; sub: string; page: "us" | "india"; query: string }

interface Cmd { id: string; group: string; label: string; hint?: string; run: () => void }

interface Props {
  open: boolean;
  onClose: () => void;
  onNavigate: (p: "overview" | "us" | "india") => void;
  onSetTheme: (id: string) => void;
  onSync: () => void;
  onExport: () => void;
  onTogglePrivacy: () => void;
  onSearchSelect: (p: "us" | "india", q: string) => void;
  tickers: PaletteTicker[];
}

export default function CommandPalette({ open, onClose, onNavigate, onSetTheme, onSync, onExport, onTogglePrivacy, onSearchSelect, tickers }: Props) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) { setQ(""); setIdx(0); setTimeout(() => inputRef.current?.focus(), 10); } }, [open]);

  const askChat = (text: string) => window.dispatchEvent(new CustomEvent("ow:chat", { detail: { open: true, text, send: true } }));

  const all = useMemo<Cmd[]>(() => [
    { id: "go-overview", group: "Go to", label: "Overview", run: () => onNavigate("overview") },
    { id: "go-us", group: "Go to", label: "US Holdings", run: () => onNavigate("us") },
    { id: "go-india", group: "Go to", label: "India Holdings", run: () => onNavigate("india") },
    { id: "sync", group: "Actions", label: "Sync prices", run: onSync },
    { id: "export", group: "Actions", label: "Export CSV", run: onExport },
    { id: "privacy", group: "Actions", label: "Toggle privacy mode", hint: "Blur amounts", run: onTogglePrivacy },
    { id: "chat", group: "Actions", label: "Open assistant", hint: "⌘/", run: () => window.dispatchEvent(new CustomEvent("ow:chat", { detail: { open: true } })) },
    ...THEMES.map((t) => ({ id: `theme-${t.id}`, group: "Theme", label: `${t.name} theme`, run: () => onSetTheme(t.id) })),
    ...tickers.map((t) => ({ id: `t-${t.page}-${t.query}`, group: "Holdings", label: t.label, hint: t.sub, run: () => onSearchSelect(t.page, t.query) })),
  ], [tickers, onNavigate, onSetTheme, onSync, onExport, onTogglePrivacy, onSearchSelect]);

  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    let list = all;
    if (s) {
      list = all.filter((c) => (c.label + " " + c.group + " " + (c.hint ?? "")).toLowerCase().includes(s));
    } else {
      list = all.filter((c) => c.group !== "Holdings").slice(0, 14);
    }
    list = list.slice(0, 40);
    if (s.length > 2) list = [...list, { id: "ask", group: "Ask assistant", label: `Ask: “${q.trim()}”`, hint: "↵", run: () => askChat(q.trim()) }];
    return list;
  }, [all, q]);

  useEffect(() => { setIdx(0); }, [q]);
  useEffect(() => { listRef.current?.querySelector<HTMLElement>(`[data-i="${idx}"]`)?.scrollIntoView({ block: "nearest" }); }, [idx]);

  if (!open) return null;

  function run(c: Cmd) { onClose(); setTimeout(c.run, 0); }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (results[idx]) run(results[idx]); }
    else if (e.key === "Escape") { onClose(); }
  }

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[12vh] px-4 cmdk-bg" style={{ background: "rgb(var(--bg) / 0.6)", backdropFilter: "blur(6px)" }} onMouseDown={onClose}>
      <div role="dialog" aria-label="Command palette" className="cmdk w-full max-w-xl rounded-2xl overflow-hidden" onMouseDown={(e) => e.stopPropagation()}
        style={{ background: "rgb(var(--panel) / 0.98)", border: "1px solid rgb(var(--fg) / 0.14)", boxShadow: "0 24px 80px rgb(0 0 0 / 0.5)" }}>
        <div className="flex items-center gap-3 px-4 py-3" style={{ borderBottom: "1px solid rgb(var(--fg) / 0.08)" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ color: "rgb(var(--fg) / 0.45)" }}><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></svg>
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Search holdings, jump to a page, switch theme, or ask…" aria-label="Command" className="flex-1 bg-transparent outline-none text-[15px]" style={{ color: "rgb(var(--fg))" }} />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded" style={{ background: "rgb(var(--fg) / 0.08)", color: "rgb(var(--fg) / 0.5)" }}>esc</kbd>
        </div>
        <div ref={listRef} className="max-h-[50vh] overflow-y-auto p-1.5">
          {results.length === 0 && <p className="px-3 py-6 text-sm text-center" style={{ color: "rgb(var(--fg) / 0.5)" }}>No matches</p>}
          {results.map((c, i) => {
            const head = c.group !== lastGroup; lastGroup = c.group;
            return (
              <div key={c.id}>
                {head && <p className="px-3 pt-2 pb-1 text-[10px] font-bold uppercase tracking-widest" style={{ color: "rgb(var(--fg) / 0.35)" }}>{c.group}</p>}
                <button data-i={i} onClick={() => run(c)} onMouseMove={() => setIdx(i)} className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-sm text-left"
                  style={{ background: i === idx ? "rgb(var(--accent) / 0.18)" : "transparent", color: "rgb(var(--fg) / 0.9)" }}>
                  <span className="truncate">{c.label}</span>
                  {c.hint && <span className="text-[11px] shrink-0" style={{ color: "rgb(var(--fg) / 0.4)" }}>{c.hint}</span>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
