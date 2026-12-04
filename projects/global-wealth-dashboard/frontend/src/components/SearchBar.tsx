import { useEffect, useRef, useState } from "react";

export interface Suggestion {
  label: string;
  sub?: string;
}

interface Props {
  query: string;
  onChange: (q: string) => void;
  suggestions?: Suggestion[];
  placeholder?: string;
  resultCount?: number;
  totalCount?: number;
}

export function fuzzyScore(text: string, query: string): number {
  const t = text.toLowerCase();
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  if (t.includes(q)) return 60;
  let ti = 0;
  for (const ch of q) {
    const idx = t.indexOf(ch, ti);
    if (idx === -1) return 0;
    ti = idx + 1;
  }
  return 40;
}

export function fuzzyMatch(text: string, query: string): boolean {
  return fuzzyScore(text, query) > 0;
}

export default function SearchBar({ query, onChange, suggestions = [], placeholder = "Search…", resultCount, totalCount }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const showSuggestions = open && query.trim().length > 0 && suggestions.length > 0;

  return (
    <div ref={ref} className="relative">
      <div className="relative flex items-center">
        <svg className="absolute left-3 pointer-events-none" width="13" height="13" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          style={{ color: "rgb(var(--fg) / 0.4)" }}>
          <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          type="text"
          value={query}
          onChange={e => { onChange(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={e => { if (e.key === "Escape") { onChange(""); setOpen(false); } }}
          placeholder={placeholder}
          className="w-full pl-8 pr-7 py-1.5 text-sm text-fg rounded-lg focus:outline-none transition-colors"
          style={{
            background: "rgb(var(--fg) / 0.06)",
            border: "1px solid rgb(var(--fg) / 0.1)",
            caretColor: "rgb(var(--fg) / 0.8)",
          }}
          onFocusCapture={e => (e.currentTarget as HTMLElement).style.borderColor = "rgb(var(--fg) / 0.2)"}
          onBlurCapture={e => (e.currentTarget as HTMLElement).style.borderColor = "rgb(var(--fg) / 0.1)"}
        />
        {query && (
          <button
            onClick={() => { onChange(""); setOpen(false); }}
            className="absolute right-2.5 rounded p-0.5 transition-opacity hover:opacity-80"
            style={{ color: "rgb(var(--fg) / 0.45)" }}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        )}
      </div>

      {showSuggestions && (
        <div
          className="absolute z-50 top-full left-0 right-0 mt-1 rounded-xl overflow-hidden shadow-2xl"
          style={{
            background: "rgba(10,12,24,0.98)",
            border: "1px solid rgb(var(--fg) / 0.12)",
            backdropFilter: "blur(40px)",
            WebkitBackdropFilter: "blur(40px)",
            maxHeight: "260px",
            overflowY: "auto",
          }}
        >
          {suggestions.map((s, i) => (
            <button
              key={i}
              onMouseDown={e => {
                e.preventDefault();
                onChange(s.label);
                setOpen(false);
              }}
              className="w-full flex items-center justify-between px-3 py-2.5 text-sm text-left hover:bg-fg/5 transition-colors"
              style={{ borderBottom: i < suggestions.length - 1 ? "1px solid rgb(var(--fg) / 0.05)" : "none" }}
            >
              <span style={{ color: "rgb(var(--fg) / 0.85)" }}>{s.label}</span>
              {s.sub && <span className="text-xs ml-2 shrink-0" style={{ color: "rgb(var(--fg) / 0.4)" }}>{s.sub}</span>}
            </button>
          ))}
        </div>
      )}

      {query.trim() && resultCount !== undefined && totalCount !== undefined && (
        <p className="text-[11px] mt-1" style={{ color: "rgb(var(--fg) / 0.42)" }}>
          {resultCount === 0 ? "No matches" : `${resultCount} of ${totalCount}`}
        </p>
      )}
    </div>
  );
}
