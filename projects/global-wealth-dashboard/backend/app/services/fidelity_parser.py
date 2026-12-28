"""
Parse the Fidelity "Portfolio Positions" CSV export.

This single file covers all Fidelity accounts (taxable, IRA, Roth IRA, 401k, HSA)
plus any linked Robinhood accounts — Robinhood rows have UUID account numbers.

Rows skipped:
  - Money-market / cash positions (symbol ends with ** or ***)
  - Crypto pairs (symbol contains /)
  - Pending-activity placeholder rows
  - Fidelity Crypto® account (BTC/USD, ETH/USD — different asset class)
  - BROKERAGELINK rows (these duplicate positions already imported from the sub-account)

Rows included that a naive ticker-regex would miss:
  - CUSIPs (9-char uppercase alphanumeric) used in some 401k plans
  - No-symbol 401k rows (collective trust funds) — ticker synthesised from description
"""

import csv
import io
import logging
import re
from typing import Optional

log = logging.getLogger(__name__)

# Standard US tickers: 1-5 uppercase letters, optionally .A/.B (BRK.A)
_TICKER_RE = re.compile(r"^[A-Z]{1,5}(\.[A-Z])?$")
_SPACED_CLASS_RE = re.compile(r"^([A-Z]{1,5}) ([A-Z])$")
# CUSIP: 9-char uppercase alphanumeric (used in some 401k plans)
_CUSIP_RE = re.compile(r"^[A-Z0-9]{9}$")


def _classify_symbol(symbol: str) -> tuple[str, str]:
    """Return (kind, cleaned_symbol) where kind is 'ticker', 'cusip', 'empty', or 'invalid'."""
    s = symbol.strip()
    if not s:
        return "empty", s
    if "/" in s:
        # Crypto pair like BTC/USD — keep the base, drop the quote currency
        base = s.split("/")[0].strip()
        if _TICKER_RE.match(base):
            return "ticker", base
        return "invalid", s
    s = s.rstrip("*")                   # strip ** / *** suffix (money-market markers)
    if not s:
        return "invalid", s
    if _TICKER_RE.match(s):
        return "ticker", s
    # Share classes written with a space, e.g. Robinhood's "BRK A" / "BRK B" -> BRK.A / BRK.B
    m = _SPACED_CLASS_RE.match(s)
    if m:
        return "ticker", f"{m.group(1)}.{m.group(2)}"
    if _CUSIP_RE.match(s):
        return "cusip", s
    return "invalid", s


def _synthetic_ticker(description: str) -> str:
    """Generate a stable synthetic ticker for no-symbol 401k holdings."""
    clean = re.sub(r"[^A-Z0-9 ]", "", description.upper())
    parts = clean.split()[:4]
    return "_".join(parts)[:20]


def _parse_float(s: Optional[str]) -> Optional[float]:
    if not s:
        return None
    s = s.strip()
    if s in ("--", "N/A", ""):
        return None
    # strip $, +, commas, spaces, and trailing annotations like "/ BTC"
    s = re.sub(r"\s*/.*$", "", s)        # remove " / BTC" suffix
    s = re.sub(r"[$,+%\s]", "", s)       # remove currency/formatting
    try:
        return float(s)
    except ValueError:
        return None


def _account_type(name: str) -> str:
    n = name.upper()
    if "ESPP" in n or "EMPLOYEE STOCK PURCHASE" in n:
        return "espp"
    if "ROTH IRA" in n:
        return "roth_ira"
    if "IRA" in n:
        return "ira"
    if "401K" in n or "401(K)" in n:
        return "401k"
    if "HEALTH SAVINGS" in n or " HSA" in n:
        return "hsa"
    return "taxable"


def parse_positions_csv(file_bytes: bytes) -> dict:
    """
    Parse a Fidelity Portfolio Positions CSV export.

    Returns::
        {
            "holdings": [
                {ticker, quantity, avg_cost_usd, brokerage, account_type, is_rsu,
                 last_price_usd}
            ],
            "brokerages_found": ["fidelity", "robinhood"],
            "rows_skipped": int,
            "warnings": [str],
        }
    """
    text = file_bytes.decode("utf-8-sig", errors="replace")
    raw_reader = csv.DictReader(io.StringIO(text))
    # Normalize headers to Title Case so "Account number" and "Account Number" both work
    if raw_reader.fieldnames:
        raw_reader.fieldnames = [f.strip().title() for f in raw_reader.fieldnames]
    reader = raw_reader

    holdings: list[dict] = []
    warnings: list[str] = []
    skipped_details: list[str] = []
    brokerages_found: set[str] = set()
    total_value_csv = 0.0

    def skip(reason: str) -> None:
        skipped_details.append(reason)

    for row in reader:
        acct_num = (row.get("Account Number") or "").strip()
        acct_name = (row.get("Account Name") or "").strip()
        symbol = (row.get("Symbol") or "").strip()
        description = (row.get("Description") or "").strip()
        qty_str = (row.get("Quantity") or "").strip()
        price_str = (row.get("Last Price") or "").strip()
        price_change_str = (row.get("Last Price Change") or "").strip()
        current_value_str = (row.get("Current Value") or "").strip()
        avg_cost_str = (row.get("Average Cost Basis") or "").strip()
        cost_total_str = (row.get("Cost Basis Total") or "").strip()

        # Footer/disclaimer rows have no recognisable account number
        if not acct_num or not acct_name:
            continue

        is_robinhood = "-" in acct_num

        if "pending" in description.lower():
            skip(f"[{acct_name}] {symbol!r} — pending activity")
            continue

        # BROKERAGELINK is a sub-account roll-up; its positions are already captured
        # as individual holdings in the separate 401k stock-account row.
        if "brokeragelink" in description.lower():
            skip(f"[{acct_name}] BROKERAGELINK — skipped to avoid double-count")
            continue

        is_cash_row = symbol.strip().endswith("*")        # money-market / settlement sweep
        kind, symbol = _classify_symbol(symbol)

        if kind == "invalid":
            skip(f"[{acct_name}] {row.get('Symbol', '')!r} ({description!r}) — invalid symbol")
            continue

        acct_type = _account_type(acct_name)

        # No-symbol rows
        if kind == "empty":
            if not description:
                skip(f"[{acct_name}] (no symbol, no description) — skipped")
                continue
            if acct_type == "401k":
                # Collective trust fund: synthesise a ticker from the description
                symbol = _synthetic_ticker(description)
                log.debug("Synthetic ticker '%s' for 401k row '%s'", symbol, description)
            else:
                # Robinhood crypto: description is "{qty} {TICKER}" e.g. "176.980 DOGE"
                crypto_match = re.match(r"^[\d.]+\s+([A-Z]{2,10})$", description.strip())
                if crypto_match:
                    symbol = crypto_match.group(1)
                    log.debug("Crypto ticker '%s' from description '%s'", symbol, description)
                else:
                    skip(f"[{acct_name}] (no symbol) {description!r} — cannot parse ticker from description")
                    continue

        qty = _parse_float(qty_str)
        last_price = _parse_float(price_str)

        # Money-market / cash positions: Fidelity leaves Quantity blank and
        # stores the dollar value in Current Value. NAV is always $1.00.
        if not qty or qty <= 0:
            current_value = _parse_float(current_value_str)
            if current_value and current_value > 0:
                qty = current_value
                last_price = 1.0
            else:
                skip(f"[{acct_name}] {symbol!r} — zero/missing quantity ({qty_str!r})")
                continue

        brokerage = "robinhood" if is_robinhood else "fidelity"
        brokerages_found.add(brokerage)

        # Average cost: prefer the explicit column; fall back to total / qty
        avg_cost = _parse_float(avg_cost_str)
        if avg_cost is None:
            cost_total = _parse_float(cost_total_str)
            if cost_total and qty:
                avg_cost = round(cost_total / qty, 4)

        # last_price already set above (possibly overridden to 1.0 for money-market)

        current_value = _parse_float(current_value_str) or (qty * last_price if last_price else 0.0)

        # For fractional shares, Fidelity/Robinhood may truncate the displayed
        # quantity (e.g. BRK.A shows 0.001 but actual is ~0.00125). Back-calculate
        # the precise qty from Current Value so the dashboard matches the CSV total.
        if last_price and last_price > 0 and current_value and abs(qty * last_price - current_value) > 0.50:
            qty = round(current_value / last_price, 8)

        total_value_csv += current_value

        holdings.append({
            "ticker": symbol,
            "quantity": qty,
            "avg_cost_usd": avg_cost,
            "brokerage": brokerage,
            "account_type": acct_type,
            "account_name": acct_name,
            "is_rsu": False,
            "last_price_usd": last_price,
            "price_change_usd": None if is_cash_row else _parse_float(price_change_str),
            "description": description,
            "is_cash": is_cash_row,
        })


    rows_skipped = len(skipped_details)
    log.info(
        "Positions CSV parsed: %d holdings, %d skipped, brokerages=%s",
        len(holdings),
        rows_skipped,
        brokerages_found,
    )
    for detail in skipped_details:
        log.info("  SKIPPED: %s", detail)

    if not holdings:
        warnings.append("No valid holdings found — make sure this is a Fidelity Portfolio Positions CSV.")

    return {
        "holdings": holdings,
        "brokerages_found": sorted(brokerages_found),
        "rows_skipped": rows_skipped,
        "skipped_details": skipped_details,
        "total_value_csv": round(total_value_csv, 2),
        "warnings": warnings,
    }
