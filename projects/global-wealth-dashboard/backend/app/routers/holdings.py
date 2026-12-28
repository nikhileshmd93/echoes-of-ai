import csv
import io
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import ESPP_TICKER, AccountOverride, PriceCache, StockHolding
from app.services.espp_extract import EsppExtractError, extract_espp_balance
from app.services.fidelity_parser import _account_type as guess_account_type, parse_positions_csv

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


import re


def type_slug(label: str) -> str:
    """"Kids 529" -> "kids_529". Any bucket name is allowed; the dashboard builds its label/colour on the fly."""
    return re.sub(r"[^a-z0-9]+", "_", label.strip().lower()).strip("_")[:24]


class AccountTypeSet(BaseModel):
    account_name: str
    account_type: str   # any bucket name (e.g. "espp", "Kids 529"), or "auto" to go back to the importer's guess


@router.post("/account-type")
def set_account_type(data: AccountTypeSet, db: Session = Depends(get_db)):
    """Tag every holding in an account (e.g. "Stocks I" -> ESPP). Remembered for future imports."""
    name = data.account_name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="account_name is required")
    if data.account_type == "auto":
        db.query(AccountOverride).filter(AccountOverride.account_name == name).delete()
        new_type = guess_account_type(name)
    else:
        new_type = type_slug(data.account_type)
        if not new_type:
            raise HTTPException(status_code=400, detail="account_type must contain letters or digits (or be 'auto')")
        row = db.query(AccountOverride).filter(AccountOverride.account_name == name).first()
        if row:
            row.account_type = new_type
        else:
            db.add(AccountOverride(account_name=name, account_type=new_type))
    updated = (
        db.query(StockHolding).filter(StockHolding.account_name == name)
        .update({StockHolding.account_type: new_type}, synchronize_session=False)
    )
    db.commit()
    return {"account_name": name, "account_type": new_type, "holdings_updated": updated}


def _upsert_espp(db: Session, amount: float) -> None:
    """Keep the ESPP contributing balance as one $1.00-priced entry. amount <= 0 removes it."""
    now = datetime.now(timezone.utc)
    from app.models import EsppBalanceSnapshot
    day = now.date().isoformat()
    db.query(EsppBalanceSnapshot).filter(EsppBalanceSnapshot.on_date == day).delete()
    db.add(EsppBalanceSnapshot(on_date=day, amount_usd=max(amount, 0.0)))
    row = db.query(StockHolding).filter(StockHolding.ticker == ESPP_TICKER).first()
    if amount <= 0:
        if row:
            db.delete(row)
        db.commit()
        return
    if row:
        row.quantity = amount
        row.updated_at = now
    else:
        db.add(StockHolding(ticker=ESPP_TICKER, quantity=amount, avg_cost_usd=1.0, brokerage="fidelity",
                            account_type="espp", account_name="ESPP", is_rsu=False, created_at=now, updated_at=now))
    cache = db.query(PriceCache).filter(PriceCache.ticker == ESPP_TICKER).first()
    if cache:
        cache.price_usd, cache.last_updated = 1.0, now
    else:
        db.add(PriceCache(ticker=ESPP_TICKER, price_usd=1.0, last_updated=now))
    db.commit()


@router.post("/import-espp-statement")
def import_espp_statement(file: UploadFile = File(...), db: Session = Depends(get_db)):
    """
    Fidelity leaves the ESPP "contributing balance" out of the positions CSV. Upload a screenshot of the
    ESPP page (or the ESPP statement PDF) and the balance is read from it and kept in an "ESPP" group
    under All Positions. It survives CSV imports and is refreshed by uploading a newer screenshot.
    """
    raw = file.file.read()
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File is over 10 MB.")
    if len(raw) < 500:
        raise HTTPException(status_code=400, detail="That file looks empty.")
    media = file.content_type or ""
    if not media or media == "application/octet-stream":
        media = "application/pdf" if (file.filename or "").lower().endswith(".pdf") else "image/png"
    try:
        found = extract_espp_balance(raw, media, file.filename or "espp")
    except EsppExtractError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    _upsert_espp(db, found["amount_usd"])
    return found


@router.delete("/espp-balance")
def remove_espp_balance(db: Session = Depends(get_db)):
    _upsert_espp(db, 0)
    return {"amount_usd": 0}


@router.get("/investing-history")
def investing_history(db: Session = Depends(get_db)):
    """US import snapshots and the net amount added between consecutive uploads."""
    from app.services.contrib_history import US, history
    h = history(db, US)
    # added - withdrawn skips holdings whose cost is missing in one of the two files; a plain difference of totals would not
    return [{"date": e["date"], "invested": round(e["invested"], 2), "value": round(e["value"], 2),
             "net": None if e["added"] is None else round(e["added"] - (e["withdrawn"] or 0), 2)} for e in h]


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

    known_accounts = {n for (n,) in db.query(StockHolding.account_name).distinct() if n}

    # Replace holdings for all brokerages found in the file
    if brokerages:
        db.query(StockHolding).filter(
            StockHolding.brokerage.in_(brokerages), StockHolding.ticker != ESPP_TICKER
        ).delete(synchronize_session=False)

    overrides = {o.account_name: o.account_type for o in db.query(AccountOverride).all()}
    for h in parsed:
        db.add(StockHolding(
            ticker=h["ticker"],
            quantity=h["quantity"],
            avg_cost_usd=h.get("avg_cost_usd"),
            brokerage=h["brokerage"],
            account_type=overrides.get(h.get("account_name"), h["account_type"]),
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
        change = h.get("price_change_usd")
        prev = round(price - change, 6) if change is not None and price - change > 0 else None
        cached = db.query(PriceCache).filter(PriceCache.ticker == ticker).first()
        if cached:
            cached.price_usd = price
            if prev is not None:
                cached.prev_close_usd = prev
            cached.last_updated = now
        else:
            db.add(PriceCache(ticker=ticker, price_usd=price, prev_close_usd=prev, last_updated=now))
        prices_seeded += 1

    db.commit()

    from app.services.contrib_history import record_us, us_rows_from_parsed
    record_us(db, us_rows_from_parsed(parsed), now.date())

    # Accounts the dashboard has not seen before: surfaced so they can be classified right away
    overrides_now = {o.account_name: o.account_type for o in db.query(AccountOverride).all()}
    new_accounts: dict[str, dict] = {}
    for h in parsed:
        n = h.get("account_name")
        if not n or n in known_accounts:
            continue
        a = new_accounts.setdefault(n, {"account_name": n, "brokerage": h["brokerage"], "account_type": overrides_now.get(n, h["account_type"]), "holdings": 0, "value_usd": 0.0})
        a["holdings"] += 1
        a["value_usd"] = round(a["value_usd"] + h["quantity"] * (h.get("last_price_usd") or 0), 2)

    return {
        "new_accounts": sorted(new_accounts.values(), key=lambda a: -a["value_usd"]),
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
