from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, Float, Integer, String
from app.db import Base


def _now():
    return datetime.now(timezone.utc)


# Dollar-valued entries the user maintains by hand (price is always $1.00): never imported, never price-synced.
ESPP_TICKER = "ESPP-CASH"


class StockHolding(Base):
    __tablename__ = "stock_holdings"

    id = Column(Integer, primary_key=True)
    ticker = Column(String, nullable=False)
    quantity = Column(Float, nullable=False)
    avg_cost_usd = Column(Float, nullable=True)
    brokerage = Column(String, nullable=False)   # fidelity | robinhood | merrill | other
    account_type = Column(String, default="taxable")  # taxable | ira | roth_ira | 401k | hsa
    account_name = Column(String, nullable=True)  # e.g. "Roth IRA", "Mutual Funds", "ETFs"
    is_rsu = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class AccountOverride(Base):
    """User-chosen account type for an account name (e.g. tag "Stocks I" as ESPP).
    Survives re-imports, which would otherwise reset it to the parser's guess."""
    __tablename__ = "account_overrides"

    account_name = Column(String, primary_key=True)
    account_type = Column(String, nullable=False)


class ChatUsage(Base):
    """One row per assistant reply: tokens and estimated cost, so the UI can show spend per reply and per month."""
    __tablename__ = "chat_usage"

    id = Column(Integer, primary_key=True)
    ts = Column(DateTime(timezone=True), default=_now, index=True)
    model = Column(String, nullable=False)
    input_tokens = Column(Integer, default=0)
    output_tokens = Column(Integer, default=0)
    cache_read_tokens = Column(Integer, default=0)
    cache_write_tokens = Column(Integer, default=0)
    searches = Column(Integer, default=0)
    cost_usd = Column(Float, default=0.0)


class PriceCache(Base):
    __tablename__ = "price_cache"

    ticker = Column(String, primary_key=True)
    price_usd = Column(Float, nullable=False)
    prev_close_usd = Column(Float, nullable=True)   # previous trading day's close, for "today's change"
    last_updated = Column(DateTime(timezone=True), default=_now)


class FXRate(Base):
    __tablename__ = "fx_rates"

    id = Column(Integer, primary_key=True)
    from_currency = Column(String, nullable=False)
    to_currency = Column(String, nullable=False)
    rate = Column(Float, nullable=False)
    last_updated = Column(DateTime(timezone=True), default=_now)


# ── India assets ────────────────────────────────────────────────────────────

class MFHolding(Base):
    __tablename__ = "mf_holdings"

    id = Column(Integer, primary_key=True)
    scheme_name = Column(String, nullable=False)
    isin = Column(String, nullable=True)
    folio_no = Column(String, nullable=True)
    units = Column(Float, nullable=False)
    avg_cost_inr = Column(Float, nullable=True)   # invested_inr / units
    # NAV stored directly from PDF (MF Central) — bypasses AMFI for funds
    # that are absent from AMFI's NAVAll.txt (e.g. arbitrage funds).
    nav_inr = Column(Float, nullable=True)
    nav_date = Column(String, nullable=True)
    source = Column(String, default="cdsl_cas")   # cdsl_cas | mfcentral
    imported_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class IndiaEquityHolding(Base):
    __tablename__ = "india_equity_holdings"

    id = Column(Integer, primary_key=True)
    isin = Column(String, nullable=False)
    security_name = Column(String, nullable=False)
    quantity = Column(Float, nullable=False)
    price_inr = Column(Float, nullable=True)      # updated by sync
    avg_cost_inr = Column(Float, nullable=True)
    nse_symbol = Column(String, nullable=True)    # resolved from NSE ISIN map
    imported_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class NAVCache(Base):
    """Daily NAV for MF ISINs fetched from AMFI."""
    __tablename__ = "nav_cache"

    isin = Column(String, primary_key=True)
    scheme_name = Column(String, nullable=True)
    nav_inr = Column(Float, nullable=False)
    nav_date = Column(String, nullable=True)
    last_updated = Column(DateTime(timezone=True), default=_now)


class NetWorthSnapshot(Base):
    """Daily net worth snapshots taken on each sync."""
    __tablename__ = "networth_snapshots"

    id = Column(Integer, primary_key=True)
    date = Column(String, nullable=False, unique=True)   # YYYY-MM-DD
    total_usd = Column(Float, nullable=False)
    total_inr = Column(Float, nullable=True)
    us_total_usd = Column(Float, default=0.0)
    india_total_inr = Column(Float, default=0.0)
    assets_usd = Column(Float, default=0.0)              # manual assets in USD equiv
    liabilities_usd = Column(Float, default=0.0)
    created_at = Column(DateTime(timezone=True), default=_now)


class Goal(Base):
    """FIRE / savings goals."""
    __tablename__ = "goals"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    target_usd = Column(Float, nullable=False)
    monthly_savings_usd = Column(Float, nullable=True)
    notes = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class Liability(Base):
    """Loans, mortgages, credit cards, and other debts."""
    __tablename__ = "liabilities"

    id = Column(Integer, primary_key=True)
    name = Column(String, nullable=False)
    category = Column(String, nullable=False)   # mortgage | car_loan | student_loan | personal_loan | credit_card | other
    currency = Column(String, default="USD")    # USD | INR
    balance = Column(Float, nullable=False)     # outstanding balance
    interest_rate = Column(Float, nullable=True)  # annual % rate
    emi = Column(Float, nullable=True)            # monthly payment; with it the balance is paid down automatically
    accrued_on = Column(String, nullable=True)    # YYYY-MM-DD the balance is correct for
    notes = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class ManualAsset(Base):
    """Manually tracked assets: real estate, gold, cash, PPF, EPF, NPS, etc."""
    __tablename__ = "manual_assets"

    id = Column(Integer, primary_key=True)
    category = Column(String, nullable=False)   # real_estate | cash | gold | ppf | epf | nps | other
    name = Column(String, nullable=False)
    currency = Column(String, default="INR")    # INR | USD
    value = Column(Float, nullable=False)       # current value in the asset's currency
    quantity = Column(Float, nullable=True)     # grams for gold, sqft for real estate, etc.
    unit = Column(String, nullable=True)        # "g", "sqft", etc.
    notes = Column(String, nullable=True)
    rate_pct = Column(Float, nullable=True)     # effective annual rate: value grows by this each day (FD, PPF, EPF...)
    accrued_on = Column(String, nullable=True)  # YYYY-MM-DD the stored value is correct for
    auto_gold = Column(Boolean, default=False)  # gold: value = grams x market price, refreshed automatically
    val_model = Column(String, nullable=True)   # real estate: JSON parameters of the estimate (see services/property_model.py)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)


class CashFlow(Base):
    """Money the user put into (deposit) or took out of (withdrawal) their net worth. Lets returns exclude contributions."""
    __tablename__ = "cash_flows"

    id = Column(Integer, primary_key=True)
    date = Column(String, nullable=False)        # YYYY-MM-DD
    kind = Column(String, nullable=False)        # deposit | withdrawal
    amount = Column(Float, nullable=False)       # positive, in `currency`
    currency = Column(String, default="USD")     # USD | INR
    amount_usd = Column(Float, nullable=False)   # converted when it was recorded
    note = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), default=_now)


class DividendCache(Base):
    """Trailing-12-month dividends per share for a ticker, so the income view doesn't hit Yahoo on every load."""
    __tablename__ = "dividend_cache"

    ticker = Column(String, primary_key=True)
    annual_dps = Column(Float, default=0.0)      # dividends per share paid in the last 12 months
    months_json = Column(String, default="[]")   # [[month 1-12, dps], ...]
    fetched_at = Column(DateTime(timezone=True), default=_now)


class MFImportSnapshot(Base):
    """One row per scheme per MF Central import. Imports replace mf_holdings, so this keeps the history
    (invested amount over time) from which monthly investing is worked out."""
    __tablename__ = "mf_import_snapshots"

    id = Column(Integer, primary_key=True)
    imported_on = Column(String, nullable=False, index=True)   # YYYY-MM-DD (UTC)
    scheme_name = Column(String, nullable=False)
    isin = Column(String, nullable=True)
    folio_no = Column(String, nullable=True)
    units = Column(Float, nullable=False)
    invested_inr = Column(Float, nullable=True)
    value_inr = Column(Float, nullable=True)


class EsppBalanceSnapshot(Base):
    """The ESPP contributing balance each time it was updated. Rises are payroll contributions; a drop is the purchase."""
    __tablename__ = "espp_balance_snapshots"

    id = Column(Integer, primary_key=True)
    on_date = Column(String, nullable=False, index=True)       # YYYY-MM-DD (UTC)
    amount_usd = Column(Float, nullable=False)


class USImportSnapshot(Base):
    """One row per position per US positions import (see MFImportSnapshot)."""
    __tablename__ = "us_import_snapshots"

    id = Column(Integer, primary_key=True)
    imported_on = Column(String, nullable=False, index=True)   # YYYY-MM-DD (UTC)
    account_name = Column(String, nullable=True)
    ticker = Column(String, nullable=False)
    quantity = Column(Float, nullable=False)
    invested_usd = Column(Float, nullable=True)                # cost basis (quantity x average cost)
    value_usd = Column(Float, nullable=True)


class MFTransaction(Base):
    """Every purchase / SIP / redemption read from a detailed statement (CAS). Lets the app work out exact returns."""
    __tablename__ = "mf_transactions"

    id = Column(Integer, primary_key=True)
    isin = Column(String, nullable=False, index=True)
    scheme_name = Column(String, nullable=False)
    date = Column(String, nullable=False)          # YYYY-MM-DD
    kind = Column(String, nullable=False)          # buy | sell
    is_sip = Column(Boolean, default=False)
    amount_inr = Column(Float, nullable=False)     # positive
    nav = Column(Float, nullable=True)
    units = Column(Float, nullable=False)          # positive
