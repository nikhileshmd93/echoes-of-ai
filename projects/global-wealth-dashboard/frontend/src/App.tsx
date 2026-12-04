import { useCallback, useEffect, useState } from "react";
import LoginScreen from "./components/LoginScreen";
import { returnOrigin } from "./lib/webauthn";
import { api, UNAUTHORIZED_EVENT, AuthStatus, AssetsResponse, Goal, HoldingCreate, HoldingUpdate, IndiaNetWorthResponse, LiabilitiesResponse, NetWorthResponse, NetWorthSnapshot } from "./api/client";
import ChatPanel from "./components/ChatPanel";
import CommandPalette from "./components/CommandPalette";
import { computeAlerts, Alert } from "./lib/alerts";
import { usePrivacy } from "./hooks/usePrivacy";
import TopNav from "./components/TopNav";
import { useToast } from "./components/Toast";
import { useTheme } from "./hooks/useTheme";
import IndiaPage from "./pages/IndiaPage";
import Overview from "./pages/Overview";
import USPage from "./pages/USPage";

export type Page = "overview" | "us" | "india";

function AppInner({ onLogout, auth, onAuthChanged }: { onLogout: () => void; auth: AuthStatus; onAuthChanged: () => void }) {
  const [page, setPage] = useState<Page>("overview");
  const [globalFilter, setGlobalFilter] = useState<{ page: Page; query: string } | null>(null);
  const [theme, setTheme] = useTheme();
  const [privacy, togglePrivacy] = usePrivacy();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const { toast } = useToast();

  const [usData, setUsData] = useState<NetWorthResponse | null>(null);
  const [indiaData, setIndiaData] = useState<IndiaNetWorthResponse | null>(null);
  const [assetsData, setAssetsData] = useState<AssetsResponse | null>(null);
  const [liabilitiesData, setLiabilitiesData] = useState<LiabilitiesResponse | null>(null);
  const [historyData, setHistoryData] = useState<NetWorthSnapshot[]>([]);
  const [goalsData, setGoalsData] = useState<Goal[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadUS = useCallback(async () => {
    try {
      setUsData(await api.getNetWorth());
      setError(null);
    } catch {
      setError("Backend unreachable — make sure the server is running on port 8000.");
    }
  }, []);

  const loadIndia = useCallback(async () => {
    try { setIndiaData(await api.getIndiaNetWorth()); } catch {}
  }, []);

  const loadAssets = useCallback(async () => {
    try { setAssetsData(await api.getAssets()); } catch {}
  }, []);

  const loadLiabilities = useCallback(async () => {
    try { setLiabilitiesData(await api.getLiabilities()); } catch {}
  }, []);

  const loadHistory = useCallback(async () => {
    try { setHistoryData(await api.getNetworthHistory()); } catch {}
  }, []);

  const loadGoals = useCallback(async () => {
    try { setGoalsData(await api.getGoals()); } catch {}
  }, []);

  useEffect(() => {
    loadUS();
    loadIndia();
    loadAssets();
    loadLiabilities();
    loadHistory();
    loadGoals();
  }, [loadUS, loadIndia, loadAssets, loadLiabilities, loadHistory, loadGoals]);

  function handleNavigate(p: Page) {
    setPage(p);
    if (globalFilter && globalFilter.page !== p) setGlobalFilter(null);
  }

  function handleSearchSelect(p: Page, query: string) {
    setPage(p);
    setGlobalFilter({ page: p, query });
  }

  async function handleSync() {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const result = await api.syncPrices();
      const parts = [`${result.prices_updated} US price(s)`];
      if (result.navs_error) {
        parts.push(`MF NAVs failed`);
      } else {
        parts.push(`${result.navs_updated} MF NAV(s)`);
      }
      if (result.equity_updated > 0) parts.push(`${result.equity_updated} India equity(s)`);
      setSyncMsg(`Synced ${parts.join(" · ")}`);
      setLastSyncedAt(new Date());
      toast(`Synced: ${parts.join(" · ")}`);
      await Promise.all([loadUS(), loadIndia(), loadHistory()]);
    } catch {
      setSyncMsg("Sync failed");
      toast("Sync failed — check your connection", "error");
    } finally {
      setSyncing(false);
    }
  }

  async function handleAdd(form: HoldingCreate) {
    await api.addHolding(form);
    await loadUS();
    toast(`${form.ticker} added`);
  }

  async function handleUpdate(id: number, data: HoldingUpdate) {
    await api.updateHolding(id, data);
    await loadUS();
    toast("Holding updated");
  }

  async function handleDelete(id: number) {
    await api.deleteHolding(id);
    await loadUS();
    toast("Holding removed");
  }

  const fxRate = usData?.fx_rate_usd_inr ?? indiaData?.fx_rate_usd_inr ?? assetsData?.fx_rate_usd_inr ?? null;

  function handleExport() {
    const rows: string[][] = [];
    const header = ["Type", "Name", "Category/Account", "Quantity/Units", "Price (native)", "Value (native)", "Currency", "Value USD", "Value INR", "Notes"];
    rows.push(header);

    const fx = fxRate ?? 1;

    // US holdings
    for (const h of usData?.holdings ?? []) {
      rows.push([
        h.is_rsu ? "US RSU" : "US Stock",
        h.ticker,
        `${h.account_type}${h.account_name ? ` / ${h.account_name}` : ""}`,
        String(h.quantity),
        String(h.price_usd),
        String(h.value_usd),
        "USD",
        String(h.value_usd),
        String(h.value_inr ?? (h.value_usd * fx)),
        "",
      ]);
    }

    // India MF
    for (const h of indiaData?.mf_holdings ?? []) {
      const valueInr = h.value_inr ?? (h.units * (h.nav_inr ?? 0));
      rows.push([
        "India MF",
        h.scheme_name,
        h.folio_no ?? "",
        String(h.units),
        String(h.nav_inr ?? ""),
        String(valueInr),
        "INR",
        String((valueInr / fx).toFixed(2)),
        String(valueInr),
        h.isin ?? "",
      ]);
    }

    // India equity
    for (const h of indiaData?.equity_holdings ?? []) {
      const valueInr = h.value_inr ?? (h.quantity * (h.price_inr ?? 0));
      rows.push([
        "India Equity",
        h.security_name,
        h.isin,
        String(h.quantity),
        String(h.price_inr ?? ""),
        String(valueInr),
        "INR",
        String((valueInr / fx).toFixed(2)),
        String(valueInr),
        "",
      ]);
    }

    // Manual assets
    for (const a of assetsData?.assets ?? []) {
      const valueUsd = a.currency === "USD" ? a.value : a.value / fx;
      const valueInr = a.currency === "INR" ? a.value : a.value * fx;
      rows.push([
        "Manual Asset",
        a.name,
        a.category,
        "1",
        String(a.value),
        String(a.value),
        a.currency,
        String(valueUsd.toFixed(2)),
        String(valueInr.toFixed(2)),
        a.notes ?? "",
      ]);
    }

    // Liabilities
    for (const l of liabilitiesData?.liabilities ?? []) {
      const valueUsd = l.currency === "USD" ? l.balance : l.balance / fx;
      const valueInr = l.currency === "INR" ? l.balance : l.balance * fx;
      rows.push([
        "Liability",
        l.name,
        l.category,
        "1",
        String(l.balance),
        String(-l.balance),
        l.currency,
        String((-valueUsd).toFixed(2)),
        String((-valueInr).toFixed(2)),
        l.notes ?? (l.interest_rate != null ? `${l.interest_rate}% APR` : ""),
      ]);
    }

    const csv = rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `global-wealth-dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const alerts = computeAlerts(usData, indiaData, assetsData, fxRate);

  function openAlert(a: Alert) {
    if (a.page && a.query && a.page !== "overview") handleSearchSelect(a.page, a.query);
    else if (a.page) handleNavigate(a.page);
  }

  useEffect(() => {
    const refresh = () => { loadAssets(); loadLiabilities(); loadGoals(); loadHistory(); };
    window.addEventListener("ow:data-changed", refresh);
    return () => window.removeEventListener("ow:data-changed", refresh);
  }, [loadAssets, loadLiabilities, loadGoals, loadHistory]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPaletteOpen((o) => !o); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const paletteTickers = [
    ...Array.from(new Set((usData?.holdings ?? []).map((h) => h.ticker))).map((t) => ({ label: t, sub: "US holding", page: "us" as const, query: t })),
    ...(indiaData?.mf_holdings ?? []).map((h) => ({ label: h.scheme_name, sub: "India MF", page: "india" as const, query: h.scheme_name })),
    ...(indiaData?.equity_holdings ?? []).map((h) => ({ label: h.security_name, sub: "India equity", page: "india" as const, query: h.security_name })),
  ];

  const fx = fxRate ?? 1;
  const _usManual = (assetsData?.assets ?? []).filter((a) => a.currency === "USD").reduce((s, a) => s + a.value, 0);
  const _indiaManual = (assetsData?.assets ?? []).filter((a) => a.currency === "INR").reduce((s, a) => s + a.value, 0);
  const _usTotalUsd = (usData?.total_usd ?? 0) + _usManual;
  const _indiaTotalInr = (indiaData?.total_inr ?? 0) + _indiaManual;
  const _indiaTotalUsd = fx > 0 ? _indiaTotalInr / fx : 0;
  const _liabUsd = (liabilitiesData?.total_usd ?? 0) + (liabilitiesData?.total_inr ?? 0) / fx;
  const _netWorth = _usTotalUsd + _indiaTotalInr / fx - _liabUsd;

  return (
    <div className="flex flex-col h-screen overflow-hidden" style={{ background: "rgb(var(--bg))" }}>
      {/* Fixed mesh background */}
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-64 -left-64 w-[750px] h-[750px]" style={{ background: "radial-gradient(circle, rgb(var(--glow1) / calc(0.18 * var(--glow-a))) 0%, transparent 68%)", filter: "blur(40px)" }} />
        <div className="absolute top-1/3 -right-32 w-[580px] h-[580px]" style={{ background: "radial-gradient(circle, rgb(var(--glow2) / calc(0.12 * var(--glow-a))) 0%, transparent 68%)", filter: "blur(40px)" }} />
        <div className="absolute -bottom-48 left-1/4 w-[620px] h-[620px]" style={{ background: "radial-gradient(circle, rgb(var(--glow3) / calc(0.1 * var(--glow-a))) 0%, transparent 68%)", filter: "blur(40px)" }} />
        <div className="absolute top-2/3 right-1/3 w-[320px] h-[320px]" style={{ background: "radial-gradient(circle, rgb(var(--glow4) / calc(0.07 * var(--glow-a))) 0%, transparent 68%)", filter: "blur(40px)" }} />
      </div>

      <TopNav
        page={page}
        onNavigate={handleNavigate}
        syncing={syncing}
        syncMsg={syncMsg}
        lastSyncedAt={lastSyncedAt}
        onSync={handleSync}
        onExport={handleExport}
        theme={theme}
        onSetTheme={setTheme}
        onLogout={onLogout}
        authEnabled={auth.enabled !== false}
        account={{ isLocal: auth.is_local, hasPassword: auth.has_password, username: auth.username }}
        onAuthChanged={onAuthChanged}
        privacy={privacy}
        onTogglePrivacy={togglePrivacy}
        onOpenPalette={() => setPaletteOpen(true)}
        alerts={alerts}
        onOpenAlert={openAlert}
        netWorth={_netWorth > 0 ? _netWorth : undefined}
        usHoldings={usData?.holdings ?? []}
        indiaMfHoldings={indiaData?.mf_holdings ?? []}
        indiaEquityHoldings={indiaData?.equity_holdings ?? []}
        onSearchSelect={handleSearchSelect}
      />

      <ChatPanel onOpenChange={setChatOpen} />
      <CommandPalette
        open={paletteOpen} onClose={() => setPaletteOpen(false)}
        onNavigate={handleNavigate} onSetTheme={setTheme} onSync={handleSync} onExport={handleExport}
        onTogglePrivacy={togglePrivacy} onSearchSelect={handleSearchSelect} tickers={paletteTickers}
      />

      <div
        className="flex-1 overflow-y-auto min-w-0 relative z-10"
        style={{ paddingRight: chatOpen ? "var(--chat-w, 0px)" : 0, paddingBottom: 64, transition: "padding-right 0.2s ease", scrollbarGutter: "stable" }}
      >
        {error && (
          <div className="text-red-300 px-6 py-2 text-sm" style={{ background: "rgba(239,68,68,0.1)", borderBottom: "1px solid rgba(239,68,68,0.2)" }}>
            {error}
          </div>
        )}

        <div key={page} className="animate-tab-in">
        {page === "overview" && (
          <Overview
            usData={usData}
            indiaData={indiaData}
            assetsData={assetsData}
            liabilitiesData={liabilitiesData}
            historyData={historyData}
            goalsData={goalsData}
            fxRate={fxRate}
            onNavigate={handleNavigate}
            onRefreshGoals={loadGoals}
          />
        )}
        {page === "us" && (
          <USPage
            usData={usData} loadUS={loadUS} onAdd={handleAdd} onUpdate={handleUpdate} onDelete={handleDelete}
            assetsData={assetsData} loadAssets={loadAssets} liabilitiesData={liabilitiesData} loadLiabilities={loadLiabilities}
            filterQuery={globalFilter?.page === "us" ? globalFilter.query : undefined}
            onClearFilter={() => setGlobalFilter(null)}
          />
        )}
        {page === "india" && (
          <IndiaPage
            indiaData={indiaData} loadIndia={loadIndia} fxRate={fxRate}
            assetsData={assetsData} loadAssets={loadAssets} liabilitiesData={liabilitiesData} loadLiabilities={loadLiabilities}
            filterQuery={globalFilter?.page === "india" ? globalFilter.query : undefined}
            onClearFilter={() => setGlobalFilter(null)}
          />
        )}
        </div>
      </div>
    </div>
  );
}


export default function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [offline, setOffline] = useState(false);

  const check = useCallback(async () => {
    try {
      setAuth(await api.authStatus());
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => { check(); }, [check]);

  useEffect(() => {
    const onUnauth = () => setAuth((a) => (a ? { ...a, authenticated: false } : a));
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauth);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauth);
  }, []);

  async function logout() {
    try { await api.authLogout(); } catch { /* ignore */ }
    try { localStorage.removeItem("ow_chat_sessions"); } catch { /* ignore */ }
    check();
  }

  if (offline) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 px-6 text-center" style={{ background: "rgb(var(--bg))", color: "rgb(var(--fg))" }}>
        <p className="text-lg font-semibold">Can't reach the server</p>
        <p className="text-sm" style={{ color: "rgb(var(--fg) / 0.55)" }}>Make sure the Mac is awake and the backend is running.</p>
        <button onClick={check} className="px-4 py-2 rounded-lg text-sm font-semibold text-white" style={{ background: "rgb(var(--accent))" }}>Retry</button>
      </div>
    );
  }
  if (!auth) return <div className="min-h-screen" style={{ background: "rgb(var(--bg))" }} />;
  // Arriving from wealth.local for Touch ID: always ask for the fingerprint, even if localhost has an old session.
  const freshTouchId = auth.is_local && !!returnOrigin();
  if (!auth.configured || !auth.authenticated || freshTouchId) return <LoginScreen status={auth} onDone={check} />;
  return <AppInner onLogout={logout} auth={auth} onAuthChanged={check} />;
}
