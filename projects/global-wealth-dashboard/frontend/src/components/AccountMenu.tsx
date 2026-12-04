import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";

export interface AccountInfo { isLocal: boolean; hasPassword: boolean; username: string | null }

export default function AccountMenu({ account, onLogout, onChanged }: { account: AccountInfo; onLogout: () => void; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [user, setUser] = useState("");
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  function close() { setOpen(false); setEditing(false); setPw(""); setMsg(null); }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      await api.setMobileLogin(user, pw);
      setMsg({ ok: true, text: "Mobile login saved. Other devices were signed out." });
      setEditing(false); setPw(""); onChanged();
    } catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) }); }
    finally { setBusy(false); }
  }

  async function disable() {
    setBusy(true); setMsg(null);
    try { await api.disableMobileLogin(); setMsg({ ok: true, text: "Mobile login turned off." }); onChanged(); }
    catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) }); }
    finally { setBusy(false); }
  }

  const inp = "w-full rounded-lg px-3 py-2 text-[13px] outline-none";
  const inpStyle = { background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.12)", color: "rgb(var(--fg))" };
  const item = "w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-fg/5";

  return (
    <div ref={ref} className="relative">
      <button onClick={() => (open ? close() : setOpen(true))} title="Account" aria-label="Account menu" className="p-1.5 rounded-md transition-colors hover:bg-fg/5" style={{ color: "rgb(var(--fg) / 0.5)" }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-72 max-w-[calc(100vw-24px)] rounded-xl p-1.5 z-[60]" style={{ background: "rgb(var(--panel) / 0.97)", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 16px 48px rgb(0 0 0 / 0.35)", backdropFilter: "blur(16px)" }}>
          {!editing ? (
            <>
              {account.isLocal && (
                <>
                  <div className="px-3 pt-2 pb-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "rgb(var(--fg) / 0.4)" }}>Mobile login</p>
                    <p className="text-[12px] mt-0.5" style={{ color: account.hasPassword ? "#34d399" : "rgb(var(--fg) / 0.55)" }}>
                      {account.hasPassword ? `On · username “${account.username ?? ""}”` : "Off · phones can't sign in"}
                    </p>
                  </div>
                  <button onClick={() => { setEditing(true); setUser(account.username ?? ""); setMsg(null); }} className={item} style={{ color: "rgb(var(--fg) / 0.85)" }}>
                    {account.hasPassword ? "Change username / password" : "Set up username & password"}
                  </button>
                  {account.hasPassword && <button onClick={disable} disabled={busy} className={item} style={{ color: "rgb(var(--fg) / 0.65)" }}>Turn off mobile login</button>}
                  <div className="my-1" style={{ borderTop: "1px solid rgb(var(--fg) / 0.08)" }} />
                </>
              )}
              <button onClick={() => { close(); onLogout(); }} className={item} style={{ color: "#f87171" }}>Sign out</button>
              {msg && <p className="px-3 py-2 text-[11px]" role="status" style={{ color: msg.ok ? "#34d399" : "#f87171" }}>{msg.text}</p>}
            </>
          ) : (
            <form onSubmit={save} className="p-2 space-y-2">
              <p className="text-[10px] font-bold uppercase tracking-widest" style={{ color: "rgb(var(--fg) / 0.4)" }}>Mobile login</p>
              <input value={user} onChange={(e) => setUser(e.target.value)} placeholder="Username" aria-label="Username" autoComplete="off" autoCapitalize="none" className={inp} style={inpStyle} autoFocus />
              <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password (8+ characters)" aria-label="Password" autoComplete="new-password" className={inp} style={inpStyle} />
              {msg && <p className="text-[11px]" role="alert" style={{ color: msg.ok ? "#34d399" : "#f87171" }}>{msg.text}</p>}
              <div className="flex gap-2">
                <button type="submit" disabled={busy || user.trim().length < 3 || pw.length < 8} className="flex-1 rounded-lg py-1.5 text-[13px] font-semibold text-white disabled:opacity-40" style={{ background: "linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent2)))" }}>{busy ? "…" : "Save"}</button>
                <button type="button" onClick={() => { setEditing(false); setMsg(null); }} className="px-3 rounded-lg text-[13px] hover:bg-fg/10" style={{ color: "rgb(var(--fg) / 0.65)" }}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
