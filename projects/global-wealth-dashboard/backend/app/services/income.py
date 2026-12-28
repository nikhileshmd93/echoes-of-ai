"""Dividend income estimate for US holdings, from each ticker's last 12 months of payouts."""

import json
import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone

import yfinance as yf
from sqlalchemy.orm import Session

from app.models import DividendCache, ESPP_TICKER, PriceCache, StockHolding

log = logging.getLogger(__name__)
CACHE_HOURS = 24
RETRY_HOURS = 12
_failed_at: dict[str, datetime] = {}     # tickers Yahoo could not give us: don't ask again on every page load


def _looks_like_cusip(t: str) -> bool:
    """401k funds show up under their 9-character CUSIP, which Yahoo does not know."""
    return len(t) >= 8 and t.isalnum() and any(c.isdigit() for c in t)


def _fetch_one(ticker: str) -> tuple[float, list[list[float]]]:
    """(dividends per share over the last 12 months, [[month, dps], ...])."""
    series = yf.Ticker(ticker.replace(".", "-")).dividends
    cutoff = datetime.now(timezone.utc) - timedelta(days=365)
    total, months = 0.0, []
    for ts, dps in series.items():
        when = ts.to_pydatetime()
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        if when >= cutoff:
            total += float(dps)
            months.append([when.month, float(dps)])
    return total, months


def refresh(db: Session, tickers: list[str], budget_s: float = 25.0) -> list[str]:
    """Fetch stale or missing tickers in parallel. Returns the tickers that could not be fetched in time."""
    now = datetime.now(timezone.utc)
    stale = []
    for t in tickers:
        row = db.get(DividendCache, t)
        fetched = row.fetched_at if row else None
        if fetched is not None and fetched.tzinfo is None:
            fetched = fetched.replace(tzinfo=timezone.utc)
        if not row or not fetched or now - fetched > timedelta(hours=CACHE_HOURS):
            stale.append(t)
    skipped = [t for t in stale if _looks_like_cusip(t) or (t in _failed_at and now - _failed_at[t] < timedelta(hours=RETRY_HOURS))]
    stale = [t for t in stale if t not in skipped]
    if not stale:
        return sorted(skipped)
    failed = set(stale)
    pool = ThreadPoolExecutor(max_workers=6)
    futures = {pool.submit(_fetch_one, t): t for t in stale}
    try:
        for fut in as_completed(futures, timeout=budget_s):
            t = futures[fut]
            try:
                dps, months = fut.result()
            except Exception as exc:                        # not cached, so it is retried next time
                log.warning("Dividend lookup failed for %s: %s", t, exc)
                _failed_at[t] = now
                continue
            row = db.get(DividendCache, t) or DividendCache(ticker=t)
            row.annual_dps, row.months_json, row.fetched_at = dps, json.dumps(months), now
            db.add(row)
            failed.discard(t)
        db.commit()
    except Exception as exc:
        log.warning("Dividend refresh timed out: %s", exc)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    for t in failed:
        _failed_at.setdefault(t, now)       # timed out too: retry later, not on the next page view
    return sorted(failed | set(skipped))


def income_summary(db: Session) -> dict:
    qty: dict[str, float] = {}
    for h in db.query(StockHolding).all():
        if h.ticker and h.ticker != ESPP_TICKER and h.quantity:
            qty[h.ticker] = qty.get(h.ticker, 0.0) + h.quantity
    pending = refresh(db, sorted(qty))
    prices = {p.ticker: p.price_usd for p in db.query(PriceCache).all()}

    monthly = [0.0] * 12
    payers = []
    value_paying = 0.0
    for t, q in qty.items():
        row = db.get(DividendCache, t)
        if not row or not row.annual_dps:
            continue
        income = q * row.annual_dps
        for m, dps in json.loads(row.months_json or "[]"):
            monthly[int(m) - 1] += q * dps
        value = q * (prices.get(t) or 0.0)
        value_paying += value
        payers.append({
            "ticker": t, "annual_usd": round(income, 2), "per_share": round(row.annual_dps, 4),
            "yield_pct": round(income / value * 100, 2) if value > 0 else None,
        })
    payers.sort(key=lambda p: -p["annual_usd"])
    total = sum(p["annual_usd"] for p in payers)
    total_value = sum(q * (prices.get(t) or 0.0) for t, q in qty.items())
    return {
        "annual_usd": round(total, 2),
        "monthly_usd": [round(v, 2) for v in monthly],       # index 0 = January
        "payers": payers,
        "payer_count": len(payers),
        "portfolio_yield_pct": round(total / total_value * 100, 2) if total_value > 0 else None,
        "pending": pending,
        "holdings_checked": len(qty),
    }


def warm_cache() -> None:
    """Fill the dividend cache ahead of time so the card opens instantly."""
    from app.db import SessionLocal
    db = SessionLocal()
    try:
        tickers = sorted({h.ticker for h in db.query(StockHolding).all() if h.ticker and h.ticker != ESPP_TICKER and h.quantity})
        refresh(db, tickers, budget_s=90.0)
    except Exception as exc:
        log.warning("Dividend warm-up failed: %s", exc)
    finally:
        db.close()
