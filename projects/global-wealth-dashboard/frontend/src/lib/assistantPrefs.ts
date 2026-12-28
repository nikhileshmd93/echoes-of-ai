/** Assistant settings kept in this browser: privacy mode, web search, and things it should remember. */

const K = { web: "ow_ai_web", redact: "ow_ai_redact", notes: "ow_ai_notes" } as const;

function get(k: string): string { try { return localStorage.getItem(k) ?? ""; } catch { return ""; } }
function set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }

export const loadWebSearch = () => get(K.web) === "1";
export const saveWebSearch = (v: boolean) => set(K.web, v ? "1" : "0");
export const loadRedact = () => get(K.redact) === "1";
export const saveRedact = (v: boolean) => set(K.redact, v ? "1" : "0");

/** The account total the user read off the Anthropic Console at some moment; the dashboard adds its own spend after that. */
export interface SpendBaseline { usd: number; at: string }
export function loadBaseline(): SpendBaseline | null {
  try { const b = JSON.parse(get("ow_ai_baseline") || "null"); return b && typeof b.usd === "number" && b.at ? b : null; } catch { return null; }
}
export function saveBaseline(b: SpendBaseline | null) { set("ow_ai_baseline", b ? JSON.stringify(b) : ""); }

/** The API credit balance the user read off the Console (Anthropic offers no way to read it automatically). */
export function loadCredit(): SpendBaseline | null {
  try { const b = JSON.parse(get("ow_ai_credit") || "null"); return b && typeof b.usd === "number" && b.at ? b : null; } catch { return null; }
}
export function saveCredit(b: SpendBaseline | null) { set("ow_ai_credit", b ? JSON.stringify(b) : ""); window.dispatchEvent(new Event("ow:credit-changed")); }

/** One note per line. */
export const loadNotes = (): string[] => get(K.notes).split("\n").map((l) => l.trim()).filter(Boolean);
export function saveNotes(notes: string[]) {
  set(K.notes, notes.map((n) => n.trim()).filter(Boolean).slice(0, 30).join("\n"));
  window.dispatchEvent(new Event("ow:notes-changed"));
}
export function addNote(text: string) {
  const t = text.trim().slice(0, 200);
  if (!t) return;
  const cur = loadNotes();
  if (!cur.includes(t)) saveNotes([...cur, t]);
}
