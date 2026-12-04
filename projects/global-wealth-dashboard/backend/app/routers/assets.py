from datetime import datetime, timezone

import yfinance as yf
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import ManualAsset
from app.services.fx import get_usd_to_inr

router = APIRouter(prefix="/assets", tags=["assets"])

VALID_CATEGORIES = {"real_estate", "cash", "gold", "ppf", "epf", "nps", "other"}


class AssetCreate(BaseModel):
    category: str
    name: str
    currency: str = "INR"
    value: float
    quantity: float | None = None
    unit: str | None = None
    notes: str | None = None


class AssetUpdate(BaseModel):
    name: str | None = None
    value: float | None = None
    quantity: float | None = None
    unit: str | None = None
    notes: str | None = None


def _serialize(a: ManualAsset) -> dict:
    return {
        "id": a.id,
        "category": a.category,
        "name": a.name,
        "currency": a.currency,
        "value": a.value,
        "quantity": a.quantity,
        "unit": a.unit,
        "notes": a.notes,
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "updated_at": a.updated_at.isoformat() if a.updated_at else None,
    }


@router.get("/")
def list_assets(db: Session = Depends(get_db)):
    assets = db.query(ManualAsset).order_by(ManualAsset.category, ManualAsset.name).all()
    fx_rate = get_usd_to_inr(db)

    total_inr = 0.0
    total_usd = 0.0
    for a in assets:
        if a.currency == "INR":
            total_inr += a.value
            if fx_rate:
                total_usd += a.value / fx_rate
        else:
            total_usd += a.value
            if fx_rate:
                total_inr += a.value * fx_rate

    return {
        "assets": [_serialize(a) for a in assets],
        "total_inr": round(total_inr, 2),
        "total_usd": round(total_usd, 2) if fx_rate else None,
        "fx_rate_usd_inr": fx_rate,
    }


@router.post("/", status_code=201)
def create_asset(data: AssetCreate, db: Session = Depends(get_db)):
    if data.category not in VALID_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Invalid category. Choose from: {sorted(VALID_CATEGORIES)}")
    asset = ManualAsset(**data.model_dump())
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return _serialize(asset)


@router.put("/{asset_id}")
def update_asset(asset_id: int, data: AssetUpdate, db: Session = Depends(get_db)):
    asset = db.query(ManualAsset).filter(ManualAsset.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    for field, value in data.model_dump(exclude_none=True).items():
        setattr(asset, field, value)
    asset.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(asset)
    return _serialize(asset)


@router.get("/gold-price")
def get_gold_price(db: Session = Depends(get_db)):
    try:
        hist = yf.Ticker("GC=F").history(period="2d")
        if hist.empty:
            raise ValueError("empty")
        spot_usd_per_oz = float(hist["Close"].dropna().iloc[-1])
    except Exception:
        raise HTTPException(status_code=503, detail="Gold price unavailable — try again shortly")

    grams_per_oz = 31.1035
    price_22k_usd = (spot_usd_per_oz / grams_per_oz) * (22 / 24)

    fx_rate = get_usd_to_inr(db)
    price_22k_inr = round(price_22k_usd * fx_rate, 2) if fx_rate else None

    return {
        "carat": 22,
        "price_per_gram_usd": round(price_22k_usd, 4),
        "price_per_gram_inr": price_22k_inr,
        "spot_usd_per_oz": round(spot_usd_per_oz, 2),
    }


@router.delete("/{asset_id}", status_code=204)
def delete_asset(asset_id: int, db: Session = Depends(get_db)):
    asset = db.query(ManualAsset).filter(ManualAsset.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    db.delete(asset)
    db.commit()
