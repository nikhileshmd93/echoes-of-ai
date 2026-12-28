"""Portfolio return maths: money-weighted (XIRR) and Modified Dietz, from net worth snapshots plus the cash-flow log."""

from datetime import date


def _d(s: str) -> date:
    return date.fromisoformat(s[:10])


def xirr(flows: list[tuple[date, float]]) -> float | None:
    """Annualised internal rate of return for dated cash flows (negative = money in). None when it can't be solved."""
    if len(flows) < 2 or not any(v < 0 for _, v in flows) or not any(v > 0 for _, v in flows):
        return None
    t0 = min(d for d, _ in flows)
    pts = [((d - t0).days / 365.0, v) for d, v in flows]

    def npv(r: float) -> float:
        return sum(v / (1 + r) ** t for t, v in pts)

    lo, hi = -0.99, 10.0                                   # -99% .. +1000% a year
    flo, fhi = npv(lo), npv(hi)
    if flo * fhi > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        fm = npv(mid)
        if abs(fm) < 1e-7:
            return mid
        if flo * fm < 0:
            hi, fhi = mid, fm
        else:
            lo, flo = mid, fm
    return (lo + hi) / 2


def period_returns(snaps: list[tuple[str, float]], flows: list[tuple[str, float]]) -> dict | None:
    """
    snaps: [(date, net worth USD)] ascending, the first being the period start and the last the end.
    flows: [(date, signed USD)] with deposits positive and withdrawals negative.
    Returns what changed, split into the user's own contributions and everything else (markets, accruals, FX).
    """
    if len(snaps) < 2:
        return None
    (d0, v0), (d1, v1) = snaps[0], snaps[-1]
    start, end = _d(d0), _d(d1)
    days = (end - start).days
    inside = [(_d(d), a) for d, a in flows if start < _d(d) <= end]
    net = sum(a for _, a in inside)
    change = v1 - v0
    market = change - net

    # Modified Dietz: gain over the starting value plus each flow weighted by how long it was invested
    weighted = sum(a * ((end - d).days / days) for d, a in inside) if days > 0 else 0.0
    base = v0 + weighted
    dietz = market / base * 100 if base > 0 else None

    xs = None
    if days >= 30:
        cf = [(start, -v0)] + [(d, -a) for d, a in inside] + [(end, v1)]
        r = xirr(cf)
        xs = r * 100 if r is not None else None

    return {
        "start_date": d0, "end_date": d1, "days": days,
        "start_usd": round(v0, 2), "end_usd": round(v1, 2),
        "change_usd": round(change, 2),
        "net_contributions_usd": round(net, 2),
        "market_usd": round(market, 2),
        "dietz_pct": round(dietz, 2) if dietz is not None else None,
        "xirr_pct": round(xs, 2) if xs is not None else None,
        "flows_count": len(inside),
    }
