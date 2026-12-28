from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import CashFlow, NetWorthSnapshot
from app.services import income, returns
from app.services.fx import get_usd_to_inr

router = APIRouter(tags=["insights"])


class CashFlowIn(BaseModel):
    date: str
    kind: Literal["deposit", "withdrawal"]
    amount: float = Field(gt=0)
    currency: Literal["USD", "INR"] = "USD"
    note: str | None = None


def _serialize(c: CashFlow) -> dict:
    return {"id": c.id, "date": c.date, "kind": c.kind, "amount": c.amount, "currency": c.currency,
            "amount_usd": round(c.amount_usd, 2), "note": c.note}


@router.get("/cashflows/")
def list_cashflows(db: Session = Depends(get_db)):
    rows = db.query(CashFlow).order_by(CashFlow.date.desc(), CashFlow.id.desc()).all()
    return [_serialize(c) for c in rows]


@router.post("/cashflows/", status_code=201)
def add_cashflow(body: CashFlowIn, db: Session = Depends(get_db)):
    try:
        day = date.fromisoformat(body.date)
    except ValueError:
        raise HTTPException(status_code=400, detail="Date must look like 2026-03-15.")
    if day > datetime.now(timezone.utc).date() + timedelta(days=1):
        raise HTTPException(status_code=400, detail="That date is in the future.")
    usd = body.amount
    if body.currency == "INR":
        fx = get_usd_to_inr(db)
        if not fx:
            raise HTTPException(status_code=409, detail="No USD/INR rate yet — sync prices first, or enter the amount in USD.")
        usd = body.amount / fx
    c = CashFlow(date=day.isoformat(), kind=body.kind, amount=body.amount, currency=body.currency,
                 amount_usd=usd, note=(body.note or "").strip() or None)
    db.add(c)
    db.commit()
    db.refresh(c)
    return _serialize(c)


@router.delete("/cashflows/{cid}", status_code=204)
def delete_cashflow(cid: int, db: Session = Depends(get_db)):
    c = db.get(CashFlow, cid)
    if not c:
        raise HTTPException(status_code=404, detail="Not found")
    db.delete(c)
    db.commit()


@router.get("/insights/returns")
def get_returns(days: int = 0, db: Session = Depends(get_db)):
    """Net worth change over the last `days` days (0 = everything recorded), split into contributions vs everything else."""
    snaps = db.query(NetWorthSnapshot).order_by(NetWorthSnapshot.date).all()
    if days > 0 and snaps:
        cutoff = (datetime.now(timezone.utc).date() - timedelta(days=days)).isoformat()
        earlier = [s for s in snaps if s.date <= cutoff]
        window = ([earlier[-1]] if earlier else [snaps[0]]) + [s for s in snaps if s.date > cutoff]
    else:
        window = snaps
    pairs = [(s.date, s.total_usd) for s in window]
    flows = [(c.date, c.amount_usd if c.kind == "deposit" else -c.amount_usd) for c in db.query(CashFlow).all()]
    out = returns.period_returns(pairs, flows)
    return {"snapshots": len(snaps), "result": out}


@router.get("/insights/income")
def get_income(db: Session = Depends(get_db)):
    return income.income_summary(db)


def _window(db: Session, days: int):
    snaps = db.query(NetWorthSnapshot).order_by(NetWorthSnapshot.date).all()
    if not snaps:
        return None, None
    cutoff = (datetime.now(timezone.utc).date() - timedelta(days=days)).isoformat()
    earlier = [s for s in snaps if s.date <= cutoff]
    return (earlier[-1] if earlier else snaps[0]), snaps[-1]


@router.get("/insights/benchmark")
def get_benchmark(days: int = 365, db: Session = Depends(get_db)):
    """Your net worth return next to the S&P 500 and the Nifty 50 over the same dates."""
    from app.services import holding_perf
    first, last = _window(db, days)
    if not first or first.date == last.date:
        return {"result": None}
    flows = [(c.date, c.amount_usd if c.kind == "deposit" else -c.amount_usd) for c in db.query(CashFlow).all()]
    mine = returns.period_returns([(first.date, first.total_usd), (last.date, last.total_usd)], flows)

    def idx(symbol: str, name: str):
        try:
            pts = holding_perf.yahoo(symbol)["series"]
        except Exception:  # noqa: BLE001
            return {"name": name, "pct": None}
        a = next((c for d, c in pts if d >= first.date), None)
        b = next((c for d, c in reversed(pts) if d <= last.date), None)
        return {"name": name, "pct": round((b / a - 1) * 100, 2) if a and b else None}

    return {"result": {"start_date": first.date, "end_date": last.date, "days": mine["days"] if mine else None,
                       "you_pct": mine["dietz_pct"] if mine else None,
                       "benchmarks": [idx("^GSPC", "S&P 500"), idx("^NSEI", "Nifty 50")]}}


@router.get("/insights/fx-effect")
def get_fx_effect(days: int = 365, db: Session = Depends(get_db)):
    """What the USD/INR move did to what you hold today: today's holdings valued at the old rate versus the current one."""
    first, last = _window(db, days)
    if not first or first.date == last.date or not (first.total_inr and first.total_usd and last.total_inr and last.total_usd):
        return {"result": None}
    fx0, fx1 = first.total_inr / first.total_usd, last.total_inr / last.total_usd
    india_inr, us_usd = last.india_total_inr or 0.0, last.us_total_usd or 0.0
    return {"result": {
        "start_date": first.date, "end_date": last.date, "usdinr_start": round(fx0, 2), "usdinr_end": round(fx1, 2),
        "rupee_change_pct": round((fx1 / fx0 - 1) * 100, 2),                    # positive = rupee weaker
        "india_usd_effect": round(india_inr * (1 / fx1 - 1 / fx0), 2),         # dollars gained/lost on India assets
        "us_inr_effect": round(us_usd * (fx1 - fx0), 2),                       # rupees gained/lost on US assets
        "india_inr": round(india_inr, 2), "us_usd": round(us_usd, 2),
    }}


@router.get("/insights/forecast")
def get_forecast(start: float, target: float, monthly: float | None = None, ret: float = 7.0, vol: float = 15.0, db: Session = Depends(get_db)):
    from app.services import forecast
    measured = forecast.measured_monthly_usd(db, get_usd_to_inr(db) or 0.0)
    if target <= 0 or not (-50 <= ret <= 30) or not (0 <= vol <= 60):
        raise HTTPException(status_code=400, detail="Check the target, return and volatility values.")
    use = monthly if monthly is not None else (measured["monthly_usd"] if measured else 0.0)
    out = forecast.simulate(start, target, use, ret, vol)
    return {**out, "monthly_used": round(use, 2), "measured": measured}


@router.post("/insights/digest")
def send_digest(db: Session = Depends(get_db)):
    """Build the weekly summary now, show it as a notification and keep it."""
    from app.services import digest
    return digest.send(db)


@router.get("/insights/digest")
def latest_digest():
    from app.services import digest
    return {"digest": digest.latest()}
