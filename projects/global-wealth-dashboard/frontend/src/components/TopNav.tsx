import { useEffect, useMemo, useRef, useState } from "react";
import { Holding, IndiaEquityHolding, IndiaMFHolding } from "../api/client";
import { Page } from "../App";
import { fuzzyScore } from "./SearchBar";

interface Props {
  page: Page;
  onNavigate: (p: Page) => void;
  syncing: boolean;
  syncMsg: string | null;
  lastSyncedAt: Date | null;
  onSync: () => void;
  onExport: () => void;
  theme: string;
  onSetTheme: (id: string) => void;
  onLogout: () => void;
  account: AccountInfo;
  authEnabled?: boolean;
  onAuthChanged: () => void;
  privacy: boolean;
  onTogglePrivacy: () => void;
  onOpenPalette: () => void;
  alerts: Alert[];
  onOpenAlert: (a: Alert) => void;
  netWorth?: number;
  usHoldings: Holding[];
  indiaMfHoldings: IndiaMFHolding[];
  indiaEquityHoldings: IndiaEquityHolding[];
  onSearchSelect: (page: Page, query: string) => void;
}

const NAV: { id: Page; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "us", label: "US Holdings" },
  { id: "india", label: "India" },
];

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  taxable: "Taxable", roth_ira: "Roth IRA", ira: "IRA", "401k": "401(k)", hsa: "HSA",
};

function fmtNetWorth(v: number) {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
}
function fmtUsd(v: number) {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  if (v >= 1_000) return `$${(v / 1_000).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
}
function fmtInr(v: number) {
  if (v >= 10_000_000) return `₹${(v / 10_000_000).toFixed(1)}Cr`;
  if (v >= 100_000) return `₹${(v / 100_000).toFixed(1)}L`;
  if (v >= 1_000) return `₹${(v / 1_000).toFixed(0)}K`;
  return `₹${v.toFixed(0)}`;
}

interface SearchResult {
  id: string;
  label: string;
  badge: string;
  badgeColor: string;
  valueStr: string;
  group: "us" | "mf" | "equity";
  page: Page;
  score: number;
}

const GROUP_LABEL: Record<SearchResult["group"], string> = {
  us: "US Holdings",
  mf: "India Mutual Funds",
  equity: "India Equity",
};

import ThemePicker from "./ThemePicker";
import AlertsBell from "./AlertsBell";
import AccountMenu, { AccountInfo } from "./AccountMenu";
import type { Alert } from "../lib/alerts";

export default function TopNav({
  page, onNavigate, syncing, syncMsg, lastSyncedAt, onSync, onExport, netWorth, theme, onSetTheme, onLogout, account, authEnabled = true, onAuthChanged, privacy, onTogglePrivacy, onOpenPalette, alerts, onOpenAlert,
  usHoldings, indiaMfHoldings, indiaEquityHoldings, onSearchSelect,
}: Props) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Focus input when opened
  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [searchOpen]);


  // Click-outside to close
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
        setQuery("");
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim();
    if (!q) return [];

    const all: SearchResult[] = [];

    for (const h of usHoldings) {
      const score = Math.max(
        fuzzyScore(h.ticker, q),
        fuzzyScore(h.account_name ?? "", q),
        fuzzyScore(h.brokerage, q),
        fuzzyScore(ACCOUNT_TYPE_LABELS[h.account_type] ?? "", q),
      );
      if (score > 0) all.push({
        id: `us-${h.id}`, label: h.ticker,
        badge: ACCOUNT_TYPE_LABELS[h.account_type] ?? h.account_type,
        badgeColor: "rgb(var(--accent) / 0.25)",
        valueStr: fmtUsd(h.value_usd),
        group: "us", page: "us", score,
      });
    }

    for (const h of indiaMfHoldings) {
      const score = Math.max(
        fuzzyScore(h.scheme_name, q),
        fuzzyScore(h.isin ?? "", q),
        fuzzyScore(h.folio_no ?? "", q),
      );
      if (score > 0) all.push({
        id: `mf-${h.id}`, label: h.scheme_name,
        badge: "MF",
        badgeColor: "rgba(249,115,22,0.22)",
        valueStr: h.value_inr ? fmtInr(h.value_inr) : "—",
        group: "mf", page: "india", score,
      });
    }

    for (const h of indiaEquityHoldings) {
      const score = Math.max(
        fuzzyScore(h.security_name, q),
        fuzzyScore(h.isin, q),
      );
      if (score > 0) all.push({
        id: `eq-${h.id}`, label: h.security_name,
        badge: "Equity",
        badgeColor: "rgba(245,158,11,0.22)",
        valueStr: h.value_inr ? fmtInr(h.value_inr) : "—",
        group: "equity", page: "india", score,
      });
    }

    return all.sort((a, b) => b.score - a.score);
  }, [query, usHoldings, indiaMfHoldings, indiaEquityHoldings]);

  // Grouped display: up to 4 per group
  const grouped = useMemo(() => {
    const groups: SearchResult["group"][] = ["us", "mf", "equity"];
    return groups
      .map(g => ({ group: g, items: results.filter(r => r.group === g).slice(0, 4) }))
      .filter(g => g.items.length > 0);
  }, [results]);

  function handleSelect(r: SearchResult) {
    onSearchSelect(r.page, r.label);
    setSearchOpen(false);
    setQuery("");
  }

  function closeSearch() {
    setSearchOpen(false);
    setQuery("");
  }

  return (
    <header
      className="ow-nav shrink-0 z-[60] relative flex items-center h-12 px-6 gap-5"
      style={{
        background: "rgb(var(--panel) / 0.92)",
        backdropFilter: "blur(24px)",
        WebkitBackdropFilter: "blur(24px)",
        borderBottom: "1px solid rgb(var(--fg) / 0.07)",
      }}
    >
      {/* Logo */}
      <div className="flex items-center gap-2 shrink-0">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
          <polygon points="12 2 22 8.5 22 15.5 12 22 2 15.5 2 8.5"
            stroke="rgb(var(--accent) / 0.9)" strokeWidth="1.5" fill="rgb(var(--accent) / 0.12)" />
          <circle cx="12" cy="12" r="2.5" fill="rgb(var(--accent) / 0.9)" />
        </svg>
        <span className="hidden sm:inline text-sm font-bold tracking-tight" style={{ color: "rgb(var(--fg) / 0.7)" }}>
          Global Wealth
        </span>
      </div>

      {/* Divider */}
      <div className="h-4 w-px shrink-0" style={{ background: "rgb(var(--fg) / 0.1)" }} />

      {/* Nav */}
      <nav className="flex items-center gap-0.5">
        {NAV.map((n) => (
          <button key={n.id} onClick={() => onNavigate(n.id)}
            className="relative px-2 sm:px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-all rounded-md"
            style={{ color: page === n.id ? "rgb(var(--fg) / 0.9)" : "rgb(var(--fg) / 0.35)", background: page === n.id ? "rgb(var(--accent) / 0.12)" : "transparent" }}
            onMouseEnter={e => { if (page !== n.id) (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.65)"; }}
            onMouseLeave={e => { if (page !== n.id) (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.35)"; }}
          >
            <span className="hidden sm:inline">{n.label}</span><span className="sm:hidden">{n.id === "us" ? "US" : n.label}</span>
            {page === n.id && <span className="absolute bottom-0 left-3 right-3 h-px rounded-t-sm" style={{ background: "rgb(var(--accent) / 0.7)" }} />}
          </button>
        ))}
      </nav>

      {/* Spacer */}
      <div className="flex-1" />

      {/* ── Global Search ── */}
      <div ref={containerRef} className="relative hidden md:flex items-center">
        {/* Expanding container */}
        <div
          className="flex items-center rounded-lg overflow-hidden transition-all duration-200"
          style={{
            width: searchOpen ? "210px" : "30px",
            background: searchOpen ? "rgb(var(--fg) / 0.07)" : "transparent",
            border: `1px solid ${searchOpen ? "rgb(var(--fg) / 0.12)" : "transparent"}`,
          }}
        >
          {/* Search icon — always visible, acts as open button */}
          <button
            onClick={() => (searchOpen ? closeSearch() : setSearchOpen(true))}
            className="shrink-0 p-1.5 transition-colors"
            style={{ color: searchOpen ? "rgb(var(--fg) / 0.55)" : "rgb(var(--fg) / 0.35)" }}
            title="Search (⌘K)"
            onMouseEnter={e => { if (!searchOpen) (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.65)"; }}
            onMouseLeave={e => { if (!searchOpen) (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.35)"; }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </button>

          {/* Input — visible only when open */}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === "Escape") closeSearch(); }}
            placeholder="Search holdings…"
            className="flex-1 bg-transparent text-sm text-fg focus:outline-none placeholder-white/30 transition-opacity duration-150"
            style={{
              opacity: searchOpen ? 1 : 0,
              pointerEvents: searchOpen ? "auto" : "none",
              minWidth: 0,
            }}
          />

          {/* Clear button */}
          {query && searchOpen && (
            <button
              onClick={() => setQuery("")}
              className="shrink-0 p-1 mr-1 rounded transition-opacity hover:opacity-80"
              style={{ color: "rgb(var(--fg) / 0.4)" }}
            >
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2.5" strokeLinecap="round">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}

          {/* ⌘K hint when open and empty */}
          {!query && searchOpen && (
            <span className="shrink-0 text-[10px] mr-2 px-1 py-0.5 rounded font-mono"
              style={{ color: "rgb(var(--fg) / 0.25)", background: "rgb(var(--fg) / 0.06)" }}>
              ESC
            </span>
          )}
        </div>

        {/* Dropdown */}
        {searchOpen && query.trim() && (
          <div
            className="absolute top-full right-0 mt-2 rounded-xl shadow-2xl overflow-hidden z-50"
            style={{
              width: "320px",
              background: "rgba(10,12,24,0.98)",
              border: "1px solid rgb(var(--fg) / 0.12)",
              backdropFilter: "blur(40px)",
              WebkitBackdropFilter: "blur(40px)",
              maxHeight: "380px",
              overflowY: "auto",
            }}
          >
            {grouped.length === 0 ? (
              <div className="px-4 py-6 text-center">
                <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.45)" }}>No results for "{query}"</p>
                <p className="text-xs mt-1" style={{ color: "rgb(var(--fg) / 0.28)" }}>Try a ticker, fund name, or ISIN</p>
              </div>
            ) : (
              grouped.map(({ group, items }, gi) => (
                <div key={group}>
                  {/* Group header */}
                  <div className="px-3 pt-3 pb-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-widest"
                      style={{ color: "rgb(var(--fg) / 0.35)" }}>
                      {GROUP_LABEL[group]}
                    </span>
                  </div>

                  {/* Results */}
                  {items.map((r, i) => (
                    <button
                      key={r.id}
                      onMouseDown={e => { e.preventDefault(); handleSelect(r); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-fg/5 transition-colors"
                      style={{ borderTop: i === 0 ? "none" : "1px solid rgb(var(--fg) / 0.04)" }}
                    >
                      <span className="shrink-0 text-[10px] font-semibold rounded px-1.5 py-0.5"
                        style={{ background: r.badgeColor, color: "rgb(var(--fg) / 0.7)" }}>
                        {r.badge}
                      </span>
                      <span className="flex-1 text-sm truncate" style={{ color: "rgb(var(--fg) / 0.82)" }}>
                        {r.label}
                      </span>
                      <span className="shrink-0 text-xs font-medium tabular-nums"
                        style={{ color: "rgb(var(--fg) / 0.5)" }}>
                        {r.valueStr}
                      </span>
                    </button>
                  ))}

                  {/* Group separator */}
                  {gi < grouped.length - 1 && (
                    <div className="mx-3 my-1" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }} />
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Net worth badge */}
      {netWorth !== undefined && netWorth > 100 && (
        <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-md"
          style={{ background: "rgb(var(--accent) / 0.08)", border: "1px solid rgb(var(--accent) / 0.18)" }}>
          <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "rgb(var(--accent-soft) / 0.5)" }}>
            Net Worth
          </span>
          <span className="text-sm font-black text-fg num">{fmtNetWorth(netWorth)}</span>
        </div>
      )}

      {/* Sync */}
      <button onClick={onSync} disabled={syncing}
        title={syncMsg ?? (lastSyncedAt ? `Last synced ${lastSyncedAt.toLocaleTimeString()}` : "Sync prices")}
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-all disabled:opacity-40"
        style={{ color: "rgb(var(--fg) / 0.4)" }}
        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.8)"; (e.currentTarget as HTMLElement).style.background = "rgb(var(--fg) / 0.05)"; }}
        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.4)"; (e.currentTarget as HTMLElement).style.background = "transparent"; }}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          className={syncing ? "animate-spin" : ""}>
          <polyline points="23 4 23 10 17 10" />
          <polyline points="1 20 1 14 7 14" />
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
        </svg>
        <span className="hidden md:inline">Sync</span>
      </button>

      <button onClick={onOpenPalette} title="Command palette (⌘K)" aria-label="Open command palette"
        className="hidden md:flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] transition-colors hover:bg-fg/5"
        style={{ color: "rgb(var(--fg) / 0.45)", border: "1px solid rgb(var(--fg) / 0.1)" }}>
        <span>Search</span><kbd className="text-[10px] opacity-70">⌘K</kbd>
      </button>

      <AlertsBell alerts={alerts} onOpenAlert={onOpenAlert} />

      <button onClick={onTogglePrivacy} title={privacy ? "Show amounts" : "Hide amounts (privacy mode)"} aria-label="Toggle privacy mode" aria-pressed={privacy}
        className="p-1.5 rounded-md transition-colors hover:bg-fg/5" style={{ color: privacy ? "rgb(var(--accent-soft))" : "rgb(var(--fg) / 0.5)" }}>
        {privacy ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
        )}
      </button>

      <ThemePicker theme={theme} onSetTheme={onSetTheme} />

      {authEnabled && <AccountMenu account={account} onLogout={onLogout} onChanged={onAuthChanged} />}

      {/* Export */}
      <button onClick={onExport} title="Export CSV"
        className="hidden md:block p-1.5 rounded-md transition-colors"
        style={{ color: "rgb(var(--fg) / 0.3)" }}
        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.7)"; (e.currentTarget as HTMLElement).style.background = "rgb(var(--fg) / 0.05)"; }}
        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = "rgb(var(--fg) / 0.3)"; (e.currentTarget as HTMLElement).style.background = "transparent"; }}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="7 10 12 15 17 10" />
          <line x1="12" y1="15" x2="12" y2="3" />
        </svg>
      </button>
    </header>
  );
}
