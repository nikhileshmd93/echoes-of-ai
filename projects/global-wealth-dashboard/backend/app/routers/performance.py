from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import IndiaEquityHolding, MFHolding, NAVCache
from app.services import holding_perf
from app.services.nav import _normalize
from app.services.prices import _yf_ticker

router = APIRouter(prefix="/performance", tags=["performance"])


def _out(data: dict) -> dict:
    return {"series": [{"d": d, "c": c} for d, c in data["series"]], "info": data["info"]}


@router.get("/us/{ticker}")
def us(ticker: str):
    try:
        return _out(holding_perf.yahoo(_yf_ticker(ticker)))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Could not load price history: {e}")


@router.get("/india/equity/{holding_id}")
def india_equity(holding_id: int, db: Session = Depends(get_db)):
    h = db.query(IndiaEquityHolding).filter(IndiaEquityHolding.id == holding_id).first()
    if not h:
        raise HTTPException(status_code=404, detail="Holding not found")
    if not h.nse_symbol:
        raise HTTPException(status_code=404, detail="No exchange symbol known for this holding yet. Run Sync once.")
    sym = h.nse_symbol if "." in h.nse_symbol else f"{h.nse_symbol}.NS"
    try:
        return _out(holding_perf.yahoo(sym))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Could not load price history: {e}")


@router.get("/india/mf/{holding_id}")
def india_mf(holding_id: int, db: Session = Depends(get_db)):
    h = db.query(MFHolding).filter(MFHolding.id == holding_id).first()
    if not h:
        raise HTTPException(status_code=404, detail="Holding not found")
    isin = h.isin
    if not isin:   # MF Central files carry no ISIN: use the one an earlier NAV sync matched by name
        want = _normalize(h.scheme_name)
        isin = next((c.isin for c in db.query(NAVCache).all() if c.scheme_name and _normalize(c.scheme_name) == want), None)
    if not isin:
        raise HTTPException(status_code=404, detail="Scheme not matched to AMFI yet. Run Sync once.")
    try:
        return _out(holding_perf.mutual_fund(isin))
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"Could not load NAV history: {e}")
