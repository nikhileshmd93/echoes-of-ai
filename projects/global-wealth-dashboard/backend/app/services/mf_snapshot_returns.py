"""Per-fund returns and SIP estimates from the monthly MF Central summary files (no transaction list needed).

Between two uploads, a rise in units is a purchase (cost = rise in invested amount); a fall is a sale (proceeds =
units sold x NAV at the later upload). Returns cover the period the files span, not the fund's whole life."""

import re
from collections import defaultdict
from datetime import date, datetime
from statistics import median

from sqlalchemy.orm import Session

from app.models import MFImportSnapshot
from app.services.returns import xirr

_NOISE = {"growth", "plan", "option", "fund"}


def _key(r: MFImportSnapshot) -> tuple[str, str]:
    words = [w for w in re.sub(r"[^a-z0-9 ]", " ", r.scheme_name.lower()).split() if w not in _NOISE]
    return (r.folio_no or "", " ".join(words))


def _d(s: str) -> date:
    return datetime.fromisoformat(s).date()


def snapshot_analytics(db: Session) -> dict | None:
    rows = db.query(MFImportSnapshot).order_by(MFImportSnapshot.imported_on).all()
    days = sorted({r.imported_on for r in rows})
    if len(days) < 2:
        return None
    by_fund: dict[tuple, dict[str, MFImportSnapshot]] = defaultdict(dict)
    for r in rows:
        by_fund[_key(r)][r.imported_on] = r          # same fund twice in one file (rare): the last one wins
    d0, d1 = days[0], days[-1]
    span = (_d(d1) - _d(d0)).days or 1

    funds, port_flows = [], []
    tot_start = tot_end = tot_net = tot_denom = 0.0
    for snaps in by_fund.values():
        name = " ".join((snaps.get(d1) or snaps[max(snaps)]).scheme_name.split())
        flows: list[tuple[str, float, float]] = []        # (date, cash, amount_for_sip)
        buys: list[tuple[str, float]] = []
        prev = None
        for day in days:
            cur = snaps.get(day)
            u_prev = prev.units if prev else 0.0
            u_cur = cur.units if cur else 0.0
            tol = max(0.01, u_prev * 0.0005)
            if prev is not None or (cur is not None and day != d0):
                if u_cur > u_prev + tol:
                    cost = max(((cur.invested_inr or 0) - (prev.invested_inr or 0 if prev else 0)), 0.0) if prev else (cur.invested_inr or 0)
                    flows.append((day, -cost, cost))
                    if prev is not None:
                        buys.append((day, cost))
                elif u_cur < u_prev - tol:
                    nav = (cur.value_inr / cur.units) if cur and cur.units else (prev.value_inr / prev.units if prev.units else 0)
                    flows.append((day, (u_prev - u_cur) * nav, 0.0))
            prev = cur
        v_start = snaps[d0].value_inr or 0.0 if d0 in snaps else 0.0
        v_end = snaps[d1].value_inr or 0.0 if d1 in snaps else 0.0
        # money in (+) / out (-) during the period, weighted by time held, for a Modified Dietz return
        net = sum(-c for _, c, _ in flows)
        denom = v_start + sum((-c) * ((_d(d1) - _d(d)).days / span) for d, c, _ in flows)
        gain = v_end - v_start - net
        pct = gain / denom * 100 if denom > 1000 else None
        tot_start += v_start; tot_end += v_end; tot_net += net; tot_denom += denom
        port_flows += [(d, c) for d, c, _ in flows]

        sip = None
        # A SIP shows up as a purchase at most uploads. The smallest purchase between two uploads is one instalment
        # (larger ones are two or more instalments that fell between uploads), so it beats an average over the gaps.
        if len(buys) >= max(2, (len(days) - 1) // 2):
            one = min(c for _, c in buys if c > 500) if any(c > 500 for _, c in buys) else min(c for _, c in buys)
            sip = {"amount": round(one / 100) * 100 or round(one), "buys": len(buys), "last": buys[-1][0]}
        funds.append({"scheme_name": name, "value": round(v_end), "gain": round(gain), "return_pct": None if pct is None else round(pct, 1),
                      "net_added": round(net), "sip": sip, "held_now": d1 in snaps})
    funds.sort(key=lambda f: -(f["value"] or 0))
    port_pct = (tot_end - tot_start - tot_net) / tot_denom * 100 if tot_denom > 1000 else None
    irr = xirr([(_d(d0), -tot_start)] + [(_d(d), c) for d, c in port_flows] + [(_d(d1), tot_end)])
    return {
        "from": d0, "to": d1, "uploads": len(days), "days": span,
        "gain": round(tot_end - tot_start - tot_net), "return_pct": None if port_pct is None else round(port_pct, 1),
        "xirr_pct": None if irr is None else round(irr * 100, 1), "net_added": round(tot_net),
        "start_value": round(tot_start), "end_value": round(tot_end),
        "funds": funds,
    }
