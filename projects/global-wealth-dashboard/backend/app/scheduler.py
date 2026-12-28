from apscheduler.schedulers.background import BackgroundScheduler

from app.db import SessionLocal
from app.services.fx import fetch_and_cache_fx
from app.services.nav import fetch_and_cache_navs
from app.services.prices import fetch_and_cache_prices
from app.services.autobackup import run_backup
from app.services.snapshot import take_snapshot


def _weekly_digest():
    db = SessionLocal()
    try:
        from app.services.digest import send
        send(db)
    except Exception:  # noqa: BLE001
        import logging
        logging.getLogger(__name__).exception("Weekly digest failed")
    finally:
        db.close()


def _daily_backup():
    try:
        run_backup()
    except Exception:  # noqa: BLE001  a failed backup must never stop the app
        import logging
        logging.getLogger(__name__).exception("Daily backup failed")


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
    scheduler.add_job(lambda: __import__("app.services.income", fromlist=["warm_cache"]).warm_cache(), "cron", hour=7, minute=50)
    scheduler.add_job(_daily_backup, "cron", hour=7, minute=55)
    scheduler.add_job(_weekly_digest, "cron", day_of_week="sun", hour=9, minute=0)
    _daily_backup()          # also at start-up, so a day is never missed because the Mac was asleep at 7:55
    scheduler.start()
    return scheduler
