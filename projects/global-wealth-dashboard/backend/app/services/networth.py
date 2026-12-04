from sqlalchemy.orm import Session

from app.models import PriceCache, StockHolding
from app.services.fx import get_usd_to_inr


def calculate_us_networth(db: Session) -> dict:
    holdings = db.query(StockHolding).all()
    fx_rate = get_usd_to_inr(db)
    total_usd = 0.0
    breakdown = []

    for h in holdings:
        cache = db.query(PriceCache).filter(PriceCache.ticker == h.ticker).first()
        price_usd = cache.price_usd if cache else 0.0
        value_usd = h.quantity * price_usd
        total_usd += value_usd

        breakdown.append({
            "id": h.id,
            "ticker": h.ticker,
            "quantity": h.quantity,
            "avg_cost_usd": h.avg_cost_usd,
            "price_usd": price_usd,
            "value_usd": round(value_usd, 2),
            "value_inr": round(value_usd * fx_rate, 2) if fx_rate else None,
            "brokerage": h.brokerage,
            "account_type": h.account_type,
            "account_name": h.account_name,
            "is_rsu": h.is_rsu,
            "price_last_updated": cache.last_updated.isoformat() if cache else None,
        })

    return {
        "total_usd": round(total_usd, 2),
        "total_inr": round(total_usd * fx_rate, 2) if fx_rate else None,
        "fx_rate_usd_inr": fx_rate,
        "holdings": breakdown,
    }
