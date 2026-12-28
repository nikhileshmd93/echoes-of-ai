import { useEffect, useRef, useState } from "react";

export interface ChatModel {
  id: string; name: string; input: number; output: number; blurb: string; can_turn_off: boolean;
}
export type ThinkingLevel = "off" | "low" | "medium" | "high" | "max";

export const LEVELS: { id: ThinkingLevel; label: string; hint: string }[] = [
  { id: "off", label: "Off", hint: "Answers straight away. Fastest and cheapest." },
  { id: "low", label: "Low", hint: "A little thinking for routine questions." },
  { id: "medium", label: "Medium", hint: "Balanced: thinks before most answers." },
  { id: "high", label: "High", hint: "Works through harder questions carefully. Slower." },
  { id: "max", label: "Max", hint: "Thinks as long as it needs. Slowest and costliest." },
];

/** Used until the server's list arrives (or if it can't be reached). Same order: cheapest first. */
export const FALLBACK_MODELS: ChatModel[] = [
  { id: "claude-haiku-5-5", name: "Haiku 5.5", input: 0.1, output: 0.5, can_turn_off: true, blurb: "Fastest and cheapest. Good for quick lookups and simple questions." },
  { id: "claude-sonnet-5-5", name: "Sonnet 5.5", input: 2, output: 10, can_turn_off: true, blurb: "Balanced everyday choice." },
  { id: "claude-opus-5-5", name: "Opus 5.5", input: 4, output: 20, can_turn_off: false, blurb: "Deeper analysis of your portfolio. Always thinks." },
  { id: "claude-fable-5-2", name: "Fable 5.2", input: 8, output: 40, can_turn_off: false, blurb: "Most capable, slowest and costliest. Always thinks." },
];

const price = (v: number) => `$${v < 1 ? v.toFixed(2) : v % 1 === 0 ? v.toFixed(0) : v.toFixed(2)}`;

/** What actually gets used: models that can't turn thinking off run at Low instead. */
export const effectiveLevel = (m: ChatModel | undefined, level: ThinkingLevel): ThinkingLevel => (level === "off" && m && !m.can_turn_off ? "low" : level);

export default function ModelPicker({ models, model, level, onChange, disabled }: {
  models: ChatModel[]; model: string; level: ThinkingLevel; onChange: (model: string, level: ThinkingLevel) => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = models.find((m) => m.id === model) ?? models[0];
  const lvl = effectiveLevel(current, level);
  const lvlInfo = LEVELS.find((l) => l.id === lvl)!;

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]);

  const ink = "rgb(var(--fg) / 0.85)", dim = "rgb(var(--fg) / 0.5)";
  return (
    <div ref={ref}>
      <button onClick={() => setOpen((o) => !o)} disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
        title="Choose the model and how long it thinks"
        className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium hover:bg-fg/10 transition-colors disabled:opacity-40"
        style={{ color: dim }}>
        <span style={{ color: ink }}>{current.name}</span>
        <span aria-hidden>·</span>
        <span>Thinking: {lvlInfo.label}</span>
        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="6 15 12 9 18 15" /></svg>
      </button>

      {open && (
        <div role="dialog" aria-label="Model and thinking level" className="absolute left-0 right-0 bottom-full mb-2 rounded-xl p-3 z-50 text-left max-h-[70vh] overflow-y-auto"
          style={{ background: "rgb(var(--panel) / 0.99)", border: "1px solid rgb(var(--fg) / 0.14)", boxShadow: "0 16px 48px rgb(0 0 0 / 0.45)" }}>
          <p className="text-[10px] font-bold uppercase tracking-widest mb-1.5" style={{ color: "rgb(var(--fg) / 0.4)" }}>Model · lowest to highest cost</p>
          <div className="flex flex-col gap-1" role="radiogroup" aria-label="Model">
            {models.map((m, i) => {
              const sel = m.id === current.id;
              return (
                <button key={m.id} role="radio" aria-checked={sel} onClick={() => onChange(m.id, level)}
                  className="w-full text-left rounded-lg px-2.5 py-2 transition-colors hover:bg-fg/5"
                  style={{ background: sel ? "rgb(var(--accent) / 0.14)" : undefined, border: `1px solid ${sel ? "rgb(var(--accent) / 0.4)" : "transparent"}` }}>
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full shrink-0 flex items-center justify-center" style={{ border: `1.5px solid ${sel ? "rgb(var(--accent))" : "rgb(var(--fg) / 0.3)"}` }}>
                      {sel && <span className="w-1.5 h-1.5 rounded-full" style={{ background: "rgb(var(--accent))" }} />}
                    </span>
                    <span className="text-sm font-semibold" style={{ color: ink }}>{m.name}</span>
                    <span className="ml-auto flex items-center gap-1" title={`${price(m.input)} in / ${price(m.output)} out per million tokens`}>
                      <span className="flex gap-0.5" aria-hidden>
                        {models.map((_, k) => <span key={k} className="w-1.5 h-1.5 rounded-full" style={{ background: k <= i ? "rgb(var(--accent-soft))" : "rgb(var(--fg) / 0.15)" }} />)}
                      </span>
                    </span>
                  </div>
                  <p className="text-[11px] mt-0.5 pl-5" style={{ color: dim }}>{m.blurb}</p>
                  <p className="text-[10.5px] mt-0.5 pl-5 tabular-nums" style={{ color: "rgb(var(--fg) / 0.38)" }}>{price(m.input)} in · {price(m.output)} out per 1M tokens</p>
                </button>
              );
            })}
          </div>

          <p className="text-[10px] font-bold uppercase tracking-widest mt-3 mb-1.5" style={{ color: "rgb(var(--fg) / 0.4)" }}>Thinking level</p>
          <div role="radiogroup" aria-label="Thinking level" className="flex rounded-lg p-0.5" style={{ background: "rgb(var(--fg) / 0.06)" }}>
            {LEVELS.map((l) => {
              const blocked = l.id === "off" && !current.can_turn_off;
              const sel = l.id === lvl;
              return (
                <button key={l.id} role="radio" aria-checked={sel} disabled={blocked} onClick={() => onChange(current.id, l.id)}
                  title={blocked ? `${current.name} always thinks` : l.hint}
                  className="flex-1 px-1 py-1.5 rounded-md text-xs font-medium transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                  style={{ background: sel ? "rgb(var(--fg) / 0.16)" : "transparent", color: sel ? "rgb(var(--fg) / 0.95)" : "rgb(var(--fg) / 0.6)" }}>
                  {l.label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] mt-1.5" style={{ color: dim }}>
            {!current.can_turn_off && level === "off" ? `${current.name} always thinks, so Low is the minimum. ` : ""}{lvlInfo.hint}
          </p>
          <p className="text-[10.5px] mt-2 pt-2" style={{ color: "rgb(var(--fg) / 0.35)", borderTop: "1px solid rgb(var(--fg) / 0.08)" }}>
            Thinking is billed as output tokens, so higher levels cost more and take longer. Your choice is remembered on this device.
          </p>
        </div>
      )}
    </div>
  );
}
