"""A daily copy of the database, kept for a week, so a bad edit or import can be undone.

Uses SQLite's own backup call (safe while the app is running). Files go to a `backups` folder beside the database.
"""
import logging
import sqlite3
from datetime import datetime
from pathlib import Path

from app.db import DATABASE_URL

log = logging.getLogger(__name__)
KEEP = 7


def _db_path() -> Path | None:
    if not DATABASE_URL.startswith("sqlite:///"):
        return None
    return Path(DATABASE_URL[len("sqlite:///"):]).resolve()


def backup_dir() -> Path | None:
    p = _db_path()
    return p.parent / "backups" if p else None


def run_backup(force: bool = False) -> Path | None:
    src, folder = _db_path(), backup_dir()
    if not src or not folder or not src.exists():
        return None
    folder.mkdir(exist_ok=True)
    dest = folder / f"optimus_wealth-{datetime.now().strftime('%Y-%m-%d')}.db"
    if dest.exists() and not force:
        return dest
    tmp = dest.with_suffix(".tmp")
    with sqlite3.connect(src) as a, sqlite3.connect(tmp) as b:
        a.backup(b)
    tmp.replace(dest)
    files = sorted(folder.glob("optimus_wealth-*.db"))
    for old in files[:-KEEP]:
        old.unlink(missing_ok=True)
    log.info("Database backed up to %s", dest)
    return dest
