import logging

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.services.fx import fetch_and_cache_fx
from app.services.india_prices import fetch_india_equity_prices
from app.services.nav import fetch_and_cache_navs
from app.services.prices import fetch_and_cache_prices
from app.services.snapshot import take_snapshot

log = logging.getLogger(__name__)
router = APIRouter(prefix="/sync", tags=["sync"])


@router.post("/prices")
def sync_prices(db: Session = Depends(get_db)):
    prices = fetch_and_cache_prices(db)
    fx_rate = fetch_and_cache_fx(db)

    navs_updated = 0
    navs_error: str | None = None
    try:
        navs_updated = fetch_and_cache_navs(db)
    except Exception as exc:
        navs_error = str(exc)
        log.warning("India NAV sync failed during global sync: %s", exc)

    equity_updated = 0
    try:
        equity_updated = fetch_india_equity_prices(db)
    except Exception as exc:
        log.warning("India equity price sync failed: %s", exc)

    take_snapshot(db)

    return {
        "prices_updated": len(prices),
        "tickers_updated": list(prices.keys()),
        "fx_rate_usd_inr": fx_rate,
        "navs_updated": navs_updated,
        "navs_error": navs_error,
        "equity_updated": equity_updated,
    }
