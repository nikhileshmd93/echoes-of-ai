import { useEffect, useRef, useState, type ReactNode } from "react";

/** One summary card per holdings page: headline figures, then an allocation bar with its legend. */

const HAIR = "1px solid rgb(var(--fg) / 0.08)";
const LABEL = "text-[10px] font-semibold uppercase tracking-[0.16em] text-fg/50";
const tone = (up: boolean) => (up ? "text-emerald-400" : "text-red-400");

export interface Stat {
  label: string;
  value: string;
  up?: boolean;       // colours the value as a gain or loss
  chip?: string;
  foot?: ReactNode;
}

export interface Account {
  key: string;
  label: string;
  value: string;
  note: string;
  pct: number;
  bar: string; // Tailwind background class
  gain?: { text: string; up: boolean };
}

function Chip({ up, children }: { up: boolean; children: ReactNode }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold num ${tone(up)}`}
      style={{ background: up ? "rgba(16,185,129,0.12)" : "rgba(239,68,68,0.12)" }}>
      {children}
    </span>
  );
}

/** The first stat is the headline total; the rest sit beside it. */
export default function SummaryCard({ stats: [total, ...rest], accounts, action }: { stats: Stat[]; accounts: Account[]; action?: { label: string; onClick: () => void; icon: ReactNode } }) {
  const [active, setActive] = useState<string | null>(null);
  const dim = (key: string) => (active && active !== key ? 0.35 : 1);
  const hover = (key: string) => ({ onMouseEnter: () => setActive(key), onMouseLeave: () => setActive(null) });

  return (
    <section className={`relative overflow-hidden rounded-3xl p-6 md:p-8 ${action ? "pt-14 md:pt-14" : ""}`}
      style={{
        background: "radial-gradient(120% 90% at 0% 0%, rgb(var(--accent) / 0.13), transparent 55%), linear-gradient(180deg, rgb(var(--fg) / 0.055), rgb(var(--fg) / 0.02))",
        border: "1px solid rgb(var(--fg) / 0.1)",
        boxShadow: "0 24px 48px -28px rgba(0,0,0,0.55), inset 0 1px 0 rgb(var(--fg) / 0.07)",
      }}>
      <div aria-hidden className="absolute inset-x-10 top-0 h-px" style={{ background: "linear-gradient(90deg, transparent, rgb(var(--accent-soft) / 0.7), transparent)" }} />
      {action && (
        <button onClick={action.onClick} title={action.label} aria-label={action.label}
          className="absolute top-4 right-4 z-10 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors hover:brightness-125"
          style={{ background: "rgb(var(--accent) / 0.2)", color: "rgb(var(--accent-soft))", border: "1px solid rgb(var(--accent) / 0.3)" }}>
          {action.icon}<span className="hidden sm:inline">{action.label}</span>
        </button>
      )}
      <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-6">
        <div className="min-w-0">
          <p className={LABEL}>{total.label}</p>
          <p className="text-4xl md:text-5xl 2xl:text-6xl font-extrabold text-fg tracking-tighter num leading-none mt-3">
            <span className="text-[0.6em] font-semibold text-fg/45 mr-1 align-[0.3em]">{total.value.slice(0, 1)}</span>{total.value.slice(1)}
          </p>
          {total.foot && <p className="text-xs text-fg/50 mt-2">{total.foot}</p>}
        </div>
        <div className="flex flex-wrap gap-y-4">
          {rest.map((s) => (
            <div key={s.label} className="min-w-0 px-4 md:px-7 last:pr-0" style={{ borderLeft: HAIR }}>
              <p className={LABEL}>{s.label}</p>
              <p className={`text-xl md:text-2xl font-bold tracking-tight num mt-3 leading-none ${s.up === undefined ? "text-fg" : tone(s.up)}`}>{s.value}</p>
              <p className="mt-2 text-xs text-fg/45">{s.chip ? <Chip up={!!s.up}>{s.chip}</Chip> : s.foot}</p>
            </div>
          ))}
        </div>
      </div>

      {accounts.length > 0 && (
        <>
          <div className="flex gap-[3px] h-2.5 mt-8 rounded-full overflow-hidden" style={{ background: "rgb(var(--fg) / 0.07)" }} aria-hidden>
            {accounts.map((a) => (
              <div key={a.key} className={`h-full transition-opacity ${a.bar}`} style={{ width: `${a.pct}%`, opacity: dim(a.key), backgroundImage: "linear-gradient(180deg, rgba(255,255,255,0.28), rgba(255,255,255,0))" }}
                title={`${a.label} · ${a.value} · ${a.pct.toFixed(1)}%`} {...hover(a.key)} />
            ))}
          </div>
          <div className="grid gap-y-5 mt-6" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(150px, 100%), 1fr))" }}>
            {accounts.map((a) => (
              <div key={a.key} {...hover(a.key)} className="px-4 min-w-0 transition-opacity" style={{ borderLeft: HAIR, opacity: dim(a.key) === 1 ? 1 : 0.45 }}>
                <div className="flex items-center gap-1.5 text-xs text-fg/60">
                  <span className={`h-2 w-2 rounded-[3px] shrink-0 ${a.bar}`} />
                  <span className="truncate">{a.label}</span>
                  <span className="num text-fg/40">{a.pct.toFixed(1)}%</span>
                </div>
                <p className="text-xl font-bold tracking-tight text-fg num mt-2">{a.value}</p>
                {a.gain && <p className={`text-xs font-semibold num ${tone(a.gain.up)}`}>{a.gain.text}</p>}
                <p className="text-[11px] text-fg/45">{a.note}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/** Two-sided card: `front` flips over to reveal `back`. Only the visible side takes up space. */
export function FlipCard({ flipped, front, back }: { flipped: boolean; front: ReactNode; back: ReactNode }) {
  const [layoutBack, setLayoutBack] = useState(flipped);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = window.setTimeout(() => setLayoutBack(flipped), 280); // swap which side sizes the card while it is edge-on
    return () => window.clearTimeout(t);
  }, [flipped]);
  const face = (back: boolean): React.CSSProperties => ({
    backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden",
    transform: back ? "rotateY(180deg)" : undefined,
    pointerEvents: flipped === back ? "auto" : "none",
  });
  return (
    <div style={{ perspective: 1800 }}>
      <div className="relative motion-reduce:!transition-none"
        style={{ transformStyle: "preserve-3d", transition: "transform 0.65s cubic-bezier(.4,.1,.2,1)", transform: flipped ? "rotateY(180deg)" : "none" }}>
        <div className={layoutBack ? "absolute inset-x-0 top-0" : ""} style={face(false)}>{front}</div>
        <div className={layoutBack ? "" : "absolute inset-x-0 top-0"} style={face(true)}>{back}</div>
      </div>
    </div>
  );
}
