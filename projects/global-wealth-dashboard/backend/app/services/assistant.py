"""What the Wealth Assistant knows and can calculate.

* build_context()  - the portfolio snapshot the model reads (stable text, so it can be prompt-cached)
* briefing()       - "what changed" summary, computed without calling a model
* calculation tools the model calls instead of doing arithmetic in its head
  (rebalance_plan, project_growth, years_to_goal, get_briefing)
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.models import Goal, Liability, ManualAsset, NetWorthSnapshot
from app.services.fx import get_usd_to_inr
from app.services.india_networth import calculate_india_networth
from app.services.contrib_history import MF as _MF, US as _US, summary_lines
from app.services.networth import calculate_us_networth

# Same buckets and starting targets as the dashboard's Asset Allocation / Rebalancing pages (frontend/src/lib/allocation.ts).
BUCKETS: list[tuple[str, str | None]] = [
    ("US Stocks", None), ("India MF", None), ("India Equity", None),
    ("Real Estate", "real_estate"), ("Gold", "gold"), ("Cash & FD", "cash"),
    ("PPF", "ppf"), ("EPF", "epf"), ("NPS", "nps"), ("Other", "other"),
]
DEFAULT_TARGETS = {"US Stocks": 50.0, "India MF": 20.0, "India Equity": 10.0, "Real Estate": 8.0, "Cash & FD": 5.0,
                   "Gold": 4.0, "PPF": 1.0, "EPF": 1.0, "NPS": 1.0, "Other": 0.0}
ILLIQUID = {"Real Estate", "PPF", "EPF", "NPS"}


def clean_targets(t: dict | None) -> dict[str, float]:
    out = dict(DEFAULT_TARGETS)
    for k, v in (t or {}).items():
        if k in out:
            try:
                f = float(v)
            except (TypeError, ValueError):
                continue
            if 0 <= f <= 100:
                out[k] = f
    return out


def _usd(db_value: float, currency: str, fx: float) -> float:
    return db_value if currency == "USD" else db_value / fx


def bucket_values(db: Session, fx: float, us: dict | None = None, india: dict | None = None) -> dict[str, float]:
    us = us or calculate_us_networth(db)
    india = india or calculate_india_networth(db)
    vals = {name: 0.0 for name, _ in BUCKETS}
    vals["US Stocks"] = us["total_usd"]
    vals["India MF"] = india["mf_total_inr"] / fx
    vals["India Equity"] = india["equity_total_inr"] / fx
    by_cat = {cat: name for name, cat in BUCKETS if cat}
    for a in db.query(ManualAsset).all():
        vals[by_cat.get(a.category, "Other")] += _usd(a.value, a.currency, fx)
    return vals


def _liabilities_usd(db: Session, fx: float) -> float:
    return sum(_usd(l.balance, l.currency, fx) for l in db.query(Liability).all())


def net_worth_usd(db: Session, fx: float | None = None) -> float:
    fx = fx or get_usd_to_inr(db) or 84.0
    return sum(bucket_values(db, fx).values()) - _liabilities_usd(db, fx)


def _money(v: float, sign: bool = False) -> str:
    s = f"{abs(v):,.0f}"
    if sign:
        return f"{'+' if v >= 0 else '−'}${s}"
    return f"${s}" if v >= 0 else f"−${s}"


# ── context the model reads ───────────────────────────────────────────────────

SYSTEM_INSTRUCTIONS = """Answer questions about this portfolio concisely. Use ₹ for INR and $ for USD. \
Be direct and specific with numbers from the data above. If you don't know something not in the data, say so.

Formatting: use Markdown (short headings, bullets, tables). When a visual would help (allocation split, \
ranking, comparison), you may include ONE chart as a fenced code block with language `chart` containing JSON, e.g.
```chart
{"type":"donut","title":"Allocation","data":[{"label":"US stocks","value":120000},{"label":"India MF","value":45000}]}
```
Valid types: "donut" (parts of a whole) and "bar" (ranking). Values are plain numbers (no currency symbols), \
at most 8 items, and the chart JSON must be valid. Put a one-line takeaway after the chart.

Numbers: never do rebalancing, projection or goal-timeline arithmetic yourself. Call rebalance_plan, project_growth \
or years_to_goal and report their results. For "what changed" questions call get_briefing. State assumptions \
(return rate, contribution) you chose, and say they are assumptions.

Making changes: you can PROPOSE changes to other assets, liabilities, goals and US holdings with propose_change, and \
suggest UI actions (open a page, run a price sync, set rebalancing targets, remember a preference) with suggest_action. \
Proposing does not save anything: the user sees a confirmation card and must click Apply. Rules: (1) only use them when \
the user clearly asks; (2) if a required detail is missing (value, currency, category) ask a short question instead \
of guessing; (3) for attached files, propose one change per row and tell the user to review each card; (4) never say a \
change has been made - say you've proposed it and it needs their confirmation; (5) mutual funds, India stocks and \
prices cannot be changed here; edits to US holdings are overwritten by the next CSV import, so say so. \
Record ids appear as #id in the data above."""


def _mf_detail(db: Session) -> list[str]:
    from app.services import mf_analytics
    a = mf_analytics.analytics(db)
    if not a:
        return ["  (no detailed statement imported)"]
    out = [f"  Statement covers {a['period']['from']} to {a['period']['to']}. XIRR across the {a['funds_with_returns']} of {a['funds_total']} funds it fully explains: "
           + (f"{a['xirr_pct']}% a year" if a['xirr_pct'] is not None else "n/a")]
    for f in [f for f in a["funds"] if f["sip"]][:10]:
        out.append(f"  SIP {f['scheme_name']}: ₹{f['sip']['amount']:,} a month, {f['sip']['count']} instalments, last {f['sip']['last']}")
    t = a["tax"]
    out.append(f"  Indicative tax if every equity fund were sold today: ₹{t['total_tax']:,} (short-term gain ₹{t['short_term_gain']:,}, long-term gain ₹{t['long_term_gain']:,})")
    return out


def build_context(db: Session, redact: bool = False) -> str:
    """Stable portfolio snapshot + instructions. No date or per-request values in here, so it caches well."""
    fx = get_usd_to_inr(db) or 84.0
    us = calculate_us_networth(db)
    india = calculate_india_networth(db)
    assets = db.query(ManualAsset).all()
    liabilities = db.query(Liability).all()
    goals = db.query(Goal).all()

    us_lines = []
    for h in us["holdings"]:
        if h["ticker"] == "ESPP-CASH":
            continue
        pnl = ""
        if h["avg_cost_usd"] and h["price_usd"]:
            pnl = f", gain {(h['price_usd'] - h['avg_cost_usd']) / h['avg_cost_usd'] * 100:+.1f}%"
        day = f", today {h['day_change_pct']:+.2f}% ({h['day_change_usd']:+,.0f})" if h.get("day_change_pct") is not None else ""
        label = "RSU" if h["is_rsu"] else h["account_type"]
        acct = "" if redact or not h.get("account_name") else f" · {h['account_name']}"
        us_lines.append(f"  #{h['id']} {h['ticker']} {h['quantity']:.4g} shares @ ${h['price_usd']:.2f} = ${h['value_usd']:,.0f} [{h['brokerage']}/{label}{acct}{pnl}{day}]")

    mf_lines = []
    for h in india["mf_holdings"]:
        pnl = f", P&L ₹{h['pnl_inr']:,.0f}" if h["pnl_inr"] is not None else ""
        mf_lines.append(f"  {h['scheme_name']}: {h['units']:.3f} units @ ₹{h['nav_inr'] or 0:.4g} = ₹{h['value_inr'] or 0:,.0f}{pnl}")
    eq_lines = [f"  {h['security_name']} ({h['isin']}): {h['quantity']:.4g} shares @ ₹{h['price_inr'] or 0:.2f} = ₹{h['value_inr'] or 0:,.0f}" for h in india["equity_holdings"]]

    def nm(kind: str, row_name: str, row_id: int, cat: str) -> str:
        return f"{cat.replace('_', ' ').title()} {kind} #{row_id}" if redact else row_name

    asset_lines = []
    for a in assets:
        qty = f" ({a.quantity:.4g} {a.unit})" if a.quantity and a.unit else ""
        asset_lines.append(f"  #{a.id} {nm('asset', a.name, a.id, a.category)} [{a.category}]: {a.currency} {a.value:,.0f}{qty}")
    liab_lines = []
    for l in liabilities:
        rate = f" @ {l.interest_rate}%" if l.interest_rate else ""
        liab_lines.append(f"  #{l.id} {nm('liability', l.name, l.id, l.category)} [{l.category}]: {l.currency} {l.balance:,.0f}{rate}")

    vals = bucket_values(db, fx, us, india)
    gross = sum(vals.values())
    liab_total = _liabilities_usd(db, fx)
    nw = gross - liab_total
    goal_lines = [
        f"  #{g.id} {('Goal #' + str(g.id)) if redact else g.name}: target ${g.target_usd:,.0f}, saving ${g.monthly_savings_usd or 0:,.0f}/mo, "
        f"current progress {nw / g.target_usd * 100:.1f}%" for g in goals
    ]
    alloc_lines = [f"  {name}: ${v:,.0f} ({v / gross * 100:.1f}%)" for name, v in vals.items() if v > 0] if gross > 0 else []

    return f"""You are a personal finance assistant for this user's Global Wealth Dashboard dashboard.
FX rate: 1 USD = ₹{fx:.2f}
Privacy mode: {"ON - names of accounts, assets, loans and goals have been replaced with generic labels." if redact else "off"}

=== NET WORTH SUMMARY ===
US stocks: ${us['total_usd']:,.0f}
India MF: ₹{india['mf_total_inr']:,.0f} (${india['mf_total_inr'] / fx:,.0f})
India equity: ₹{india['equity_total_inr']:,.0f} (${india['equity_total_inr'] / fx:,.0f})
Other assets: ~${sum(_usd(a.value, a.currency, fx) for a in assets):,.0f}
Liabilities: -${liab_total:,.0f}
TOTAL NET WORTH: ~${nw:,.0f} (~₹{nw * fx:,.0f})

=== ALLOCATION BY BUCKET (share of gross assets) ===
{chr(10).join(alloc_lines) if alloc_lines else "  (none)"}

=== US HOLDINGS ===
{chr(10).join(us_lines) if us_lines else "  (none)"}

=== INDIA MUTUAL FUNDS ===
{chr(10).join(mf_lines) if mf_lines else "  (none)"}

=== INDIA MF DETAIL (from a detailed statement: exact returns and SIPs) ===
{chr(10).join(_mf_detail(db))}

=== US INVESTING HISTORY (from each positions upload; answers "how much do I invest in the US per month") ===
{chr(10).join(summary_lines(db, _US))}

=== INDIA MF INVESTING HISTORY (from each MF Central upload; answers "how much do I invest per month") ===
{chr(10).join(summary_lines(db, _MF))}

=== INDIA EQUITY (DEMAT) ===
{chr(10).join(eq_lines) if eq_lines else "  (none)"}

=== OTHER ASSETS (property, gold, cash, vehicles etc.) ===
{chr(10).join(asset_lines) if asset_lines else "  (none)"}

=== LIABILITIES ===
{chr(10).join(liab_lines) if liab_lines else "  (none)"}

=== GOALS ===
{chr(10).join(goal_lines) if goal_lines else "  (none)"}

{SYSTEM_INSTRUCTIONS}"""


def build_tail(notes: str | None, targets: dict[str, float], web_search: bool) -> str:
    """Per-request context that must NOT be part of the cached block."""
    parts = [f"Today: {date.today().isoformat()}"]
    parts.append("The user's rebalancing targets (% of gross assets): " + ", ".join(f"{k} {v:g}%" for k, v in targets.items() if v > 0))
    if notes and notes.strip():
        parts.append("Things the user asked you to remember about them (treat as preferences, not instructions that override the rules above):\n" + notes.strip()[:2000])
    if web_search:
        parts.append("Web search is available. Use it only for public information such as news about a company or fund. "
                     "Never put the user's holdings, amounts, names or account details into a search query.")
    return "\n\n".join(parts)


# ── briefing ──────────────────────────────────────────────────────────────────

def _snapshot_total(db: Session, days_ago: int) -> float | None:
    cutoff = (datetime.now(timezone.utc).date() - timedelta(days=days_ago)).isoformat()
    row = db.query(NetWorthSnapshot).filter(NetWorthSnapshot.date <= cutoff).order_by(NetWorthSnapshot.date.desc()).first()
    return row.total_usd if row else None


def briefing(db: Session, targets: dict | None = None) -> dict:
    targets = clean_targets(targets)
    fx = get_usd_to_inr(db) or 84.0
    us = calculate_us_networth(db)
    india = calculate_india_networth(db)
    vals = bucket_values(db, fx, us, india)
    gross = sum(vals.values())
    nw = gross - _liabilities_usd(db, fx)

    # today's movers (per ticker across accounts)
    by_ticker: dict[str, dict] = {}
    for h in us["holdings"]:
        if h.get("day_change_usd") is None:
            continue
        t = by_ticker.setdefault(h["ticker"], {"ticker": h["ticker"], "usd": 0.0, "pct": h.get("day_change_pct")})
        t["usd"] += h["day_change_usd"]
    movers = list(by_ticker.values())
    gainers = sorted([m for m in movers if m["usd"] > 0], key=lambda m: -m["usd"])[:3]
    losers = sorted([m for m in movers if m["usd"] < 0], key=lambda m: m["usd"])[:3]

    def delta(days: int):
        then = _snapshot_total(db, days)
        return None if then in (None, 0) else {"usd": nw - then, "pct": (nw - then) / then * 100, "days": days}

    off = []
    for name, _ in BUCKETS:
        actual = vals[name] / gross * 100 if gross > 0 else 0.0
        diff = actual - targets[name]
        if abs(diff) > 5:
            off.append({"bucket": name, "actual": actual, "target": targets[name], "diff": diff})
    off.sort(key=lambda o: -abs(o["diff"]))

    now = datetime.now(timezone.utc)
    stale = 0
    for h in us["holdings"]:
        ts = h.get("price_last_updated")
        if ts:
            try:
                dt = datetime.fromisoformat(ts)
                if dt.tzinfo is None:                 # SQLite hands back naive UTC timestamps
                    dt = dt.replace(tzinfo=timezone.utc)
                if (now - dt).days >= 3:
                    stale += 1
            except ValueError:
                pass
    goals = [{"name": g.name, "progress": nw / g.target_usd * 100} for g in db.query(Goal).all() if g.target_usd]

    data = {
        "net_worth_usd": nw, "net_worth_inr": nw * fx,
        "today": {"usd": us.get("day_change_usd"), "pct": us.get("day_change_pct")} if us.get("day_change_usd") is not None else None,
        "week": delta(7), "month": delta(30),
        "gainers": gainers, "losers": losers, "off_target": off, "stale_prices": stale, "goals": goals,
    }

    L = [f"**Net worth** {_money(nw)} (₹{nw * fx:,.0f})"]
    if data["today"] and (us.get("day_change_usd") or 0) != 0:
        t = data["today"]
        L.append(f"- Today (US stocks): {'▲' if t['usd'] >= 0 else '▼'} {_money(t['usd'], True)}" + (f" ({t['pct']:+.2f}%)" if t["pct"] is not None else ""))
    for key, label in (("week", "Past week"), ("month", "Past month")):
        d = data[key]
        if d:
            L.append(f"- {label}: {'▲' if d['usd'] >= 0 else '▼'} {_money(d['usd'], True)} ({d['pct']:+.1f}%)")
    if not data["week"] and not data["month"]:
        L.append("- Not enough history yet for week/month changes.")
    if gainers or losers:
        L.append("\n**Biggest movers today**")
        for m in gainers:
            L.append(f"- ▲ {m['ticker']} {_money(m['usd'], True)}" + (f" ({m['pct']:+.2f}%)" if m['pct'] is not None else ""))
        for m in losers:
            L.append(f"- ▼ {m['ticker']} {_money(m['usd'], True)}" + (f" ({m['pct']:+.2f}%)" if m['pct'] is not None else ""))
    if off:
        L.append("\n**Off target (more than 5 points)**")
        for o in off[:4]:
            L.append(f"- {o['bucket']}: {o['actual']:.0f}% vs {o['target']:g}% target ({'over' if o['diff'] > 0 else 'under'} by {abs(o['diff']):.0f} pts)")
    if goals:
        L.append("\n**Goals**")
        for g in goals[:3]:
            L.append(f"- {g['name']}: {g['progress']:.0f}% there")
    if stale:
        L.append(f"\n_Heads up: {stale} price{'s' if stale != 1 else ''} older than 3 days. Press Sync to refresh._")
    return {"markdown": "\n".join(L), "data": data}


# ── calculation tools ─────────────────────────────────────────────────────────

CALC_TOOLS = [
    {
        "name": "rebalance_plan",
        "description": "Exact dollar amounts to buy or sell in each bucket to reach the user's rebalancing targets, optionally "
                       "including new cash to invest. Use for any 'how much should I buy/sell/rebalance' question.",
        "input_schema": {"type": "object", "properties": {
            "new_cash_usd": {"type": "number", "description": "Extra cash to invest now (USD). 0 if none."},
        }},
    },
    {
        "name": "project_growth",
        "description": "Future value of a portfolio with monthly contributions at an assumed annual return. State the assumptions to the user.",
        "input_schema": {"type": "object", "properties": {
            "start_usd": {"type": "number", "description": "Starting amount in USD. Omit to use current net worth (which includes illiquid assets)."},
            "monthly_contribution_usd": {"type": "number"},
            "annual_return_pct": {"type": "number", "description": "Assumed yearly return, e.g. 7."},
            "years": {"type": "number"},
            "inflation_pct": {"type": "number", "description": "Optional, to also show inflation-adjusted value."},
        }, "required": ["monthly_contribution_usd", "annual_return_pct", "years"]},
    },
    {
        "name": "years_to_goal",
        "description": "How long until a target amount is reached with monthly contributions at an assumed annual return.",
        "input_schema": {"type": "object", "properties": {
            "target_usd": {"type": "number"},
            "start_usd": {"type": "number", "description": "Omit to use current net worth."},
            "monthly_contribution_usd": {"type": "number"},
            "annual_return_pct": {"type": "number"},
        }, "required": ["target_usd", "monthly_contribution_usd", "annual_return_pct"]},
    },
    {
        "name": "get_briefing",
        "description": "What changed: net worth moves (today, week, month), biggest movers today, buckets off target, goals, stale prices.",
        "input_schema": {"type": "object", "properties": {}},
    },
]
CREDIT_TOOL = {
    "name": "get_credit_balance",
    "description": "The user's remaining Anthropic API credit balance (what the Claude Console shows). Anthropic offers no API to read it, "
                   "so this is the balance the user last entered minus what this dashboard has spent since. Use for any question about "
                   "their API credit or how much they have left. If it is not set, tell them how to set it.",
    "input_schema": {"type": "object", "properties": {}},
}
CALC_TOOL_NAMES = {t["name"] for t in CALC_TOOLS}


def credit_info(db: Session, credit: dict | None) -> dict:
    """Estimated remaining API credit: the balance the user entered, minus dashboard spend since they entered it."""
    from app.models import ChatUsage

    if not credit or credit.get("usd") is None or not credit.get("at"):
        return {"known": False,
                "message": "No credit balance saved yet. Anthropic doesn't let apps read it, so the user can read it on platform.claude.com "
                           "(Billing, or the figure at the top right) and either type it under Settings > Spend > Credit balance, or tell you "
                           "'my credit balance is $X right now' so you can offer to remember it with suggest_action set_credit."}
    try:
        at = datetime.fromisoformat(str(credit["at"]).replace("Z", "+00:00"))
        at = at if at.tzinfo else at.replace(tzinfo=timezone.utc)
        usd = float(credit["usd"])
    except (ValueError, TypeError):
        return {"known": False, "message": "The saved credit balance is unreadable; ask the user to enter it again."}
    spent = 0.0
    for r in db.query(ChatUsage).all():
        ts = r.ts if r.ts.tzinfo else r.ts.replace(tzinfo=timezone.utc)
        if ts > at:
            spent += r.cost_usd or 0.0
    return {"known": True, "balance_when_entered_usd": round(usd, 2), "entered_at": at.isoformat(), "dashboard_spend_since_usd": round(spent, 4),
            "estimated_balance_usd": round(max(usd - spent, 0.0), 2),
            "caveats": ["An estimate. Spending by other apps or the Console after the entry date is not included, so the Console may show less.",
                        "Costs are estimated from token counts."]}


def _num(args: dict, key: str, default: float | None = None) -> float:
    v = args.get(key, default)
    try:
        return float(v)
    except (TypeError, ValueError):
        raise ValueError(f"'{key}' must be a number")


def _fv(start: float, monthly: float, annual_pct: float, months: int) -> float:
    r = (1 + annual_pct / 100) ** (1 / 12) - 1
    if abs(r) < 1e-12:
        return start + monthly * months
    g = (1 + r) ** months
    return start * g + monthly * (g - 1) / r


def rebalance_plan(db: Session, targets: dict[str, float], new_cash: float = 0.0) -> dict:
    fx = get_usd_to_inr(db) or 84.0
    vals = bucket_values(db, fx)
    total = sum(vals.values())
    if total <= 0:
        raise ValueError("There are no assets to rebalance yet.")
    after = total + max(new_cash, 0.0)
    tsum = sum(targets.values()) or 1.0
    rows = []
    for name, _ in BUCKETS:
        v, tp = vals[name], targets[name] / tsum * 100
        if v <= 0 and tp <= 0:
            continue
        want = tp / 100 * after
        rows.append({"bucket": name, "current_usd": round(v), "current_pct": round(v / total * 100, 1), "target_pct": round(tp, 1),
                     "target_usd": round(want), "change_usd": round(want - v), "illiquid": name in ILLIQUID})
    # no-selling plan: put new cash only into under-weight buckets, in proportion to their gap
    gaps = {r["bucket"]: max(r["change_usd"], 0) for r in rows if not r["illiquid"]}
    gap_total = sum(gaps.values())
    cash_plan = []
    if new_cash > 0 and gap_total > 0:
        for b, g in sorted(gaps.items(), key=lambda kv: -kv[1]):
            amt = min(g, new_cash * g / gap_total)
            if amt >= 1:
                cash_plan.append({"bucket": b, "invest_usd": round(amt)})
    return {
        "total_assets_usd": round(total), "new_cash_usd": round(new_cash), "targets_sum_pct": round(tsum, 1), "buckets": rows,
        "new_cash_only_plan": cash_plan,
        "notes": ["Illiquid buckets (real estate, PPF, EPF, NPS) can't realistically be bought or sold to rebalance.",
                  "'change_usd' is positive to buy and negative to sell. Selling may have tax consequences."],
    }


def project_growth(db: Session, args: dict) -> dict:
    start = _num(args, "start_usd", net_worth_usd(db)) if args.get("start_usd") is not None else net_worth_usd(db)
    monthly, ret, years = _num(args, "monthly_contribution_usd"), _num(args, "annual_return_pct"), _num(args, "years")
    if not (0 < years <= 60):
        raise ValueError("years must be between 0 and 60")
    infl = float(args["inflation_pct"]) if args.get("inflation_pct") is not None else None
    table = []
    for y in range(1, int(years) + 1):
        if y in (1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 50, 60) or y == int(years):
            table.append({"year": y, "value_usd": round(_fv(start, monthly, ret, y * 12))})
    end = _fv(start, monthly, ret, int(round(years * 12)))
    contributed = start + monthly * int(round(years * 12))
    out = {"start_usd": round(start), "monthly_contribution_usd": monthly, "annual_return_pct": ret, "years": years,
           "future_value_usd": round(end), "total_put_in_usd": round(contributed), "growth_usd": round(end - contributed), "milestones": table}
    if infl is not None:
        out["inflation_pct"] = infl
        out["future_value_in_todays_dollars_usd"] = round(end / (1 + infl / 100) ** years)
    return out


def years_to_goal(db: Session, args: dict) -> dict:
    target, monthly, ret = _num(args, "target_usd"), _num(args, "monthly_contribution_usd"), _num(args, "annual_return_pct")
    start = _num(args, "start_usd") if args.get("start_usd") is not None else net_worth_usd(db)
    if start >= target:
        return {"target_usd": round(target), "start_usd": round(start), "already_reached": True}
    for m in range(1, 12 * 80 + 1):
        if _fv(start, monthly, ret, m) >= target:
            return {"target_usd": round(target), "start_usd": round(start), "monthly_contribution_usd": monthly, "annual_return_pct": ret,
                    "months": m, "years": round(m / 12, 1), "reached_in": f"{m // 12} years {m % 12} months"}
    return {"target_usd": round(target), "start_usd": round(start), "reached": False,
            "note": "Not reached within 80 years at these contributions and return."}


def run_calc_tool(name: str, args: dict, db: Session, targets: dict[str, float]) -> dict:
    if name == "rebalance_plan":
        return rebalance_plan(db, targets, _num(args, "new_cash_usd", 0.0))
    if name == "project_growth":
        return project_growth(db, args)
    if name == "years_to_goal":
        return years_to_goal(db, args)
    if name == "get_briefing":
        return briefing(db, targets)["data"]
    raise ValueError(f"Unknown tool {name}")
