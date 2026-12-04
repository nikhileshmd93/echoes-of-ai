from sqlalchemy.orm import Session

from app.models import IndiaEquityHolding, MFHolding, NAVCache
from app.services.fx import get_usd_to_inr


def calculate_india_networth(db: Session) -> dict:
    fx_rate = get_usd_to_inr(db)

    # ── MF holdings ──
    mf_holdings = db.query(MFHolding).all()

    # Pre-fetch all NAVCache entries to avoid N+1 queries
    nav_by_isin = {r.isin: r for r in db.query(NAVCache).all()}

    mf_total_inr = 0.0
    mf_breakdown = []

    for h in mf_holdings:
        # NAVCache (updated from AMFI) takes precedence over PDF NAV when
        # available — it's more current. Fall back to the PDF-stored nav_inr
        # for funds absent from AMFI (e.g. arbitrage funds).
        cached = nav_by_isin.get(h.isin) if h.isin else None
        if cached:
            nav_inr = cached.nav_inr
            nav_date = cached.nav_date
        else:
            nav_inr = h.nav_inr
            nav_date = h.nav_date

        value_inr = round(h.units * nav_inr, 2) if nav_inr else None
        if value_inr:
            mf_total_inr += value_inr

        cost_inr = round(h.avg_cost_inr * h.units, 2) if h.avg_cost_inr else None
        pnl_inr = round(value_inr - cost_inr, 2) if (value_inr and cost_inr) else None

        mf_breakdown.append({
            "id": h.id,
            "scheme_name": h.scheme_name,
            "isin": h.isin,
            "folio_no": h.folio_no,
            "units": h.units,
            "nav_inr": nav_inr,
            "nav_date": nav_date,
            "value_inr": value_inr,
            "value_usd": round(value_inr / fx_rate, 2) if (value_inr and fx_rate) else None,
            "avg_cost_inr": h.avg_cost_inr,
            "cost_inr": cost_inr,
            "pnl_inr": pnl_inr,
            "source": h.source,
            "imported_at": h.imported_at.isoformat() if h.imported_at else None,
        })

    # ── India equity holdings ──
    eq_holdings = db.query(IndiaEquityHolding).all()
    eq_total_inr = 0.0
    eq_breakdown = []

    for h in eq_holdings:
        price_inr = h.price_inr
        value_inr = round(h.quantity * price_inr, 2) if price_inr else None
        if value_inr:
            eq_total_inr += value_inr

        cost_inr = round(h.avg_cost_inr * h.quantity, 2) if h.avg_cost_inr else None
        pnl_inr = round(value_inr - cost_inr, 2) if (value_inr and cost_inr) else None

        eq_breakdown.append({
            "id": h.id,
            "isin": h.isin,
            "security_name": h.security_name,
            "quantity": h.quantity,
            "price_inr": price_inr,
            "value_inr": value_inr,
            "value_usd": round(value_inr / fx_rate, 2) if (value_inr and fx_rate) else None,
            "avg_cost_inr": h.avg_cost_inr,
            "cost_inr": cost_inr,
            "pnl_inr": pnl_inr,
            "imported_at": h.imported_at.isoformat() if h.imported_at else None,
        })

    total_inr = round(mf_total_inr + eq_total_inr, 2)

    mf_imported_at = max(
        (h.imported_at for h in mf_holdings if h.imported_at), default=None
    )
    eq_imported_at = max(
        (h.imported_at for h in eq_holdings if h.imported_at), default=None
    )

    return {
        "mf_total_inr": round(mf_total_inr, 2),
        "equity_total_inr": round(eq_total_inr, 2),
        "total_inr": total_inr,
        "total_usd": round(total_inr / fx_rate, 2) if fx_rate else None,
        "fx_rate_usd_inr": fx_rate,
        "last_mf_imported_at": mf_imported_at.isoformat() if mf_imported_at else None,
        "last_equity_imported_at": eq_imported_at.isoformat() if eq_imported_at else None,
        "mf_holdings": mf_breakdown,
        "equity_holdings": eq_breakdown,
    }
