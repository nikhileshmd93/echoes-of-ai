from datetime import datetime, timezone

import yfinance as yf
from sqlalchemy.orm import Session

from app.models import FXRate

_PAIR = "USDINR=X"


def fetch_and_cache_fx(db: Session) -> float | None:
    try:
        hist = yf.Ticker(_PAIR).history(period="1d")
        if hist.empty:
            return None
        rate = float(hist["Close"].iloc[-1])
        now = datetime.now(timezone.utc)

        record = db.query(FXRate).filter(
            FXRate.from_currency == "USD",
            FXRate.to_currency == "INR",
        ).first()
        if record:
            record.rate = rate
            record.last_updated = now
        else:
            db.add(FXRate(from_currency="USD", to_currency="INR", rate=rate, last_updated=now))

        db.commit()
        return rate
    except Exception:
        return None


def get_usd_to_inr(db: Session) -> float | None:
    record = db.query(FXRate).filter(
        FXRate.from_currency == "USD",
        FXRate.to_currency == "INR",
    ).first()
    return record.rate if record else None
