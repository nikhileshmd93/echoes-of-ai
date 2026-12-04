import { useState } from "react";

interface Props {
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  children: React.ReactNode;
}

export default function CollapsibleSection({ title, summary, defaultOpen = true, forceOpen, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const isOpen = forceOpen ? true : open;

  return (
    <div className="rounded-xl overflow-hidden" style={{ background: "rgb(var(--fg) / 0.03)", backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)", border: "1px solid rgb(var(--fg) / 0.08)" }}>
      <button
        onClick={() => setOpen((x) => !x)}
        className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-fg/5 transition-colors group"
      >
        <div className="flex items-center gap-2.5">
          <svg
            width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
            className={`shrink-0 text-fg/55 group-hover:text-fg/50 transition-transform duration-200 ${isOpen ? "rotate-90" : ""}`}
          >
            <polyline points="9 18 15 12 9 6" />
          </svg>
          <span className="text-sm font-semibold text-fg/85">{title}</span>
          {summary && <span className="text-xs text-fg/60 font-normal">{summary}</span>}
        </div>
        {!isOpen && <span className="text-xs text-fg/60 font-medium">Show</span>}
      </button>

      {/* Smooth slide animation via max-height */}
      <div
        className="overflow-hidden transition-all duration-200 ease-in-out"
        style={{ maxHeight: isOpen ? 3000 : 0, opacity: isOpen ? 1 : 0 }}
      >
        <div className="p-5" style={{ borderTop: "1px solid rgb(var(--fg) / 0.07)" }}>
          {children}
        </div>
      </div>
    </div>
  );
}
