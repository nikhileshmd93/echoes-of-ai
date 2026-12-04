from datetime import datetime, timezone

import yfinance as yf
from sqlalchemy.orm import Session

from app.models import PriceCache, StockHolding

# Crypto tickers that Yahoo Finance requires in {SYMBOL}-USD format.
# Bare symbols (ETH, BTC) resolve to unrelated equities on Yahoo Finance.
_CRYPTO_TICKERS = {
    "BTC", "ETH", "SOL", "ADA", "DOGE", "XRP", "AVAX", "DOT", "MATIC",
    "LINK", "LTC", "BCH", "UNI", "ATOM", "ALGO", "XLM", "VET", "ETC",
    "TRUMP", "SHIB", "TON", "TRX", "DAI", "WBTC", "LEO", "FIL",
}


def _yf_ticker(ticker: str) -> str:
    """Map a stored ticker to its Yahoo Finance query symbol."""
    upper = ticker.upper()
    if upper in _CRYPTO_TICKERS:
        return f"{upper}-USD"
    # Yahoo Finance uses BRK-B not BRK.B for share classes
    if "." in ticker and not ticker.endswith((".NS", ".BO", ".BSE")):
        return ticker.replace(".", "-")
    return ticker


def fetch_and_cache_prices(db: Session) -> dict[str, float]:
    rows = db.query(StockHolding.ticker).distinct().all()
    tickers = [r.ticker for r in rows]
    if not tickers:
        return {}

    prices: dict[str, float] = {}
    for ticker in tickers:
        try:
            hist = yf.Ticker(_yf_ticker(ticker)).history(period="1d")
            if hist.empty:
                continue
            price = float(hist["Close"].iloc[-1])
            now = datetime.now(timezone.utc)

            cache = db.query(PriceCache).filter(PriceCache.ticker == ticker).first()
            if cache:
                cache.price_usd = price
                cache.last_updated = now
            else:
                db.add(PriceCache(ticker=ticker, price_usd=price, last_updated=now))
            prices[ticker] = price
        except Exception:
            pass

    db.commit()
    return prices


def get_cached_price(db: Session, ticker: str) -> float | None:
    cache = db.query(PriceCache).filter(PriceCache.ticker == ticker).first()
    return cache.price_usd if cache else None
