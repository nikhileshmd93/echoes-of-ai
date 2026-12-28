from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import NetWorthSnapshot
from app.services.networth import calculate_us_networth
from app.services.snapshot import take_snapshot

router = APIRouter(prefix="/networth", tags=["networth"])


@router.get("/us")
def get_us_networth(db: Session = Depends(get_db)):
    return calculate_us_networth(db)


@router.get("/history")
def get_networth_history(days: int = 365, db: Session = Depends(get_db)):
    # Re-compute today's point from the live data (imports, edits and manual assets don't run a sync),
    # so the history and everything derived from it never lags behind the dashboard.
    take_snapshot(db)
    # the most recent `days` snapshots, oldest first (an ascending LIMIT would keep the oldest and drop today)
    snapshots = list(reversed(
        db.query(NetWorthSnapshot)
        .order_by(NetWorthSnapshot.date.desc())
        .limit(days)
        .all()
    ))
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
