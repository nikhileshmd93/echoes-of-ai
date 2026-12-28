"""Rebuild the import history from old statement files, e.g.  python scripts/backfill_history.py ~/Downloads

Reads MF Central summaries (cas_summary_report_YYYY_MM_DD_*.pdf) and Fidelity positions exports
(Portfolio_Positions_Mon-DD-YYYY.csv); the date comes from the file name. It only writes the history tables,
never your current holdings, and re-running it is safe (a date already stored is replaced).
"""
import re
import sys
from datetime import date, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.db import Base, SessionLocal, engine  # noqa: E402
import app.models  # noqa: E402,F401
from app.services.contrib_history import record_mf, record_us, us_rows_from_parsed  # noqa: E402
from app.services.fidelity_parser import parse_positions_csv  # noqa: E402
from app.services.mfcentral_parser import parse_mfcentral_cas  # noqa: E402
from app.services.mf_transactions import parse_detailed_cas  # noqa: E402
from app.services import mf_analytics  # noqa: E402


def main(folder: Path, password: str | None) -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    for f in sorted(folder.rglob("cas_summary_report_*.pdf")):
        m = re.search(r"(\d{4})_(\d{2})_(\d{2})", f.name)
        if not m:
            continue
        day = date(*map(int, m.groups()))
        try:
            res = parse_mfcentral_cas(f.read_bytes(), password=password)
        except Exception as e:  # noqa: BLE001
            print(f"SKIP {f.name}: {e}"); continue
        rows = [{"scheme_name": h["scheme_name"], "isin": h.get("isin"), "folio_no": h.get("folio_no"), "units": h["units"],
                 "invested_inr": h.get("invested_inr"), "value_inr": h.get("valuation_inr")} for h in res["mf_holdings"]]
        if not rows:
            print(f"SKIP {f.name}: no holdings found"); continue
        record_mf(db, rows, day)
        print(f"MF  {day}  {len(rows):>3} schemes  invested ₹{sum(r['invested_inr'] or 0 for r in rows):,.0f}  ({f.name})")
    for f in sorted(folder.glob("cas_*.pdf")):          # detailed statements (every purchase and SIP)
        if f.name.startswith("cas_summary_report"):
            continue
        try:
            res = parse_detailed_cas(f.read_bytes(), password=password)
        except Exception as e:  # noqa: BLE001
            print(f"SKIP {f.name}: {e}"); continue
        if res["transactions"]:
            n = mf_analytics.store(db, res["transactions"])
            print(f"TX  {len(res['transactions'])} transactions, {n} new, {res['funds']} funds  ({f.name})")
    for f in sorted(folder.rglob("Portfolio_Positions_*.csv")):
        m = re.search(r"Portfolio_Positions_([A-Za-z]{3}-\d{2}-\d{4})", f.name)
        if not m:
            continue
        day = datetime.strptime(m.group(1), "%b-%d-%Y").date()
        res = parse_positions_csv(f.read_bytes())
        rows = us_rows_from_parsed(res["holdings"])
        if not rows:
            print(f"SKIP {f.name}: no holdings found"); continue
        record_us(db, rows, day)
        print(f"US  {day}  {len(rows):>3} positions  invested ${sum(r['invested_usd'] or 0 for r in rows):,.0f}  ({f.name})")


if __name__ == "__main__":
    main(Path(sys.argv[1]).expanduser(), sys.argv[2] if len(sys.argv) > 2 else None)
