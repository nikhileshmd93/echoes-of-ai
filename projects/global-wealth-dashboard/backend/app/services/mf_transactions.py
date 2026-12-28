"""Read purchases / SIPs / redemptions from a detailed CAS (the CDSL / NSDL "Consolidated Account Statement").

Each fund appears as a name line followed by `ISIN : INF...`, then one row per transaction that starts with a
dd-mm-yyyy date. The money columns are  amount, NAV, price, units  (a stamp-duty column follows), so rather than trust
column positions the parser looks for four consecutive numbers where amount is about NAV x units.
"""
import hashlib
import io
import re
from datetime import datetime
from typing import Optional

import pdfplumber

_DATE = re.compile(r"^(\d{2}-\d{2}-\d{4})\b(.*)$")
_ISIN = re.compile(r"ISIN\s*:\s*(INF[0-9A-Z]{9})")
_NUM = re.compile(r"(?<![\w.])-?\d[\d,]*\.?\d*|(?<![\w])\.\d+")
_SELL = re.compile(r"redemption|switch[\s-]*out|\bstp[\s-]*out|withdrawal", re.I)
_BUY = re.compile(r"purchase|systematic investment|\bsip\b|switch[\s-]*in|\bstp[\s-]*in|new fund offer|nfo", re.I)
_SKIP = re.compile(r"dividend|\bstt\b|stamp duty|reversal|rejection|cancel", re.I)


def _nums(s: str) -> list[float]:
    out = []
    for t in _NUM.findall(s):
        try:
            out.append(float(t.replace(",", "")))
        except ValueError:
            pass
    return out


def _tuple(nums: list[float]) -> Optional[tuple[float, float, float]]:
    """(amount, nav, units) from the first four numbers where amount ~ nav x units."""
    for i in range(len(nums) - 3):
        amt, nav, _price, units = nums[i:i + 4]
        if amt > 0 and nav > 0 and units > 0 and abs(amt - nav * units) / amt < 0.02:
            return amt, nav, units
    return None


def parse_detailed_cas(raw: bytes, password: str | None = None) -> dict:
    """{transactions:[{isin, scheme_name, date, kind, is_sip, amount_inr, nav, units}], funds:int, warnings:[str]}"""
    lines: list[str] = []
    with pdfplumber.open(io.BytesIO(raw), password=password or None) as pdf:
        for pg in pdf.pages:
            lines += (pg.extract_text() or "").split("\n")

    tx, seen = [], set()
    isin = name = None
    prev = ""
    for ln in lines:
        s = ln.strip()
        m = _ISIN.search(s)
        if m:
            isin = m.group(1)
            name = re.sub(r"^\S+\s*-\s*", "", prev.strip()) if prev else isin   # drop the leading RTA code ("51 - ...")
            prev = s
            continue
        d = _DATE.match(s)
        if d and isin:
            iso = datetime.strptime(d.group(1), "%d-%m-%Y").date().isoformat()
            context = f"{prev} {d.group(2)}"
            t = _tuple(_nums(d.group(2)))
            if t and not _SKIP.search(context):
                amt, nav, units = t
                kind = "sell" if _SELL.search(context) else "buy" if _BUY.search(context) else None
                if kind:
                    key = (isin, iso, round(amt, 2), round(units, 3), kind)
                    if key not in seen:
                        seen.add(key)
                        tx.append({"isin": isin, "scheme_name": name or isin, "date": iso, "kind": kind,
                                   "is_sip": bool(re.search(r"systematic|sip", context, re.I)) and kind == "buy",
                                   "amount_inr": amt, "nav": nav, "units": units})
        prev = s
    warnings = [] if tx else ["No transactions found. Is this a detailed statement (CAS) rather than a summary?"]
    return {"transactions": tx, "funds": len({t["isin"] for t in tx}), "warnings": warnings}


def file_fingerprint(raw: bytes) -> str:
    return hashlib.sha256(raw).hexdigest()[:16]
