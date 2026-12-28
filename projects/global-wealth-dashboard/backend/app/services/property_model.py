"""Automatic value for real estate, with nothing for the user to enter.

There is no free, reliable price feed for individual flats, so the model starts from the value you last stated and
moves it forward with two effects, recalculated on every refresh:

    value = anchor value  x  (1 + growth)^(years since the anchor)  x  (1 - discount now) / (1 - discount at the anchor)

* growth: yearly price appreciation, default 6%.
* discount: a flat that is still being built sells below a ready flat. It starts at `haircut_pct` (default 15%) when
  possession is 3+ years away and falls in a straight line to 0 at possession, so the value drifts up as the keys get
  closer. The possession date is read from the asset's notes ("Possession expected August 2027"); with none, there is
  no discount and the value simply grows with the market.

Typing a new value for the asset re-anchors the model on that value, so the model only ever fills the gaps between
what you know. Nothing here is sent to any outside service.
"""
import json
import re
from calendar import monthrange
from datetime import date, datetime

DEFAULTS = {"growth_pct": 6.0, "haircut_pct": 15.0}
FADE_YEARS = 3.0
OFF = '{"off": true}'
_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]
_POSS = re.compile(r"(?:possession|handover|hand over|completion)[^.\n]{0,40}?\b(" + "|".join(m[:3] + r"[a-z]*" for m in _MONTHS) + r")\.?,?\s+(\d{4})", re.I)


def is_off(raw: str | None) -> bool:
    return bool(raw) and '"off"' in raw


def load_params(raw: str | None) -> dict | None:
    if not raw or is_off(raw):
        return None
    try:
        d = json.loads(raw)
        return d if isinstance(d, dict) and d.get("anchor_value") else None
    except ValueError:
        return None


def _date(s) -> date | None:
    try:
        return date.fromisoformat(str(s)) if s else None
    except ValueError:
        return None


def possession_from_notes(notes: str | None) -> str | None:
    """'Possession expected August 2027' -> '2027-08-31' (the end of the month: the later, more cautious reading)."""
    m = _POSS.search(notes or "")
    if not m:
        return None
    month = next((i + 1 for i, name in enumerate(_MONTHS) if name.startswith(m.group(1)[:3].lower())), None)
    year = int(m.group(2))
    if not month or not 2000 <= year <= 2100:
        return None
    return date(year, month, monthrange(year, month)[1]).isoformat()


def new_params(value: float, anchor_date: date, notes: str | None, overrides: dict | None = None) -> dict:
    o = overrides or {}
    p = {
        "anchor_value": float(value),
        "anchor_date": anchor_date.isoformat(),
        "growth_pct": float(o.get("growth_pct", DEFAULTS["growth_pct"])),
        "haircut_pct": float(o.get("haircut_pct", DEFAULTS["haircut_pct"])),
    }
    poss = o.get("possession_date") or possession_from_notes(notes)
    if poss and _date(poss):
        p["possession_date"] = str(poss)
    return p


def clean_overrides(o: dict) -> dict:
    """Validate the optional tweaks the user may make; raises HTTPException with a plain message."""
    from fastapi import HTTPException
    out: dict = {}
    for k, lo, hi in (("growth_pct", -20, 40), ("haircut_pct", 0, 60)):
        if o.get(k) in (None, ""):
            continue
        try:
            v = float(o[k])
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail=f"{k} must be a number.")
        if not lo <= v <= hi:
            raise HTTPException(status_code=400, detail=f"{k} must be between {lo} and {hi}.")
        out[k] = v
    if o.get("possession_date"):
        if not _date(o["possession_date"]):
            raise HTTPException(status_code=400, detail="Possession date must be a valid date.")
        out["possession_date"] = str(o["possession_date"])
    return out


def _discount(p: dict, on: date) -> float:
    poss = _date(p.get("possession_date"))
    if not poss:
        return 0.0
    left = max((poss - on).days / 365.25, 0.0)
    return float(p.get("haircut_pct", DEFAULTS["haircut_pct"])) / 100 * min(left / FADE_YEARS, 1.0)


def estimate(params: dict | None, today: date | None = None) -> dict | None:
    """The value today and the working behind it; None when there is no usable anchor."""
    if not params:
        return None
    today = today or datetime.now().date()
    anchor = _date(params.get("anchor_date"))
    try:
        v0 = float(params["anchor_value"])
    except (KeyError, TypeError, ValueError):
        return None
    if not anchor or v0 <= 0:
        return None
    g = float(params.get("growth_pct", DEFAULTS["growth_pct"])) / 100
    years = max((today - anchor).days / 365.25, 0.0)
    d_now, d_then = _discount(params, today), _discount(params, anchor)
    poss = _date(params.get("possession_date"))
    return {
        "value": round(v0 * (1 + g) ** years * (1 - d_now) / (1 - d_then), 2),
        "growth_pct": g * 100,
        "discount_pct": round(d_now * 100, 1),
        "possession_date": poss.isoformat() if poss else None,
        "anchor_value": v0,
        "anchor_date": anchor.isoformat(),
    }
