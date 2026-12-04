from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, Float, Integer, String
from app.db import Base


def _now():
    return datetime.now(timezone.utc)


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


class PriceCache(Base):
    __tablename__ = "price_cache"

    ticker = Column(String, primary_key=True)
    price_usd = Column(Float, nullable=False)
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
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)
