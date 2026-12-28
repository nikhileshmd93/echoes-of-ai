import { useEffect, useRef, useState } from "react";
import { THEMES } from "../hooks/useTheme";

export default function ThemePicker({ theme, onSetTheme }: { theme: string; onSetTheme: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = THEMES.find((t) => t.id === theme) ?? THEMES[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        title="Change theme"
        aria-label="Change theme"
        className="p-1.5 rounded-md transition-colors flex items-center hover:bg-fg/5"
        style={{ color: "rgb(var(--fg) / 0.5)" }}
      >
        <span className="relative block">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4.5 4H15a2 2 0 0 0-1.5 3.3c.9 1 .3 2.7-1.5 2.7z" />
            <circle cx="7.5" cy="11" r="1" fill="currentColor" /><circle cx="10.5" cy="7" r="1" fill="currentColor" /><circle cx="15.5" cy="7.5" r="1" fill="currentColor" />
          </svg>
          <span className="absolute -right-1 -bottom-1 w-2 h-2 rounded-full" style={{ background: `linear-gradient(135deg, ${current.swatch[0]}, ${current.swatch[1]})`, boxShadow: "0 0 0 1.5px rgb(var(--panel))" }} />
        </span>
      </button>
      {open && (
        <div
          role="menu" aria-label="Themes"
          className="absolute right-0 top-full mt-2 w-[19rem] max-w-[calc(100vw-24px)] rounded-xl p-2 z-[60]"
          style={{ background: "rgb(var(--panel))", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 16px 48px rgb(0 0 0 / 0.4)" }}
        >
          {([["Dark", true], ["Light", false]] as const).map(([label, dark]) => (
            <div key={label} className={dark ? "" : "mt-2"}>
              <p className="px-1.5 pt-1 pb-1.5 text-[10px] font-bold uppercase tracking-widest" style={{ color: "rgb(var(--fg) / 0.4)" }}>{label}</p>
              <div className="grid grid-cols-2 gap-1">
                {THEMES.filter((t) => t.dark === dark).map((t) => (
                  <button
                    key={t.id} role="menuitemradio" aria-checked={t.id === theme}
                    onClick={() => { onSetTheme(t.id); setOpen(false); }}
                    className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-[13px] transition-colors hover:bg-fg/5"
                    style={{ color: "rgb(var(--fg) / 0.85)", background: t.id === theme ? "rgb(var(--accent) / 0.15)" : undefined, outline: t.id === theme ? "1px solid rgb(var(--accent) / 0.45)" : undefined }}
                  >
                    <span className="w-5 h-5 rounded-full shrink-0" style={{ background: `linear-gradient(135deg, ${t.swatch[0]}, ${t.swatch[1]})`, boxShadow: "0 0 0 2px rgb(var(--fg) / 0.12)" }} />
                    <span className="flex-1 text-left truncate">{t.name}</span>
                    {t.id === theme && <span aria-hidden style={{ color: "rgb(var(--accent-soft))" }}>✓</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
