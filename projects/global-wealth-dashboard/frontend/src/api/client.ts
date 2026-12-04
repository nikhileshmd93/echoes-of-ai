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
}

export interface NetWorthResponse {
  total_usd: number;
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
  created_at: string | null;
  updated_at: string | null;
}

export interface ManualAssetCreate {
  category: string;
  name: string;
  currency: "INR" | "USD";
  value: number;
  quantity?: number;
  unit?: string;
  notes?: string;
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

export interface ImportPositionsResult {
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

export const UNAUTHORIZED_EVENT = "ow:unauthorized";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { credentials: "include", ...init });
  if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  if (res.status === 204) return undefined as T;
  return res.json();
}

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
  chatMessage: async (message: string, history: { role: string; content: string; attachments?: ChatAttachment[] }[], signal?: AbortSignal, attachments: ChatAttachment[] = []): Promise<ReadableStream<Uint8Array>> => {
    const init: RequestInit = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, history, attachments }),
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
