from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Liability
from app.services.fx import get_usd_to_inr
from app.services.loans import amortize_liabilities
from datetime import datetime, timezone

router = APIRouter(prefix="/liabilities", tags=["liabilities"])


class LiabilityCreate(BaseModel):
    name: str
    category: str
    currency: str = "USD"
    balance: float
    interest_rate: Optional[float] = None
    emi: Optional[float] = None
    notes: Optional[str] = None


class LiabilityUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    currency: Optional[str] = None
    balance: Optional[float] = None
    interest_rate: Optional[float] = None
    emi: Optional[float] = None
    notes: Optional[str] = None


def _serialize(l: Liability) -> dict:
    return {
        "id": l.id,
        "name": l.name,
        "category": l.category,
        "currency": l.currency,
        "balance": l.balance,
        "interest_rate": l.interest_rate,
        "emi": l.emi,
        "accrued_on": l.accrued_on,
        "notes": l.notes,
        "created_at": l.created_at.isoformat() if l.created_at else None,
        "updated_at": l.updated_at.isoformat() if l.updated_at else None,
    }


@router.get("/")
def list_liabilities(db: Session = Depends(get_db)):
    amortize_liabilities(db)
    items = db.query(Liability).order_by(Liability.created_at).all()
    fx = get_usd_to_inr(db)
    total_usd = sum(l.balance for l in items if l.currency == "USD")
    total_inr = sum(l.balance for l in items if l.currency == "INR")
    return {
        "liabilities": [_serialize(l) for l in items],
        "total_usd": total_usd,
        "total_inr": total_inr,
        "fx_rate_usd_inr": fx,
    }


@router.post("/")
def create_liability(body: LiabilityCreate, db: Session = Depends(get_db)):
    l = Liability(**body.model_dump(), accrued_on=datetime.now(timezone.utc).date().isoformat())
    db.add(l)
    db.commit()
    db.refresh(l)
    return _serialize(l)


@router.put("/{liability_id}")
def update_liability(liability_id: int, body: LiabilityUpdate, db: Session = Depends(get_db)):
    l = db.query(Liability).filter(Liability.id == liability_id).first()
    if not l:
        raise HTTPException(status_code=404, detail="Liability not found")
    for field, val in body.model_dump(exclude_none=True).items():
        setattr(l, field, val)
    if body.balance is not None or body.emi is not None:     # a stated balance (or a new EMI) restarts the schedule today
        l.accrued_on = datetime.now(timezone.utc).date().isoformat()
    db.commit()
    return _serialize(l)


@router.delete("/{liability_id}")
def delete_liability(liability_id: int, db: Session = Depends(get_db)):
    l = db.query(Liability).filter(Liability.id == liability_id).first()
    if not l:
        raise HTTPException(status_code=404, detail="Liability not found")
    db.delete(l)
    db.commit()
    return {"ok": True}
