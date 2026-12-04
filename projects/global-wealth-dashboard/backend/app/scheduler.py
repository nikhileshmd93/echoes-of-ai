from apscheduler.schedulers.background import BackgroundScheduler

from app.db import SessionLocal
from app.services.fx import fetch_and_cache_fx
from app.services.nav import fetch_and_cache_navs
from app.services.prices import fetch_and_cache_prices
from app.services.snapshot import take_snapshot


def _daily_sync():
    db = SessionLocal()
    try:
        fetch_and_cache_prices(db)
        fetch_and_cache_fx(db)
        fetch_and_cache_navs(db)
        take_snapshot(db)
    finally:
        db.close()


def start_scheduler() -> BackgroundScheduler:
    scheduler = BackgroundScheduler()
    # runs every weekday at 8 AM local time
    scheduler.add_job(_daily_sync, "cron", day_of_week="mon-fri", hour=8, minute=0)
    scheduler.start()
    return scheduler
