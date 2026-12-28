import { useEffect, useRef, useState } from "react";
import { AssetsResponse, IndiaNetWorthResponse, LiabilitiesResponse, NetWorthResponse } from "../api/client";

import { BUCKETS, DEFAULT_TARGETS, bucketValues, loadTargets, saveTargets } from "../lib/allocation";
import { fmtMain } from "../lib/money";

interface Segment {
  label: string;
  valueUsd: number;
  color: string;
}

export interface ExtraPage {
  id: string; title: string; badge?: string | number;
  badgeTone?: "warn" | "good" | "bad" | "muted"; node: React.ReactNode;
}

interface Props {
  extraPages?: ExtraPage[];
  usData: NetWorthResponse | null;
  indiaData: IndiaNetWorthResponse | null;
  assetsData: AssetsResponse | null;
  liabilitiesData: LiabilitiesResponse | null;
  fxRate: number | null;
}

const fmtUsd = (v: number) => fmtMain(v);   // follows the Overview's USD / INR switch

function DonutChart({ segments, total }: { segments: Segment[]; total: number }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });

  const R = 80;
  const r = 50;
  const cx = 110;
  const cy = 110;
  const GAP = 2; // px gap between segments in arc degrees

  // Build arc paths
  let startAngle = -90;
  const arcs = segments.map((seg, i) => {
    const pct = total > 0 ? seg.valueUsd / total : 0;
    const sweep = pct * 360 - GAP;
    const start = startAngle + GAP / 2;
    const end = start + sweep;
    startAngle += pct * 360;

    function polar(deg: number, radius: number) {
      const rad = (deg * Math.PI) / 180;
      return { x: cx + radius * Math.cos(rad), y: cy + radius * Math.sin(rad) };
    }

    const p1 = polar(start, R);
    const p2 = polar(end, R);
    const p3 = polar(end, r);
    const p4 = polar(start, r);
    const large = sweep > 180 ? 1 : 0;

    const d =
      `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} ` +
      `A ${R} ${R} 0 ${large} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)} ` +
      `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)} ` +
      `A ${r} ${r} 0 ${large} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)} Z`;

    // Midpoint for label
    const mid = (start + end) / 2;
    const midRad = (mid * Math.PI) / 180;
    const labelR = (R + r) / 2;
    const lx = cx + labelR * Math.cos(midRad);
    const ly = cy + labelR * Math.sin(midRad);

    return { d, pct, lx, ly, seg, i };
  });

  const hSeg = hovered !== null ? segments[hovered] : null;

  return (
    <div className="relative flex items-center justify-center select-none">
      <svg
        width={220} height={220}
        viewBox="0 0 220 220"
        style={{ overflow: "visible" }}
        onMouseLeave={() => setHovered(null)}
      >
        {arcs.map(({ d, pct, lx, ly, seg, i }) => (
          <g key={i}>
            <path
              d={d}
              fill={seg.color}
              opacity={hovered === null || hovered === i ? 1 : 0.35}
              style={{ transition: "opacity 0.15s", cursor: "pointer" }}
              onMouseEnter={(e) => {
                setHovered(i);
                const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setTooltipPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
              }}
              onMouseMove={(e) => {
                const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
                setTooltipPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
              }}
            />
            {pct >= 0.08 && (
              <text
                x={lx} y={ly}
                textAnchor="middle" dominantBaseline="middle"
                fontSize="10" fontWeight="600"
                fill="rgb(var(--fg) / 0.9)"
                style={{ pointerEvents: "none" }}
              >
                {(pct * 100).toFixed(0)}%
              </text>
            )}
          </g>
        ))}
        {/* Center label */}
        <text x={cx} y={cy - 8} textAnchor="middle" fontSize="11" fill="rgb(var(--fg) / 0.5)">Total</text>
        <text x={cx} y={cy + 10} textAnchor="middle" fontSize="13" fontWeight="700" fill="rgb(var(--fg) / 0.95)">
          {fmtUsd(total)}
        </text>
      </svg>

      {/* Hover tooltip */}
      {hSeg && (
        <div
          className="absolute pointer-events-none rounded-lg px-3 py-2 text-xs shadow-xl"
          style={{
            left: tooltipPos.x + 12,
            top: tooltipPos.y - 36,
            background: "rgb(var(--panel) / 0.97)",
            border: `1px solid ${hSeg.color}60`,
            color: "rgb(var(--fg) / 0.95)",
            whiteSpace: "nowrap",
            zIndex: 10,
          }}
        >
          <div className="font-semibold mb-0.5" style={{ color: hSeg.color }}>{hSeg.label}</div>
          <div>{fmtUsd(hSeg.valueUsd)}</div>
          <div style={{ color: "rgb(var(--fg) / 0.5)" }}>
            {total > 0 ? ((hSeg.valueUsd / total) * 100).toFixed(1) : 0}% of gross
          </div>
        </div>
      )}
    </div>
  );
}

export default function AllocationChart({ usData, indiaData, assetsData, fxRate, extraPages = [] }: Props) {
  const fx = fxRate ?? 84;

  const [targets, setTargets] = useState<Record<string, number>>(loadTargets);
  useEffect(() => {
    const f = () => setTargets(loadTargets());
    window.addEventListener("ow:targets-changed", f);
    return () => window.removeEventListener("ow:targets-changed", f);
  }, []);
  const values = bucketValues(usData, indiaData, assetsData, fx);

  const segments: Segment[] = BUCKETS
    .map((b) => ({ label: b.label, valueUsd: values[b.label], color: b.color }))
    .filter((s) => s.valueUsd > 0);

  const total = segments.reduce((s, seg) => s + seg.valueUsd, 0);

  if (total === 0 && extraPages.length === 0) return null;

  const legendItems = segments.map((seg) => ({ ...seg, actual: (seg.valueUsd / total) * 100 }));

  // One row per bucket you hold (or have a meaningful target for)
  const rebalanceItems = BUCKETS
    .filter((b) => values[b.label] > 0 || targets[b.label] >= 3)
    .map((b) => {
      const valueUsd = values[b.label];
      const actual = (valueUsd / total) * 100;
      const target = targets[b.label];
      return { label: b.label, color: b.color, valueUsd, actual, target, diff: actual - target };
    });
  const targetSum = BUCKETS.reduce((s, b) => s + (targets[b.label] ?? 0), 0);
  function setTarget(label: string, v: number) {
    const next = { ...targets, [label]: Math.max(0, Math.min(100, Math.round(v * 10) / 10)) };
    setTargets(next); saveTargets(next);
    window.dispatchEvent(new Event("ow:data-changed"));      // alerts recompute
  }
  function resetTargets() { setTargets({ ...DEFAULT_TARGETS }); saveTargets({ ...DEFAULT_TARGETS }); window.dispatchEvent(new Event("ow:data-changed")); }

  const offTarget = rebalanceItems.filter((i) => Math.abs(i.diff) > 5).length;

  const pages: PageDef[] = [
    ...(total > 0 ? [
      { id: "alloc", title: "Asset Allocation", node: (
        <div className="flex flex-col sm:flex-row items-center gap-6">
          <DonutChart segments={segments} total={total} />
          <div className="flex-1 w-full space-y-2.5">
            {legendItems.map((item) => (
              <div key={item.label}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: item.color }} />
                    <span className="text-xs" style={{ color: "rgb(var(--fg) / 0.8)" }}>{item.label}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs" style={{ color: "rgb(var(--fg) / 0.6)" }}>
                    <span>{fmtUsd(item.valueUsd)}</span>
                    <span className="font-semibold" style={{ color: item.color }}>{item.actual.toFixed(1)}%</span>
                  </div>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgb(var(--fg) / 0.07)" }}>
                  <div className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, item.actual)}%`, background: item.color, opacity: 0.8 }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) },
      { id: "rebal", title: "Rebalancing", badge: offTarget > 0 ? offTarget : undefined, badgeTone: "warn" as const, node: (
        <div className="flex flex-col gap-3">
          <p className="text-xs" style={{ color: "rgb(var(--fg) / 0.5)" }}>
            Where you are vs a balanced-growth target. Within ±5 points counts as on target.
          </p>
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {rebalanceItems.map((item) => {
              const isOver = item.diff > 5, isUnder = item.diff < -5, isOk = !isOver && !isUnder;
              const tone = isOk ? "rgb(var(--fg) / 0.4)" : isOver ? "rgb(var(--accent-soft))" : "#d97706";
              return (
                <div key={item.label} className="rounded-xl px-3.5 py-2.5"
                  style={{
                    background: isOk ? "rgb(var(--fg) / 0.03)" : isOver ? "rgb(var(--accent) / 0.08)" : "rgba(217,119,6,0.08)",
                    border: isOk ? "1px solid rgb(var(--fg) / 0.06)" : isOver ? "1px solid rgb(var(--accent) / 0.2)" : "1px solid rgba(217,119,6,0.2)",
                  }}>
                  <div className="flex items-center gap-2 text-sm">
                    <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: item.color }} />
                    <span style={{ color: "rgb(var(--fg) / 0.85)" }}>{item.label}</span>
                    <span className="ml-auto text-xs font-semibold" style={{ color: tone }}>
                      {isOk ? "✓ on target" : isOver ? `+${item.diff.toFixed(1)} pts overweight` : `${item.diff.toFixed(1)} pts underweight`}
                    </span>
                  </div>
                  {/* you vs target */}
                  <div className="relative h-2 rounded-full mt-2.5" style={{ background: "rgb(var(--fg) / 0.08)" }}>
                    <div className="h-full rounded-full" style={{ width: `${Math.min(100, item.actual)}%`, background: item.color, opacity: 0.85 }} />
                    <div className="absolute -top-1 w-0.5 h-4 rounded" style={{ left: `calc(${Math.min(100, item.target)}% - 1px)`, background: "rgb(var(--fg) / 0.7)" }} title={`Target ${item.target}%`} />
                  </div>
                  <div className="flex justify-between text-[11px] mt-1.5" style={{ color: "rgb(var(--fg) / 0.5)" }}>
                    <span>You: <strong style={{ color: "rgb(var(--fg) / 0.8)" }}>{item.actual.toFixed(1)}%</strong> · {fmtUsd(item.valueUsd)}</span>
                    <label className="flex items-center gap-1">Target
                      <input type="number" min={0} max={100} step={1} value={item.target}
                        onChange={(e) => setTarget(item.label, parseFloat(e.target.value) || 0)}
                        aria-label={`${item.label} target percent`}
                        className="w-12 rounded px-1 py-0.5 text-right outline-none"
                        style={{ background: "rgb(var(--fg) / 0.07)", color: "rgb(var(--fg) / 0.85)", border: "1px solid rgb(var(--fg) / 0.12)" }} />%
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex items-center gap-3 text-xs" style={{ color: "rgb(var(--fg) / 0.4)" }}>
            <span style={{ color: Math.round(targetSum) === 100 ? undefined : "#d97706" }}>
              Targets add up to {Math.round(targetSum * 10) / 10}%{Math.round(targetSum) === 100 ? "" : " (should be 100%)"}. Edit any target to match your own risk profile.
            </span>
            <button onClick={resetTargets} className="ml-auto underline-offset-2 hover:underline" style={{ color: "rgb(var(--fg) / 0.5)" }}>Reset</button>
          </div>
        </div>
      ) },
    ] : []),
    ...extraPages,
  ];

  return (
    <div
      className="rounded-2xl p-5 md:h-full md:flex md:flex-col"
      style={{ background: "rgb(var(--fg) / 0.03)", border: "1px solid rgb(var(--accent) / 0.15)" }}
    >
      <Pager pages={pages} />
    </div>
  );
}

type PageDef = ExtraPage;

const BADGE_TONES: Record<string, { bg: string; fg: string }> = {
  warn:  { bg: "rgba(217,119,6,0.9)", fg: "#fff" },
  good:  { bg: "rgba(16,185,129,0.85)", fg: "#fff" },
  bad:   { bg: "rgba(239,68,68,0.85)", fg: "#fff" },
  muted: { bg: "rgb(var(--fg) / 0.12)", fg: "rgb(var(--fg) / 0.7)" },
};

/** Horizontal scroll-snap pager: two-finger swipe / touch swipe work natively; tabs and arrow keys too. */
export function Pager({ pages }: { pages: PageDef[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState(0);
  const idxRef = useRef(0);
  idxRef.current = idx;
  const root = useRef<HTMLDivElement>(null);
  const go = (i: number) => {
    const el = ref.current; if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };
  /** Step one page; past either end it wraps round and sweeps back the other way. */
  const step = (dir: 1 | -1) => go((idxRef.current + dir + pages.length) % pages.length);
  const stepRef = useRef(step); stepRef.current = step;

  // Mouse side buttons (back = 3, forward = 4) turn the page while the pointer is over this pager.
  useEffect(() => {
    const el = root.current; if (!el) return;
    const side = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      e.preventDefault();                                   // keep the browser from navigating back/forward
      if (e.type === "mouseup" && pages.length > 1) stepRef.current(e.button === 4 ? 1 : -1);
    };
    // Plain clicks on empty space: left button = previous page, right button = next page (its context menu is replaced).
    const INTERACTIVE = "button, a, input, select, textarea, label, summary, [role=button], [role=tab], [data-noswipe]";
    const free = (e: MouseEvent) => !(e.target as Element).closest?.(INTERACTIVE) && !window.getSelection()?.toString();
    const left = (e: MouseEvent) => { if (e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && pages.length > 1 && free(e)) stepRef.current(-1); };
    const right = (e: MouseEvent) => { if (e.shiftKey || e.ctrlKey || pages.length < 2) return; e.preventDefault(); stepRef.current(1); };
    el.addEventListener("mousedown", side); el.addEventListener("mouseup", side); el.addEventListener("auxclick", side);
    el.addEventListener("click", left); el.addEventListener("contextmenu", right);
    return () => { el.removeEventListener("mousedown", side); el.removeEventListener("mouseup", side); el.removeEventListener("auxclick", side); el.removeEventListener("click", left); el.removeEventListener("contextmenu", right); };
  }, [pages.length]);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    let raf = 0;
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setIdx(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))); };
    el.addEventListener("scroll", onScroll, { passive: true });

    // Two-finger trackpad swipe: one gesture = one page. Fingers sliding left (+deltaX with natural scrolling) go forward.
    let acc = 0, locked = false, idle: number | undefined, lockedUntil = 0, lastSign = 0, lastAbs = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || (acc === 0 && !locked && Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.3)) return; // vertical scroll / pinch
      e.preventDefault();                                   // no browser swipe-back, no double scrolling
      window.clearTimeout(idle);
      idle = window.setTimeout(() => { acc = 0; locked = false; lastSign = 0; lastAbs = 0; }, 220);
      // Opposite direction (or a fresh push after momentum decay) = a new gesture, so swiping back works right away.
      const sign = Math.sign(e.deltaX), abs = Math.abs(e.deltaX);
      if (sign !== 0 && (lastSign !== 0 && sign !== lastSign && abs >= 12)) {
        locked = false; lockedUntil = 0; acc = 0;
      }
      if (sign !== 0 && (abs >= 12 || sign === lastSign || lastSign === 0)) { lastSign = sign; lastAbs = abs; }
      if (locked || performance.now() < lockedUntil) return;   // one page per gesture, even if momentum events are sparse
      acc += e.deltaX;
      if (Math.abs(acc) >= 100) {
        const cur = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
        const next = Math.max(0, Math.min(pages.length - 1, cur + (acc > 0 ? 1 : -1)));
        locked = true; acc = 0; lockedUntil = performance.now() + 600;
        el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    const onResize = () => el.scrollTo({ left: idxRef.current * el.clientWidth });
    window.addEventListener("resize", onResize);
    return () => { el.removeEventListener("scroll", onScroll); el.removeEventListener("wheel", onWheel); window.removeEventListener("resize", onResize); cancelAnimationFrame(raf); window.clearTimeout(idle); };
  }, [pages.length]);

  return (
    <div ref={root} className="md:flex-1 md:min-h-0 md:flex md:flex-col">
      <div className="flex items-center gap-1 mb-4 overflow-x-auto shrink-0" role="tablist" style={{ scrollbarWidth: "none" }}>
        {pages.map((pg, i) => (
          <button key={pg.id} role="tab" aria-selected={idx === i} onClick={() => go(i)}
            className="relative px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            style={{ color: idx === i ? "rgb(var(--fg) / 0.95)" : "rgb(var(--fg) / 0.45)", background: idx === i ? "rgb(var(--fg) / 0.07)" : "transparent" }}>
            {pg.title}
            {pg.badge !== undefined && (
              <span className="ml-1.5 inline-flex items-center justify-center min-w-[16px] h-4 px-1.5 rounded-full text-[10px] font-bold whitespace-nowrap"
                style={{ background: BADGE_TONES[pg.badgeTone ?? "muted"].bg, color: BADGE_TONES[pg.badgeTone ?? "muted"].fg }}>{pg.badge}</span>
            )}
          </button>
        ))}
        <span className="ml-auto hidden sm:flex items-center gap-1.5 text-[11px]" style={{ color: "rgb(var(--fg) / 0.35)" }}>
          {idx < pages.length - 1 ? "Swipe with 2 fingers for more ›" : "‹ Swipe back"}
        </span>
      </div>
      <div
        ref={ref} tabIndex={0} aria-label="Pages"
        onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); step(1); } if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); } }}
        className="flex overflow-x-auto outline-none md:flex-1 md:min-h-0"
        style={{ scrollSnapType: "x mandatory", overscrollBehaviorX: "contain", scrollbarWidth: "none", msOverflowStyle: "none" }}
      >
        {pages.map((pg) => (
          <div key={pg.id} className="shrink-0 w-full overflow-y-auto max-h-[62vh] md:max-h-none md:h-full" style={{ scrollSnapAlign: "start", scrollSnapStop: "always", scrollbarWidth: "thin" }}>{pg.node}</div>
        ))}
      </div>
      <div className="flex justify-center gap-1.5 mt-3 shrink-0" aria-hidden>
        {pages.map((pg, i) => (
          <span key={pg.id} className="h-1.5 rounded-full transition-all"
            style={{ width: idx === i ? 18 : 6, background: idx === i ? "rgb(var(--accent-soft))" : "rgb(var(--fg) / 0.2)" }} />
        ))}
      </div>
    </div>
  );
}
