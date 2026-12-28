"""Real spend totals from Anthropic (the numbers on platform.claude.com/spending), if an Admin API key is available.

The key (sk-ant-admin...) is looked up in this order:
  1. ANTHROPIC_ADMIN_KEY in backend/.env or the environment
  2. the macOS Keychain, as a generic password whose *service* name is ANTHROPIC_ADMIN_KEY, or whatever
     ANTHROPIC_ADMIN_KEY_KEYCHAIN names. macOS asks once to allow the read.
Only Console *organizations* can create an Admin key; individual accounts can't.

Uses GET /v1/organizations/analytics/cost: data starts 2026-01-01, at most 365 days back, at most 31 days per request,
amounts are decimal strings in cents. The work runs in a background thread so the UI never waits on it.
"""
from __future__ import annotations

import os
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta, timezone

import httpx

URL = "https://api.anthropic.com/v1/organizations/analytics/cost"
HEADERS_STATIC = {"anthropic-version": "2026-10-21", "anthropic-beta": "analytics-usage-cost-2026-08-24"}
EARLIEST = datetime(2026, 1, 1, tzinfo=timezone.utc)
_TTL = 600          # the data itself only refreshes every few hours
_state: dict = {"data": None, "at": 0.0, "running": False}
_lock = threading.Lock()


def _iso(d: datetime) -> str:
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def find_admin_key(timeout: float = 90.0) -> tuple[str | None, str | None]:
    """(key, problem). (None, None) means 'not set up'; a problem means it is set up but couldn't be read."""
    key = os.getenv("ANTHROPIC_ADMIN_KEY", "").strip()
    if key:
        return key, None
    if sys.platform != "darwin":
        return None, None
    service = os.getenv("ANTHROPIC_ADMIN_KEY_KEYCHAIN", "ANTHROPIC_ADMIN_KEY").strip() or "ANTHROPIC_ADMIN_KEY"
    try:
        # long timeout: the first read shows a macOS "allow access" dialog that someone has to click
        out = subprocess.run(["security", "find-generic-password", "-s", service, "-w"], capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return None, "Waiting for macOS to allow reading the key from Keychain. Click Allow on the prompt, then reopen Settings."
    except OSError as e:
        return None, f"Couldn't run the Keychain tool: {e}"
    if out.returncode == 0:
        return out.stdout.strip() or None, None
    if out.returncode == 44:                      # errSecItemNotFound
        return None, None
    return None, f"Keychain item '{service}' exists but couldn't be read: {(out.stderr or '').strip()[:140] or 'access denied'}"


def _fetch_range(client: httpx.Client, key: str, start: datetime, end: datetime) -> tuple[dict[str, float], str | None]:
    """Cost per model between start (inclusive) and end (exclusive), in dollars. Follows paging."""
    by_model: dict[str, float] = {}
    refreshed = None
    page = None
    for _ in range(50):
        params: list[tuple[str, str]] = [("starting_at", _iso(start)), ("ending_at", _iso(end)), ("group_by[]", "model"), ("limit", "1000")]
        if page:
            params.append(("page", page))
        r = client.get(URL, params=params, headers={**HEADERS_STATIC, "x-api-key": key}, timeout=30)
        if r.status_code != 200:
            try:
                detail = r.json().get("error", {}).get("message") or r.text
            except Exception:
                detail = r.text
            raise RuntimeError(f"Anthropic returned {r.status_code}: {str(detail)[:160]}")
        body = r.json()
        for row in body.get("data", []):
            model = (row.get("group") or {}).get("model") or "other"
            cents = float((row.get("cost") or {}).get("amount") or 0)
            by_model[model] = by_model.get(model, 0.0) + cents / 100.0
        refreshed = body.get("data_refreshed_at") or refreshed
        if body.get("has_more") and body.get("next_page"):
            page = body["next_page"]
        else:
            break
    return by_model, refreshed


def compute_org_costs(key: str | None, problem: str | None = None, client: httpx.Client | None = None, now: datetime | None = None) -> dict:
    """Blocking. Totals since 2026-01-01 (or the last 365 days), plus this month, by model."""
    if problem:
        return {"configured": True, "ok": False, "error": problem}
    if not key:
        return {"configured": False}
    now = now or datetime.now(timezone.utc)
    own = client is None
    client = client or httpx.Client()
    try:
        start = max(EARLIEST, (now - timedelta(days=364)).replace(hour=0, minute=0, second=0, microsecond=0))
        total_by_model: dict[str, float] = {}
        refreshed = None
        cur = start
        while cur < now:                                  # a request may span at most 31 days
            end = min(cur + timedelta(days=31), now)
            part, ref = _fetch_range(client, key, cur, end)
            for m, v in part.items():
                total_by_model[m] = total_by_model.get(m, 0.0) + v
            refreshed = ref or refreshed
            cur = end
        month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        month_by_model, _ = _fetch_range(client, key, max(month_start, start), now) if now > month_start else ({}, None)
        return {
            "configured": True, "ok": True, "since": start.date().isoformat(),
            "total_usd": round(sum(total_by_model.values()), 4), "month_usd": round(sum(month_by_model.values()), 4),
            "by_model": sorted(({"model": m, "cost_usd": round(v, 4)} for m, v in total_by_model.items() if v > 0), key=lambda x: -x["cost_usd"]),
            "as_of": refreshed,
        }
    except Exception as e:                                # never break the chat panel over this
        return {"configured": True, "ok": False, "error": str(e)[:220]}
    finally:
        if own:
            client.close()


def _refresh() -> None:
    try:
        key, problem = find_admin_key()
        data = compute_org_costs(key, problem)
    except Exception as e:
        data = {"configured": True, "ok": False, "error": str(e)[:200]}
    with _lock:
        _state.update(data=data, at=time.time(), running=False)


def org_costs() -> dict:
    """Instant: returns the last result and refreshes in the background when it's stale (`loading` until the first one arrives)."""
    with _lock:
        fresh = _state["data"] is not None and time.time() - _state["at"] < _TTL
        if not fresh and not _state["running"]:
            _state["running"] = True
            threading.Thread(target=_refresh, daemon=True).start()
        data = _state["data"]
    return data if data is not None else {"configured": None, "loading": True}


def parse_console_csv(text: str) -> dict:
    """
    Total up a usage/cost CSV exported from the Anthropic Console.
    Looks for a cost column (USD, or cents when the header says so) and a date column; sums every row.
    Returns {total_usd, through (ISO timestamp just after the last day covered), rows}.
    """
    import csv
    import io
    from datetime import date, datetime, timedelta, timezone

    rows = list(csv.DictReader(io.StringIO(text.lstrip("﻿"))))
    if not rows:
        raise ValueError("The file has no data rows.")
    heads = list(rows[0].keys())
    low = {h: (h or "").strip().lower() for h in heads}

    def pick(*needles: str) -> str | None:
        for n in needles:
            for h, l in low.items():
                if n in l:
                    return h
        return None

    cost_col = pick("cost_usd", "total_cost", "cost", "amount_usd", "amount", "spend", "usd", "price")
    if not cost_col:
        raise ValueError(f"I couldn't find a cost column. The columns are: {', '.join(h for h in heads if h)}.")
    cents = "cent" in low[cost_col]
    date_col = pick("date", "day", "start", "period", "time")

    def money(v: str | None) -> float:
        if v is None:
            return 0.0
        t = str(v).replace("$", "").replace(",", "").strip()
        try:
            return float(t) / (100.0 if cents else 1.0)
        except ValueError:
            return 0.0

    total, last, used = 0.0, None, 0
    for r in rows:
        total += money(r.get(cost_col))
        used += 1
        if date_col and r.get(date_col):
            try:
                d = date.fromisoformat(str(r[date_col]).strip()[:10])
                last = d if last is None or d > last else last
            except ValueError:
                pass
    if last is None:
        raise ValueError("I couldn't find dates in the file, so I can't tell what period it covers.")
    through = datetime.combine(last + timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc)
    return {"total_usd": round(total, 4), "through": through.isoformat(), "rows": used, "cost_column": cost_col}
