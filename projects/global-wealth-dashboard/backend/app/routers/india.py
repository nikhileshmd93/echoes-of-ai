import logging
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import IndiaEquityHolding, MFHolding, NAVCache
from app.services.cdsl_parser import debug_cdsl_cas, parse_cdsl_cas
from app.services.india_networth import calculate_india_networth
from app.services.mfcentral_parser import parse_mfcentral_cas
from app.services.nav import fetch_and_cache_navs

log = logging.getLogger(__name__)
router = APIRouter(prefix="/india", tags=["india"])


@router.post("/import-cdsl-cas")
async def import_cdsl_cas(
    file: UploadFile = File(...),
    password: str = Form(default=""),
    db: Session = Depends(get_db),
):
    """
    Upload a CDSL CAS PDF (optionally password-protected).
    Only equity (demat) holdings are imported — MF holdings come from MF Central.
    """
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted.")

    raw = await file.read()
    if len(raw) < 1024:
        raise HTTPException(status_code=400, detail="File too small — not a valid PDF.")

    try:
        result = parse_cdsl_cas(raw, password=password or None)
    except Exception as exc:
        log.exception("CDSL parse error")
        raise HTTPException(status_code=422, detail=f"PDF parsing failed: {exc}") from exc

    eq_parsed = result["equity_holdings"]
    warnings = result["warnings"]

    if not eq_parsed:
        raise HTTPException(
            status_code=422,
            detail="No equity holdings found. " + " ".join(warnings),
        )

    now = datetime.now(timezone.utc)

    # Remove any leftover CDSL-source MF holdings from old imports
    db.query(MFHolding).filter(MFHolding.source == "cdsl_cas").delete()

    # Replace equity holdings
    db.query(IndiaEquityHolding).delete()
    for h in eq_parsed:
        db.add(IndiaEquityHolding(
            isin=h["isin"],
            security_name=h["security_name"],
            quantity=h["quantity"],
            price_inr=h.get("price_inr"),
            imported_at=now,
            updated_at=now,
        ))

    db.commit()

    return {
        "equity_holdings_imported": len(eq_parsed),
        "pages_scanned": result["pages_scanned"],
        "warnings": warnings,
    }


@router.post("/import-mfcentral-cas")
async def import_mfcentral_cas(
    file: UploadFile = File(...),
    password: str = Form(default=""),
    db: Session = Depends(get_db),
):
    """
    Upload an MF Central CAS Summary PDF.
    Replaces all MF holdings. NAV is taken directly from the PDF (authoritative
    source from CAMS/KFintech RTAs). AMFI refresh is run afterwards to update
    NAV for any funds that are present in AMFI's data.
    """
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted.")

    raw = await file.read()
    if len(raw) < 1024:
        raise HTTPException(status_code=400, detail="File too small — not a valid PDF.")

    try:
        result = parse_mfcentral_cas(raw, password=password or None)
    except Exception as exc:
        log.exception("MF Central parse error")
        raise HTTPException(status_code=422, detail=f"PDF parsing failed: {exc}") from exc

    mf_parsed = result["mf_holdings"]
    warnings = result["warnings"]

    if not mf_parsed:
        raise HTTPException(
            status_code=422,
            detail="No holdings found. " + " ".join(warnings),
        )

    now = datetime.now(timezone.utc)

    db.query(MFHolding).delete()
    for h in mf_parsed:
        db.add(MFHolding(
            scheme_name=h["scheme_name"],
            isin=h.get("isin"),
            folio_no=h.get("folio_no"),
            units=h["units"],
            avg_cost_inr=h.get("avg_cost_inr"),
            nav_inr=h.get("nav_inr"),
            nav_date=h.get("nav_date"),
            source="mfcentral",
            imported_at=now,
            updated_at=now,
        ))

    db.commit()

    # Run AMFI refresh to update NAVs for funds that are in AMFI's data.
    # Holdings with a PDF nav but no ISIN (e.g. arbitrage funds absent from
    # AMFI) are skipped by fetch_and_cache_navs, so their PDF NAV is preserved.
    navs_updated = 0
    try:
        navs_updated = fetch_and_cache_navs(db)
    except Exception as exc:
        log.warning("NAV refresh after MF Central import failed: %s", exc)
        warnings.append(f"NAV refresh failed: {exc}")

    return {
        "mf_holdings_imported": len(mf_parsed),
        "navs_updated": navs_updated,
        "pages_scanned": result["pages_scanned"],
        "warnings": warnings,
    }


@router.put("/mf/{holding_id}")
def update_mf_holding(
    holding_id: int,
    body: dict,
    db: Session = Depends(get_db),
):
    h = db.query(MFHolding).filter(MFHolding.id == holding_id).first()
    if not h:
        raise HTTPException(status_code=404, detail="MF holding not found")
    if "units" in body and body["units"] is not None:
        h.units = float(body["units"])
    if "avg_cost_inr" in body:
        h.avg_cost_inr = float(body["avg_cost_inr"]) if body["avg_cost_inr"] is not None else None
    if "nav_inr" in body:
        h.nav_inr = float(body["nav_inr"]) if body["nav_inr"] is not None else None
    db.commit()
    return {"ok": True}


@router.delete("/mf/{holding_id}")
def delete_mf_holding(holding_id: int, db: Session = Depends(get_db)):
    h = db.query(MFHolding).filter(MFHolding.id == holding_id).first()
    if not h:
        raise HTTPException(status_code=404, detail="MF holding not found")
    db.delete(h)
    db.commit()
    return {"ok": True}


@router.put("/equity/{holding_id}")
def update_equity_holding(
    holding_id: int,
    body: dict,
    db: Session = Depends(get_db),
):
    h = db.query(IndiaEquityHolding).filter(IndiaEquityHolding.id == holding_id).first()
    if not h:
        raise HTTPException(status_code=404, detail="Equity holding not found")
    if "quantity" in body and body["quantity"] is not None:
        h.quantity = float(body["quantity"])
    if "avg_cost_inr" in body:
        h.avg_cost_inr = float(body["avg_cost_inr"]) if body["avg_cost_inr"] is not None else None
    if "price_inr" in body:
        h.price_inr = float(body["price_inr"]) if body["price_inr"] is not None else None
    db.commit()
    return {"ok": True}


@router.delete("/equity/{holding_id}")
def delete_equity_holding(holding_id: int, db: Session = Depends(get_db)):
    h = db.query(IndiaEquityHolding).filter(IndiaEquityHolding.id == holding_id).first()
    if not h:
        raise HTTPException(status_code=404, detail="Equity holding not found")
    db.delete(h)
    db.commit()
    return {"ok": True}


@router.post("/sync-navs")
def sync_navs(db: Session = Depends(get_db)):
    """Manually trigger AMFI NAV refresh."""
    try:
        updated = fetch_and_cache_navs(db)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"NAV fetch failed: {exc}") from exc
    return {"navs_updated": updated}


@router.get("/networth")
def get_india_networth(db: Session = Depends(get_db)):
    return calculate_india_networth(db)


@router.post("/debug-pdf")
async def debug_pdf(
    file: UploadFile = File(...),
    password: str = Form(default=""),
):
    """Return per-page text + tables from the PDF — useful for diagnosing parse issues."""
    raw = await file.read()
    try:
        pages = debug_cdsl_cas(raw, password=password or None)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"pages": pages}


@router.delete("/holdings")
def clear_india_holdings(db: Session = Depends(get_db)):
    """Wipe all India holdings (useful for re-import)."""
    db.query(MFHolding).delete()
    db.query(IndiaEquityHolding).delete()
    db.query(NAVCache).delete()
    db.commit()
    return {"deleted": True}
