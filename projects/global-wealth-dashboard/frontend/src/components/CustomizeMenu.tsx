import { useEffect, useLayoutEffect, useRef, useState } from "react";

const KEY = "ow_summary_layout";
const CARDS = [
  { id: "us", label: "US Portfolio" },
  { id: "india", label: "India Portfolio" },
  { id: "overview", label: "Overview" },
];

interface Layout { order: string[]; hidden: string[] }

function load(): Layout {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (l && Array.isArray(l.order) && Array.isArray(l.hidden)) return { order: CARDS.map((c) => c.id).sort((a, b) => l.order.indexOf(a) - l.order.indexOf(b)), hidden: l.hidden };
  } catch { /* ignore */ }
  return { order: CARDS.map((c) => c.id), hidden: [] };
}

const SWIPE_DISTANCE = 140;   // px of horizontal two-finger travel needed to move a card one slot
const SWIPE_IDLE_MS = 180;    // trackpad momentum counts as one gesture until events pause this long

/** True if something between the pointer and the card can itself scroll sideways (e.g. a wide table). */
function scrollsSideways(target: EventTarget | null, card: HTMLElement): boolean {
  let el = target as HTMLElement | null;
  while (el && el !== card) {
    if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return true;
    el = el.parentElement;
  }
  return false;
}

export default function CustomizeMenu() {
  const [layout, setLayout] = useState<Layout>(load);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const flip = useRef<Map<string, DOMRect> | null>(null);
  const [hover, setHover] = useState<{ id: string; rect: DOMRect } | null>(null);
  const [progress, setProgress] = useState(0);     // -1..1 while swiping
  const [justMoved, setJustMoved] = useState<-1 | 1 | 0>(0);

  useLayoutEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(layout)); } catch { /* ignore */ }
    let el = document.getElementById("ow-layout-style");
    if (!el) { el = document.createElement("style"); el.id = "ow-layout-style"; document.head.appendChild(el); }
    el.textContent = "body{overscroll-behavior-x:none}" +
      layout.order.map((id, i) => `[data-card="${id}"]{order:${i}}${layout.hidden.includes(id) ? `[data-card="${id}"]{display:none}` : ""}`).join("");

    // Slide cards from where they were to where they are now (FLIP)
    const before = flip.current; flip.current = null;
    if (before) {
      document.querySelectorAll<HTMLElement>("[data-card]").forEach((card) => {
        const old = before.get(card.dataset.card!);
        if (!old) return;
        const dx = old.left - card.getBoundingClientRect().left;
        if (Math.abs(dx) < 1) return;
        card.animate([{ transform: `translateX(${dx}px)` }, { transform: "none" }], { duration: 340, easing: "cubic-bezier(.2,.8,.2,1)" });
      });
      requestAnimationFrame(() => setHover((h) => { const c = h && document.querySelector(`[data-card="${h.id}"]`); return h && c ? { id: h.id, rect: c.getBoundingClientRect() } : h; }));
    }
  }, [layout]);

  /** Move a card to the next *visible* slot, skipping hidden ones. Returns false at the edge. */
  function moveVisible(id: string, dir: -1 | 1): boolean {
    const { order, hidden } = layoutRef.current;
    let i = order.indexOf(id), j = i + dir;
    while (j >= 0 && j < order.length && hidden.includes(order[j])) j += dir;
    if (i < 0 || j < 0 || j >= order.length) return false;
    const next = [...order]; [next[i], next[j]] = [next[j], next[i]];
    const rects = new Map<string, DOMRect>();
    document.querySelectorAll<HTMLElement>("[data-card]").forEach((c) => rects.set(c.dataset.card!, c.getBoundingClientRect()));
    flip.current = rects;
    setLayout({ ...layoutRef.current, order: next });
    return true;
  }

  // Hover tracking + two-finger horizontal swipe on a trackpad moves the hovered card left/right
  useEffect(() => {
    let acc = 0, locked = false, idle: number | undefined, hintTimer: number | undefined, movedTimer: number | undefined;
    const cardOf = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.("[data-card]") as HTMLElement | null;

    const onOver = (e: MouseEvent) => {
      const c = cardOf(e.target);
      window.clearTimeout(hintTimer);
      if (!c) { setHover(null); return; }
      hintTimer = window.setTimeout(() => setHover({ id: c.dataset.card!, rect: c.getBoundingClientRect() }), 350);
    };
    const onWheel = (e: WheelEvent) => {
      const card = cardOf(e.target);
      if (!card || e.ctrlKey) return;                                   // ctrl+wheel = pinch zoom
      if (acc === 0 && !locked && Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.3) return; // normal vertical scroll
      if (scrollsSideways(e.target, card)) return;
      e.preventDefault();                                                // also stops the browser's swipe-to-go-back
      window.clearTimeout(idle);
      idle = window.setTimeout(() => { acc = 0; locked = false; setProgress(0); }, SWIPE_IDLE_MS);
      if (locked) return;

      // Fingers sliding left produce +deltaX with natural scrolling: that means "move this card left"
      const inverted = (e as WheelEvent & { webkitDirectionInvertedFromDevice?: boolean }).webkitDirectionInvertedFromDevice === false;
      acc += inverted ? -e.deltaX : e.deltaX;
      const id = card.dataset.card!;
      if (Math.abs(acc) >= SWIPE_DISTANCE) {
        const dir: -1 | 1 = acc > 0 ? -1 : 1;
        const moved = moveVisible(id, dir);
        locked = true; acc = 0; setProgress(0);
        if (moved) {
          setJustMoved(dir);
          window.clearTimeout(movedTimer);
          movedTimer = window.setTimeout(() => setJustMoved(0), 700);
        }
      } else {
        setProgress(Math.max(-1, Math.min(1, -acc / SWIPE_DISTANCE)));   // negative = heading left
      }
    };
    document.addEventListener("mouseover", onOver);
    document.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      document.removeEventListener("mouseover", onOver);
      document.removeEventListener("wheel", onWheel);
      window.clearTimeout(idle); window.clearTimeout(hintTimer); window.clearTimeout(movedTimer);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [open]);

  function move(id: string, d: -1 | 1) {
    setLayout((l) => {
      const o = [...l.order]; const i = o.indexOf(id); const j = i + d;
      if (j < 0 || j >= o.length) return l;
      [o[i], o[j]] = [o[j], o[i]];
      return { ...l, order: o };
    });
  }
  const toggle = (id: string) => setLayout((l) => ({ ...l, hidden: l.hidden.includes(id) ? l.hidden.filter((h) => h !== id) : [...l.hidden, id] }));

  const hint = hover && !layout.hidden.includes(hover.id) && (
    <div aria-hidden className="fixed z-30 pointer-events-none flex items-center gap-2 px-2.5 py-1 rounded-full text-[10px] font-medium select-none"
      style={{
        left: hover.rect.left + hover.rect.width / 2, top: hover.rect.top + 6, transform: "translateX(-50%)",
        background: "rgb(var(--panel) / 0.92)", border: "1px solid rgb(var(--fg) / 0.14)", color: "rgb(var(--fg) / 0.65)",
        boxShadow: "0 6px 20px rgb(0 0 0 / 0.25)", backdropFilter: "blur(6px)",
        opacity: progress !== 0 || justMoved !== 0 ? 1 : 0.8, transition: "opacity .2s",
      }}>
      <span style={{ color: progress < -0.05 || justMoved === -1 ? "rgb(var(--accent-soft))" : undefined, transform: `translateX(${Math.min(0, progress * 6)}px)`, display: "inline-block" }}>◀</span>
      <span>{justMoved !== 0 ? "Moved" : progress !== 0 ? "Keep swiping…" : "Swipe with 2 fingers to move"}</span>
      <span style={{ color: progress > 0.05 || justMoved === 1 ? "rgb(var(--accent-soft))" : undefined, transform: `translateX(${Math.max(0, progress * 6)}px)`, display: "inline-block" }}>▶</span>
    </div>
  );

  return (
    <div ref={ref} className="relative ml-auto mb-1.5">
      {hint}
      <button onClick={() => setOpen((o) => !o)} aria-label="Customize layout"
        className="group relative flex items-center justify-center w-7 h-7 rounded-md hover:bg-fg/5 transition-colors" style={{ color: "rgb(var(--fg) / 0.55)" }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="6" x2="20" y2="6" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="18" x2="20" y2="18" /><circle cx="9" cy="6" r="2" fill="currentColor" /><circle cx="15" cy="12" r="2" fill="currentColor" /><circle cx="7" cy="18" r="2" fill="currentColor" /></svg>
        {!open && (
          <span role="tooltip" className="pointer-events-none absolute right-0 top-full mt-1.5 z-40 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity duration-150 delay-100"
            style={{ background: "rgb(var(--panel) / 0.98)", border: "1px solid rgb(var(--fg) / 0.12)", color: "rgb(var(--fg) / 0.85)", boxShadow: "0 8px 24px rgb(0 0 0 / 0.3)" }}>
            Customize
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 w-60 rounded-xl p-1.5 z-40" style={{ background: "rgb(var(--panel))", border: "1px solid rgb(var(--fg) / 0.12)", boxShadow: "0 16px 48px rgb(0 0 0 / 0.45)" }}>
          <p className="px-2.5 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-widest" style={{ color: "rgb(var(--fg) / 0.4)" }}>Summary sections</p>
          {layout.order.map((id, i) => {
            const c = CARDS.find((x) => x.id === id)!; const hidden = layout.hidden.includes(id);
            return (
              <div key={id} className="flex items-center gap-1 px-1.5 py-1 rounded-lg">
                <button onClick={() => toggle(id)} aria-label={`${hidden ? "Show" : "Hide"} ${c.label}`} className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-fg/5" style={{ color: hidden ? "rgb(var(--fg) / 0.3)" : "rgb(var(--accent-soft))" }}>
                  {hidden ? "○" : "●"}
                </button>
                <span className="flex-1 text-sm" style={{ color: hidden ? "rgb(var(--fg) / 0.35)" : "rgb(var(--fg) / 0.85)" }}>{c.label}</span>
                <button disabled={i === 0} onClick={() => move(id, -1)} aria-label={`Move ${c.label} earlier`} className="w-7 h-7 rounded-md hover:bg-fg/5 disabled:opacity-20" style={{ color: "rgb(var(--fg) / 0.6)" }}>↑</button>
                <button disabled={i === layout.order.length - 1} onClick={() => move(id, 1)} aria-label={`Move ${c.label} later`} className="w-7 h-7 rounded-md hover:bg-fg/5 disabled:opacity-20" style={{ color: "rgb(var(--fg) / 0.6)" }}>↓</button>
              </div>
            );
          })}
          <button onClick={() => setLayout({ order: CARDS.map((c) => c.id), hidden: [] })} className="w-full text-[11px] py-1.5 mt-1 rounded-md hover:bg-fg/5" style={{ color: "rgb(var(--fg) / 0.5)" }}>Reset layout</button>
        </div>
      )}
    </div>
  );
}
