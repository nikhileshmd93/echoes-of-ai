import { useState } from "react";
import { AssetsResponse, IndiaNetWorthResponse, LiabilitiesResponse, NetWorthResponse } from "../api/client";

// Validated palette (dark surface #191919): all checks pass
// indigo, teal, amber, purple
const COLORS = ["#6366f1", "#0d9488", "#d97706", "#9333ea"];

interface Segment {
  label: string;
  valueUsd: number;
  color: string;
}

interface Props {
  usData: NetWorthResponse | null;
  indiaData: IndiaNetWorthResponse | null;
  assetsData: AssetsResponse | null;
  liabilitiesData: LiabilitiesResponse | null;
  fxRate: number | null;
}

function fmtUsd(v: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
}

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

// Simple target allocation for a "balanced growth" investor
// Surfaced as suggestions, not prescriptions
const TARGETS: Record<string, number> = {
  "US Stocks": 50,
  "India MF": 20,
  "India Equity": 10,
  "Manual Assets": 20,
};

export default function AllocationChart({ usData, indiaData, assetsData, fxRate }: Props) {
  const fx = fxRate ?? 84;

  const usUsd = usData?.total_usd ?? 0;
  const indiaMfUsd = (indiaData?.mf_total_inr ?? 0) / fx;
  const indiaEqUsd = (indiaData?.equity_total_inr ?? 0) / fx;
  const manualUsd = (assetsData?.assets ?? []).reduce((s, a) => {
    return s + (a.currency === "USD" ? a.value : a.value / fx);
  }, 0);

  const segments: Segment[] = [
    { label: "US Stocks",    valueUsd: usUsd,       color: COLORS[0] },
    { label: "India MF",     valueUsd: indiaMfUsd,  color: COLORS[1] },
    { label: "India Equity", valueUsd: indiaEqUsd,  color: COLORS[2] },
    { label: "Manual Assets",valueUsd: manualUsd,   color: COLORS[3] },
  ].filter(s => s.valueUsd > 0);

  const total = segments.reduce((s, seg) => s + seg.valueUsd, 0);

  if (total === 0) return null;

  const rebalanceItems = segments.map((seg) => {
    const actual = (seg.valueUsd / total) * 100;
    const target = TARGETS[seg.label] ?? null;
    const diff = target !== null ? actual - target : null;
    return { ...seg, actual, target, diff };
  });

  return (
    <div
      className="rounded-2xl p-5 mb-5"
      style={{ background: "rgb(var(--fg) / 0.03)", border: "1px solid rgb(var(--accent) / 0.15)" }}
    >
      <h3 className="text-sm font-semibold mb-4" style={{ color: "rgb(var(--fg) / 0.8)" }}>
        Asset Allocation
      </h3>

      <div className="flex flex-col sm:flex-row items-center gap-6">
        <DonutChart segments={segments} total={total} />

        {/* Legend */}
        <div className="flex-1 w-full space-y-2.5">
          {rebalanceItems.map((item) => (
            <div key={item.label}>
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: item.color }} />
                  <span className="text-xs" style={{ color: "rgb(var(--fg) / 0.8)" }}>{item.label}</span>
                </div>
                <div className="flex items-center gap-2 text-xs" style={{ color: "rgb(var(--fg) / 0.6)" }}>
                  <span>{fmtUsd(item.valueUsd)}</span>
                  <span className="font-semibold" style={{ color: item.color }}>
                    {item.actual.toFixed(1)}%
                  </span>
                </div>
              </div>
              {/* Bar */}
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: "rgb(var(--fg) / 0.07)" }}>
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(100, item.actual)}%`, background: item.color, opacity: 0.8 }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Rebalancing suggestions */}
      <div className="mt-5 pt-4" style={{ borderTop: "1px solid rgb(var(--accent) / 0.12)" }}>
        <div className="text-xs font-semibold mb-3" style={{ color: "rgb(var(--fg) / 0.5)" }}>
          REBALANCING SIGNALS · vs balanced-growth target
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {rebalanceItems.map((item) => {
            if (item.diff === null) return null;
            const isOver = item.diff > 5;
            const isUnder = item.diff < -5;
            const isOk = !isOver && !isUnder;
            return (
              <div
                key={item.label}
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs"
                style={{
                  background: isOk
                    ? "rgb(var(--fg) / 0.03)"
                    : isOver
                    ? "rgb(var(--accent) / 0.08)"
                    : "rgba(217,119,6,0.08)",
                  border: isOk
                    ? "1px solid rgb(var(--fg) / 0.06)"
                    : isOver
                    ? "1px solid rgb(var(--accent) / 0.2)"
                    : "1px solid rgba(217,119,6,0.2)",
                }}
              >
                <div className="w-2 h-2 rounded-full shrink-0" style={{ background: item.color }} />
                <span style={{ color: "rgb(var(--fg) / 0.7)" }}>{item.label}</span>
                <span className="ml-auto font-semibold" style={{
                  color: isOk ? "rgb(var(--fg) / 0.4)" : isOver ? "rgb(var(--accent-soft))" : "#d97706",
                }}>
                  {isOk ? "✓ on target" : isOver
                    ? `+${item.diff.toFixed(1)}% overweight`
                    : `${item.diff.toFixed(1)}% underweight`}
                </span>
              </div>
            );
          })}
        </div>
        <p className="text-xs mt-2.5" style={{ color: "rgb(var(--fg) / 0.3)" }}>
          Target: US 50% · India MF 20% · India Equity 10% · Manual 20% — adjust to your own risk profile.
        </p>
      </div>
    </div>
  );
}
