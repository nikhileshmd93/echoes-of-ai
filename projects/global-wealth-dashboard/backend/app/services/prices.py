from datetime import datetime, timezone

import yfinance as yf
from sqlalchemy.orm import Session

from app.models import ESPP_TICKER, PriceCache, StockHolding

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
    tickers = [r.ticker for r in rows if r.ticker != ESPP_TICKER]
    if not tickers:
        return {}

    prices: dict[str, float] = {}
    for ticker in tickers:
        try:
            # A few days of bars: the last is the latest price, the one before it is the previous close
            hist = yf.Ticker(_yf_ticker(ticker)).history(period="5d")
            closes = hist["Close"].dropna() if not hist.empty else hist
            if len(closes) == 0:
                continue
            price = float(closes.iloc[-1])
            prev = float(closes.iloc[-2]) if len(closes) >= 2 else None
            now = datetime.now(timezone.utc)

            cache = db.query(PriceCache).filter(PriceCache.ticker == ticker).first()
            if cache:
                cache.price_usd = price
                if prev is not None:
                    cache.prev_close_usd = prev
                cache.last_updated = now
            else:
                db.add(PriceCache(ticker=ticker, price_usd=price, prev_close_usd=prev, last_updated=now))
            prices[ticker] = price
        except Exception:
            pass

    db.commit()
    return prices


def get_cached_price(db: Session, ticker: str) -> float | None:
    cache = db.query(PriceCache).filter(PriceCache.ticker == ticker).first()
    return cache.price_usd if cache else None
