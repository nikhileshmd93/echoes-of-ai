const BASE = import.meta.env.DEV ? "http://localhost:8000" : "";

export interface Holding {
  id: number;
  ticker: string;
  quantity: number;
  avg_cost_usd: number | null;
  price_usd: number;
  value_usd: number;
  value_inr: number | null;
  brokerage: string;
  account_type: string;
  account_name: string | null;
  is_rsu: boolean;
  price_last_updated: string | null;
  prev_close_usd?: number | null;
  day_change_usd?: number | null;
  day_change_pct?: number | null;
}

export interface NetWorthResponse {
  total_usd: number;
  day_change_usd?: number;
  day_change_pct?: number | null;
  total_inr: number | null;
  fx_rate_usd_inr: number | null;
  holdings: Holding[];
}

export interface HoldingCreate {
  ticker: string;
  quantity: number;
  avg_cost_usd?: number;
  brokerage: string;
  account_type: string;
  account_name?: string;
  is_rsu: boolean;
}

export interface HoldingUpdate {
  ticker?: string;
  quantity?: number;
  avg_cost_usd?: number;
  manual_price_usd?: number;
}

export interface SyncResult {
  prices_updated: number;
  tickers_updated: string[];
  fx_rate_usd_inr: number | null;
  navs_updated: number;
  navs_error: string | null;
  equity_updated: number;
}

// ── India types ──────────────────────────────────────────────────────────────

export interface IndiaMFHolding {
  id: number;
  scheme_name: string;
  isin: string | null;
  folio_no: string | null;
  units: number;
  nav_inr: number | null;
  nav_date: string | null;
  value_inr: number | null;
  value_usd: number | null;
  avg_cost_inr: number | null;
  cost_inr: number | null;
  pnl_inr: number | null;
  source: string;
}

export interface IndiaEquityHolding {
  id: number;
  isin: string;
  security_name: string;
  quantity: number;
  price_inr: number | null;
  value_inr: number | null;
  value_usd: number | null;
  avg_cost_inr: number | null;
  cost_inr: number | null;
  pnl_inr: number | null;
}

export interface PerformanceData {
  series: { d: string; c: number }[];
  info: Record<string, string | number>;
}

export interface MFAnalytics {
  period: { from: string; to: string; stale: boolean };
  xirr_pct: number | null;
  funds_with_returns: number;
  funds_total: number;
  funds: { isin: string; scheme_name: string; xirr_pct: number | null; complete: boolean; invested: number; value: number | null; holding_id: number | null;
           sip: { amount: number; count: number; first: string; last: string } | null }[];
  monthly: { month: string; net: number }[];
  tax: { short_term_gain: number; long_term_gain: number; debt_gain: number; stcg_tax: number; ltcg_tax: number; total_tax: number; note: string };
}

export interface MFFromFiles {
  from: string; to: string; uploads: number; days: number; gain: number; return_pct: number | null; xirr_pct: number | null;
  net_added: number; start_value: number; end_value: number;
  funds: { scheme_name: string; value: number; gain: number; return_pct: number | null; net_added: number; held_now: boolean; sip: { amount: number; buys: number; last: string } | null }[];
}

export interface Forecast {
  years_p10: number | null; years_median: number | null; years_p90: number | null; reached_pct: number;
  bands: { year: number; p10: number; p50: number; p90: number }[];
  monthly_used: number; measured: { monthly_usd: number; span_days: number } | null;
}

export interface BenchmarkResult { result: { start_date: string; end_date: string; days: number | null; you_pct: number | null; benchmarks: { name: string; pct: number | null }[] } | null }
export interface FxEffectResult { result: { start_date: string; end_date: string; usdinr_start: number; usdinr_end: number; rupee_change_pct: number; india_usd_effect: number; us_inr_effect: number; india_inr: number; us_usd: number } | null }

export interface IndiaNetWorthResponse {
  mf_total_inr: number;
  equity_total_inr: number;
  total_inr: number;
  total_usd: number | null;
  fx_rate_usd_inr: number | null;
  last_mf_imported_at: string | null;
  last_equity_imported_at: string | null;
  mf_holdings: IndiaMFHolding[];
  equity_holdings: IndiaEquityHolding[];
}

export interface ManualAsset {
  id: number;
  category: string;
  name: string;
  currency: "INR" | "USD";
  value: number;
  quantity: number | null;
  unit: string | null;
  notes: string | null;
  rate_pct?: number | null;      // effective annual rate; the value grows daily
  auto_gold?: boolean;           // valued as grams x market price
  val_model?: ValModel | null;   // real estate: parameters of the automatic estimate
  auto_value?: boolean;          // real estate: value moves forward automatically on refresh
  estimate?: { value: number; growth_pct: number; discount_pct: number; possession_date: string | null; anchor_value: number; anchor_date: string } | null;
  accrued_on?: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface ValModel {
  growth_pct: number;
  haircut_pct: number;
  possession_date: string;
}

export interface ManualAssetCreate {
  category: string;
  name: string;
  currency: "INR" | "USD";
  value: number;
  quantity?: number;
  unit?: string;
  notes?: string;
  rate_pct?: number;
  auto_gold?: boolean;
  val_model?: Partial<ValModel>;   // {} switches the automatic estimate off
}

export interface AssetsResponse {
  assets: ManualAsset[];
  total_inr: number;
  total_usd: number | null;
  fx_rate_usd_inr: number | null;
}

export interface Liability {
  id: number;
  name: string;
  category: string;
  currency: "USD" | "INR";
  balance: number;
  interest_rate: number | null;
  emi?: number | null;
  notes: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface LiabilityCreate {
  name: string;
  category: string;
  currency: "USD" | "INR";
  balance: number;
  interest_rate?: number;
  emi?: number;
  notes?: string;
}

export interface LiabilitiesResponse {
  liabilities: Liability[];
  total_usd: number;
  total_inr: number;
  fx_rate_usd_inr: number | null;
}

export interface NetWorthSnapshot {
  date: string;
  total_usd: number;
  total_inr: number | null;
  us_total_usd: number;
  india_total_inr: number;
  assets_usd: number;
  liabilities_usd: number;
}

export interface Goal {
  id: number;
  name: string;
  target_usd: number;
  monthly_savings_usd: number | null;
  notes: string | null;
  created_at: string | null;
}

export interface GoalCreate {
  name: string;
  target_usd: number;
  monthly_savings_usd?: number;
  notes?: string;
}

export interface GoldPrice {
  carat: number;
  price_per_gram_usd: number;
  price_per_gram_inr: number | null;
  spot_usd_per_oz: number;
}

export interface NewAccount { account_name: string; brokerage: string; account_type: string; holdings: number; value_usd: number }

export interface ImportPositionsResult {
  new_accounts?: NewAccount[];
  holdings_imported: number;
  brokerages: string[];
  prices_seeded: number;
  rows_skipped: number;
  skipped_details: string[];
  total_value_csv: number;
  warnings: string[];
}

export interface ImportCDSLResult {
  equity_holdings_imported: number;
  pages_scanned: number;
  warnings: string[];
}

export interface ImportMFCentralResult {
  mf_holdings_imported: number;
  navs_updated: number;
  pages_scanned: number;
  warnings: string[];
}

export interface ChatAttachment {
  name: string;
  media_type: string;
  data: string; // base64
}

// ── helpers ───────────────────────────────────────────────────────────────────

/** Shrink big screenshots (retina PNGs are several MB) so they upload through any proxy; text stays readable. */
async function shrinkImage(file: File, maxBytes = 800_000): Promise<File> {
  if (!file.type.startsWith("image/") || file.size <= maxBytes) return file;
  try {
    const bmp = await createImageBitmap(file);
    let scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    for (let attempt = 0; attempt < 4; attempt++) {
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      const blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.88));
      if (blob && (blob.size <= maxBytes || attempt === 3)) return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
      scale *= 0.75;
    }
  } catch { /* fall back to the original */ }
  return file;
}

export const UNAUTHORIZED_EVENT = "ow:unauthorized";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { credentials: "include", ...init });
  if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  if (!res.ok) {
    // Prefer the server's own explanation (e.g. "No ESPP balance was visible in that file") over "422 Unprocessable Content"
    let msg = res.status === 413
      ? "That file is too large for the web server. Run `sudo nginx -s reload` once on the Mac to raise the upload limit."
      : `${res.status} ${res.statusText}`;
    try { const d = (await res.json()).detail; if (typeof d === "string" && d) msg = d; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export interface CashFlow { id: number; date: string; kind: "deposit" | "withdrawal"; amount: number; currency: "USD" | "INR"; amount_usd: number; note: string | null }
export interface CashFlowCreate { date: string; kind: "deposit" | "withdrawal"; amount: number; currency: "USD" | "INR"; note?: string }
export interface PeriodReturns {
  start_date: string; end_date: string; days: number; start_usd: number; end_usd: number; change_usd: number;
  net_contributions_usd: number; market_usd: number; dietz_pct: number | null; xirr_pct: number | null; flows_count: number;
}
export interface IncomeSummary {
  annual_usd: number; monthly_usd: number[]; payer_count: number; portfolio_yield_pct: number | null;
  payers: { ticker: string; annual_usd: number; per_share: number; yield_pct: number | null }[];
  pending: string[]; holdings_checked: number;
}
export interface ConsoleCsvTotal { total_usd: number; through: string; rows: number; cost_column: string }

export interface ChatOptions {
  model?: string; thinking?: string; targets?: Record<string, number>; notes?: string; redact?: boolean; web_search?: boolean; credit?: { usd: number; at: string } | null;
}
export interface UsageTotals { replies: number; cost_usd: number }
export interface ChatUsageInfo {
  since_cost?: number | null;                                             // dashboard spend after the baseline moment
  credit_since_cost?: number | null;                                      // dashboard spend after the credit balance was entered
  month: string; replies: number; cost_usd: number;                       // this month (older shape, kept)
  all_time: UsageTotals & { since: string | null };                       // everything this app has logged
  this_month: UsageTotals; today: UsageTotals;
  by_model: { model: string; replies: number; cost_usd: number }[];       // all-time, this app
  anthropic: {                                                            // real account totals (needs an Admin API key)
    configured: boolean | null; loading?: boolean; ok?: boolean; error?: string; since?: string; total_usd?: number; month_usd?: number;
    by_model?: { model: string; cost_usd: number }[]; as_of?: string | null;
  };
}

export interface ChatModelInfo { id: string; name: string; input: number; output: number; blurb: string; can_turn_off: boolean }

export interface AuthStatus { enabled?: boolean; configured: boolean; authenticated: boolean; is_local: boolean; has_password: boolean; username: string | null }

async function authCall(path: string, body?: unknown, method = "POST"): Promise<void> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try { msg = (await res.json()).detail ?? msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
}

export const api = {
  authStatus: () => request<AuthStatus>("/auth/status"),
  authLogin: (username: string, password: string) => authCall("/auth/login", { username, password }),
  authLogout: () => authCall("/auth/logout"),
  setMobileLogin: (username: string, password: string) => authCall("/auth/mobile-login", { username, password }),
  disableMobileLogin: () => authCall("/auth/mobile-login", undefined, "DELETE"),

  getNetWorth: () => request<NetWorthResponse>("/networth/us"),

  addHolding: (data: HoldingCreate) =>
    request<Holding>("/holdings/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  updateHolding: (id: number, data: HoldingUpdate) =>
    request<Holding>(`/holdings/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  importEsppStatement: async (file: File) => {
    const fd = new FormData();
    fd.append("file", await shrinkImage(file));
    return request<{ amount_usd: number; label: string; as_of: string | null }>("/holdings/import-espp-statement", { method: "POST", body: fd });
  },

  removeEsppBalance: () => request<{ amount_usd: number }>("/holdings/espp-balance", { method: "DELETE" }),

  setAccountType: (account_name: string, account_type: string) =>
    request<{ account_name: string; account_type: string; holdings_updated: number }>("/holdings/account-type", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account_name, account_type }),
    }),

  deleteHolding: (id: number) =>
    request<void>(`/holdings/${id}`, { method: "DELETE" }),

  syncPrices: () =>
    request<SyncResult>("/sync/prices", { method: "POST" }),

  // India
  getIndiaNetWorth: () => request<IndiaNetWorthResponse>("/india/networth"),

  importCDSLCAS: (file: File, password: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("password", password);
    return request<ImportCDSLResult>("/india/import-cdsl-cas", {
      method: "POST",
      body: fd,
    });
  },

  importMFCentralCAS: (file: File, password: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("password", password);
    return request<ImportMFCentralResult>("/india/import-mfcentral-cas", {
      method: "POST",
      body: fd,
    });
  },

  importPositions: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<ImportPositionsResult>("/holdings/import-positions", {
      method: "POST",
      body: fd,
    });
  },

  syncIndiaNavs: () => request<{ navs_updated: number }>("/india/sync-navs", { method: "POST" }),

  updateMFHolding: (id: number, data: { units?: number; avg_cost_inr?: number | null; nav_inr?: number | null }) =>
    request<{ ok: boolean }>(`/india/mf/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  deleteMFHolding: (id: number) =>
    request<{ ok: boolean }>(`/india/mf/${id}`, { method: "DELETE" }),

  updateEquityHolding: (id: number, data: { quantity?: number; avg_cost_inr?: number | null; price_inr?: number | null }) =>
    request<{ ok: boolean }>(`/india/equity/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  deleteEquityHolding: (id: number) =>
    request<{ ok: boolean }>(`/india/equity/${id}`, { method: "DELETE" }),

  // Manual assets
  getAssets: () => request<AssetsResponse>("/assets/"),

  createAsset: (data: ManualAssetCreate) =>
    request<ManualAsset>("/assets/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  updateAsset: (id: number, data: Partial<ManualAssetCreate>) =>
    request<ManualAsset>(`/assets/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  deleteAsset: (id: number) =>
    request<void>(`/assets/${id}`, { method: "DELETE" }),

  getGoldPrice: () => request<GoldPrice>("/assets/gold-price"),

  // Liabilities
  getLiabilities: () => request<LiabilitiesResponse>("/liabilities/"),

  createLiability: (data: LiabilityCreate) =>
    request<Liability>("/liabilities/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  updateLiability: (id: number, data: Partial<LiabilityCreate>) =>
    request<Liability>(`/liabilities/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    }),

  deleteLiability: (id: number) =>
    request<{ ok: boolean }>(`/liabilities/${id}`, { method: "DELETE" }),

  // Net worth history
  getNetworthHistory: () => request<NetWorthSnapshot[]>("/networth/history"),

  // Goals
  getGoals: () => request<Goal[]>("/goals/"),
  createGoal: (data: GoalCreate) =>
    request<Goal>("/goals/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  updateGoal: (id: number, data: Partial<GoalCreate>) =>
    request<Goal>(`/goals/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  deleteGoal: (id: number) => request<{ ok: boolean }>(`/goals/${id}`, { method: "DELETE" }),

  // Export
  exportHoldingsCSV: () => `${BASE}/holdings/export-csv`,

  // Chat
  chatFollowups: async (history: { role: string; content: string }[]): Promise<string[]> => {
    try {
      const res = await fetch(`${BASE}/chat/followups`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ history }),
        signal: AbortSignal.timeout(20000),
        credentials: "include",
      });
      if (!res.ok) return [];
      return (await res.json()).suggestions ?? [];
    } catch {
      return [];
    }
  },
  chatBriefing: (targets?: Record<string, number>) =>
    request<{ markdown: string; data: unknown }>("/chat/briefing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ targets }) }),
  chatUsage: (since?: string, creditSince?: string) => {
    const q = [since ? `since=${encodeURIComponent(since)}` : "", creditSince ? `credit_since=${encodeURIComponent(creditSince)}` : ""].filter(Boolean).join("&");
    return request<ChatUsageInfo>(`/chat/usage${q ? `?${q}` : ""}`);
  },
  importConsoleCsv: (file: File) => {
    const fd = new FormData(); fd.append("file", file);
    return request<ConsoleCsvTotal>("/chat/usage/import", { method: "POST", body: fd });
  },
  // Price / NAV history for the expandable performance panel
  getUsPerformance: (ticker: string) => request<PerformanceData>(`/performance/us/${encodeURIComponent(ticker)}`),
  getIndiaEquityPerformance: (id: number) => request<PerformanceData>(`/performance/india/equity/${id}`),
  getIndiaMFPerformance: (id: number) => request<PerformanceData>(`/performance/india/mf/${id}`),

  // Mutual-fund detail, forecast, benchmarks
  getMFAnalytics: () => request<{ analytics: MFAnalytics | null; from_files: MFFromFiles | null }>("/india/mf-analytics"),
  importMFTransactions: (file: File, password: string) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("password", password);
    return request<{ transactions_found: number; transactions_added: number; funds: number }>("/india/import-mf-transactions", { method: "POST", body: fd });
  },
  getForecast: (start: number, target: number, ret: number, monthly?: number) =>
    request<Forecast>(`/insights/forecast?start=${start}&target=${target}&ret=${ret}${monthly !== undefined ? `&monthly=${monthly}` : ""}`),
  getBenchmark: (days: number) => request<BenchmarkResult>(`/insights/benchmark?days=${days}`),
  getFxEffect: (days: number) => request<FxEffectResult>(`/insights/fx-effect?days=${days}`),

  // Cash flows, returns, income
  getCashflows: () => request<CashFlow[]>("/cashflows/"),
  addCashflow: (data: CashFlowCreate) => request<CashFlow>("/cashflows/", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  deleteCashflow: (id: number) => request<void>(`/cashflows/${id}`, { method: "DELETE" }),
  getReturns: (days: number) => request<{ snapshots: number; result: PeriodReturns | null }>(`/insights/returns?days=${days}`),
  getUsInvestingHistory: () => request<{ date: string; invested: number; value: number; net: number | null }[]>("/holdings/investing-history"),
  getIncome: () => request<IncomeSummary>("/insights/income"),
  // Encrypted backup
  backupExport: async (passphrase: string): Promise<Blob> => {
    const res = await fetch(`${BASE}/backup/export`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ passphrase }) });
    if (res.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    if (!res.ok) { let m = `${res.status} ${res.statusText}`; try { const d = (await res.json()).detail; if (typeof d === "string") m = d; else if (Array.isArray(d)) m = "Passphrase must be at least 8 characters."; } catch { /* */ } throw new Error(m); }
    return res.blob();
  },
  backupRestore: (file: File, passphrase: string) => {
    const fd = new FormData(); fd.append("file", file); fd.append("passphrase", passphrase);
    return request<{ restored: Record<string, number>; previous_copy: string | null }>("/backup/restore", { method: "POST", body: fd });
  },
  chatModels: () => request<{ models: ChatModelInfo[]; default_model: string; default_thinking: string }>("/chat/models"),
  chatMessage: async (message: string, history: { role: string; content: string; attachments?: ChatAttachment[] }[], signal?: AbortSignal, attachments: ChatAttachment[] = [], opts: ChatOptions = {}): Promise<ReadableStream<Uint8Array>> => {
    const init: RequestInit = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, history, attachments, ...opts }),
    };
    const urls = [`${BASE}/chat/message`, `http://${window.location.hostname}:8000/chat/message`];
    const errors: string[] = [];
    for (const u of urls) {
      try {
        const res = await fetch(u, { ...init, credentials: "include", signal: signal ?? AbortSignal.timeout(120000) });
        if (res.status === 401) { window.dispatchEvent(new Event(UNAUTHORIZED_EVENT)); throw new Error("Signed out — please sign in again."); }
        if (!res.ok || !res.body) { errors.push(`${u} -> ${res.status}`); continue; }
        return res.body;
      } catch (e) {
        if (signal?.aborted) throw e;
        errors.push(`${u} -> ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    throw new Error(errors.join(" | "));
  },
};
