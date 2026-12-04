import csv
import io
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import PriceCache, StockHolding
from app.services.fidelity_parser import parse_positions_csv

router = APIRouter(prefix="/holdings", tags=["holdings"])


class HoldingCreate(BaseModel):
    ticker: str
    quantity: float
    avg_cost_usd: float | None = None
    brokerage: str
    account_type: str = "taxable"
    account_name: str | None = None
    is_rsu: bool = False


class HoldingUpdate(BaseModel):
    ticker: str | None = None
    quantity: float | None = None
    avg_cost_usd: float | None = None
    brokerage: str | None = None
    account_type: str | None = None
    manual_price_usd: float | None = None  # upserted into PriceCache; overrides market price


@router.get("/")
def list_holdings(db: Session = Depends(get_db)):
    return db.query(StockHolding).all()


@router.post("/", status_code=201)
def add_holding(data: HoldingCreate, db: Session = Depends(get_db)):
    holding = StockHolding(**data.model_dump())
    db.add(holding)
    db.commit()
    db.refresh(holding)
    return holding


@router.put("/{holding_id}")
def update_holding(holding_id: int, data: HoldingUpdate, db: Session = Depends(get_db)):
    holding = db.query(StockHolding).filter(StockHolding.id == holding_id).first()
    if not holding:
        raise HTTPException(status_code=404, detail="Holding not found")

    old_ticker = holding.ticker
    new_ticker = data.ticker.strip().upper() if data.ticker else old_ticker

    # Apply scalar field updates
    scalar_fields = data.model_dump(exclude_none=True, exclude={"manual_price_usd", "ticker"})
    for field, value in scalar_fields.items():
        setattr(holding, field, value)
    holding.ticker = new_ticker
    holding.updated_at = datetime.now(timezone.utc)

    # When ticker is renamed, carry the old price over so value doesn't disappear
    if new_ticker != old_ticker:
        old_cache = db.query(PriceCache).filter(PriceCache.ticker == old_ticker).first()
        new_cache = db.query(PriceCache).filter(PriceCache.ticker == new_ticker).first()
        if old_cache and not new_cache:
            db.add(PriceCache(ticker=new_ticker, price_usd=old_cache.price_usd,
                              last_updated=datetime.now(timezone.utc)))

    # Manual price override — upsert into PriceCache for the final ticker
    if data.manual_price_usd is not None:
        existing = db.query(PriceCache).filter(PriceCache.ticker == new_ticker).first()
        if existing:
            existing.price_usd = data.manual_price_usd
            existing.last_updated = datetime.now(timezone.utc)
        else:
            db.add(PriceCache(ticker=new_ticker, price_usd=data.manual_price_usd,
                              last_updated=datetime.now(timezone.utc)))

    db.commit()
    db.refresh(holding)
    return holding


@router.delete("/{holding_id}", status_code=204)
def delete_holding(holding_id: int, db: Session = Depends(get_db)):
    holding = db.query(StockHolding).filter(StockHolding.id == holding_id).first()
    if not holding:
        raise HTTPException(status_code=404, detail="Holding not found")
    db.delete(holding)
    db.commit()


@router.post("/import-positions")
async def import_positions(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """
    Upload a Fidelity Portfolio Positions CSV.
    Replaces all existing holdings for any brokerage detected in the file
    (typically fidelity + robinhood), then seeds PriceCache from the CSV's
    Last Price column so values are immediately visible.
    """
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV files are accepted.")

    raw = await file.read()
    result = parse_positions_csv(raw)

    parsed = result["holdings"]
    brokerages = result["brokerages_found"]
    warnings = result["warnings"]

    if not parsed:
        raise HTTPException(
            status_code=422,
            detail="No holdings found. " + " ".join(warnings),
        )

    now = datetime.now(timezone.utc)

    # Replace holdings for all brokerages found in the file
    if brokerages:
        db.query(StockHolding).filter(StockHolding.brokerage.in_(brokerages)).delete(
            synchronize_session=False
        )

    for h in parsed:
        db.add(StockHolding(
            ticker=h["ticker"],
            quantity=h["quantity"],
            avg_cost_usd=h.get("avg_cost_usd"),
            brokerage=h["brokerage"],
            account_type=h["account_type"],
            account_name=h.get("account_name"),
            is_rsu=h["is_rsu"],
            created_at=now,
            updated_at=now,
        ))

    # Seed PriceCache from CSV prices so the dashboard is immediately accurate.
    # Use a seen set — same ticker appears across multiple accounts, and the
    # session doesn't see uncommitted inserts, so without this we'd attempt to
    # INSERT the same ticker twice causing a UNIQUE constraint error.
    prices_seeded = 0
    seen_tickers: set[str] = set()
    for h in parsed:
        price = h.get("last_price_usd")
        ticker = h["ticker"]
        if not price or ticker in seen_tickers:
            continue
        seen_tickers.add(ticker)
        cached = db.query(PriceCache).filter(PriceCache.ticker == ticker).first()
        if cached:
            cached.price_usd = price
            cached.last_updated = now
        else:
            db.add(PriceCache(ticker=ticker, price_usd=price, last_updated=now))
        prices_seeded += 1

    db.commit()

    return {
        "holdings_imported": len(parsed),
        "brokerages": brokerages,
        "prices_seeded": prices_seeded,
        "rows_skipped": result["rows_skipped"],
        "skipped_details": result["skipped_details"],
        "total_value_csv": result["total_value_csv"],
        "warnings": warnings,
    }


@router.get("/export-csv")
def export_holdings_csv(db: Session = Depends(get_db)):
    holdings = db.query(StockHolding).order_by(StockHolding.brokerage, StockHolding.ticker).all()
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["Ticker", "Quantity", "Avg Cost (USD)", "Price (USD)", "Value (USD)", "Brokerage", "Account Type", "Account Name", "Is RSU"])
    for h in holdings:
        cache = db.query(PriceCache).filter(PriceCache.ticker == h.ticker).first()
        price = cache.price_usd if cache else 0.0
        w.writerow([
            h.ticker, h.quantity, h.avg_cost_usd or "",
            round(price, 4), round(h.quantity * price, 2),
            h.brokerage, h.account_type, h.account_name or "", h.is_rsu,
        ])
    out.seek(0)
    return StreamingResponse(
        iter([out.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=us_holdings.csv"},
    )
