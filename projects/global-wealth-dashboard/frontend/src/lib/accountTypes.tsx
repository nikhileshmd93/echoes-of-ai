import { useState } from "react";

/**
 * Account types ("buckets") are open-ended: the importer or the user can introduce a new one at any
 * time (ESPP, Kids 529, BrokerageLink...). Known types get fixed labels/colours; anything else gets a
 * readable label and a stable colour derived from its name, so a new bucket just works everywhere.
 */

const BASE_LABEL: Record<string, string> = {
  taxable: "Taxable", roth_ira: "Roth IRA", ira: "IRA", "401k": "401(k)", hsa: "HSA", espp: "ESPP",
};
const BASE_TEXT: Record<string, string> = {
  taxable: "text-blue-400", roth_ira: "text-violet-400", ira: "text-indigo-400", "401k": "text-emerald-400", hsa: "text-amber-400", espp: "text-rose-400",
};
const BASE_BAR: Record<string, string> = {
  taxable: "bg-blue-500", roth_ira: "bg-violet-500", ira: "bg-indigo-500", "401k": "bg-emerald-500", hsa: "bg-amber-500", espp: "bg-rose-500",
};

// Written out in full so Tailwind keeps these classes
const EXTRA: { text: string; bar: string }[] = [
  { text: "text-cyan-400", bar: "bg-cyan-500" },
  { text: "text-fuchsia-400", bar: "bg-fuchsia-500" },
  { text: "text-lime-400", bar: "bg-lime-500" },
  { text: "text-orange-400", bar: "bg-orange-500" },
  { text: "text-teal-400", bar: "bg-teal-500" },
  { text: "text-sky-400", bar: "bg-sky-500" },
];

const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };

export function prettyType(t: string): string {
  return BASE_LABEL[t] ?? t.replace(/_/g, " ").replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

/** Drop-in lookup tables: `MAP[type]` always returns something, even for a type nobody has seen yet. */
const dynamic = (base: Record<string, string>, fallback: (t: string) => string): Record<string, string> =>
  new Proxy(base, { get: (t, k) => (typeof k === "string" ? t[k] ?? fallback(k) : undefined) });

export const ACCOUNT_TYPE_LABELS = dynamic(BASE_LABEL, prettyType);
export const ACCOUNT_TYPE_TEXT = dynamic(BASE_TEXT, (t) => EXTRA[hash(t) % EXTRA.length].text);
export const ACCOUNT_TYPE_BAR = dynamic(BASE_BAR, (t) => EXTRA[hash(t) % EXTRA.length].bar);

/** Order for grouping: familiar types first, everything new after them. */
export const ACCOUNT_TYPE_ORDER: Record<string, number> = { taxable: 0, espp: 0.5, hsa: 1, ira: 2, roth_ira: 3, "401k": 4 };

export function typeOptions(present: string[]): { value: string; label: string }[] {
  const all = [...Object.keys(BASE_LABEL), ...present.filter((t) => !(t in BASE_LABEL))];
  return [...new Set(all)].map((v) => ({ value: v, label: prettyType(v) }));
}

/** Dropdown to change an account's bucket: pick one, auto-detect, or invent a new one. */
export function AccountTypeSelect({ accountName, value, present, onChange, className, style }: {
  accountName: string; value: string; present: string[];
  onChange: (type: string) => void | Promise<void>;
  className?: string; style?: React.CSSProperties;
}) {
  const [busy, setBusy] = useState(false);
  async function pick(v: string) {
    let next = v;
    if (v === "__new__") {
      const name = window.prompt(`New bucket name for "${accountName}" (e.g. ESPP, Kids 529, Brokerage Link):`);
      if (!name || !name.trim()) return;
      next = name.trim();
    }
    setBusy(true);
    try { await onChange(next); } finally { setBusy(false); }
  }
  return (
    <select aria-label={`Account type for ${accountName}`} title="Account type: change it or create a new bucket"
      value={value} disabled={busy} onChange={(e) => pick(e.target.value)} className={className} style={style}>
      {typeOptions([...present, value]).map((o) => <option key={o.value} value={o.value} style={{ color: "#111" }}>{o.label}</option>)}
      <option value="auto" style={{ color: "#111" }}>Auto-detect</option>
      <option value="__new__" style={{ color: "#111" }}>＋ New bucket…</option>
    </select>
  );
}
