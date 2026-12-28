"""Exact mutual-fund numbers from the transactions in a detailed statement: returns, SIPs, monthly investing, tax."""
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.models import MFHolding, MFTransaction, NAVCache
from app.services.nav import _normalize
from app.services.returns import xirr

LTCG_EXEMPT = 125_000        # per year, equity funds (India, from FY2024-25)
STCG_RATE, LTCG_RATE = 0.20, 0.125
_NOT_EQUITY = ("debt", "liquid", "gilt", "bond", "money market", "overnight", "income", "duration", "floater", "credit risk", "banking & psu", "fixed")


def store(db: Session, txs: list[dict]) -> int:
    have = {(t.isin, t.date, round(t.amount_inr, 2), round(t.units, 3), t.kind) for t in db.query(MFTransaction).all()}
    added = 0
    for t in txs:
        key = (t["isin"], t["date"], round(t["amount_inr"], 2), round(t["units"], 3), t["kind"])
        if key in have:
            continue
        db.add(MFTransaction(**t))
        have.add(key)
        added += 1
    db.commit()
    return added


def _holdings_by_isin(db: Session) -> dict[str, MFHolding]:
    names = {_normalize(c.scheme_name): c.isin for c in db.query(NAVCache).all() if c.scheme_name}
    out: dict[str, MFHolding] = {}
    for h in db.query(MFHolding).all():
        isin = h.isin or names.get(_normalize(h.scheme_name))
        if isin:
            out[isin] = h
    return out


def _is_equity(name: str) -> bool:
    n = name.lower()
    return not any(k in n for k in _NOT_EQUITY)


def analytics(db: Session, today: date | None = None) -> dict | None:
    today = today or datetime.now(timezone.utc).date()
    rows = db.query(MFTransaction).order_by(MFTransaction.date).all()
    if not rows:
        return None
    held = _holdings_by_isin(db)
    by_fund: dict[str, list[MFTransaction]] = defaultdict(list)
    for r in rows:
        by_fund[r.isin].append(r)
    data_through = rows[-1].date
    first = rows[0].date

    funds, all_flows = [], []
    monthly: dict[str, float] = defaultdict(float)
    for r in rows:
        monthly[r.date[:7]] += r.amount_inr if r.kind == "buy" else -r.amount_inr

    st_gain = lt_gain = 0.0
    debt_gain = 0.0
    for isin, txs in by_fund.items():
        h = held.get(isin)
        name = txs[0].scheme_name
        buys = [t for t in txs if t.kind == "buy"]
        sells = [t for t in txs if t.kind == "sell"]
        bought = sum(t.units for t in buys)
        sold = sum(t.units for t in sells)
        units_now = h.units if h else None
        value = h.units * h.nav_inr if h and h.nav_inr else None
        # complete = the statement explains every unit held today, so returns from it are trustworthy
        complete = units_now is not None and abs((bought - sold) - units_now) <= max(0.5, units_now * 0.01)
        irr = None
        if complete and value:
            flows = [(date.fromisoformat(t.date), -t.amount_inr if t.kind == "buy" else t.amount_inr) for t in txs] + [(today, value)]
            r = xirr(flows)
            irr = round(r * 100, 2) if r is not None else None
            all_flows += flows[:-1]
            all_flows.append((today, value))

        sips = [t for t in buys if t.is_sip]
        sip = None
        if sips:
            last = sips[-1]
            sip = {"amount": round(last.amount_inr), "count": len(sips), "first": sips[0].date, "last": last.date}

        # unrealised gain split by holding period: units bought in the last year are short term (FIFO after sales)
        if h and h.nav_inr:
            lots = [[t.date, t.units, t.nav or h.nav_inr] for t in buys]
            to_sell = sold
            for lot in lots:
                take = min(lot[1], to_sell)
                lot[1] -= take
                to_sell -= take
            recent_cut = (today - timedelta(days=365)).isoformat()
            g_recent = sum(l[1] * (h.nav_inr - l[2]) for l in lots if l[0] > recent_cut and l[1] > 0)
            total_gain = value - (h.avg_cost_inr or 0) * h.units if h.avg_cost_inr else None
            g_old = (total_gain - g_recent) if total_gain is not None else 0.0
            if _is_equity(name):
                st_gain += g_recent
                lt_gain += g_old
            else:
                debt_gain += g_recent + g_old

        funds.append({"isin": isin, "scheme_name": name, "xirr_pct": irr, "complete": complete,
                      "invested": round(sum(t.amount_inr for t in buys) - sum(t.amount_inr for t in sells)),
                      "value": round(value) if value else None, "sip": sip,
                      "holding_id": h.id if h else None})

    total_irr = xirr(sorted(all_flows)) if len(all_flows) > 2 else None
    stale = (today - date.fromisoformat(data_through)).days > 60
    st_tax = max(st_gain, 0) * STCG_RATE
    lt_tax = max(lt_gain - LTCG_EXEMPT, 0) * LTCG_RATE
    return {
        "period": {"from": first, "to": data_through, "stale": stale},
        "xirr_pct": round(total_irr * 100, 2) if total_irr is not None else None,
        "funds_with_returns": sum(1 for f in funds if f["xirr_pct"] is not None),
        "funds_total": len(funds),
        "funds": sorted(funds, key=lambda f: -(f["value"] or 0)),
        "monthly": [{"month": k, "net": round(v)} for k, v in sorted(monthly.items())],
        "tax": {"short_term_gain": round(st_gain), "long_term_gain": round(lt_gain), "debt_gain": round(debt_gain),
                "stcg_tax": round(st_tax), "ltcg_tax": round(lt_tax), "total_tax": round(st_tax + lt_tax),
                "note": "Indicative, if every equity fund were sold today: 20% on gains held under a year, 12.5% above a ₹1.25 lakh yearly exemption on older gains. Debt funds are taxed at your income-tax slab and are listed separately."},
    }
