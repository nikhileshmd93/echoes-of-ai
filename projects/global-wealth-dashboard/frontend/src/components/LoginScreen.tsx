import { useEffect, useRef, useState } from "react";
import { api, AuthStatus } from "../api/client";
import { handBack, loginWithPasskey, passkeysSupported, registerPasskey, returnOrigin } from "../lib/webauthn";

const grad = "linear-gradient(135deg, rgb(var(--accent)), rgb(var(--accent2)))";

function Shell({ title, subtitle, icon, children }: { title: string; subtitle: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center px-5 relative overflow-hidden" style={{ background: "rgb(var(--bg))" }}>
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute -top-64 -left-64 w-[700px] h-[700px]" style={{ background: "radial-gradient(circle, rgb(var(--glow1) / 0.2) 0%, transparent 68%)", filter: "blur(40px)" }} />
        <div className="absolute -bottom-48 -right-32 w-[560px] h-[560px]" style={{ background: "radial-gradient(circle, rgb(var(--glow2) / 0.16) 0%, transparent 68%)", filter: "blur(40px)" }} />
      </div>
      <div className="rise relative w-full max-w-sm rounded-2xl p-7" style={{ background: "rgb(var(--panel) / 0.85)", border: "1px solid rgb(var(--fg) / 0.1)", boxShadow: "0 24px 80px rgb(0 0 0 / 0.35)", backdropFilter: "blur(20px)" }}>
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center mb-4" style={{ background: grad, boxShadow: "0 8px 32px rgb(var(--accent) / 0.45)" }}>{icon}</div>
          <h1 className="text-xl font-bold" style={{ color: "rgb(var(--fg))" }}>{title}</h1>
          <p className="text-[13px] mt-1" style={{ color: "rgb(var(--fg) / 0.55)" }}>{subtitle}</p>
        </div>
        {children}
      </div>
    </div>
  );
}

const Fingerprint = ({ size = 30 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M2 12C2 6.5 6.5 2 12 2a10 10 0 0 1 8 4" /><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2" /><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02" />
    <path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4" /><path d="M8.65 22c.21-.66.45-1.32.57-2" /><path d="M14 13.12c0 2.38 0 6.38-1 8.88" />
    <path d="M2 16h.01" /><path d="M21.8 16c.2-2 .131-5.354 0-6" /><path d="M9 6.8a6 6 0 0 1 9 5.2c0 .47 0 1.17-.02 2" />
  </svg>
);

/** Mac: Touch ID only. */
function TouchIdScreen({ setup, onDone }: { setup: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const started = useRef(false);

  // Touch ID only works at http://localhost — hop there automatically if we're on another hostname.
  const wrongHost = window.location.hostname !== "localhost";
  useEffect(() => {
    if (wrongHost) {
      const port = window.location.port ? `:${window.location.port}` : "";
      const back = encodeURIComponent(window.location.origin);
      window.location.replace(`http://localhost${port}/?return=${back}`);
    }
  }, [wrongHost]);

  async function go() {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      await (setup ? registerPasskey() : loginWithPasskey());
      if (returnOrigin() && (await handBack())) return; // off to wealth.local with the session
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  // Prompt right away when signing in (like unlocking the Mac); setup waits for a click.
  useEffect(() => {
    if (!setup && !wrongHost && passkeysSupported() && !started.current) { started.current = true; go(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setup, wrongHost]);

  if (wrongHost) return <Shell title="Opening securely…" subtitle="Touch ID works at http://localhost on this Mac." icon={<Fingerprint />}><p className="text-center text-sm" style={{ color: "rgb(var(--fg) / 0.5)" }}>Redirecting…</p></Shell>;

  return (
    <Shell
      title={setup ? "Protect your dashboard" : "Global Wealth Dashboard"}
      subtitle={setup ? "Register your fingerprint. It will be the only way to unlock this Mac." : "Use Touch ID to unlock."}
      icon={<Fingerprint />}
    >
      {!passkeysSupported() ? (
        <p className="text-sm text-center rounded-xl p-4" role="alert" style={{ background: "rgba(245,158,11,0.12)", color: "#fbbf24" }}>
          This browser can't use Touch ID here. Use Safari or Chrome at <b>http://localhost</b> on your Mac.
        </p>
      ) : (
        <div className="space-y-3">
          <button onClick={go} disabled={busy} className="w-full rounded-xl py-3 text-[15px] font-semibold text-white disabled:opacity-60 active:scale-[.98] transition-transform flex items-center justify-center gap-2"
            style={{ background: grad, boxShadow: "0 6px 20px rgb(var(--accent) / 0.35)" }}>
            {busy ? "Waiting for Touch ID…" : setup ? "Set up Touch ID" : "Unlock with Touch ID"}
          </button>
          {err && <p className="text-[13px] text-center" role="alert" style={{ color: "#f87171" }}>{err}</p>}
          {setup && <p className="text-[11.5px] text-center" style={{ color: "rgb(var(--fg) / 0.45)" }}>Afterwards you can enable username &amp; password for your phone from the lock menu.</p>}
        </div>
      )}
    </Shell>
  );
}

/** Phone / other devices: username + password. */
function PasswordScreen({ status, onDone }: { status: AuthStatus; onDone: () => void }) {
  const [user, setUser] = useState("");
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const field = "w-full rounded-xl px-4 py-3 text-[15px] outline-none transition-colors focus:border-indigo-400/70";
  const fs = { background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.12)", color: "rgb(var(--fg))" };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr(null);
    try { await api.authLogin(user, pw); onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); setPw(""); setBusy(false); }
  }

  const lock = <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;

  if (!status.configured) {
    return <Shell title="Not set up yet" subtitle="This dashboard hasn't been secured." icon={lock}>
      <p className="text-sm text-center rounded-xl p-4" role="alert" style={{ background: "rgba(245,158,11,0.12)", color: "#fbbf24" }}>Open it once on the Mac at <b>http://localhost</b> and set up Touch ID. Then come back here.</p>
    </Shell>;
  }
  if (!status.has_password) {
    return <Shell title="Mobile login is off" subtitle="This device can't sign in yet." icon={lock}>
      <p className="text-sm text-center rounded-xl p-4" role="alert" style={{ background: "rgba(245,158,11,0.12)", color: "#fbbf24" }}>On the Mac, click the lock icon → <b>Mobile login</b> and choose a username and password.</p>
    </Shell>;
  }
  return (
    <Shell title="Global Wealth Dashboard" subtitle="Sign in to continue." icon={lock}>
      <form onSubmit={submit} className="space-y-3" aria-label="Sign in">
        <input value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" placeholder="Username" aria-label="Username" className={field} style={fs} autoFocus />
        <div className="relative">
          <input type={show ? "text" : "password"} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" placeholder="Password" aria-label="Password" className={field + " pr-16"} style={fs} />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-medium px-2 py-1 rounded-md hover:bg-fg/10" style={{ color: "rgb(var(--fg) / 0.55)" }}>{show ? "Hide" : "Show"}</button>
        </div>
        {err && <p className="text-[13px]" role="alert" style={{ color: "#f87171" }}>{err}</p>}
        <button type="submit" disabled={busy || !user || !pw} className="w-full rounded-xl py-3 text-[15px] font-semibold text-white disabled:opacity-50 active:scale-[.98] transition-transform" style={{ background: grad, boxShadow: "0 6px 20px rgb(var(--accent) / 0.35)" }}>
          {busy ? "…" : "Sign in"}
        </button>
      </form>
    </Shell>
  );
}

export default function LoginScreen({ status, onDone }: { status: AuthStatus; onDone: () => void }) {
  if (status.is_local) return <TouchIdScreen setup={!status.configured} onDone={onDone} />;
  return <PasswordScreen status={status} onDone={onDone} />;
}
