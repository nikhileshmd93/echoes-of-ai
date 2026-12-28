"""Pay loans down on their own.

With a monthly payment (EMI) and an interest rate, the balance after each completed month is
    balance x (1 + rate/12) - EMI        (never below zero)
so the outstanding amount follows the repayment schedule without anyone retyping it. Without an EMI nothing changes:
interest alone would only push the balance up, which is not what happens when you pay. Typing a new balance
re-anchors the schedule on that figure.
"""
from datetime import date, datetime, timezone

from sqlalchemy.orm import Session

from app.models import Liability


def _months_between(a: date, b: date) -> int:
    return max((b.year - a.year) * 12 + (b.month - a.month) - (1 if b.day < a.day else 0), 0)


def step(balance: float, rate_pct: float | None, emi: float, months: int) -> float:
    r = (rate_pct or 0.0) / 100 / 12
    for _ in range(months):
        balance = balance * (1 + r) - emi
        if balance <= 0:
            return 0.0
    return balance


def amortize_liabilities(db: Session, today: date | None = None) -> int:
    today = today or datetime.now(timezone.utc).date()
    changed = 0
    for l in db.query(Liability).all():
        if not l.emi or l.emi <= 0:
            continue
        try:
            since = date.fromisoformat(l.accrued_on) if l.accrued_on else None
        except ValueError:
            since = None
        if since is None:                       # first time: today is the starting point
            l.accrued_on = today.isoformat()
            changed += 1
            continue
        n = _months_between(since, today)
        if n <= 0:
            continue
        l.balance = round(step(l.balance, l.interest_rate, l.emi, n), 2)
        # move the anchor forward by whole months so the day of the month stays fixed
        y, mth = divmod(since.year * 12 + since.month - 1 + n, 12)
        day = min(since.day, 28)
        l.accrued_on = date(y, mth + 1, day).isoformat()
        changed += 1
    if changed:
        db.commit()
    return changed
