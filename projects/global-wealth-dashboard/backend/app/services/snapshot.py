"""Take a daily net worth snapshot — called after every sync."""

import logging
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.models import (
    IndiaEquityHolding, Liability, ManualAsset, MFHolding,
    NAVCache, NetWorthSnapshot, PriceCache, StockHolding,
)
from app.services.accrual import accrue_assets
from app.services.loans import amortize_liabilities
from app.services.fx import get_usd_to_inr

log = logging.getLogger(__name__)


def take_snapshot(db: Session) -> None:
    try:
        try:
            accrue_assets(db)
            amortize_liabilities(db)
        except Exception as exc:                     # a failed accrual must not block the snapshot
            log.warning("Asset accrual failed: %s", exc)
        fx = get_usd_to_inr(db) or 84.0
        today = datetime.now(timezone.utc).date().isoformat()

        # US stocks
        us_total_usd = 0.0
        for h in db.query(StockHolding).all():
            cache = db.query(PriceCache).filter(PriceCache.ticker == h.ticker).first()
            if cache:
                us_total_usd += h.quantity * cache.price_usd

        # India MF + equity
        nav_by_isin = {r.isin: r for r in db.query(NAVCache).all()}
        india_total_inr = 0.0
        for h in db.query(MFHolding).all():
            cached = nav_by_isin.get(h.isin) if h.isin else None
            nav = cached.nav_inr if cached else h.nav_inr
            if nav:
                india_total_inr += h.units * nav
        for h in db.query(IndiaEquityHolding).all():
            if h.price_inr:
                india_total_inr += h.quantity * h.price_inr

        # Manual assets
        assets_usd = 0.0
        for a in db.query(ManualAsset).all():
            assets_usd += a.value if a.currency == "USD" else a.value / fx

        # Liabilities
        liabilities_usd = 0.0
        for l in db.query(Liability).all():
            liabilities_usd += l.balance if l.currency == "USD" else l.balance / fx

        india_usd = india_total_inr / fx
        total_usd = round(us_total_usd + india_usd + assets_usd - liabilities_usd, 2)

        existing = db.query(NetWorthSnapshot).filter(NetWorthSnapshot.date == today).first()
        if existing:
            existing.total_usd = total_usd
            existing.total_inr = round(total_usd * fx, 2)
            existing.us_total_usd = round(us_total_usd, 2)
            existing.india_total_inr = round(india_total_inr, 2)
            existing.assets_usd = round(assets_usd, 2)
            existing.liabilities_usd = round(liabilities_usd, 2)
        else:
            db.add(NetWorthSnapshot(
                date=today,
                total_usd=total_usd,
                total_inr=round(total_usd * fx, 2),
                us_total_usd=round(us_total_usd, 2),
                india_total_inr=round(india_total_inr, 2),
                assets_usd=round(assets_usd, 2),
                liabilities_usd=round(liabilities_usd, 2),
            ))
        db.commit()
        log.info("Net worth snapshot saved: $%.0f on %s", total_usd, today)
    except Exception as exc:
        log.warning("Snapshot failed: %s", exc)
