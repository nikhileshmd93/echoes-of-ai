import { compactMain, type Currency } from "../lib/money";
import { useRef, useState } from "react";
import type { Holding, IndiaEquityHolding, IndiaMFHolding } from "../api/client";
import { Page } from "../App";

interface Props {
  currency: Currency;
  onCurrency: (c: Currency) => void;
  hasFx: boolean;
  chatOpen?: boolean;
  page: Page;
  onNavigate: (p: Page) => void;
  onHome?: () => void;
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
  { id: "india", label: "India Holdings" },
];



import ThemePicker from "./ThemePicker";
import AlertsBell from "./AlertsBell";
import AccountMenu, { AccountInfo } from "./AccountMenu";
import type { Alert } from "../lib/alerts";
import ExportMenu from "./ExportMenu";

export default function TopNav({ currency, onCurrency, hasFx,
  chatOpen = false,
  page, onNavigate, onHome, syncing, syncMsg, lastSyncedAt, onSync, onExport, netWorth, theme, onSetTheme, onLogout, account, authEnabled = true, onAuthChanged, privacy, onTogglePrivacy, onOpenPalette, alerts, onOpenAlert,
}: Props) {
  // click burst for the sparkle icon: a fresh set of glitter each time, removed once it has played
  const [burst, setBurst] = useState<{ id: number; bits: { dx: number; dy: number; s: number; d: number; c: number }[] } | null>(null);
  const burstTimer = useRef<number | undefined>(undefined);
  function sparkle() {
    const n = 11, id = Date.now();
    const bits = Array.from({ length: n }, (_, i) => {
      const ang = (i / n) * Math.PI * 2 + Math.random() * 0.5;
      const r = 17 + Math.random() * 13;
      return { dx: Math.cos(ang) * r, dy: Math.sin(ang) * r, s: 0.7 + Math.random() * 0.9, d: Math.random() * 0.09, c: i % 3 };
    });
    setBurst({ id, bits });
    window.clearTimeout(burstTimer.current);
    burstTimer.current = window.setTimeout(() => setBurst(null), 1000);
    window.dispatchEvent(new CustomEvent("ow:chat", { detail: { toggle: true } }));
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
      <button onClick={onHome} aria-label="Home: back to the default view" title="Back to Overview"
        className="flex items-center gap-2 shrink-0 rounded-md -mx-1 px-1 py-1 hover:bg-fg/5 transition-colors cursor-pointer">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect x="3" y="14" width="4" height="6" rx="1.2" fill="rgb(var(--accent) / 0.45)" />
          <rect x="10" y="10" width="4" height="10" rx="1.2" fill="rgb(var(--accent) / 0.7)" />
          <rect x="17" y="5" width="4" height="15" rx="1.2" fill="rgb(var(--accent) / 0.95)" />
          <path d="M3 11.5 L9 7.5 L13.5 8.8 L19 3.5" stroke="#6ee7b7" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="19" cy="3.5" r="1.7" fill="#6ee7b7" />
        </svg>
        <span className="hidden sm:inline text-sm font-bold tracking-tight" style={{ color: "rgb(var(--fg) / 0.7)" }}>
          Global Wealth
        </span>
      </button>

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
            <span className="hidden sm:inline">{n.label}</span><span className="sm:hidden">{n.id === "us" ? "US" : n.id === "india" ? "India" : n.label}</span>
            {page === n.id && <span className="absolute bottom-0 left-3 right-3 h-px rounded-t-sm" style={{ background: "rgb(var(--accent) / 0.7)" }} />}
          </button>
        ))}
      </nav>

      {/* Spacer */}
      <div className="flex-1" />

      {/* Net worth badge: the Overview's hero already shows it, so only the other pages need it up here */}
      {page !== "overview" && netWorth !== undefined && netWorth > 100 && (
        <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-md"
          style={{ background: "rgb(var(--accent) / 0.08)", border: "1px solid rgb(var(--accent) / 0.18)" }}>
          <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: "rgb(var(--accent-soft) / 0.5)" }}>
            Net Worth
          </span>
          <span className="text-sm font-black text-fg num">{compactMain(netWorth)}</span>
        </div>
      )}

      {/* Display currency, for every page */}
      {hasFx && (
        <div className="flex shrink-0 rounded-md overflow-hidden" role="group" aria-label="Display currency" style={{ background: "rgb(var(--fg) / 0.06)" }}>
          {(["usd", "inr"] as const).map((c) => (
            <button key={c} onClick={() => onCurrency(c)} aria-pressed={currency === c} title={`Show amounts in ${c.toUpperCase()}`}
              className="px-2 py-1 text-[11px] font-bold transition-colors"
              style={{ background: currency === c ? "rgb(var(--accent) / 0.85)" : "transparent", color: currency === c ? "#fff" : "rgb(var(--fg) / 0.5)" }}>
              {c === "usd" ? "$" : "₹"}<span className="hidden lg:inline"> {c.toUpperCase()}</span>
            </button>
          ))}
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

      <button onClick={onOpenPalette} title="Search" aria-label="Search"
        className="md:hidden p-1.5 rounded-md hover:bg-fg/5" style={{ color: "rgb(var(--fg) / 0.5)" }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
      </button>

      <button onClick={onOpenPalette} title="Search (⌘K)" aria-label="Open search"
        className="hidden md:flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] transition-colors hover:bg-fg/5"
        style={{ color: "rgb(var(--fg) / 0.45)", border: "1px solid rgb(var(--fg) / 0.1)" }}>
        <span>Search</span><kbd className="text-[10px] opacity-70">⌘K</kbd>
      </button>

      <button onClick={sparkle}
        title="Ask the assistant (⌘/)" aria-label="Ask the assistant" aria-pressed={chatOpen}
        className="spark-btn relative hidden md:flex p-1.5 rounded-md transition-colors hover:bg-fg/5"
        style={{ color: chatOpen ? "rgb(var(--accent-soft))" : "rgb(var(--fg) / 0.5)", background: chatOpen ? "rgb(var(--accent) / 0.15)" : undefined }}>
        <svg key={burst?.id ?? 0} className={burst ? "spark-pop" : ""} width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 3C12.6 8.4 15.6 11.4 21 12C15.6 12.6 12.6 15.6 12 21C11.4 15.6 8.4 12.6 3 12C8.4 11.4 11.4 8.4 12 3Z" />
          <g className="pl"><path d="M20 3v4" /><path d="M22 5h-4" /></g>
          <g className="pl pl2"><path d="M4 17v2" /><path d="M5 18H3" /></g>
        </svg>
        {burst && (
          <span key={`g${burst.id}`} className="glitter" aria-hidden>
            {burst.bits.map((b, i) => (
              <i key={i} style={{ "--dx": `${b.dx}px`, "--dy": `${b.dy}px`, "--s": b.s, animationDelay: `${b.d}s`, color: ["rgb(var(--accent-soft))", "rgb(var(--accent2))", "#fcd34d"][b.c] } as React.CSSProperties}>
                <svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor"><path d="M12 3C12.6 8.4 15.6 11.4 21 12C15.6 12.6 12.6 15.6 12 21C11.4 15.6 8.4 12.6 3 12C8.4 11.4 11.4 8.4 12 3Z" /></svg>
              </i>
            ))}
          </span>
        )}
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

      <ExportMenu onExport={onExport} />
    </header>
  );
}
