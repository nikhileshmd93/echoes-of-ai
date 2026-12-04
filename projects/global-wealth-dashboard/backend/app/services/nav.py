"""
Fetch daily MF NAVs from AMFI India.

AMFI publishes a free flat file every business day:
  https://www.amfiindia.com/spages/NAVAll.txt  (302 → portal.amfiindia.com)

Format (semicolon-separated):
  Scheme Code;ISIN Div Payout/IDCW;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date

For holdings imported from MF Central (which doesn't expose ISINs in the
summary view), we fuzzy-match scheme names against AMFI names and backfill
the resolved ISIN onto the MFHolding record so future refreshes are fast.
"""

import logging
import re
from datetime import datetime, timezone
from typing import Optional

import httpx
from sqlalchemy.orm import Session

from app.models import MFHolding, NAVCache

log = logging.getLogger(__name__)

AMFI_URL = "https://www.amfiindia.com/spages/NAVAll.txt"


# ── AMFI data fetch ────────────────────────────────────────────────────────────

def _fetch_amfi_nav_map() -> dict[str, tuple[str, float, str]]:
    """
    Download AMFI NAVAll.txt.
    Returns: isin → (scheme_name, nav_inr, nav_date)
    Both ISIN columns are indexed.
    """
    log.info("Fetching AMFI NAV data from %s", AMFI_URL)
    with httpx.Client(timeout=30, follow_redirects=True) as client:
        resp = client.get(AMFI_URL)
        resp.raise_for_status()

    nav_map: dict[str, tuple[str, float, str]] = {}

    for line in resp.text.splitlines():
        parts = line.strip().split(";")
        if len(parts) < 6:
            continue

        isin_div = parts[1].strip()
        isin_growth = parts[2].strip()
        scheme_name = parts[3].strip()
        nav_str = parts[4].strip()
        nav_date = parts[5].strip()

        try:
            nav = float(nav_str)
        except ValueError:
            continue

        if nav <= 0:
            continue

        entry = (scheme_name, nav, nav_date)
        if isin_div and isin_div != "-":
            nav_map[isin_div] = entry
        if isin_growth and isin_growth != "-":
            nav_map[isin_growth] = entry

    log.info("AMFI NAV map: %d ISINs", len(nav_map))
    return nav_map


# ── Fuzzy name matching ────────────────────────────────────────────────────────

def _normalize(s: str) -> str:
    """Lowercase, strip punctuation/newlines, collapse spaces."""
    # Strip parenthetical rename notes — PDFs include "(formerly X)" / "(Formerly known as X)"
    # but AMFI only uses the current name
    s = re.sub(r"\(formerly\b[^)]*\)", "", s, flags=re.IGNORECASE)
    s = re.sub(r"\(formerly known as[^)]*\)", "", s, flags=re.IGNORECASE)
    s = s.lower().replace("\n", " ")
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _jaccard(a: str, b: str) -> float:
    wa, wb = set(a.split()), set(b.split())
    if not wa or not wb:
        return 0.0
    return len(wa & wb) / len(wa | wb)


def _build_name_map(
    nav_map: dict[str, tuple[str, float, str]]
) -> dict[str, tuple[str, float, str]]:
    """
    Build normalized_scheme_name → (isin, nav, nav_date).
    Only the first ISIN per normalized name is kept (div/growth variants have
    the same NAV so it doesn't matter which ISIN we assign).
    """
    name_map: dict[str, tuple[str, float, str]] = {}
    for isin, (name, nav, nav_date) in nav_map.items():
        key = _normalize(name)
        if key not in name_map:
            name_map[key] = (isin, nav, nav_date)
    return name_map


def _find_best_match(
    scheme_name: str,
    name_map: dict[str, tuple[str, float, str]],
    threshold: float = 0.65,
) -> Optional[tuple[str, float, str]]:
    """
    Find (isin, nav, nav_date) for a scheme by fuzzy Jaccard matching.
    Returns None if no match scores above threshold.
    """
    normalized = _normalize(scheme_name)
    if not normalized:
        return None

    # Exact match first
    if normalized in name_map:
        return name_map[normalized]

    # Jaccard similarity — intentionally no prefix shortcut here because prefix
    # iteration returns the first dict entry (insertion order) that starts with
    # the query, which can be a completely different fund (e.g. a liquid fund
    # before an arbitrage fund in AMFI file order).
    best_score = 0.0
    best_entry: Optional[tuple[str, float, str]] = None
    for amfi_key, entry in name_map.items():
        score = _jaccard(normalized, amfi_key)
        if score > best_score:
            best_score = score
            best_entry = entry

    if best_score >= threshold:
        log.debug("Name match '%.0f%%' for '%s'", best_score * 100, scheme_name)
        return best_entry

    log.warning("No AMFI match (best=%.0f%%) for '%s'", best_score * 100, scheme_name)
    return None


# ── NAV cache upsert ───────────────────────────────────────────────────────────

def _upsert_nav(db: Session, isin: str, scheme_name: str, nav: float, nav_date: str, now: datetime) -> None:
    cached = db.query(NAVCache).filter(NAVCache.isin == isin).first()
    if cached:
        cached.nav_inr = nav
        cached.nav_date = nav_date
        cached.scheme_name = scheme_name
        cached.last_updated = now
    else:
        db.add(NAVCache(
            isin=isin,
            scheme_name=scheme_name,
            nav_inr=nav,
            nav_date=nav_date,
            last_updated=now,
        ))


# ── Public entry points ────────────────────────────────────────────────────────

def fetch_and_cache_navs(db: Session) -> int:
    """
    Refresh NAVCache for every MF holding.

    - Holdings with an ISIN: direct lookup.
    - Holdings without an ISIN (e.g. MF Central imports): fuzzy name match
      against AMFI data; resolved ISIN is written back to the holding record
      so subsequent refreshes are instant.

    Returns the number of ISINs updated.
    """
    all_holdings = db.query(MFHolding).all()
    if not all_holdings:
        log.info("No MF holdings to refresh")
        return 0

    nav_map = _fetch_amfi_nav_map()
    name_map = _build_name_map(nav_map)

    updated = 0
    now = datetime.now(timezone.utc)

    # Track ISINs processed in this call — SQLAlchemy queries don't see
    # uncommitted session-local inserts, so without this we'd attempt to
    # INSERT the same ISIN twice when multiple holdings resolve to the same
    # AMFI ISIN, triggering a UNIQUE constraint error.
    processed: set[str] = set()

    for holding in all_holdings:
        if holding.isin:
            isin = holding.isin
            if isin in processed:
                continue
            entry = nav_map.get(isin)
            if entry:
                scheme_name, nav, nav_date = entry
                _upsert_nav(db, isin, scheme_name, nav, nav_date, now)
                holding.nav_inr = nav
                holding.nav_date = nav_date
                processed.add(isin)
                updated += 1
            else:
                log.warning("ISIN %s not in AMFI data — trying name match", isin)
                # ISIN not in AMFI; fall through to name-based fuzzy match below
                result = _find_best_match(holding.scheme_name, name_map)
                if result:
                    _, nav, nav_date = result
                    holding.nav_inr = nav
                    holding.nav_date = nav_date
                    updated += 1
                    log.info("Name-matched NAV for '%s'", holding.scheme_name)
        else:
            # Slow path: resolve ISIN by scheme name
            result = _find_best_match(holding.scheme_name, name_map)
            if result:
                isin, nav, nav_date = result
                # Backfill ISIN and refresh NAV on the holding record
                holding.isin = isin
                holding.nav_inr = nav
                holding.nav_date = nav_date
                if isin not in processed:
                    scheme_name = nav_map[isin][0]
                    _upsert_nav(db, isin, scheme_name, nav, nav_date, now)
                    processed.add(isin)
                    updated += 1
                    log.info("Resolved ISIN %s for '%s'", isin, holding.scheme_name)
            else:
                log.warning("No AMFI match for '%s'", holding.scheme_name)

    db.commit()
    log.info("NAV cache updated: %d / %d holdings", updated, len(all_holdings))
    return updated
