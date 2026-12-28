"""Passphrase-encrypted backup of everything the user entered or imported (not the price caches, which a sync rebuilds)."""

import base64
import hashlib
import json
import os
import secrets
import shutil
from datetime import datetime, timezone
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import DateTime, delete, insert
from sqlalchemy.orm import Session

from app.db import DATABASE_URL, get_db
from app.models import Base

router = APIRouter(prefix="/backup", tags=["backup"])

MAGIC = b"OWB1"
TABLES = ["stock_holdings", "account_overrides", "mf_holdings", "india_equity_holdings", "networth_snapshots",
          "goals", "liabilities", "manual_assets", "cash_flows", "chat_usage", "mf_import_snapshots", "us_import_snapshots", "mf_transactions"]
MAX_UPLOAD = 60 * 1024 * 1024


def _key(passphrase: str, salt: bytes) -> bytes:
    raw = hashlib.scrypt(passphrase.encode(), salt=salt, n=2 ** 15, r=8, p=1, dklen=32, maxmem=96 * 1024 * 1024)
    return base64.urlsafe_b64encode(raw)


def _tables():
    by = Base.metadata.tables
    return [by[t] for t in TABLES if t in by]


def _dump(db: Session) -> dict:
    data = {}
    for t in _tables():
        rows = []
        for r in db.execute(t.select()).mappings():
            rows.append({k: (v.isoformat() if isinstance(v, datetime) else v) for k, v in r.items()})
        data[t.name] = rows
    return {"app": "global-wealth-dashboard", "version": 1, "created": datetime.now(timezone.utc).isoformat(), "tables": data}


class ExportBody(BaseModel):
    passphrase: str = Field(min_length=8, max_length=200)


@router.post("/export")
def export_backup(body: ExportBody, db: Session = Depends(get_db)):
    payload = json.dumps(_dump(db), separators=(",", ":")).encode()
    salt = secrets.token_bytes(16)
    blob = MAGIC + salt + Fernet(_key(body.passphrase, salt)).encrypt(payload)
    name = f"global-wealth-dashboard-{datetime.now().strftime('%Y-%m-%d')}.owbackup"
    return Response(blob, media_type="application/octet-stream", headers={"Content-Disposition": f'attachment; filename="{name}"'})


def _decrypt(blob: bytes, passphrase: str) -> dict:
    if not blob.startswith(MAGIC) or len(blob) < len(MAGIC) + 17:
        raise HTTPException(status_code=400, detail="That isn't an Global Wealth Dashboard backup file.")
    salt = blob[len(MAGIC):len(MAGIC) + 16]
    try:
        raw = Fernet(_key(passphrase, salt)).decrypt(blob[len(MAGIC) + 16:])
    except InvalidToken:
        raise HTTPException(status_code=400, detail="Wrong passphrase, or the file is damaged.")
    try:
        doc = json.loads(raw)
        assert doc.get("app") == "global-wealth-dashboard" and isinstance(doc.get("tables"), dict)
    except Exception:
        raise HTTPException(status_code=400, detail="The backup's contents are not readable.")
    return doc


def _db_file() -> Path | None:
    if DATABASE_URL.startswith("sqlite:///"):
        p = Path(DATABASE_URL[len("sqlite:///"):])
        return p if p.exists() else None
    return None


@router.post("/restore")
async def restore_backup(file: UploadFile = File(...), passphrase: str = Form(...), db: Session = Depends(get_db)):
    """Replaces the entered data with the backup's. A copy of the current database is kept next to it first."""
    blob = await file.read(MAX_UPLOAD + 1)
    if len(blob) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail="Backup file is too large.")
    doc = _decrypt(blob, passphrase)

    kept = None
    src = _db_file()
    if src:
        kept = src.with_name(f"{src.name}.before-restore-{datetime.now().strftime('%Y%m%d-%H%M%S')}")
        shutil.copy2(src, kept)
        os.chmod(kept, 0o600)

    counts = {}
    try:
        tables = _tables()
        for t in reversed(tables):
            db.execute(delete(t))
        for t in tables:
            rows = doc["tables"].get(t.name, [])
            clean = []
            for r in rows:
                row = {}
                for k, v in r.items():
                    if k not in t.c:
                        continue                                     # a column this version no longer has
                    if v is not None and isinstance(t.c[k].type, DateTime):
                        v = datetime.fromisoformat(v)
                    row[k] = v
                clean.append(row)
            if clean:
                db.execute(insert(t), clean)
            counts[t.name] = len(clean)
        db.commit()
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"Restore failed and nothing was changed: {exc}")
    return {"restored": counts, "previous_copy": kept.name if kept else None}
