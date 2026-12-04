from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import NetWorthSnapshot
from app.services.networth import calculate_us_networth

router = APIRouter(prefix="/networth", tags=["networth"])


@router.get("/us")
def get_us_networth(db: Session = Depends(get_db)):
    return calculate_us_networth(db)


@router.get("/history")
def get_networth_history(days: int = 365, db: Session = Depends(get_db)):
    snapshots = (
        db.query(NetWorthSnapshot)
        .order_by(NetWorthSnapshot.date.asc())
        .limit(days)
        .all()
    )
    return [
        {
            "date": s.date,
            "total_usd": s.total_usd,
            "total_inr": s.total_inr,
            "us_total_usd": s.us_total_usd,
            "india_total_inr": s.india_total_inr,
            "assets_usd": s.assets_usd,
            "liabilities_usd": s.liabilities_usd,
        }
        for s in snapshots
    ]
