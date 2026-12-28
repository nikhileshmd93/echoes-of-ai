from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.db import engine
from app import auth
from app.models import Base
from app.routers import assets, backup, chat, goals, holdings, india, insights, liabilities, networth, performance, sync
from app.scheduler import start_scheduler

_MIGRATIONS = [
    "ALTER TABLE mf_holdings ADD COLUMN nav_inr REAL",
    "ALTER TABLE mf_holdings ADD COLUMN nav_date TEXT",
    "ALTER TABLE stock_holdings ADD COLUMN account_name TEXT",
    "ALTER TABLE india_equity_holdings ADD COLUMN nse_symbol TEXT",
    "ALTER TABLE price_cache ADD COLUMN prev_close_usd REAL",
    "ALTER TABLE manual_assets ADD COLUMN rate_pct REAL",
    "ALTER TABLE manual_assets ADD COLUMN accrued_on TEXT",
    "ALTER TABLE manual_assets ADD COLUMN auto_gold BOOLEAN DEFAULT 0",
    "ALTER TABLE manual_assets ADD COLUMN val_model TEXT",
    "ALTER TABLE liabilities ADD COLUMN emi REAL",
    "ALTER TABLE liabilities ADD COLUMN accrued_on TEXT",
]


def _run_migrations():
    with engine.connect() as conn:
        for sql in _MIGRATIONS:
            try:
                conn.execute(text(sql))
                conn.commit()
            except Exception:
                pass  # column already exists


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _run_migrations()
    from app.db import SessionLocal
    from app.services.contrib_history import seed_from_current
    with SessionLocal() as _db:
        seed_from_current(_db)
    import threading
    from app.services.income import warm_cache
    threading.Thread(target=warm_cache, daemon=True).start()      # so the dividend card opens instantly
    scheduler = start_scheduler()
    yield
    scheduler.shutdown()


app = FastAPI(title="Optimus Wealth API", version="0.1.0", lifespan=lifespan)

# Order matters: auth is added first so CORS (added next) wraps it and 401s still get CORS headers.
app.middleware("http")(auth.auth_middleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://optimus.wealth", "http://wealth.local"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)

app.include_router(holdings.router)
app.include_router(networth.router)
app.include_router(sync.router)
app.include_router(india.router)
app.include_router(assets.router)
app.include_router(liabilities.router)
app.include_router(goals.router)
app.include_router(chat.router)
app.include_router(insights.router)
app.include_router(backup.router)
app.include_router(performance.router)


@app.get("/health")
def health():
    return {"status": "ok"}


# Serve React frontend (production build)
_DIST = Path(__file__).parent.parent.parent / "frontend" / "dist"
if _DIST.exists():
    app.mount("/assets", StaticFiles(directory=_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        candidate = (_DIST / full_path).resolve()
        if full_path and candidate.is_file() and _DIST.resolve() in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(_DIST / "index.html", headers={"Cache-Control": "no-store"})
