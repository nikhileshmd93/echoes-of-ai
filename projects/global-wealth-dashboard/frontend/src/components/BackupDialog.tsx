import { useEffect, useRef, useState } from "react";
import { api } from "../api/client";

export const BACKUP_EVENT = "ow:backup";

const inp = "w-full rounded-lg px-3 py-2 text-[13px] outline-none text-fg placeholder:text-fg/30";
const inpStyle = { background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.12)" };

export default function BackupDialog() {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"export" | "restore">("export");
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const first = useRef<HTMLInputElement>(null);

  const reset = () => { setPass(""); setPass2(""); setFile(null); setSure(false); setMsg(null); setBusy(false); };
  useEffect(() => {
    const on = () => { reset(); setMode("export"); setOpen(true); };
    window.addEventListener(BACKUP_EVENT, on);
    return () => window.removeEventListener(BACKUP_EVENT, on);
  }, []);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) setOpen(false); };
    document.addEventListener("keydown", key);
    setTimeout(() => first.current?.focus(), 30);
    return () => document.removeEventListener("keydown", key);
  }, [open, busy, mode]);
  if (!open) return null;

  async function doExport(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const blob = await api.backupExport(pass);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `global-wealth-dashboard-${new Date().toISOString().slice(0, 10)}.owbackup`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      setMsg({ ok: true, text: "Backup downloaded. Keep the passphrase somewhere safe: without it the file can't be opened, and it can't be recovered." });
      setPass(""); setPass2("");
    } catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) }); }
    finally { setBusy(false); }
  }

  async function doRestore(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const r = await api.backupRestore(file, pass);
      const n = Object.values(r.restored).reduce((a, b) => a + b, 0);
      setMsg({ ok: true, text: `Restored ${n} records. Reloading…` });
      setTimeout(() => window.location.reload(), 1200);
    } catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : String(err) }); setBusy(false); }
  }

  const tab = (m: "export" | "restore", label: string) => (
    <button type="button" onClick={() => { setMode(m); setMsg(null); }} aria-pressed={mode === m} className="flex-1 py-1.5 text-[12px] font-semibold rounded-md"
      style={{ background: mode === m ? "rgb(var(--accent) / 0.85)" : "transparent", color: mode === m ? "#fff" : "rgb(var(--fg) / 0.6)" }}>{label}</button>
  );

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" style={{ background: "rgb(0 0 0 / 0.55)" }} onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setOpen(false); }}>
      <div role="dialog" aria-modal="true" aria-label="Backup and restore" className="w-full max-w-sm rounded-2xl p-5" style={{ background: "rgb(var(--panel))", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 24px 64px rgb(0 0 0 / 0.5)" }}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold" style={{ color: "rgb(var(--fg) / 0.92)" }}>Backup &amp; restore</h2>
          <button onClick={() => !busy && setOpen(false)} className="text-xs px-1.5 py-0.5 rounded hover:bg-fg/10" style={{ color: "rgb(var(--fg) / 0.55)" }}>Close</button>
        </div>
        <div className="flex gap-1 p-0.5 rounded-lg mb-4" style={{ background: "rgb(var(--fg) / 0.06)" }}>{tab("export", "Back up")}{tab("restore", "Restore")}</div>

        {mode === "export" ? (
          <form onSubmit={doExport} className="flex flex-col gap-2.5">
            <p className="text-[12px] leading-snug" style={{ color: "rgb(var(--fg) / 0.6)" }}>Saves your holdings, assets, liabilities, goals, history, money in/out and AI spend ledger into one file, encrypted with a passphrase you choose. Prices are not included; a sync rebuilds them.</p>
            <input ref={first} type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Passphrase (8+ characters)" aria-label="Passphrase" autoComplete="new-password" className={inp} style={inpStyle} />
            <input type="password" value={pass2} onChange={(e) => setPass2(e.target.value)} placeholder="Type it again" aria-label="Confirm passphrase" autoComplete="new-password" className={inp} style={inpStyle} />
            {pass2 && pass !== pass2 && <p className="text-[11px]" style={{ color: "#f87171" }}>The two don't match.</p>}
            <button type="submit" disabled={busy || pass.length < 8 || pass !== pass2} className="rounded-lg py-2 text-[13px] font-semibold text-white disabled:opacity-40" style={{ background: "linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent2)))" }}>{busy ? "Encrypting…" : "Download encrypted backup"}</button>
          </form>
        ) : (
          <form onSubmit={doRestore} className="flex flex-col gap-2.5">
            <p className="text-[12px] leading-snug" style={{ color: "rgb(var(--fg) / 0.6)" }}>Replaces what's in the dashboard now with the contents of a backup file. A copy of the current database is kept on the Mac first.</p>
            <input type="file" accept=".owbackup" aria-label="Backup file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-[12px] text-fg/70 file:mr-3 file:rounded-md file:border-0 file:px-3 file:py-1.5 file:text-xs file:font-semibold" />
            <input ref={first} type="password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="Passphrase" aria-label="Passphrase" autoComplete="off" className={inp} style={inpStyle} />
            <label className="flex items-start gap-2 text-[12px] cursor-pointer" style={{ color: "rgb(var(--fg) / 0.7)" }}>
              <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="mt-0.5" />
              I understand this replaces my current data.
            </label>
            <button type="submit" disabled={busy || !file || !pass || !sure} className="rounded-lg py-2 text-[13px] font-semibold text-white disabled:opacity-40" style={{ background: "#dc2626" }}>{busy ? "Restoring…" : "Restore from backup"}</button>
          </form>
        )}
        {msg && <p className="text-[12px] mt-3 leading-snug" role={msg.ok ? "status" : "alert"} style={{ color: msg.ok ? "#34d399" : "#f87171" }}>{msg.text}</p>}
      </div>
    </div>
  );
}
