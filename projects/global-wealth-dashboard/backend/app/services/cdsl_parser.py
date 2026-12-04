"""
CDSL CAS PDF parser.

The CDSL annual CAS contains two sections we care about:
  1. Demat equity holdings  — ISIN / Security Name / Qty / Rate / Value
  2. MF holdings summary    — Scheme Name / ISIN / Folio / Units / NAV / Invested / Valuation

Key insight: equity ISINs start with INE, MF ISINs start with INF.
We use this to distinguish table rows rather than relying on page keywords,
which vary across CDSL CAS versions.
"""

import logging
import os
import re
import tempfile
from typing import Optional

import pdfplumber

log = logging.getLogger(__name__)

_ISIN_RE = re.compile(r"\bIN[A-Z0-9]{10}\b")
_EQUITY_ISIN_RE = re.compile(r"\bINE[A-Z0-9]{10}\b")


# ── helpers ───────────────────────────────────────────────────────────────────

def _to_float(s: Optional[str]) -> Optional[float]:
    if not s:
        return None
    try:
        return float(re.sub(r"[,\s%₹]", "", str(s)))
    except (ValueError, TypeError):
        return None


def _is_isin(s: Optional[str]) -> bool:
    return bool(s and _ISIN_RE.fullmatch(s.strip()))


def _first_isin(row: list, prefix: str = "") -> Optional[str]:
    for cell in row:
        s = str(cell or "").strip()
        if _is_isin(s) and (not prefix or s.startswith(prefix)):
            return s
    return None


# ── section detectors ─────────────────────────────────────────────────────────

def _is_mf_summary_page(text: str) -> bool:
    tl = text.lower()
    return (
        "folio" in tl
        and "nav" in tl
        and ("unit" in tl or "balance" in tl)
        and ("valuation" in tl or "invested" in tl)
    )


def _is_mf_transaction_page(text: str) -> bool:
    tl = text.lower()
    return "transaction" in tl or "purchase" in tl or "redemption" in tl or "sip" in tl


# ── demat table parser ────────────────────────────────────────────────────────

def _detect_demat_col_map(header_row: list) -> dict:
    """
    Detect column positions from a CDSL demat table header row.
    CDSL columns: ISIN | Security | Current Bal | Frozen Bal | Pledge Bal |
                  Pledge Setup Bal | Free Bal | Market Price | Value (₹)
    """
    col_map: dict[str, int] = {}
    for i, cell in enumerate(header_row):
        c = str(cell or "").lower().replace("\n", " ")
        if "isin" in c and "isin" not in col_map:
            col_map["isin"] = i
        elif "security" in c or "scrip" in c or "description" in c:
            col_map["security"] = i
        elif "free" in c and "bal" in c:
            col_map["qty"] = i          # prefer free (unfrozen) balance
        elif ("current" in c and "bal" in c) and "qty" not in col_map:
            col_map["qty"] = i
        elif "market" in c and ("price" in c or "rate" in c):
            col_map["price"] = i
        elif ("value" in c or "₹" in c) and "price" not in c and "value" not in col_map:
            col_map["value"] = i
    return col_map


def _parse_demat_table(table: list[list]) -> list[dict]:
    """
    Extract equity holdings from a pdfplumber table.
    Uses header-aware column detection so price/qty aren't confused when
    the CDSL table has both 'Current Bal' and 'Free Bal' columns.
    Falls back to positional parsing if no header is found.
    """
    holdings: list[dict] = []
    col_map: dict = {}
    header_found = False

    for row in table:
        if not row:
            continue
        cells = [str(c or "").strip() for c in row]
        row_lower = " ".join(cells).lower()

        # Detect header row — CDSL demat header contains "isin" + ("price" or "market")
        if not header_found and "isin" in row_lower and ("price" in row_lower or "market" in row_lower or "value" in row_lower):
            col_map = _detect_demat_col_map(cells)
            header_found = True
            continue

        # Skip total / summary rows
        if any(w in row_lower for w in ("total", "grand", "sub-total", "portfolio value")):
            continue

        isin = _first_isin(cells, prefix="INE")
        if not isin:
            continue

        if header_found and col_map:
            # Header-aware extraction
            def _cell(key: str) -> str:
                idx = col_map.get(key)
                return cells[idx] if idx is not None and idx < len(cells) else ""

            security = _cell("security")
            qty = _to_float(_cell("qty"))
            price = _to_float(_cell("price"))
            if qty is None:
                # fallback: first number in row
                qty = next((v for c in cells if (v := _to_float(c)) and v > 0), 0.0)
        else:
            # No header detected — collect all distinct positive numbers
            # Skip duplicates (Current Bal = Free Bal) by deduplicating adjacent equals
            seen_vals: list[float] = []
            for cell in cells:
                v = _to_float(cell)
                if v is not None and v > 0 and (not seen_vals or v != seen_vals[-1]):
                    seen_vals.append(v)

            qty = seen_vals[0] if seen_vals else 0.0
            price = seen_vals[1] if len(seen_vals) > 1 else None

            security = ""
            for cell in cells:
                if cell == isin:
                    continue
                if _to_float(cell) is not None:
                    continue
                if len(cell) > 2:
                    security = cell
                    break

        if not qty or qty <= 0:
            continue

        # Clean up multi-line security names
        security = re.sub(r"\s+", " ", security.replace("\n", " ")).strip()

        holdings.append({
            "isin": isin,
            "security_name": security,
            "quantity": qty,
            "price_inr": price,
        })

    return holdings


def _parse_demat_text(text: str) -> list[dict]:
    """
    Fallback text parser for demat holdings.

    pdfplumber sometimes places each column on its own line, so we look for
    an INE ISIN and then scan the surrounding lines (window of 5) for numbers
    and a security name.
    """
    lines = [ln.strip() for ln in text.split("\n") if ln.strip()]
    holdings: list[dict] = []
    i = 0

    while i < len(lines):
        m = _EQUITY_ISIN_RE.search(lines[i])
        if not m:
            i += 1
            continue

        isin = m.group()

        # Collect numbers from this line + next 4 lines
        window = lines[i: i + 5]
        nums: list[float] = []
        for ln in window:
            for token in re.findall(r"[\d,]+\.?\d*", ln):
                clean = token.replace(",", "")
                try:
                    v = float(clean)
                    if v > 0:
                        nums.append(v)
                except ValueError:
                    pass

        # Security name: first non-ISIN, non-numeric line after the ISIN line
        name = ""
        for j in range(i + 1, min(i + 4, len(lines))):
            ln = lines[j]
            if _EQUITY_ISIN_RE.search(ln):
                break
            if _to_float(ln.replace(",", "")) is None and len(ln) > 3:
                name = ln
                break

        if nums:
            holdings.append({
                "isin": isin,
                "security_name": name,
                "quantity": nums[0],
                "price_inr": nums[1] if len(nums) > 1 else None,
            })

        i += 1

    return holdings


# ── MF summary table parser ───────────────────────────────────────────────────

def _detect_mf_col_map(header_row: list) -> dict:
    col_map: dict[str, int] = {}
    for i, cell in enumerate(header_row):
        c = str(cell or "").lower()
        if "scheme" in c and "scheme" not in col_map:
            col_map["scheme_name"] = i
        elif "isin" in c:
            col_map["isin"] = i
        elif "folio" in c:
            col_map["folio_no"] = i
        elif "arn" in c:
            col_map["arn"] = i
        elif ("unit" in c or "balance" in c or "closing" in c) and "units" not in col_map:
            col_map["units"] = i
        elif "nav" in c and "date" not in c and "nav" not in col_map:
            col_map["nav"] = i
        elif "invest" in c and "invested" not in col_map:
            col_map["invested"] = i
        elif "valuation" in c and "valuation" not in col_map:
            col_map["valuation"] = i
        elif ("p&l" in c or "unreali" in c or "gain" in c) and "pnl" not in col_map:
            col_map["pnl"] = i
    return col_map


def _parse_mf_table_chunk(
    table: list[list], col_map: dict, header_found: bool
) -> tuple[list[dict], dict, bool]:
    holdings: list[dict] = []

    for row in table:
        if not row:
            continue
        cells = [str(c or "").strip() for c in row]
        row_lower = " ".join(c.lower() for c in cells)

        if "folio" in row_lower and ("nav" in row_lower or "unit" in row_lower):
            new_map = _detect_mf_col_map(cells)
            if new_map:
                col_map = new_map
                header_found = True
            continue

        if not header_found:
            continue

        if not any(c for c in cells):
            continue
        if any(w in row_lower for w in ("total", "grand total", "sub-total")):
            continue

        def _get(key: str) -> str:
            idx = col_map.get(key)
            return cells[idx] if idx is not None and idx < len(cells) else ""

        units = _to_float(_get("units"))
        if not units or units <= 0:
            continue

        scheme_name = _get("scheme_name")
        isin_raw = _get("isin")
        folio_no = _get("folio_no")
        nav = _to_float(_get("nav"))
        invested = _to_float(_get("invested"))
        valuation = _to_float(_get("valuation"))
        isin = isin_raw.strip() if _is_isin(isin_raw) else None

        if not scheme_name and not isin:
            continue

        holdings.append({
            "scheme_name": scheme_name,
            "isin": isin,
            "folio_no": folio_no,
            "units": units,
            "nav_inr": nav,
            "invested_inr": invested,
            "valuation_inr": valuation,
            "avg_cost_inr": (invested / units) if invested and units else None,
        })

    return holdings, col_map, header_found


def _parse_mf_text_fallback(text: str) -> list[dict]:
    holdings: list[dict] = []
    lines = text.split("\n")
    i = 0
    while i < len(lines):
        m = _ISIN_RE.search(lines[i])
        if m:
            isin = m.group()
            combined = " ".join(lines[i: i + 3])
            nums = [float(n.replace(",", "")) for n in re.findall(r"[\d,]+\.?\d*", combined)
                    if float(n.replace(",", "")) > 0]
            scheme_name = lines[i][: m.start()].strip()
            units = nums[0] if nums else 0.0
            if units > 0:
                holdings.append({
                    "scheme_name": scheme_name,
                    "isin": isin,
                    "folio_no": None,
                    "units": units,
                    "nav_inr": nums[1] if len(nums) > 1 else None,
                    "invested_inr": nums[2] if len(nums) > 2 else None,
                    "valuation_inr": nums[3] if len(nums) > 3 else None,
                    "avg_cost_inr": None,
                })
            i += 3
            continue
        i += 1
    return holdings


# ── debug helper ──────────────────────────────────────────────────────────────

def debug_cdsl_cas(file_bytes: bytes, password: Optional[str] = None) -> list[dict]:
    """
    Return per-page debug info: page number, extracted text (first 500 chars),
    number of tables found, and raw table data.
    Useful for diagnosing parse failures.
    """
    tmp_path = None
    pages = []
    try:
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
            tmp.write(file_bytes)
            tmp_path = tmp.name

        kwargs: dict = {}
        if password:
            kwargs["password"] = password

        with pdfplumber.open(tmp_path, **kwargs) as pdf:
            for i, page in enumerate(pdf.pages):
                text = page.extract_text() or ""
                tables = page.extract_tables() or []
                pages.append({
                    "page": i + 1,
                    "has_equity_isin": bool(_EQUITY_ISIN_RE.search(text)),
                    "is_mf_summary": _is_mf_summary_page(text),
                    "is_mf_transaction": _is_mf_transaction_page(text),
                    "text_preview": text[:600],
                    "table_count": len(tables),
                    "tables": [
                        [[str(c or "") for c in row] for row in tbl]
                        for tbl in tables
                    ],
                })
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)
    return pages


# ── public entry point ────────────────────────────────────────────────────────

def parse_cdsl_cas(file_bytes: bytes, password: Optional[str] = None) -> dict:
    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
            tmp.write(file_bytes)
            tmp_path = tmp.name

        open_kwargs: dict = {}
        if password:
            open_kwargs["password"] = password

        all_equity: list[dict] = []
        all_mf: list[dict] = []
        warnings: list[str] = []
        pages_scanned = 0
        mf_col_map: dict = {}
        mf_header_found = False

        with pdfplumber.open(tmp_path, **open_kwargs) as pdf:
            pages_scanned = len(pdf.pages)
            log.info("CDSL parser: opened PDF with %d pages", pages_scanned)

            for page_num, page in enumerate(pdf.pages):
                text = page.extract_text() or ""
                tables = page.extract_tables() or []

                # ── demat equity ──────────────────────────────────────────────
                # CDSL CAS is a bilingual (English + Hindi) PDF. extract_text()
                # produces garbled Unicode that never contains clean ISINs, but
                # extract_tables() returns clean cell text. We therefore scan
                # ALL pages' tables for INE ISINs — no text-based page filter.
                for tbl in tables:
                    rows = _parse_demat_table(tbl)
                    if rows:
                        log.info("Page %d: demat table → %d rows", page_num + 1, len(rows))
                        all_equity.extend(rows)

                # Text fallback only when text is clean (non-garbled PDFs)
                if not any(all_equity) and _EQUITY_ISIN_RE.search(text):
                    rows = _parse_demat_text(text)
                    if rows:
                        log.info("Page %d: demat text fallback → %d rows", page_num + 1, len(rows))
                        all_equity.extend(rows)

                # ── MF summary ────────────────────────────────────────────────
                if _is_mf_summary_page(text) and not _is_mf_transaction_page(text):
                    for tbl in tables:
                        rows, mf_col_map, mf_header_found = _parse_mf_table_chunk(
                            tbl, mf_col_map, mf_header_found
                        )
                        if rows:
                            log.info("Page %d: MF table → %d rows", page_num + 1, len(rows))
                            all_mf.extend(rows)
                    if not tables and mf_header_found:
                        rows = _parse_mf_text_fallback(text)
                        log.info("Page %d: MF text fallback → %d rows", page_num + 1, len(rows))
                        all_mf.extend(rows)

        # ── deduplicate ───────────────────────────────────────────────────────
        seen_eq: set[str] = set()
        unique_equity = []
        for h in all_equity:
            if h["isin"] not in seen_eq:
                seen_eq.add(h["isin"])
                unique_equity.append(h)

        seen_mf: set[tuple] = set()
        unique_mf = []
        for h in all_mf:
            key = (h.get("folio_no") or "", h.get("isin") or "", h.get("scheme_name") or "")
            if key not in seen_mf:
                seen_mf.add(key)
                unique_mf.append(h)

        if not unique_equity:
            warnings.append("No demat equity holdings found — check PDF format or password.")
        if not unique_mf:
            warnings.append("No MF holdings summary found — check PDF format or password.")

        log.info("CDSL parse complete: %d equity, %d MF", len(unique_equity), len(unique_mf))
        return {
            "mf_holdings": unique_mf,
            "equity_holdings": unique_equity,
            "pages_scanned": pages_scanned,
            "warnings": warnings,
        }

    except Exception as exc:
        log.exception("CDSL parser failed: %s", exc)
        raise
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.unlink(tmp_path)
