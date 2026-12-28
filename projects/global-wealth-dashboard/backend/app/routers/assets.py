from datetime import datetime, timezone

import json

import yfinance as yf
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import ManualAsset
from app.services.accrual import accrue_assets
from app.services.property_model import OFF, clean_overrides, estimate, load_params, new_params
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
    rate_pct: float | None = None       # effective annual rate; value grows daily
    auto_gold: bool = False             # value = grams x market price


class AssetUpdate(BaseModel):
    name: str | None = None
    value: float | None = None
    quantity: float | None = None
    unit: str | None = None
    notes: str | None = None
    rate_pct: float | None = None
    auto_gold: bool | None = None
    val_model: dict | None = None       # real estate estimate parameters; an empty dict switches it off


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
        "rate_pct": a.rate_pct,
        "auto_gold": bool(a.auto_gold),
        "val_model": load_params(a.val_model),
        "auto_value": a.category == "real_estate" and not (a.val_model and '"off"' in a.val_model),
        "estimate": estimate(load_params(a.val_model)) if a.category == "real_estate" else None,
        "accrued_on": a.accrued_on,
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "updated_at": a.updated_at.isoformat() if a.updated_at else None,
    }


@router.get("/")
def list_assets(db: Session = Depends(get_db)):
    accrue_assets(db)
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
    if data.auto_gold and not (data.category == "gold" and data.quantity):
        raise HTTPException(status_code=400, detail="Automatic gold pricing needs the gold category and a weight in grams.")
    if data.rate_pct is not None and not (0 <= data.rate_pct <= 100):
        raise HTTPException(status_code=400, detail="Interest rate must be between 0 and 100.")
    asset = ManualAsset(**data.model_dump(), accrued_on=datetime.now(timezone.utc).date().isoformat())
    db.add(asset)
    db.commit()
    if asset.auto_gold:
        accrue_assets(db)
    db.refresh(asset)
    return _serialize(asset)


@router.put("/{asset_id}")
def update_asset(asset_id: int, data: AssetUpdate, db: Session = Depends(get_db)):
    asset = db.query(ManualAsset).filter(ManualAsset.id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Asset not found")
    if data.rate_pct is not None and not (0 <= data.rate_pct <= 100):
        raise HTTPException(status_code=400, detail="Interest rate must be between 0 and 100.")
    for field, value in data.model_dump(exclude_none=True, exclude={"val_model"}).items():
        setattr(asset, field, value)
    today = datetime.now(timezone.utc).date()
    if "val_model" in data.model_fields_set:             # {} = switch the automatic value off; otherwise on, optionally tuned
        if asset.category != "real_estate":
            raise HTTPException(status_code=400, detail="Automatic value is only for real estate.")
        if not data.val_model and data.val_model is not None:
            asset.val_model = OFF
        else:
            asset.val_model = json.dumps(new_params(asset.value, today, asset.notes, clean_overrides(data.val_model or {})))
    elif data.value is not None and asset.category == "real_estate" and load_params(asset.val_model):
        keep = load_params(asset.val_model)               # a new stated value becomes the new anchor
        asset.val_model = json.dumps(new_params(asset.value, today, asset.notes, keep))
    if data.value is not None:                               # the user just stated today's value
        asset.accrued_on = datetime.now(timezone.utc).date().isoformat()
    asset.updated_at = datetime.now(timezone.utc)
    db.commit()
    if asset.auto_gold or asset.val_model:
        accrue_assets(db)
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
