"""Weekly summary, delivered as a macOS notification (nothing leaves the Mac) and kept for the app to show.

Built from the same briefing the chat assistant uses. Runs Sunday 9:00 and on demand.
"""
import json
import logging
import re
import subprocess
from datetime import datetime
from pathlib import Path

from sqlalchemy.orm import Session

from app.services.autobackup import backup_dir
from app.services.assistant import briefing

log = logging.getLogger(__name__)


def _plain(md: str) -> str:
    return re.sub(r"[*_`]", "", md)


def _path() -> Path | None:
    d = backup_dir()
    return d.parent / "digest.json" if d else None


def build(db: Session) -> dict:
    b = briefing(db)
    d = b["data"]
    parts = [f"Net worth ${d['net_worth_usd']:,.0f}"]
    if d.get("week"):
        w = d["week"]
        parts.append(f"week {'+' if w['usd'] >= 0 else '−'}${abs(w['usd']):,.0f} ({w['pct']:+.1f}%)")
    flags = len(d.get("off_target") or []) + (1 if d.get("stale_prices") else 0)
    if flags:
        parts.append(f"{flags} thing{'s' if flags != 1 else ''} to look at")
    return {"created": datetime.now().isoformat(timespec="seconds"), "headline": " · ".join(parts), "markdown": b["markdown"]}


def notify(headline: str) -> bool:
    try:
        script = f'display notification {json.dumps(headline)} with title "Optimus · weekly summary"'
        subprocess.run(["osascript", "-e", script], check=True, timeout=10, capture_output=True)
        return True
    except Exception as exc:  # noqa: BLE001  no GUI session, not macOS, etc.: the saved copy is still there
        log.info("Notification not shown: %s", exc)
        return False


def send(db: Session) -> dict:
    d = build(db)
    p = _path()
    if p:
        p.write_text(json.dumps(d))
    d["notified"] = notify(d["headline"])
    return d


def latest() -> dict | None:
    p = _path()
    try:
        return json.loads(p.read_text()) if p and p.exists() else None
    except ValueError:
        return None
