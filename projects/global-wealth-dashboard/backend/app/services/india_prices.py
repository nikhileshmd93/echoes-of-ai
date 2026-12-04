"""
Fetch live NSE equity prices for India demat holdings.

NSE publishes a free ISIN→symbol mapping CSV daily:
  https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv

We resolve each holding's ISIN to its NSE ticker, then fetch the closing
price via yfinance (SYMBOL.NS). The resolved nse_symbol is persisted on
the holding so subsequent syncs skip the ISIN map download if NSE is slow.
"""

import csv
import io
import logging
from datetime import datetime, timezone

import httpx
import yfinance as yf
from sqlalchemy.orm import Session

from app.models import IndiaEquityHolding

log = logging.getLogger(__name__)

_NSE_EQUITY_URL = "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv"
_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
    "Accept": "text/html,application/xhtml+xml,*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": "https://www.nseindia.com/",
}


def _fetch_nse_isin_map() -> dict[str, str]:
    """Return {ISIN: NSE_SYMBOL} from NSE's public equity list CSV."""
    with httpx.Client(timeout=30, headers=_HEADERS, follow_redirects=True) as client:
        # NSE requires a valid session cookie — prime it by visiting the homepage first
        try:
            client.get("https://www.nseindia.com/", timeout=15)
        except Exception:
            pass
        resp = client.get(_NSE_EQUITY_URL)
        resp.raise_for_status()

    isin_map: dict[str, str] = {}
    text = resp.content.decode("utf-8-sig")  # strip BOM if present
    reader = csv.DictReader(io.StringIO(text))
    for row in reader:
        isin = (row.get("ISIN NUMBER") or "").strip()
        symbol = (row.get("SYMBOL") or "").strip()
        if isin and symbol:
            isin_map[isin] = symbol

    if len(isin_map) < 100:
        # Got a non-CSV response (HTML error/captcha) — treat as failure
        raise RuntimeError(f"NSE CSV returned only {len(isin_map)} entries — likely blocked")

    log.info("NSE ISIN map: %d entries", len(isin_map))
    return isin_map


def _search_nse_symbol(query: str, isin: str) -> str | None:
    """Search Yahoo Finance for an NSE-listed symbol matching query. Returns bare symbol (no .NS) or None."""
    try:
        results = yf.Search(query, max_results=5).quotes
        for r in results:
            sym = r.get("symbol", "")
            if sym.endswith(".NS"):
                symbol = sym[:-3]
                log.info("Resolved %s → %s via yfinance search (%r)", isin, symbol, query)
                return symbol
    except Exception as exc:
        log.debug("yfinance search failed for %r: %s", query, exc)
    return None


def fetch_india_equity_prices(db: Session) -> int:
    """
    Refresh price_inr for every IndiaEquityHolding via NSE/yfinance.

    - Downloads NSE's ISIN→symbol CSV to resolve tickers.
    - Falls back to the already-stored nse_symbol when the CSV fetch fails,
      so a transient NSE outage doesn't wipe out previously resolved symbols.
    - Returns the number of holdings successfully updated.
    """
    holdings = db.query(IndiaEquityHolding).all()
    if not holdings:
        return 0

    try:
        isin_map = _fetch_nse_isin_map()
    except Exception as exc:
        log.warning("NSE ISIN map fetch failed (%s) — using cached symbols", exc)
        isin_map = {}

    updated = 0
    now = datetime.now(timezone.utc)

    for h in holdings:
        symbol = isin_map.get(h.isin) or h.nse_symbol
        if not symbol:
            # Fallback 1: search yfinance by ISIN
            symbol = _search_nse_symbol(h.isin, h.isin)
        if not symbol:
            # Fallback 2: search by the first word of the security name (e.g. "WIPRO")
            first_word = h.security_name.split()[0]
            symbol = _search_nse_symbol(first_word, h.isin)
        if not symbol:
            log.warning("No NSE symbol for ISIN %s (%s)", h.isin, h.security_name)
            continue

        try:
            hist = yf.Ticker(f"{symbol}.NS").history(period="2d")
            if hist.empty:
                log.warning("No price data for %s.NS", symbol)
                continue
            price = float(hist["Close"].dropna().iloc[-1])
            h.price_inr = price
            h.nse_symbol = symbol  # persist for future syncs
            h.updated_at = now
            updated += 1
            log.debug("%s.NS → ₹%.2f", symbol, price)
        except Exception as exc:
            log.warning("Price fetch failed for %s.NS: %s", symbol, exc)

    db.commit()
    log.info("India equity prices updated: %d / %d", updated, len(holdings))
    return updated
