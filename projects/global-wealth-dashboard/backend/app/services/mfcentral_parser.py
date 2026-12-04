"""
MF Central CAS Summary PDF parser.

MF Central (mfcentral.com) generates a clean tabular Statement of Account
covering SoA (non-demat) MF holdings from CAMS + KFintech RTAs.

Typical column layout:
  Folio No. | Scheme Details | Invested Value | Balance Units | NAV Date | NAV | Market Value | Gain/Loss

The PDF is usually NOT password-protected.
"""

import logging
import os
import re
import tempfile
from typing import Optional

import pdfplumber

log = logging.getLogger(__name__)

_ISIN_RE = re.compile(r"\bIN[A-Z0-9]{10}\b")


def _to_float(s: Optional[str]) -> Optional[float]:
    if not s:
        return None
    try:
        return float(re.sub(r"[,\s%₹]", "", str(s)))
    except (ValueError, TypeError):
        return None


def _is_isin(s: Optional[str]) -> bool:
    return bool(s and _ISIN_RE.fullmatch(s.strip()))


def _detect_col_map(header_row: list) -> dict:
    col_map: dict[str, int] = {}
    for i, cell in enumerate(header_row):
        c = str(cell or "").lower().strip()
        if ("folio" in c) and "folio" not in col_map:
            col_map["folio_no"] = i
        elif ("scheme" in c or "fund" in c) and "scheme_name" not in col_map:
            col_map["scheme_name"] = i
        elif "isin" in c:
            col_map["isin"] = i
        elif ("balance" in c or ("unit" in c and "nav" not in c)) and "units" not in col_map:
            col_map["units"] = i
        elif "nav date" in c or ("nav" in c and "date" in c):
            col_map["nav_date"] = i
        elif "nav" in c and "date" not in c and "nav" not in col_map:
            col_map["nav"] = i
        elif ("invest" in c or "cost" in c) and "invested" not in col_map:
            col_map["invested"] = i
        elif ("market" in c or "value" in c or "current" in c) and "valuation" not in col_map:
            col_map["valuation"] = i
        elif ("gain" in c or "p&l" in c or "profit" in c) and "pnl" not in col_map:
            col_map["pnl"] = i
    return col_map


def _parse_table(table: list[list]) -> tuple[list[dict], bool]:
    """Parse a single table extracted by pdfplumber. Returns (holdings, found_header)."""
    holdings: list[dict] = []
    col_map: dict = {}
    header_found = False

    for row in table:
        if not row:
            continue
        cells = [str(c or "").strip() for c in row]
        row_lower = " ".join(c.lower() for c in cells)

        # Detect header row by presence of folio/scheme/units
        if not header_found and (
            ("folio" in row_lower or "scheme" in row_lower)
            and ("unit" in row_lower or "balance" in row_lower or "nav" in row_lower)
        ):
            col_map = _detect_col_map(cells)
            if col_map:
                header_found = True
            continue

        if not header_found or not col_map:
            continue

        # Skip total/blank/header-repeat rows
        if not any(c for c in cells):
            continue
        if any(w in row_lower for w in ("total", "grand total", "sub total", "sub-total")):
            continue

        def _get(key: str) -> str:
            idx = col_map.get(key)
            return cells[idx] if idx is not None and idx < len(cells) else ""

        units = _to_float(_get("units"))
        if not units or units <= 0:
            continue

        scheme_name = _get("scheme_name")
        folio_no = _get("folio_no")
        isin_raw = _get("isin")
        nav_raw = _get("nav")
        nav_date = _get("nav_date")
        invested_raw = _get("invested")
        valuation_raw = _get("valuation")

        # ISIN might be embedded in the scheme_name cell if no dedicated column
        isin = isin_raw.strip() if _is_isin(isin_raw) else None
        if not isin:
            m = _ISIN_RE.search(scheme_name)
            if m:
                isin = m.group()
                scheme_name = scheme_name[: m.start()].strip()

        invested = _to_float(invested_raw)
        nav = _to_float(nav_raw)
        valuation = _to_float(valuation_raw)
        avg_cost = (invested / units) if invested and units else None

        if not scheme_name and not isin:
            continue

        holdings.append({
            "scheme_name": scheme_name,
            "isin": isin,
            "folio_no": folio_no or None,
            "units": units,
            "nav_inr": nav,
            "nav_date": nav_date or None,
            "invested_inr": invested,
            "valuation_inr": valuation,
            "avg_cost_inr": avg_cost,
        })

    return holdings, header_found


def parse_mfcentral_cas(file_bytes: bytes, password: Optional[str] = None) -> dict:
    """
    Parse an MF Central CAS Summary PDF.

    Returns::
        {
            "mf_holdings": [{scheme_name, isin, folio_no, units, nav_inr,
                             nav_date, invested_inr, valuation_inr, avg_cost_inr}],
            "pages_scanned": int,
            "warnings": [str],
        }
    """
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
            tmp.write(file_bytes)
            tmp_path = tmp.name

        open_kwargs: dict = {}
        if password:
            open_kwargs["password"] = password

        all_holdings: list[dict] = []
        warnings: list[str] = []
        pages_scanned = 0

        with pdfplumber.open(tmp_path, **open_kwargs) as pdf:
            pages_scanned = len(pdf.pages)
            log.info("MF Central parser: opened PDF with %d pages", pages_scanned)

            for page_num, page in enumerate(pdf.pages):
                tables = page.extract_tables()
                for tbl in tables:
                    rows, found = _parse_table(tbl)
                    if rows:
                        log.info("Page %d: MF Central table → %d rows", page_num + 1, len(rows))
                        all_holdings.extend(rows)

        # Deduplicate by (folio_no, isin, scheme_name)
        seen: set[tuple] = set()
        unique: list[dict] = []
        for h in all_holdings:
            key = (h.get("folio_no") or "", h.get("isin") or "", h.get("scheme_name") or "")
            if key not in seen:
                seen.add(key)
                unique.append(h)

        if not unique:
            warnings.append("No MF holdings found — check PDF format.")

        log.info("MF Central parse complete: %d holdings", len(unique))
        return {
            "mf_holdings": unique,
            "pages_scanned": pages_scanned,
            "warnings": warnings,
        }

    except Exception as exc:
        log.exception("MF Central parser failed: %s", exc)
        raise
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)
