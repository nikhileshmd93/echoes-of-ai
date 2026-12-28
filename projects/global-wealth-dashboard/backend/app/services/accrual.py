"""Keep manually tracked assets current without the user re-typing them.

* rate_pct  — FD / PPF / EPF style assets grow by an effective annual rate; the stored value is brought up to today.
* real estate — the last stated value grows at a yearly rate, and an under-construction discount fades to zero at
  possession (see property_model.py). Automatic, with nothing to enter; typing a new value re-anchors it.
* auto_gold — gold holdings are valued as grams x market price (22k, derived from the spot price, not a jeweller's rate).

Both write the new value back to the row, so every other part of the app keeps reading `ManualAsset.value` unchanged.
"""

import json
import logging
import threading
import time
from datetime import date, datetime, timezone

import yfinance as yf
from sqlalchemy.orm import Session

from app.models import ManualAsset
from app.services.property_model import estimate, is_off, load_params, new_params
from app.services.fx import get_usd_to_inr

log = logging.getLogger(__name__)

GRAMS_PER_OZ = 31.1035
_gold_lock = threading.Lock()
_gold: tuple[float, float] | None = None      # (fetched at, USD per gram of 22k)
_GOLD_TTL = 3600


def gold_usd_per_gram_22k() -> float | None:
    """22k gold in USD per gram from the COMEX spot price. Cached for an hour; None when Yahoo is unreachable."""
    global _gold
    with _gold_lock:
        if _gold and time.time() - _gold[0] < _GOLD_TTL:
            return _gold[1]
        try:
            hist = yf.Ticker("GC=F").history(period="2d")
            spot = float(hist["Close"].dropna().iloc[-1])
            _gold = (time.time(), spot / GRAMS_PER_OZ * (22 / 24))
            return _gold[1]
        except Exception as exc:
            log.warning("Gold price unavailable: %s", exc)
            return _gold[1] if _gold else None


def grow(value: float, rate_pct: float, days: int) -> float:
    """Compound `value` at an effective annual rate for a number of days."""
    if days <= 0 or not rate_pct:
        return value
    return value * (1 + rate_pct / 100.0) ** (days / 365.0)


def accrue_assets(db: Session, today: date | None = None) -> int:
    """Bring accruing and auto-priced assets up to date. Returns how many rows changed."""
    today = today or datetime.now(timezone.utc).date()
    changed = 0
    assets = db.query(ManualAsset).all()
    gold_usd = gold_usd_per_gram_22k() if any(a.auto_gold and a.quantity for a in assets) else None
    fx = get_usd_to_inr(db) if gold_usd else None
    for a in assets:
        if a.auto_gold and a.quantity and gold_usd:
            per_gram = gold_usd * (fx or 0) if a.currency == "INR" else gold_usd
            if per_gram > 0:
                a.value = round(a.quantity * per_gram, 2)
                a.accrued_on = today.isoformat()
                changed += 1
        elif a.category == "real_estate" and not is_off(a.val_model):
            if not a.val_model:                      # first refresh: anchor on the value stated so far
                try:
                    since = date.fromisoformat(a.accrued_on) if a.accrued_on else today
                except ValueError:
                    since = today
                a.val_model = json.dumps(new_params(a.value, since, a.notes))
            est = estimate(load_params(a.val_model), today)
            if est:
                if abs(est["value"] - a.value) > 0.5:
                    changed += 1
                a.value = est["value"]
                a.accrued_on = today.isoformat()
        elif a.rate_pct:
            try:
                since = date.fromisoformat(a.accrued_on) if a.accrued_on else today
            except ValueError:
                since = today
            days = (today - since).days
            if days > 0:
                a.value = round(grow(a.value, a.rate_pct, days), 2)
                changed += 1
            a.accrued_on = today.isoformat()
    if changed:
        db.commit()
    return changed
