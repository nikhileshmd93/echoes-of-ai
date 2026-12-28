"""Import history and the monthly-investing estimate derived from it (India mutual funds and US holdings).

A statement only shows what is held *now*, and each import replaces the holdings. So every import is also saved as
a snapshot. The rise in "invested" (cost basis) between two imports is what was put in during that gap (SIPs, lump
sums, vests, reinvested dividends); a fall is money taken out.
"""
import os
from datetime import date, datetime, timezone

from sqlalchemy.orm import Session

from app.models import MFHolding, MFImportSnapshot, StockHolding, USImportSnapshot, ESPP_TICKER

MF = {"model": MFImportSnapshot, "cur": "₹", "key": lambda r: f"{r.isin or r.scheme_name}|{r.folio_no or ''}",
      "name": lambda r: r.scheme_name, "inv": "invested_inr", "val": "value_inr", "what": "mutual fund"}
US = {"model": USImportSnapshot, "cur": "$", "key": lambda r: f"{r.account_name or ''}|{r.ticker}",
      "name": lambda r: r.ticker, "inv": "invested_usd", "val": "value_usd", "what": "US"}


def _day(on: date | None) -> str:
    return (on or datetime.now(timezone.utc).date()).isoformat()


def record_mf(db: Session, rows: list[dict], on: date | None = None) -> None:
    """rows: {scheme_name, isin, folio_no, units, invested_inr, value_inr}. A same-day import replaces the earlier one."""
    day = _day(on)
    db.query(MFImportSnapshot).filter(MFImportSnapshot.imported_on == day).delete()
    for r in rows:
        db.add(MFImportSnapshot(imported_on=day, scheme_name=r["scheme_name"], isin=r.get("isin"), folio_no=r.get("folio_no"),
                                units=r["units"], invested_inr=r.get("invested_inr"), value_inr=r.get("value_inr")))
    db.commit()


def record_us(db: Session, rows: list[dict], on: date | None = None) -> None:
    """rows: {ticker, account_name, quantity, invested_usd, value_usd}; cash rows are left out."""
    day = _day(on)
    db.query(USImportSnapshot).filter(USImportSnapshot.imported_on == day).delete()
    for r in rows:
        db.add(USImportSnapshot(imported_on=day, account_name=r.get("account_name"), ticker=r["ticker"], quantity=r["quantity"],
                                invested_usd=r.get("invested_usd"), value_usd=r.get("value_usd")))
    db.commit()


def us_rows_from_parsed(parsed: list[dict]) -> list[dict]:
    out = []
    for h in parsed:
        if h.get("is_cash") or h["ticker"] == ESPP_TICKER or not h.get("quantity"):
            continue
        cost = h.get("avg_cost_usd")
        price = h.get("last_price_usd")
        out.append({"ticker": h["ticker"], "account_name": h.get("account_name"), "quantity": h["quantity"],
                    "invested_usd": h["quantity"] * cost if cost else None, "value_usd": h["quantity"] * price if price else None})
    return out


def seed_from_current(db: Session) -> None:
    """First run after an upgrade: start each history from the holdings already stored."""
    if not db.query(MFImportSnapshot).first():
        rows = db.query(MFHolding).all()
        if rows:
            day = max((h.imported_at for h in rows if h.imported_at), default=datetime.now(timezone.utc)).date()
            record_mf(db, [{"scheme_name": h.scheme_name, "isin": h.isin, "folio_no": h.folio_no, "units": h.units,
                            "invested_inr": h.avg_cost_inr * h.units if h.avg_cost_inr else None,
                            "value_inr": h.nav_inr * h.units if h.nav_inr else None} for h in rows], day)


def history(db: Session, cfg: dict) -> list[dict]:
    M = cfg["model"]
    rows = db.query(M).order_by(M.imported_on).all()
    by_day: dict[str, list] = {}
    for r in rows:
        by_day.setdefault(r.imported_on, []).append(r)
    inv = lambda r: getattr(r, cfg["inv"])
    val = lambda r: getattr(r, cfg["val"])
    out, prev = [], None
    for day, rs in by_day.items():
        cur = {cfg["key"](r): r for r in rs}
        e = {"date": day, "invested": sum(inv(r) or 0 for r in rs), "value": sum(val(r) or 0 for r in rs),
             "added": None, "withdrawn": None, "new": []}
        if prev is not None:
            added = withdrawn = 0.0
            for k, r in cur.items():
                if k not in prev:
                    e["new"].append(cfg["name"](r))
                    d = inv(r) or 0
                elif inv(r) is None or inv(prev[k]) is None:
                    continue                      # cost missing in one of the two files: no honest difference
                else:
                    d = inv(r) - inv(prev[k])
                if d > 0:
                    added += d
                else:
                    withdrawn -= d
            for k, r in prev.items():
                if k not in cur:
                    withdrawn += inv(r) or 0
            e.update(added=added, withdrawn=withdrawn)
        out.append(e)
        prev = cur
    return out


def summary_lines(db: Session, cfg: dict) -> list[str]:
    h = history(db, cfg)
    c = cfg["cur"]
    if not h:
        return ["  (no imports recorded yet)"]
    lines = []
    for e in h:
        move = "" if e["added"] is None else f" | since previous import: +{c}{e['added']:,.0f} added" + (f", {c}{e['withdrawn']:,.0f} withdrawn" if e["withdrawn"] else "")
        lines.append(f"  {e['date']}: invested {c}{e['invested']:,.0f}, value {c}{e['value']:,.0f}{move}")
    if len(h) >= 2:
        d0, d1 = datetime.fromisoformat(h[0]["date"]), datetime.fromisoformat(h[-1]["date"])
        span = max((d1 - d0).days, 1)
        # added - withdrawn skips holdings whose cost is missing in one of two files; a difference of totals would count them as withdrawn
        net = sum((e["added"] or 0) - (e["withdrawn"] or 0) for e in h[1:])
        lines.append(f"  NET investing over {span} days ({len(h)} imports): {c}{net:,.0f} in total, about {c}{net / span * 30.4:,.0f} per month. "
                     f"Use this net figure for \"how much do I invest per month\". The per-import 'added' and 'withdrawn' amounts are gross: "
                     f"a switch from one holding to another, or a sale followed by a purchase, appears as both, so do not add them up as monthly investing. "
                     f"Invested = cost basis, so it also includes share vests and reinvested dividends. Gaps between imports are uneven, so monthly figures are averages.")
        if cfg is US:
            lines += _us_account_lines(db, span)
        if cfg is MF:
            lines += _mf_sip_lines(db, span, net)
    else:
        lines.append("  Only one import so far, so a monthly figure cannot be worked out yet; it needs at least two uploads on different dates.")
    return lines


# Accounts that fill up by themselves (RSU vests), so their cost-basis growth is not money the user paid in.
RSU_ACCOUNTS = {a.strip().lower() for a in os.getenv("RSU_ACCOUNTS", "").split(",") if a.strip()}   # e.g. RSU_ACCOUNTS="Stocks I,Stocks II" in .env


def _reinvested_dividends_per_month(db: Session, exclude: set[str]) -> dict[str, float]:
    """Estimated dividends reinvested per month by account (dividend reinvestment is on), from trailing-12-month payouts."""
    from app.models import DividendCache
    dps = {d.ticker: d.annual_dps or 0.0 for d in db.query(DividendCache).all()}
    out: dict[str, float] = {}
    for h in db.query(StockHolding).all():
        a = (h.account_name or "?")
        if a.lower() in exclude or not h.quantity:
            continue
        out[a] = out.get(a, 0.0) + h.quantity * dps.get(h.ticker, 0.0) / 12
    return out


def _mf_sip_lines(db: Session, span_days: int, net: float) -> list[str]:
    """The regular monthly SIP total, which is the better answer to 'how much do I invest per month' than an average over uneven gaps."""
    from app.services.mf_snapshot_returns import snapshot_analytics
    r = snapshot_analytics(db)
    sips = [(f["scheme_name"], f["sip"]) for f in (r["funds"] if r else []) if f["sip"] and f["held_now"] and f["sip"]["amount"] >= 1000]
    if not sips:
        return []
    total = sum(x["amount"] for _, x in sips)
    items = "; ".join(f"{n[:34]} ₹{x['amount']:,.0f}" for n, x in sorted(sips, key=lambda t: -t[1]["amount"]))
    return [f"  REGULAR MONTHLY SIPs (from the purchase made at each upload): about ₹{total:,.0f} per month in total: {items}. "
            f"This is the user's actual monthly investing run-rate; answer with about ₹{total:,.0f} a month. "
            f"The plain average over the whole period (₹{net / span_days * 30.4:,.0f}/month) is lower only because the statement window includes a month "
            "whose SIP had not been debited yet at the time of the first or last upload. Switches and a fund re-listed under a new name show as equal "
            "added and withdrawn amounts and are not new money."]


def _espp_contributions(db: Session) -> tuple[float | None, str]:
    """Monthly ESPP payroll contributions from the contributing-balance history. A drop is the purchase (money moving into
    shares in Stocks I), so only rises count; and the new shares in Stocks I are not counted a second time."""
    from app.models import EsppBalanceSnapshot
    rows = db.query(EsppBalanceSnapshot).order_by(EsppBalanceSnapshot.on_date).all()
    if len(rows) < 2:
        return None, ("ESPP: the ESPP purchases land in Stocks I as shares and cannot be told apart from RSU vests in the position files, so they are left out. "
                      "Fewer than two ESPP balance updates are recorded, so the user's ESPP payroll contributions cannot be added yet; "
                      "tell the user that updating the ESPP balance regularly makes the figure more complete.")
    span = max((datetime.fromisoformat(rows[-1].on_date) - datetime.fromisoformat(rows[0].on_date)).days, 1)
    rises = sum(max(b.amount_usd - a.amount_usd, 0.0) for a, b in zip(rows, rows[1:]))
    return rises / span * 30.4, (f"ESPP payroll contributions (from the ESPP balance history over {span} days) add about ${rises / span * 30.4:,.0f}/month and are included above; "
                                 "the share purchase itself in Stocks I is not counted again.")


def _us_account_lines(db: Session, span_days: int) -> list[str]:
    """Net growth of cost basis per account, so the monthly figure can be explained rather than quoted as cash invested."""
    from collections import defaultdict
    rows = db.query(USImportSnapshot).order_by(USImportSnapshot.imported_on).all()
    days = sorted({r.imported_on for r in rows})
    by: dict[tuple, dict] = defaultdict(dict)
    for r in rows:
        by[(r.account_name or "?", r.ticker)][r.imported_on] = r
    per: dict[str, float] = defaultdict(float)
    for (acct, _), snaps in by.items():
        prev = None
        for d in days:
            cur = snaps.get(d)
            if prev is not None and cur is not None and cur.invested_usd is not None and prev.invested_usd is not None:
                per[acct] += cur.invested_usd - prev.invested_usd
            elif prev is None and cur is not None and d != days[0] and cur.invested_usd:
                per[acct] += cur.invested_usd
            prev = cur
    mo = {a: v / span_days * 30.4 for a, v in per.items()}
    espp, espp_note = _espp_contributions(db)
    rsu = {a for a in mo if a.lower() in RSU_ACCOUNTS}
    divs = _reinvested_dividends_per_month(db, RSU_ACCOUNTS)
    gross = sum(mo.values())
    own = sum(v for a, v in mo.items() if a not in rsu) + (espp or 0.0)
    divs_total = sum(divs.get(a, 0.0) for a in mo if a not in rsu)
    parts = [f"{a}: ${v:,.0f}/month" for a, v in sorted(mo.items(), key=lambda x: -x[1]) if abs(v) * span_days / 30.4 >= 100]
    return [
        "  BY ACCOUNT (same net method, per month): " + "; ".join(parts) + ".",
        f"  WHAT THE USER ACTUALLY PUTS IN (US): the accounts {', '.join(sorted(rsu)) or '(none configured)'} are RSU vests, not money the user pays in, and dividend reinvestment is on, "
        f"so reinvested dividends also raise cost basis without being new money. Excluding the RSU accounts the cost basis grows about ${own:,.0f}/month; "
        f"minus roughly ${divs_total:,.0f}/month of reinvested dividends (estimated from the last 12 months of payouts) that leaves about ${max(own - divs_total, 0):,.0f}/month "
        f"of the user's own US contributions (payroll 401k deferrals, any employer match, IRA/HSA deposits, brokerage buys). The unadjusted total including RSU vests is about ${gross:,.0f}/month. "
        "When asked how much the user invests per month, answer with the own-contributions figure, say it is an estimate, and mention that vests and reinvested dividends are excluded. "
        f"{espp_note} "
        "Any employer 401k match is still inside it because the files cannot separate it."]
