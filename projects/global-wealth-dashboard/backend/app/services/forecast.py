"""FIRE forecast: how long until a target, as a range, using what you really save.

A single "17.7 years" hides that markets do not return a steady 7%. This runs 1,000 random futures: each month the
portfolio earns a random return (average = the expected return you pick, spread = a typical stock-heavy 15% a year)
and you add your monthly saving. The answer is the median and a 10th-90th percentile range, plus the chance of
having reached the target by each year. The seed is fixed so the same inputs always give the same answer.
"""
import math
import random

from sqlalchemy.orm import Session

from app.services import contrib_history as ch


def measured_monthly_usd(db: Session, fx: float) -> dict | None:
    """Net amount added per month, from the import history (US in $, India MFs converted at today's rate)."""
    parts, span_days = 0.0, 0
    found = False
    for cfg, rate in ((ch.US, 1.0), (ch.MF, 1.0 / fx if fx else 0.0)):
        h = ch.history(db, cfg)
        if len(h) < 2:
            continue
        from datetime import datetime
        d = max((datetime.fromisoformat(h[-1]["date"]) - datetime.fromisoformat(h[0]["date"])).days, 1)
        net = sum((e["added"] or 0) - (e["withdrawn"] or 0) for e in h[1:])   # skips holdings with no cost in a file
        parts += net / d * 30.4 * rate
        span_days = max(span_days, d)
        found = True
    return {"monthly_usd": round(parts, 2), "span_days": span_days} if found else None


def simulate(start: float, target: float, monthly: float, ret_pct: float, vol_pct: float = 15.0, years: int = 40, runs: int = 1000) -> dict:
    rnd = random.Random(7)
    mu, sd = ret_pct / 100, vol_pct / 100
    drift = (mu - sd * sd / 2) / 12
    vol = sd / math.sqrt(12)
    months = years * 12
    hit: list[int | None] = []
    yearly = [[] for _ in range(years + 1)]
    for _ in range(runs):
        bal, first = start, (0 if start >= target else None)
        yearly[0].append(bal)
        for m in range(1, months + 1):
            bal = max(bal * math.exp(drift + vol * rnd.gauss(0, 1)) + monthly, 0.0)
            if first is None and bal >= target:
                first = m
            if m % 12 == 0:
                yearly[m // 12].append(bal)
        hit.append(first)
    done = sorted(h for h in hit if h is not None)

    def pct(vals: list[float], q: float) -> float:
        vals = sorted(vals)
        return vals[min(int(q * len(vals)), len(vals) - 1)]

    def yrs(q: float) -> float | None:        # q-quantile of the time to target, over all runs (unreached counts as never)
        k = int(q * runs)
        return round(done[k] / 12, 1) if k < len(done) else None

    return {
        "years_p10": yrs(0.10), "years_median": yrs(0.50), "years_p90": yrs(0.90),
        "reached_pct": round(len(done) / runs * 100, 1),
        "bands": [{"year": y, "p10": round(pct(v, 0.10)), "p50": round(pct(v, 0.50)), "p90": round(pct(v, 0.90))} for y, v in enumerate(yearly) if v],
    }
