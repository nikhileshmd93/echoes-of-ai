/**
 * One display currency for the whole app. App sets it once per render from the USD / INR switch in the top bar,
 * and every figure goes through these helpers whatever currency it is stored in.
 * Without an exchange rate, amounts stay in their own currency.
 */
export type Currency = "usd" | "inr";

const D = { inr: false, fx: 0 };

export function setDisplayCurrency(inr: boolean, fx: number | null) {
  D.inr = inr && !!fx && fx > 0;
  D.fx = fx && fx > 0 ? fx : 0;
}

const make = (locale: string, currency: string, dp: number) =>
  new Intl.NumberFormat(locale, { style: "currency", currency, minimumFractionDigits: dp, maximumFractionDigits: dp });
const usdText = (v: number, dp = 0) => make("en-US", "USD", dp).format(v);
const inrText = (v: number, dp = 0) => make("en-IN", "INR", dp).format(v);

/** A dollar amount, in the chosen currency. */
export const fmtMain = (usd: number) => (D.inr ? inrText(usd * D.fx) : usdText(usd));
/** The same dollar amount in the other currency (for the small line underneath). */
export const fmtAlt = (usd: number) => (D.inr ? usdText(usd) : inrText(usd * D.fx));
/** A rupee amount, in the chosen currency. */
export const fromInr = (inr: number) => (D.inr || !D.fx ? inrText(inr) : usdText(inr / D.fx));
export const altFromInr = (inr: number) => (D.inr ? usdText(inr / D.fx) : inrText(inr));
/** An amount stored in either currency. */
export const fmtNative = (v: number, currency: string) => (currency === "INR" ? fromInr(v) : fmtMain(v));
export const altNative = (v: number, currency: string) => (currency === "INR" ? altFromInr(v) : fmtAlt(v));
/** The same conversions as plain numbers (chart axes). */
export const numUsd = (usd: number) => (D.inr ? usd * D.fx : usd);
export const numInr = (inr: number) => (D.inr || !D.fx ? inr : inr / D.fx);
/** Unit prices, which need decimals. */
export const priceUsd = (usd: number, dp = 2) => (D.inr ? inrText(usd * D.fx, dp) : usdText(usd, dp));
export const priceInr = (inr: number, dp = 2) => (D.inr || !D.fx ? inrText(inr, dp) : usdText(inr / D.fx, dp));

/** Short form for chart axes: $1.2M / $250K, or ₹1.25Cr / ₹30.5L. */
export function compactMain(usd: number): string {
  if (D.inr) {
    const v = usd * D.fx, a = Math.abs(v);
    if (a >= 1e7) return `₹${(v / 1e7).toFixed(2)}Cr`;
    if (a >= 1e5) return `₹${(v / 1e5).toFixed(1)}L`;
    return `₹${(v / 1e3).toFixed(0)}K`;
  }
  const a = Math.abs(usd);
  if (a >= 1e6) return `$${(usd / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(usd / 1e3).toFixed(0)}K`;
  return `$${usd.toFixed(0)}`;
}

export function timeAgo(iso: string | number | Date | null | undefined, now = Date.now()): string | null {
  if (iso == null) return null;
  const t = new Date(iso).getTime();
  if (!isFinite(t)) return null;
  const m = Math.max(0, Math.round((now - t) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}
