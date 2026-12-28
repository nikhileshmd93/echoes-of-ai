"""Price / NAV history for one holding, for the expandable performance panel.

US stocks and India equities come from Yahoo Finance (the same source the price sync uses); mutual funds from
mfapi.in, a free public mirror of AMFI's NAV history. Only a public identifier (ticker, NSE symbol or AMFI scheme
code) is ever sent out, never quantities, costs or account names. Results are cached in memory for 30 minutes.
"""
import logging
import time
from datetime import datetime

import httpx
import yfinance as yf

from app.services.nav import AMFI_URL

log = logging.getLogger(__name__)

_TTL = 30 * 60
_cache: dict[str, tuple[float, dict]] = {}
_amfi_codes: tuple[float, dict[str, str]] | None = None
MAX_POINTS = 1300


def _cached(key: str, make):
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < _TTL:
        return hit[1]
    val = make()
    _cache[key] = (time.time(), val)
    return val


def _thin(points: list[tuple[str, float]]) -> list[tuple[str, float]]:
    if len(points) <= MAX_POINTS:
        return points
    step = len(points) / MAX_POINTS
    out = [points[int(i * step)] for i in range(MAX_POINTS)]
    out[-1] = points[-1]
    return out


def yahoo(symbol: str) -> dict:
    """Up to 5 years of daily closes plus a few public facts about the company."""
    def make():
        t = yf.Ticker(symbol)
        hist = t.history(period="5y", auto_adjust=False)
        closes = hist["Close"].dropna() if not hist.empty else hist
        if len(closes) == 0:
            raise ValueError(f"no price history for {symbol}")
        pts = _thin([(d.strftime("%Y-%m-%d"), float(c)) for d, c in closes.items()])
        info: dict = {}
        try:
            raw = t.info or {}
            for k_out, k_in in [("name", "longName"), ("sector", "sector"), ("industry", "industry"), ("pe", "trailingPE"),
                                ("market_cap", "marketCap"), ("dividend_yield", "dividendYield"), ("beta", "beta"),
                                ("exchange", "fullExchangeName"), ("currency", "currency")]:
                if raw.get(k_in) is not None:
                    info[k_out] = raw[k_in]
        except Exception as e:  # noqa: BLE001  info is best-effort
            log.debug("yahoo info failed for %s: %s", symbol, e)
        return {"series": pts, "info": info}
    return _cached(f"y:{symbol}", make)


def _amfi_code_map() -> dict[str, str]:
    global _amfi_codes
    if _amfi_codes and time.time() - _amfi_codes[0] < 12 * 3600:
        return _amfi_codes[1]
    with httpx.Client(timeout=30, follow_redirects=True) as c:
        r = c.get(AMFI_URL)
        r.raise_for_status()
    m: dict[str, str] = {}
    for line in r.text.splitlines():
        p = [x.strip() for x in line.split(";")]
        if len(p) >= 6 and p[0].isdigit():
            for isin in (p[1], p[2]):
                if isin and isin != "-":
                    m[isin] = p[0]
    _amfi_codes = (time.time(), m)
    return m


def mutual_fund(isin: str) -> dict:
    def make():
        code = _amfi_code_map().get(isin)
        if not code:
            raise ValueError("scheme not found in AMFI data")
        with httpx.Client(timeout=30) as c:
            r = c.get(f"https://api.mfapi.in/mf/{code}")
            r.raise_for_status()
            d = r.json()
        rows = []
        for x in d.get("data", []):
            try:
                rows.append((datetime.strptime(x["date"], "%d-%m-%Y").strftime("%Y-%m-%d"), float(x["nav"])))
            except (ValueError, KeyError):
                continue
        rows.sort()
        if not rows:
            raise ValueError("no NAV history")
        meta = d.get("meta") or {}
        info = {k: meta[k] for k in ("fund_house", "scheme_category", "scheme_type") if meta.get(k)}
        info["name"] = meta.get("scheme_name")
        return {"series": _thin(rows), "info": {k: v for k, v in info.items() if v}}
    return _cached(f"mf:{isin}", make)
