import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { api, ChatUsageInfo } from "../api/client";
import ProposalCard from "./ProposalCard";
import ModelPicker, { ChatModel, FALLBACK_MODELS, LEVELS, ThinkingLevel, effectiveLevel } from "./ModelPicker";
import ActionCard from "./ActionCard";
import AssistantSettings from "./AssistantSettings";
import { loadTargets } from "../lib/allocation";
import { SpendBaseline, loadBaseline, loadCredit, loadNotes, loadRedact, loadWebSearch, saveBaseline, saveCredit, saveNotes, saveRedact, saveWebSearch } from "../lib/assistantPrefs";

interface Att {
  name: string;
  type: string;
  data?: string; // base64 (kept in memory only)
  size?: number;
}

interface ReplyUsage { m: string; i: number; o: number; cr: number; cw: number; s: number; c: number }

interface Message {
  role: "user" | "assistant";
  content: string;
  stopped?: boolean;
  attachments?: Att[];
  usage?: ReplyUsage;          // tokens and estimated cost of this reply
  kind?: "briefing";           // computed from your data, no AI used
  title?: string;              // chat name (kept on the first message)
}

const USAGE_TAG = "<!--ow-usage:";
/** The server ends a reply with a hidden usage tag. Hide it (even a half-arrived one) from what's shown. */
function visibleText(full: string): string {
  const i = full.indexOf(USAGE_TAG);
  if (i >= 0) return full.slice(0, i).trimEnd();
  for (let k = USAGE_TAG.length - 1; k >= 1; k--) if (full.endsWith(USAGE_TAG.slice(0, k))) return full.slice(0, -k);
  return full;
}
function parseUsage(full: string): ReplyUsage | undefined {
  const m = full.match(/<!--ow-usage:(.*?)-->/s);
  if (!m) return undefined;
  try { return JSON.parse(m[1]); } catch { return undefined; }
}
const kfmt = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));
const costFmt = (c: number) => (c < 0.01 ? (c === 0 ? "$0.00" : "<$0.01") : `$${c.toFixed(2)}`);

const SLASH = [
  { cmd: "/briefing", desc: "What changed today, this week and this month (free)", q: "" },
  { cmd: "/networth", desc: "Net worth with a breakdown by bucket", q: "Give me my current net worth with a breakdown by bucket" },
  { cmd: "/movers", desc: "Biggest movers today", q: "Which holdings moved the most today, and by how much?" },
  { cmd: "/rebalance", desc: "What to buy or sell to hit my targets", q: "How much should I buy or sell to hit my targets?" },
  { cmd: "/fire", desc: "How long until my goal", q: "How long until I reach my goal at my current savings rate?" },
];

const MAX_FILE = 10 * 1024 * 1024;
const MAX_FILES = 5;
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const ACCEPT = ".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain,text/csv,text/markdown,application/json,.csv,.txt,.md,.json,.pdf";
const TEXT_EXT = ["csv", "txt", "md", "json", "tsv"];

function guessType(f: File): string {
  if (f.type) return f.type;
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "application/pdf";
  if (ext === "xlsx" || ext === "xlsm") return XLSX;
  if (ext === "csv") return "text/csv";
  if (ext === "json") return "application/json";
  if (TEXT_EXT.includes(ext)) return "text/plain";
  return "application/octet-stream";
}

const isImage = (t: string) => t.startsWith("image/");
const fmtSize = (n?: number) => (!n ? "" : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function readFile(f: File): Promise<Att> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve({ name: f.name || "pasted-image.png", type: guessType(f), size: f.size, data: String(r.result).split(",")[1] ?? "" });
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

function AttChip({ a, onRemove }: { a: Att; onRemove?: () => void }) {
  const img = isImage(a.type) && a.data;
  return (
    <span className="inline-flex items-center gap-2 rounded-lg pl-1 pr-2 py-1 max-w-[220px]" data-sensitive style={{ background: "rgb(var(--fg) / 0.07)", border: "1px solid rgb(var(--fg) / 0.1)" }}>
      {img ? (
        <img src={`data:${a.type};base64,${a.data}`} alt={a.name} className="w-8 h-8 rounded object-cover shrink-0" />
      ) : (
        <span className="w-8 h-8 rounded flex items-center justify-center text-[9px] font-bold shrink-0" style={{ background: "rgb(var(--accent) / 0.2)", color: "rgb(var(--accent-soft))" }}>
          {a.type === "application/pdf" ? "PDF" : a.type === XLSX ? "XLSX" : (a.name.split(".").pop() ?? "FILE").slice(0, 4).toUpperCase()}
        </span>
      )}
      <span className="min-w-0 text-left">
        <span className="block text-[11px] truncate" style={{ color: "rgb(var(--fg) / 0.85)" }}>{a.name}</span>
        {a.size ? <span className="block text-[10px]" style={{ color: "rgb(var(--fg) / 0.4)" }}>{fmtSize(a.size)}</span> : null}
      </span>
      {onRemove && (
        <button onClick={onRemove} aria-label={`Remove ${a.name}`} className="w-4 h-4 rounded-full text-[11px] leading-none flex items-center justify-center hover:bg-fg/15 shrink-0" style={{ color: "rgb(var(--fg) / 0.6)" }}>×</button>
      )}
    </span>
  );
}

const MIN_W = 340;
const MAX_W = 760;
const DEFAULT_W = 440;
const MODEL_KEY = "ow_chat_model_v2";
const THINK_KEY = "ow_chat_thinking";

const SUGGESTIONS = [
  { icon: "◷", title: "What changed today?", q: "/briefing" },
  { icon: "◎", title: "Net worth snapshot", q: "Give me a snapshot of my net worth with a breakdown by asset class" },
  { icon: "△", title: "Biggest risks", q: "What are the biggest risks or concentrations in my portfolio?" },
  { icon: "↗", title: "FIRE progress", q: "How far am I from FIRE and what would speed it up?" },
  { icon: "⇄", title: "Rebalance with numbers", q: "How much should I buy or sell to hit my targets?" },
];

const ink = "rgb(var(--fg) / 0.92)";
const dim = "rgb(var(--fg) / 0.55)";
const accent = "linear-gradient(135deg, rgb(var(--accent)) 0%, rgb(var(--accent2)) 100%)";


const CHART_COLORS = ["#6366f1", "#0d9488", "#d97706", "#9333ea", "#0ea5e9", "#e11d48", "#65a30d", "#64748b"];
const compact = (v: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);

function MiniChart({ raw }: { raw: string }) {
  let spec: { type: string; title?: string; data: { label: string; value: number }[] } | null = null;
  try {
    const j = JSON.parse(raw);
    if (Array.isArray(j.data) && j.data.length) spec = { ...j, data: j.data.slice(0, 8).map((d: any) => ({ label: String(d.label), value: Number(d.value) || 0 })) };
  } catch { /* still streaming or invalid */ }
  if (!spec) {
    return <div className="my-2 h-24 rounded-xl animate-pulse flex items-center justify-center text-[11px]" style={{ background: "rgb(var(--fg) / 0.05)", color: dim }}>Building chart…</div>;
  }
  const total = spec.data.reduce((a, d) => a + Math.max(d.value, 0), 0) || 1;
  const max = Math.max(...spec.data.map((d) => d.value), 1);
  return (
    <figure className="my-3 rounded-xl p-3" data-sensitive style={{ background: "rgb(var(--fg) / 0.04)", border: "1px solid rgb(var(--fg) / 0.08)" }}>
      {spec.title && <figcaption className="text-[11px] font-semibold uppercase tracking-wider mb-2.5" style={{ color: dim }}>{spec.title}</figcaption>}
      {spec.type === "donut" ? (
        <div className="flex items-center gap-4">
          <svg width="104" height="104" viewBox="0 0 42 42" className="shrink-0 -rotate-90" role="img" aria-label={spec.title ?? "Donut chart"}>
            {(() => {
              let off = 0;
              return spec.data.map((d, i) => {
                const frac = Math.max(d.value, 0) / total; const len = frac * 100;
                const el = <circle key={i} cx="21" cy="21" r="15.915" fill="none" stroke={CHART_COLORS[i % 8]} strokeWidth="6" strokeDasharray={`${Math.max(len - 0.8, 0)} ${100 - Math.max(len - 0.8, 0)}`} strokeDashoffset={-off} />;
                off += len; return el;
              });
            })()}
          </svg>
          <ul className="flex-1 space-y-1.5 min-w-0">
            {spec.data.map((d, i) => (
              <li key={i} className="flex items-center gap-2 text-[12px]">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: CHART_COLORS[i % 8] }} />
                <span className="truncate flex-1" style={{ color: "rgb(var(--fg) / 0.85)" }}>{d.label}</span>
                <span className="tabular-nums" style={{ color: dim }}>{compact(d.value)} · {((Math.max(d.value, 0) / total) * 100).toFixed(0)}%</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ul className="space-y-2">
          {spec.data.map((d, i) => (
            <li key={i} className="text-[12px]">
              <div className="flex justify-between mb-1"><span className="truncate pr-2" style={{ color: "rgb(var(--fg) / 0.85)" }}>{d.label}</span><span className="tabular-nums" style={{ color: dim }}>{compact(d.value)}</span></div>
              <div className="h-2 rounded-full overflow-hidden" style={{ background: "rgb(var(--fg) / 0.08)" }}>
                <div className="h-full rounded-full" style={{ width: `${Math.max((d.value / max) * 100, 2)}%`, background: accent, transition: "width .6s cubic-bezier(.2,.8,.2,1)" }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </figure>
  );
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const mdComponents: Record<string, any> = {
  p: (p: any) => <p className="my-2 first:mt-0 last:mb-0 leading-[1.65]" {...p} />,
  strong: (p: any) => <strong className="font-semibold" style={{ color: "rgb(var(--fg))" }} {...p} />,
  em: (p: any) => <em style={{ color: "rgb(var(--accent-soft))" }} {...p} />,
  a: (p: any) => <a className="underline underline-offset-2" style={{ color: "rgb(var(--accent-soft))" }} target="_blank" rel="noreferrer" {...p} />,
  ul: (p: any) => <ul className="my-2 ml-1 space-y-1.5" {...p} />,
  ol: (p: any) => <ol className="my-2 ml-5 list-decimal space-y-1.5 marker:text-indigo-300" {...p} />,
  li: ({ ordered, children, ...p }: any) => (
    <li className="leading-[1.6] relative pl-4 [ol_&]:pl-0 before:content-['•'] before:absolute before:left-0 before:text-indigo-400 [ol_&]:before:content-none" {...p}>
      {children}
    </li>
  ),
  h1: (p: any) => <h3 className="mt-4 mb-1.5 text-[15px] font-semibold" style={{ color: "rgb(var(--fg))" }} {...p} />,
  h2: (p: any) => (
    <h3 className="mt-4 mb-1.5 text-[13px] font-semibold flex items-center gap-2" style={{ color: "rgb(var(--fg))" }}>
      <span className="w-1 h-3.5 rounded-full" style={{ background: accent }} />
      {p.children}
    </h3>
  ),
  h3: (p: any) => <h4 className="mt-3 mb-1 text-[11px] font-semibold uppercase tracking-wider" style={{ color: "rgb(var(--accent-soft))" }} {...p} />,
  pre: (p: any) => <div className="my-2 first:mt-0" {...p} />,
  code: ({ className, children, ...p }: any) => {
    if (/language-chart/.test(className ?? "")) return <MiniChart raw={String(children)} />;
    if (/language-proposal/.test(className ?? "")) return <ProposalCard raw={String(children)} />;
    if (/language-action/.test(className ?? "")) return <ActionCard raw={String(children)} />;
    if (/language-/.test(className ?? "")) return <code className="block p-3 rounded-lg text-[12px] overflow-x-auto whitespace-pre" style={{ background: "rgb(var(--fg) / 0.07)" }} {...p}>{children}</code>;
    return <code className="px-1.5 py-0.5 rounded-md text-[12px]" style={{ background: "rgb(var(--fg) / 0.09)", color: "rgb(var(--accent-soft))" }} {...p}>{children}</code>;
  },
  hr: () => <hr className="my-3" style={{ borderColor: "rgb(var(--fg) / 0.08)" }} />,
  blockquote: (p: any) => <blockquote className="my-2 pl-3 text-[13px]" style={{ borderLeft: "2px solid #6366f1", color: dim }} {...p} />,
  table: (p: any) => (
    <div className="my-3 overflow-x-auto rounded-lg" style={{ border: "1px solid rgb(var(--fg) / 0.08)" }}>
      <table className="w-full text-[12px] border-collapse" {...p} />
    </div>
  ),
  thead: (p: any) => <thead style={{ background: "rgb(var(--accent) / 0.14)" }} {...p} />,
  th: (p: any) => <th className="text-left px-3 py-2 font-medium whitespace-nowrap" style={{ color: "#c7c8ff" }} {...p} />,
  td: (p: any) => <td className="px-3 py-1.5 tabular-nums" style={{ borderTop: "1px solid rgb(var(--fg) / 0.06)" }} {...p} />,
};

function Sparkle({ size = 14, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="white" className={className}>
      <path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9L12 2zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15z" />
    </svg>
  );
}

function Avatar({ thinking = false }: { thinking?: boolean }) {
  return (
    <div className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center mt-0.5 ${thinking ? "ai-glow" : ""}`} style={{ background: accent, boxShadow: "0 2px 10px rgb(var(--accent) / 0.45)" }}>
      <Sparkle size={13} className={thinking ? "sparkle-think" : "sparkle-idle"} />
    </div>
  );
}

function IconBtn({ title, onClick, children, disabled }: { title: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      className="w-8 h-8 rounded-lg flex items-center justify-center transition-colors hover:bg-fg/10 disabled:opacity-30"
      style={{ color: dim }}
    >
      {children}
    </button>
  );
}

const svgProps = { width: 15, height: 15, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1200); }}
      className="text-[11px] flex items-center gap-1 px-2 py-1 rounded-md transition-colors hover:bg-fg/10"
      style={{ color: dim }}
    >
      {done ? "✓ Copied" : (
        <>
          <svg {...svgProps} width={12} height={12}><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
          Copy
        </>
      )}
    </button>
  );
}

const SESS_KEY = "ow_chat_sessions";
const WIDTH_KEY = "ow_chat_w";

function loadSessions(): { sessions: Message[][]; active: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(SESS_KEY) ?? "null");
    if (raw && Array.isArray(raw.sessions) && raw.sessions.length) {
      const sessions: Message[][] = raw.sessions.map((s: Message[]) => (Array.isArray(s) ? s.filter((m) => m && m.content !== "") : []));
      return { sessions, active: Math.min(Math.max(raw.active ?? 0, 0), sessions.length - 1) };
    }
  } catch { /* ignore */ }
  return { sessions: [[]], active: 0 };
}

function useMedia(q: string) {
  const [m, setM] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const f = () => setM(mq.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [q]);
  return m;
}

export default function ChatPanel({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const initialState = useRef(loadSessions()).current;
  const [open, setOpen] = useState(false);
  const [sessions, setSessions] = useState<Message[][]>(initialState.sessions);
  const [activeSession, setActiveSession] = useState(initialState.active);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [followups, setFollowups] = useState<string[]>([]);
  const [models, setModels] = useState<ChatModel[]>(FALLBACK_MODELS);
  const [model, setModelState] = useState<string>(() => { try { return localStorage.getItem(MODEL_KEY) || "claude-haiku-5-5"; } catch { return "claude-haiku-5-5"; } });
  const [thinking, setThinkingState] = useState<ThinkingLevel>(() => { try { const v = localStorage.getItem(THINK_KEY) as ThinkingLevel | null; return v && LEVELS.some((l) => l.id === v) ? v : "off"; } catch { return "off"; } });
  const chosenModel = models.find((m) => m.id === model) ?? models.find((m) => m.id === "claude-haiku-5-5") ?? models[0];
  const MODEL_LABEL = chosenModel.name;
  function pickModel(id: string, lvl: ThinkingLevel) {
    setModelState(id); setThinkingState(lvl);
    try { localStorage.setItem(MODEL_KEY, id); localStorage.setItem(THINK_KEY, lvl); } catch { /* ignore */ }
  }
  const [webSearch, setWebSearchState] = useState<boolean>(loadWebSearch);
  const [redact, setRedactState] = useState<boolean>(loadRedact);
  const [notes, setNotesState] = useState<string[]>(loadNotes);
  const [usage, setUsage] = useState<ChatUsageInfo | null>(null);
  const [baseline, setBaselineState] = useState<SpendBaseline | null>(loadBaseline);
  const [credit, setCreditState] = useState<SpendBaseline | null>(loadCredit);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameText, setRenameText] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [slashIdx, setSlashIdx] = useState(0);
  const setWebSearch = (v: boolean) => { setWebSearchState(v); saveWebSearch(v); };
  const setRedact = (v: boolean) => { setRedactState(v); saveRedact(v); };
  const setNotes = (n: string[]) => { saveNotes(n); setNotesState(loadNotes()); };
  const refreshUsage = (tries = 0, since: string | undefined = baseline?.at, creditSince: string | undefined = credit?.at): void => {
    api.chatUsage(since, creditSince).then((u) => {
      setUsage(u);
      // the Anthropic account totals load in the background (the Keychain may ask for permission): check back
      if (u.anthropic?.loading && tries < 20) setTimeout(() => refreshUsage(tries + 1, since, creditSince), 3000);
    }).catch(() => { /* ignore */ });
  };
  useEffect(() => { const f = () => { const c = loadCredit(); setCreditState(c); refreshUsage(0, baseline?.at, c?.at); }; window.addEventListener("ow:credit-changed", f); return () => window.removeEventListener("ow:credit-changed", f); }, []);  // eslint-disable-line
  useEffect(() => { const f = () => setNotesState(loadNotes()); window.addEventListener("ow:notes-changed", f); return () => window.removeEventListener("ow:notes-changed", f); }, []);
  useEffect(() => { api.chatModels().then((r) => { if (r.models?.length) setModels(r.models); }).catch(() => { /* keep the built-in list */ }); }, []);
  const [pending, setPending] = useState<Att[]>([]);
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [width, setWidth] = useState<number>(() => {
    try { const w = Number(localStorage.getItem(WIDTH_KEY)); return w >= MIN_W && w <= MAX_W ? w : DEFAULT_W; } catch { return DEFAULT_W; }
  });
  const [resizing, setResizing] = useState(false);
  const isMobile = useMedia("(max-width: 767px)");
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);   // scrolled up from the latest message
  const jumpToLatest = (smooth = true) => scrollerRef.current?.scrollTo({ top: scrollerRef.current.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  const messages = sessions[activeSession] ?? [];

  function toggleOpen(v: boolean) {
    setOpen(v);
    onOpenChange?.(v);
  }

  // Width → CSS var so the page can make room
  useEffect(() => {
    document.documentElement.style.setProperty("--chat-w", isMobile ? "0px" : `${width}px`);
    try { localStorage.setItem(WIDTH_KEY, String(width)); } catch { /* ignore */ }
  }, [width, isMobile]);

  // Persist chats
  useEffect(() => {
    if (loading) return;
    try { const slim = sessions.slice(-20).map((s) => s.map((m) => (m.attachments ? { ...m, attachments: m.attachments.map(({ name, type, size }) => ({ name, type, size })) } : m)));
      localStorage.setItem(SESS_KEY, JSON.stringify({ sessions: slim, active: activeSession })); } catch { /* ignore */ }
  }, [sessions, activeSession, loading]);

  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    setResizing(true);
    const move = (ev: PointerEvent) => setWidth(Math.min(MAX_W, Math.max(MIN_W, window.innerWidth - ev.clientX)));
    const up = () => { setResizing(false); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function newChat() {
    setSessions((prev) => [...prev, []]);
    setActiveSession(sessions.length);
    setInput("");
    setFollowups([]);
    inputRef.current?.focus();
  }

  function deleteSession(i: number) {
    if (loading) return;
    setSessions((prev) => (prev.length <= 1 ? [[]] : prev.filter((_, k) => k !== i)));
    setActiveSession((a) => Math.max(0, i <= a ? a - 1 : a));
    setFollowups([]);
  }

  const modelName = (id: string) => models.find((m) => m.id === id)?.name ?? id.replace("claude-", "");

  function downloadHistory() {
    const title = tabLabel(messages, activeSession);
    const md = `# ${title}\n\n` + messages.map((m) => (m.role === "user"
      ? `**You:** ${m.content}`
      : `**Assistant**${m.usage ? ` _(${modelName(m.usage.m)} · ≈ ${costFmt(m.usage.c)})_` : m.kind === "briefing" ? " _(briefing)_" : ""}\n\n${m.content}`)).join("\n\n---\n\n");
    const url = URL.createObjectURL(new Blob([md], { type: "text/markdown;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `wealth-chat-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function commitRename() {
    if (renaming === null) return;
    const i = renaming;
    const t = renameText.trim().slice(0, 40);
    setSessions((prev) => { const n = [...prev]; if (n[i]?.length) n[i] = [{ ...n[i][0], title: t || undefined }, ...n[i].slice(1)]; return n; });
    setRenaming(null);
  }

  const snippet = (text: string, q: string) => {
    const at = text.toLowerCase().indexOf(q);
    const from = Math.max(0, at - 28);
    return (from > 0 ? "…" : "") + text.slice(from, at + q.length + 48).replace(/[*_`#>|]+/g, "").replace(/\s+/g, " ") + (at + q.length + 48 < text.length ? "…" : "");
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: loading ? "auto" : "smooth", block: "end" });
  }, [messages, loading, followups]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Opening the panel or switching chats lands on the latest message, not the top.
  useEffect(() => {
    if (!open) return;
    const go = () => jumpToLatest(false);
    go();
    const t = window.setTimeout(go, 80);   // again once the panel animation and markdown have laid out
    return () => window.clearTimeout(t);
  }, [open, activeSession]);

  function resizeInput() {
    const t = inputRef.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 140)}px`;
  }
  useEffect(resizeInput, [input]);

  async function addFiles(list: FileList | File[]) {
    const files = Array.from(list);
    if (!files.length) return;
    setFileError(null);
    const room = MAX_FILES - pending.length;
    const accepted: Att[] = [];
    const problems: string[] = [];
    for (const f of files.slice(0, Math.max(room, 0))) {
      const t = guessType(f);
      const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
      const ok = isImage(t) ? ["image/png", "image/jpeg", "image/gif", "image/webp"].includes(t) : t === "application/pdf" || t === XLSX || ext === "xlsx" || ext === "xlsm" || t.startsWith("text/") || t === "application/json" || TEXT_EXT.includes(ext);
      if (!ok) { problems.push(`${f.name}: unsupported type (use images, PDF, Excel, CSV, TXT, MD or JSON)`); continue; }
      if (f.size > MAX_FILE) { problems.push(`${f.name}: larger than 10 MB`); continue; }
      try { accepted.push(await readFile(f)); } catch { problems.push(`${f.name}: couldn't be read`); }
    }
    if (files.length > room) problems.push(`Max ${MAX_FILES} files per message`);
    if (accepted.length) setPending((p) => [...p, ...accepted]);
    if (problems.length) setFileError(problems.join(" · "));
  }

  function onPaste(e: React.ClipboardEvent) {
    const files = Array.from(e.clipboardData.files);
    if (files.length) { e.preventDefault(); addFiles(files); }
  }

  /** Run a prompt on top of `base` (messages before the new user message). */
  async function run(text: string, base: Message[], atts: Att[] = []) {
    if ((!text && !atts.length) || loading) return;
    const idx = activeSession;
    const newMessages: Message[] = [...base, { role: "user", content: text, ...(atts.length ? { attachments: atts } : {}) }];
    const setAssistant = (content: string, stopped = false, usage?: ReplyUsage) =>
      setSessions((s) => { const n = [...s]; n[idx] = [...newMessages, { role: "assistant", content, stopped, ...(usage ? { usage } : {}) }]; return n; });

    setInput("");
    setPending([]);
    setFileError(null);
    setFollowups([]);
    setLoading(true);
    setAssistant("");
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let full = "";
    let ok = false;

    try {
      const toApi = (a?: Att[]) => (a ?? []).filter((x) => x.data).map((x) => ({ name: x.name, media_type: x.type, data: x.data as string }));
      const history = base.filter((m) => m.content || m.attachments?.length).map((m) => {
        const lost = (m.attachments ?? []).filter((x) => !x.data).map((x) => x.name);
        const content = (m.content || "(see attachment)") + (lost.length ? `\n[Earlier attached: ${lost.join(", ")}]` : "");
        return { role: m.role, content, ...(m.role === "user" && toApi(m.attachments).length ? { attachments: toApi(m.attachments) } : {}) };
      });
      const stream = await api.chatMessage(text || "Please review the attached file(s) and tell me what's relevant to my finances.", history, ctrl.signal, toApi(atts), { model: chosenModel.id, thinking: effectiveLevel(chosenModel, thinking), targets: loadTargets(), notes: notes.join("\n"), redact, web_search: webSearch, credit });
      const reader = stream.getReader();
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        full += decoder.decode(value, { stream: true });
        setAssistant(visibleText(full));
      }
      const u = parseUsage(full);
      full = visibleText(full);
      setAssistant(full, false, u);
      ok = full.trim().length > 0;
      if (u) refreshUsage();
    } catch (e) {
      if (ctrl.signal.aborted) setAssistant(visibleText(full), true);
      else setAssistant(`**Something went wrong.** ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      abortRef.current = null;
      setLoading(false);
    }

    if (ok) {
      const convo = [...newMessages, { role: "assistant" as const, content: full }].map((m) => ({ role: m.role, content: m.content || "(attachment)" }));
      api.chatFollowups(convo).then((s) => setFollowups(s));
    }
  }

  const send = (override?: string) => run((override ?? input).trim(), messages, override ? [] : pending);

  function regenerate() {
    const lastUser = [...messages].reverse().findIndex((m) => m.role === "user");
    if (lastUser === -1) return;
    const i = messages.length - 1 - lastUser;
    run(messages[i].content, messages.slice(0, i), (messages[i].attachments ?? []).filter((a) => a.data));
  }

  function editLast() {
    const lastUser = [...messages].reverse().findIndex((m) => m.role === "user");
    if (lastUser === -1) return;
    const i = messages.length - 1 - lastUser;
    const text = messages[i].content;
    setSessions((s) => { const n = [...s]; n[activeSession] = messages.slice(0, i); return n; });
    setFollowups([]);
    setInput(text);
    setPending((messages[i].attachments ?? []).filter((a) => a.data));
    setTimeout(() => inputRef.current?.focus(), 0);
  }

  /** "What changed": computed from your data on the server, no model call and no cost. */
  async function showBriefing() {
    if (loading) return;
    const idx = activeSession;
    const base = messages;
    const ask: Message = { role: "user", content: "What changed in my portfolio?" };
    const put = (content: string) => setSessions((p) => { const n = [...p]; n[idx] = [...base, ask, { role: "assistant", content, kind: "briefing" }]; return n; });
    setInput(""); setFollowups([]); setLoading(true); put("");
    try { put((await api.chatBriefing(loadTargets())).markdown); }
    catch (e) { put(`**Couldn't build the briefing.** ${e instanceof Error ? e.message : String(e)}`); }
    finally { setLoading(false); }
  }

  // Keep latest run in a ref for global events
  const runRef = useRef(run);
  runRef.current = run;
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "/") {
        e.preventDefault();
        toggleOpen(!openRef.current);
      }
    }
    function onChat(e: Event) {
      const d = (e as CustomEvent).detail ?? {};
      if (d.toggle) toggleOpen(!openRef.current);
      if (d.open) toggleOpen(true);
      if (d.text) {
        if (d.send) runRef.current(d.text, messagesRef.current);
        else setInput(d.text);
      }
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("ow:chat", onChat);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("ow:chat", onChat); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const slashMatches = input.startsWith("/") && !input.includes(" ") ? SLASH.filter((x) => x.cmd.startsWith(input.toLowerCase())) : [];
  function chooseSlash(item: (typeof SLASH)[number]) {
    setInput("");
    if (item.cmd === "/briefing") showBriefing(); else send(item.q);
  }

  function handleKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (slashMatches.length) {
      if (e.key === "ArrowDown") { e.preventDefault(); setSlashIdx((i) => (i + 1) % slashMatches.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setSlashIdx((i) => (i - 1 + slashMatches.length) % slashMatches.length); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); chooseSlash(slashMatches[Math.min(slashIdx, slashMatches.length - 1)]); return; }
      if (e.key === "Escape") { e.preventDefault(); setInput(""); return; }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  const tabLabel = (s: Message[], i: number) => (s.length ? s[0].title || s[0].content.slice(0, 22) + (s[0].content.length > 22 ? "…" : "") : "New chat") || `Chat ${i + 1}`;
  const lastUserIdx = messages.map((m) => m.role).lastIndexOf("user");

  return (
    <>
      {!open && (
        <button
          onClick={() => toggleOpen(true)}
          title="Open Wealth Assistant (⌘/)"
          aria-label="Open Wealth Assistant"
          className="launcher fixed bottom-5 right-5 z-50 md:hidden flex items-center gap-2.5 pl-2.5 pr-4 h-11 rounded-full transition-transform hover:scale-[1.05] active:scale-95"
          style={{ background: "rgb(var(--panel) / 0.92)", border: "1px solid rgb(var(--accent-soft) / 0.4)", boxShadow: "0 8px 30px rgb(var(--accent) / 0.35)", backdropFilter: "blur(12px)" }}
        >
          <span className="launcher-orb w-7 h-7 rounded-full flex items-center justify-center" style={{ background: accent }}><Sparkle size={13} className="sparkle-idle" /></span>
          <span className="text-sm font-medium" style={{ color: ink }}>Ask the assistant</span>
          {messages.length > 0 && <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#34d399" }} />}
        </button>
      )}

      {open && (
        <div
          className="panel-in fixed bottom-0 right-0 z-50 flex flex-col overflow-hidden"
          onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDragging(true); } }}
          onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
          onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
          style={{
            width: isMobile ? "100vw" : width,
            height: "calc(100dvh - 48px)",
            borderLeft: "1px solid rgb(var(--accent-soft) / 0.2)",
            background: "rgb(var(--panel) / 0.98)",
            backdropFilter: "blur(20px)",
            boxShadow: "-20px 0 60px rgb(0 0 0 / 0.25)",
            userSelect: resizing ? "none" : undefined,
          }}
        >
          {dragging && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 pointer-events-none" style={{ background: "rgb(var(--panel) / 0.92)", border: "2px dashed rgb(var(--accent-soft) / 0.7)", borderRadius: 12 }}>
              <span className="w-12 h-12 rounded-2xl flex items-center justify-center" style={{ background: accent }}><svg {...svgProps} width={22} height={22} stroke="white"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /></svg></span>
              <p className="text-sm font-semibold" style={{ color: "rgb(var(--fg))" }}>Drop files to attach</p>
              <p className="text-[11px]" style={{ color: dim }}>Images, PDF, Excel, CSV, TXT, MD, JSON</p>
            </div>
          )}

          {/* Resize handle */}
          {!isMobile && (
            <div
              onPointerDown={startResize}
              onDoubleClick={() => setWidth(DEFAULT_W)}
              title="Drag to resize · double-click to reset"
              role="separator"
              aria-orientation="vertical"
              className="absolute left-0 top-0 bottom-0 w-1.5 z-10 cursor-col-resize group"
            >
              <span className="block h-full w-0.5 transition-opacity opacity-0 group-hover:opacity-100" style={{ background: "rgb(var(--accent))", opacity: resizing ? 1 : undefined }} />
            </div>
          )}

          {/* Header — click title to minimize */}
          <div className="shrink-0" style={{ borderBottom: "1px solid rgb(var(--fg) / 0.07)" }}>
            <div className="flex items-center gap-1 pl-3 pr-2 py-2.5">
              <button
                onClick={() => toggleOpen(false)}
                title="Click to minimize"
                aria-label="Minimize assistant"
                className="hdr-btn flex items-center gap-2.5 flex-1 min-w-0 rounded-xl px-1.5 py-1 -ml-0.5 text-left transition-colors hover:bg-fg/5"
              >
                <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${loading ? "ai-glow" : ""}`} style={{ background: accent, boxShadow: "0 2px 12px rgb(var(--accent) / 0.5)" }}>
                  <Sparkle size={15} className={loading ? "sparkle-think" : "sparkle-hdr"} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold leading-tight" style={{ color: ink }}>Wealth Assistant</span>
                  <span className="flex items-center gap-1.5 text-[11px] leading-tight mt-0.5" style={{ color: dim }}>
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: "#34d399" }} />
                    {MODEL_LABEL}
                  </span>
                </span>
                <svg {...svgProps} className="ml-auto shrink-0" style={{ color: dim }}><polyline points="6 9 12 15 18 9" /></svg>
              </button>
              {messages.length > 0 && (
                <IconBtn title="Export chat as Markdown" onClick={downloadHistory}>
                  <svg {...svgProps}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                </IconBtn>
              )}
              <IconBtn title="Search chats" onClick={() => { setSearchOpen((o) => !o); setSearchQ(""); }}>
                <svg {...svgProps}><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.5" y2="16.5" /></svg>
              </IconBtn>
              <IconBtn title="New chat" onClick={newChat} disabled={loading}>
                <svg {...svgProps}><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
              </IconBtn>
            </div>

            {sessions.length > 1 && (
              <div className="flex overflow-x-auto gap-1.5 px-3 pb-2.5" style={{ scrollbarWidth: "none" }}>
                {sessions.map((s, i) => (
                  <span
                    key={i}
                    className="shrink-0 group/tab flex items-center rounded-full transition-colors"
                    style={i === activeSession
                      ? { background: "rgb(var(--accent) / 0.25)", border: "1px solid rgb(var(--accent-soft) / 0.5)" }
                      : { background: "rgb(var(--fg) / 0.04)", border: "1px solid transparent" }}
                  >
                    {renaming === i ? (
                      <input autoFocus value={renameText} onChange={(e) => setRenameText(e.target.value)} onBlur={commitRename} maxLength={40} aria-label="Chat name"
                        onKeyDown={(e) => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") setRenaming(null); }}
                        className="text-xs ml-2 mr-1 my-1 px-2 py-0.5 w-32 rounded-md outline-none text-fg" style={{ background: "rgb(var(--fg) / 0.1)" }} />
                    ) : (
                      <button onClick={() => !loading && (setActiveSession(i), setFollowups([]))}
                        onDoubleClick={() => { if (s.length) { setRenaming(i); setRenameText(tabLabel(s, i)); } }} title="Double-click to rename"
                        className="text-xs pl-3 pr-1.5 py-1.5 whitespace-nowrap" style={{ color: i === activeSession ? "rgb(var(--fg))" : dim }}>
                        {tabLabel(s, i)}
                      </button>
                    )}
                    <button onClick={() => deleteSession(i)} aria-label="Delete chat" title="Delete chat" className="w-5 h-5 mr-1 rounded-full text-[11px] flex items-center justify-center opacity-40 hover:opacity-100 hover:bg-fg/10" style={{ color: dim }}>×</button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {searchOpen && (
            <div className="shrink-0 px-3 py-2" style={{ borderBottom: "1px solid rgb(var(--fg) / 0.07)", background: "rgb(var(--fg) / 0.02)" }}>
              <input autoFocus value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Search all your chats" aria-label="Search chats"
                onKeyDown={(e) => { if (e.key === "Escape") setSearchOpen(false); }}
                className="w-full rounded-lg px-3 py-1.5 text-[13px] outline-none text-fg placeholder:text-fg/30" style={{ background: "rgb(var(--fg) / 0.06)", border: "1px solid rgb(var(--fg) / 0.1)" }} />
              {searchQ.trim() && (() => {
                const q = searchQ.trim().toLowerCase();
                const hits = sessions.flatMap((ss, si) => ss.map((m, k) => ({ si, k, m })).filter((x) => x.m.content.toLowerCase().includes(q)).slice(0, 2)).slice(0, 10);
                return hits.length === 0 ? <p className="text-[12px] mt-2 px-1" style={{ color: dim }}>No chats mention “{searchQ.trim()}”.</p> : (
                  <ul className="mt-2 flex flex-col gap-0.5 max-h-56 overflow-y-auto">
                    {hits.map((h) => (
                      <li key={`${h.si}-${h.k}`}>
                        <button onClick={() => { setActiveSession(h.si); setSearchOpen(false); setFollowups([]); }} className="w-full text-left rounded-md px-2 py-1.5 hover:bg-fg/5">
                          <span className="block text-[11px] font-semibold" style={{ color: "rgb(var(--accent-soft))" }}>{tabLabel(sessions[h.si], h.si)} · {h.m.role === "user" ? "you" : "assistant"}</span>
                          <span className="block text-[12px]" style={{ color: "rgb(var(--fg) / 0.7)" }}>{snippet(h.m.content, q)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </div>
          )}

          {/* Messages */}
          <div className="relative flex-1 min-h-0 flex flex-col">
          <div ref={scrollerRef} className="flex-1 overflow-y-auto px-4 py-5" style={{ scrollbarWidth: "thin" }}
            onScroll={(e) => { const el = e.currentTarget; setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 160); }}>
            {messages.length === 0 ? (
              <div className="flex flex-col items-center pt-8">
                <div className="hero-orb w-14 h-14 rounded-2xl flex items-center justify-center mb-4" style={{ background: accent, boxShadow: "0 8px 32px rgb(var(--accent) / 0.5)" }}>
                  <Sparkle size={26} className="sparkle-idle" />
                </div>
                <h2 className="text-lg font-semibold" style={{ color: "rgb(var(--fg))" }}>How can I help?</h2>
                <p className="text-[13px] mt-1 mb-6 text-center" style={{ color: dim }}>
                  I can see your full portfolio — US, India, assets and loans.
                </p>
                <div className="grid grid-cols-2 gap-2.5 w-full">
                  {SUGGESTIONS.map((s, si) => (
                    <button
                      key={s.title}
                      onClick={() => (s.q === "/briefing" ? showBriefing() : send(s.q))}
                      className="rise text-left p-3 rounded-xl transition-all hover:-translate-y-0.5 active:scale-95"
                      style={{ animationDelay: `${120 + si * 70}ms`, background: "rgb(var(--fg) / 0.04)", border: "1px solid rgb(var(--fg) / 0.08)" }}
                    >
                      <span className="text-base" style={{ color: "rgb(var(--accent-soft))" }}>{s.icon}</span>
                      <span className="block text-[13px] font-medium mt-1" style={{ color: ink }}>{s.title}</span>
                      <span className="block text-[11px] mt-0.5 leading-snug" style={{ color: dim }}>{s.q.length > 48 ? s.q.slice(0, 46) + "…" : s.q}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {messages.map((m, i) => {
                  const last = i === messages.length - 1;
                  const streaming = loading && last && m.role === "assistant";
                  return m.role === "user" ? (
                    <div key={i} className="flex justify-end items-start gap-1.5 rise group">
                      {i === lastUserIdx && !loading && (
                        <button onClick={editLast} title="Edit message" aria-label="Edit message" className="mt-2 w-7 h-7 rounded-lg flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-fg/10 transition-opacity" style={{ color: dim }}>
                          <svg {...svgProps} width={13} height={13}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
                        </button>
                      )}
                      <div className="max-w-[85%] flex flex-col items-end gap-1.5">
                        {m.attachments && m.attachments.length > 0 && (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {m.attachments.map((a, ai) => (
                              isImage(a.type) && a.data ? (
                                <img key={ai} data-sensitive src={`data:${a.type};base64,${a.data}`} alt={a.name} className="max-h-40 max-w-full rounded-xl object-cover" style={{ border: "1px solid rgb(var(--fg) / 0.15)" }} />
                              ) : <AttChip key={ai} a={a} />
                            ))}
                          </div>
                        )}
                        {m.content && (
                          <div
                            data-sensitive
                            className="text-[14px] leading-relaxed px-4 py-2.5 whitespace-pre-wrap"
                            style={{ background: accent, color: "#fff", borderRadius: "18px 18px 4px 18px", boxShadow: "0 4px 16px rgb(var(--accent) / 0.3)" }}
                          >
                            {m.content}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div key={i} className="flex gap-3 group rise">
                      <Avatar thinking={streaming} />
                      <div className="min-w-0 flex-1 text-[14px]" style={{ color: "rgb(var(--fg) / 0.92)" }}>
                        {m.content === "" ? (
                          <div className="flex items-center gap-1.5 h-7">
                            {[0, 1, 2].map((d) => (
                              <span key={d} className="w-2 h-2 rounded-full" style={{ background: "rgb(var(--accent-soft))", animation: `pulse-dot 1.2s ${d * 0.18}s infinite ease-in-out` }} />
                            ))}
                          </div>
                        ) : (
                          <div data-sensitive>
                            <ReactMarkdown remarkPlugins={[remarkGfm]} components={mdComponents}>{m.content}</ReactMarkdown>
                          </div>
                        )}
                        {streaming && m.content !== "" && <span className="inline-block w-0.5 h-4 ml-0.5 align-middle" style={{ background: "rgb(var(--accent-soft))", animation: "blink 1s infinite" }} />}
                        {m.stopped && <div className="text-[11px] mt-1" style={{ color: dim }}>Stopped</div>}
                        {!streaming && (m.usage || m.kind === "briefing") && (
                          <div className="mt-1.5 text-[10.5px] tabular-nums" style={{ color: "rgb(var(--fg) / 0.35)" }}
                            title={m.usage ? `Input ${m.usage.i} · from cache ${m.usage.cr} · cached ${m.usage.cw} · output ${m.usage.o}${m.usage.s ? ` · ${m.usage.s} web search` : ""}. Cost is an estimate.` : undefined}>
                            {m.kind === "briefing" ? "Briefing · calculated from your data, no AI cost"
                              : `${modelName(m.usage!.m)} · ${kfmt(m.usage!.i + m.usage!.cr + m.usage!.cw)} in · ${kfmt(m.usage!.o)} out · ≈ ${costFmt(m.usage!.c)}${m.usage!.s ? ` · ${m.usage!.s} search` : ""}`}
                          </div>
                        )}
                        {!streaming && m.content !== "" && (
                          <div className="mt-1.5 -ml-2 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                            <CopyButton text={m.content} />
                            {last && !loading && (
                              <button onClick={regenerate} className="text-[11px] flex items-center gap-1 px-2 py-1 rounded-md transition-colors hover:bg-white/10" style={{ color: dim }}>
                                <svg {...svgProps} width={12} height={12}><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" /></svg>
                                Regenerate
                              </button>
                            )}
                          </div>
                        )}
                        {last && !loading && followups.length > 0 && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            {followups.map((f, fi) => (
                              <button key={f} onClick={() => send(f)} className="rise text-[12px] px-3 py-1.5 rounded-full text-left transition-all hover:-translate-y-0.5 active:scale-95"
                                style={{ animationDelay: `${fi * 80}ms`, background: "rgb(var(--accent) / 0.12)", border: "1px solid rgb(var(--accent-soft) / 0.3)", color: "rgb(var(--fg) / 0.85)" }}>
                                {f}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <div ref={bottomRef} />
          </div>
          {away && messages.length > 0 && (
            <button onClick={() => jumpToLatest()} aria-label="Scroll to latest message" title="Jump to latest"
              className="absolute bottom-3 left-1/2 -translate-x-1/2 w-9 h-9 rounded-full flex items-center justify-center transition-transform hover:scale-105"
              style={{ background: "rgb(var(--panel))", border: "1px solid rgb(var(--accent-soft) / 0.45)", boxShadow: "0 6px 20px rgb(0 0 0 / 0.35)", color: "rgb(var(--accent-soft))" }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
            </button>
          )}
          </div>

          {/* Composer */}
          <div className="shrink-0 px-4 pb-4 pt-2" style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
            {fileError && <p className="text-[11px] mb-1.5 px-1" role="alert" style={{ color: "#f87171" }}>{fileError}</p>}
            {slashMatches.length > 0 && (
              <div role="listbox" aria-label="Commands" className="mb-2 rounded-xl overflow-hidden" style={{ background: "rgb(var(--fg) / 0.05)", border: "1px solid rgb(var(--fg) / 0.1)" }}>
                {slashMatches.map((c, i) => (
                  <button key={c.cmd} role="option" aria-selected={i === slashIdx} onMouseEnter={() => setSlashIdx(i)} onClick={() => chooseSlash(c)}
                    className="w-full flex items-baseline gap-3 px-3 py-2 text-left transition-colors" style={{ background: i === Math.min(slashIdx, slashMatches.length - 1) ? "rgb(var(--accent) / 0.16)" : "transparent" }}>
                    <span className="text-[13px] font-semibold" style={{ color: "rgb(var(--accent-soft))" }}>{c.cmd}</span>
                    <span className="text-[11.5px]" style={{ color: dim }}>{c.desc}</span>
                  </button>
                ))}
              </div>
            )}
            <div
              className="relative rounded-2xl p-2 transition-colors focus-within:border-indigo-400/60"
              style={{ background: "rgb(var(--fg) / 0.05)", border: "1px solid rgb(var(--fg) / 0.1)" }}
            >
              {pending.length > 0 && (
                <div className="flex flex-wrap gap-1.5 px-1 pb-2">
                  {pending.map((a, i) => <AttChip key={i} a={a} onRemove={() => setPending((p) => p.filter((_, k) => k !== i))} />)}
                </div>
              )}
              <div className="flex items-end gap-2">
              <input ref={fileRef} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
              <button onClick={() => fileRef.current?.click()} disabled={loading || pending.length >= MAX_FILES} title="Attach files (images, PDF, Excel, CSV…)" aria-label="Attach files" className="shrink-0 w-9 h-9 rounded-xl flex items-center justify-center transition-colors hover:bg-fg/10 disabled:opacity-30" style={{ color: dim }}>
                <svg {...svgProps} width={17} height={17}><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /></svg>
              </button>
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKey}
                onPaste={onPaste}
                placeholder={pending.length ? "Add a question about the file…" : "Ask about your portfolio…"}
                aria-label="Message"
                rows={1}
                className="flex-1 resize-none bg-transparent px-2 py-1.5 text-[14px] outline-none placeholder:text-fg/30"
                style={{ color: ink, lineHeight: 1.5, maxHeight: 140 }}
              />
              {loading ? (
                <button onClick={() => abortRef.current?.abort()} title="Stop generating" aria-label="Stop generating" className="shrink-0 w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: "rgb(var(--fg) / 0.12)" }}>
                  <span className="w-3 h-3 rounded-sm" style={{ background: "rgb(var(--fg))" }} />
                </button>
              ) : (
                <button onClick={() => send()} disabled={!input.trim() && !pending.length} title="Send" aria-label="Send message" className="shrink-0 w-9 h-9 rounded-xl flex items-center justify-center transition-opacity disabled:opacity-30" style={{ background: accent }}>
                  <svg {...svgProps} stroke="white" strokeWidth={2.5}><line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" /></svg>
                </button>
              )}
              </div>
              <div className="flex items-center gap-0.5 pt-1.5 mt-1" style={{ borderTop: "1px solid rgb(var(--fg) / 0.06)" }}>
                <ModelPicker models={models} model={chosenModel.id} level={thinking} onChange={pickModel} disabled={loading} />
                <AssistantSettings webSearch={webSearch} onWebSearch={setWebSearch} redact={redact} onRedact={setRedact} notes={notes} onNotes={setNotes} usage={usage} onOpen={() => refreshUsage()} baseline={baseline}
                  onBaseline={(b) => { setBaselineState(b); saveBaseline(b); refreshUsage(0, b?.at, credit?.at); }}
                  credit={credit} onCredit={(c) => { saveCredit(c); }} />
              </div>
            </div>
            <p className="text-[10.5px] text-center mt-2 hidden sm:block" style={{ color: "rgb(var(--fg) / 0.3)" }}>
              Enter to send · Shift+Enter new line · drop or paste files · Claude can make mistakes
            </p>
          </div>
        </div>
      )}

      <style>{`
        @keyframes pulse-dot { 0%,80%,100% { opacity:.25; transform:scale(.8);} 40% { opacity:1; transform:scale(1);} }
        @keyframes blink { 0%,100% { opacity:1;} 50% { opacity:0;} }
        @keyframes panel-in { 0% { opacity:0; transform: translateX(48px) scale(.98);} 100% { opacity:1; transform:none;} }
        @keyframes rise { 0% { opacity:0; transform: translateY(10px);} 100% { opacity:1; transform:none;} }
        @keyframes twinkle { 0%,100% { transform: scale(1) rotate(0); opacity:1;} 50% { transform: scale(.78) rotate(18deg); opacity:.75;} }
        @keyframes spin-pop { 0% { transform: rotate(0) scale(1);} 50% { transform: rotate(180deg) scale(1.5);} 100% { transform: rotate(360deg) scale(1);} }
        @keyframes think { 0% { transform: rotate(0) scale(1);} 50% { transform: rotate(180deg) scale(1.25);} 100% { transform: rotate(360deg) scale(1);} }
        @keyframes float { 0%,100% { transform: translateY(0);} 50% { transform: translateY(-6px);} }
        @keyframes glow { 0%,100% { box-shadow: 0 0 0 0 rgb(var(--accent) / .55);} 50% { box-shadow: 0 0 0 7px rgb(var(--accent) / 0);} }
        @keyframes ring { 0% { box-shadow: 0 0 0 0 rgb(var(--accent) / .5), 0 8px 30px rgb(var(--accent) / .35);} 100% { box-shadow: 0 0 0 14px rgb(var(--accent) / 0), 0 8px 30px rgb(var(--accent) / .35);} }
        @keyframes pop { 0% { transform: scale(.4); opacity:0;} 60% { transform: scale(1.12);} 100% { transform: scale(1); opacity:1;} }
        .panel-in { animation: panel-in .32s cubic-bezier(.2,.8,.2,1); }
        .rise { animation: rise .35s cubic-bezier(.2,.8,.2,1) both; }
        /* Calm at rest: one entrance pop, then still. The glow only shows on hover. */
        .launcher { animation: pop .4s cubic-bezier(.2,.8,.2,1); }
        .launcher:hover { box-shadow: 0 0 0 4px rgb(var(--accent) / .16), 0 8px 28px rgb(var(--accent) / .32); }
        .launcher:hover .sparkle-idle { animation: spin-pop .7s ease; }
        .launcher:active .sparkle-idle { animation: spin-pop .4s ease; }
        .sparkle-idle { animation: none; }
        .hero-orb { animation: float 5s ease-in-out infinite; }
        .hdr-btn:hover .sparkle-hdr { animation: spin-pop .7s ease; }
        .hdr-btn:active .sparkle-hdr { animation: spin-pop .35s ease; }
        .sparkle-think { animation: think 1.4s linear infinite; }
        .ai-glow { animation: glow 1.4s infinite; }
        @media (prefers-reduced-motion: reduce) { .panel-in,.rise,.launcher,.sparkle-idle,.hero-orb,.sparkle-think,.ai-glow,.hero-orb .sparkle-idle { animation: none !important; } }
      `}</style>
    </>
  );
}
