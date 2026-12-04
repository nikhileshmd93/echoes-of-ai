"""Tests for the Fidelity Portfolio Positions CSV parser."""
import pytest

from app.services.fidelity_parser import (
    _account_type,
    _classify_symbol,
    _parse_float,
    _synthetic_ticker,
    parse_positions_csv,
)


# ── sample file ──────────────────────────────────────────────────────────────

def test_sample_file_parses_every_position(sample_csv_bytes):
    result = parse_positions_csv(sample_csv_bytes)

    tickers = [h["ticker"] for h in result["holdings"]]
    assert tickers == ["VTI", "AAPL", "SPAXX", "VXUS", "MSFT", "SAMPLE_TARGET_DATE_2"]
    assert result["brokerages_found"] == ["fidelity"]
    assert result["rows_skipped"] == 0
    assert result["warnings"] == []


def test_sample_file_total_matches_csv(sample_csv_bytes):
    result = parse_positions_csv(sample_csv_bytes)
    assert result["total_value_csv"] == pytest.approx(15000 + 4400 + 1200 + 5200 + 4300 + 2500)


def test_sample_file_account_types(sample_csv_bytes):
    by_ticker = {h["ticker"]: h for h in parse_positions_csv(sample_csv_bytes)["holdings"]}
    assert by_ticker["VTI"]["account_type"] == "taxable"
    assert by_ticker["VXUS"]["account_type"] == "roth_ira"
    assert by_ticker["SAMPLE_TARGET_DATE_2"]["account_type"] == "401k"


# ── special rows ─────────────────────────────────────────────────────────────

def test_money_market_uses_current_value_at_one_dollar(sample_csv_bytes):
    spaxx = next(h for h in parse_positions_csv(sample_csv_bytes)["holdings"] if h["ticker"] == "SPAXX")
    assert spaxx["quantity"] == pytest.approx(1200.0)
    assert spaxx["last_price_usd"] == 1.0


def test_average_cost_falls_back_to_total_divided_by_quantity(make_csv):
    csv = make_csv('X1,INDIVIDUAL,VTI,VANGUARD,10,$300.00,"$3,000.00",,"$2,500.00"')
    holding = parse_positions_csv(csv)["holdings"][0]
    assert holding["avg_cost_usd"] == pytest.approx(250.0)


def test_fractional_quantity_is_back_calculated_from_current_value(make_csv):
    # Fidelity shows 0.001 shares but the real position is worth $900 at $600,000/share.
    csv = make_csv('X1,INDIVIDUAL,BRK.A,BERKSHIRE HATHAWAY,0.001,"$600,000.00",$900.00,,')
    holding = parse_positions_csv(csv)["holdings"][0]
    assert holding["ticker"] == "BRK.A"
    assert holding["quantity"] == pytest.approx(0.0015)


def test_robinhood_rows_are_detected_by_uuid_account_number(make_csv):
    csv = make_csv('1a2b-3c4d,ROBINHOOD INDIVIDUAL,TSLA,TESLA INC,2,$250.00,$500.00,$200.00,$400.00')
    result = parse_positions_csv(csv)
    assert result["brokerages_found"] == ["robinhood"]
    assert result["holdings"][0]["brokerage"] == "robinhood"


def test_robinhood_crypto_ticker_comes_from_description(make_csv):
    csv = make_csv('1a2b-3c4d,ROBINHOOD CRYPTO,,176.980 DOGE,176.98,$0.40,$70.79,,')
    assert parse_positions_csv(csv)["holdings"][0]["ticker"] == "DOGE"


def test_cusip_symbols_are_kept(make_csv):
    csv = make_csv('X3,ACME 401K,31617E471,STABLE VALUE FUND,100,$10.00,"$1,000.00",,')
    holding = parse_positions_csv(csv)["holdings"][0]
    assert holding["ticker"] == "31617E471"


@pytest.mark.parametrize(
    "row, reason",
    [
        ("X1,INDIVIDUAL,AAPL,PENDING ACTIVITY,1,$1.00,$1.00,,", "pending activity"),
        ("X3,ACME 401K,,BROKERAGELINK,1,$1.00,$1.00,,", "BROKERAGELINK"),
        ("X1,INDIVIDUAL,NOT A TICKER!,JUNK,1,$1.00,$1.00,,", "invalid symbol"),
        ("X1,INDIVIDUAL,AAPL,APPLE INC,0,$1.00,$0.00,,", "zero/missing quantity"),
    ],
)
def test_rows_that_should_be_skipped(make_csv, row, reason):
    result = parse_positions_csv(make_csv(row))
    assert result["holdings"] == []
    assert result["rows_skipped"] == 1
    assert reason in result["skipped_details"][0]


def test_footer_rows_without_account_are_ignored_silently(make_csv):
    csv = make_csv(
        "X1,INDIVIDUAL,AAPL,APPLE INC,1,$100.00,$100.00,,",
        '"The data and information in this spreadsheet is provided to you solely for your use",,,,,,,,',
    )
    result = parse_positions_csv(csv)
    assert len(result["holdings"]) == 1
    assert result["rows_skipped"] == 0


def test_headers_are_case_insensitive(make_csv):
    header = "account number,account name,symbol,description,quantity,last price,current value,average cost basis,cost basis total"
    csv = make_csv("X1,INDIVIDUAL,AAPL,APPLE INC,1,$100.00,$100.00,,", header=header)
    assert [h["ticker"] for h in parse_positions_csv(csv)["holdings"]] == ["AAPL"]


def test_byte_order_mark_is_handled(make_csv):
    csv = b"\xef\xbb\xbf" + make_csv("X1,INDIVIDUAL,AAPL,APPLE INC,1,$100.00,$100.00,,")
    assert len(parse_positions_csv(csv)["holdings"]) == 1


def test_empty_file_returns_warning(make_csv):
    result = parse_positions_csv(make_csv())
    assert result["holdings"] == []
    assert result["warnings"]


# ── helpers ──────────────────────────────────────────────────────────────────

@pytest.mark.parametrize(
    "raw, expected",
    [
        ("$1,234.56", 1234.56),
        ("+$12.00", 12.0),
        ("-3.5%", -3.5),
        ("0.5 / BTC", 0.5),
        ("--", None),
        ("N/A", None),
        ("", None),
        (None, None),
        ("abc", None),
    ],
)
def test_parse_float(raw, expected):
    assert _parse_float(raw) == expected


@pytest.mark.parametrize(
    "symbol, expected",
    [
        ("AAPL", ("ticker", "AAPL")),
        ("BRK.B", ("ticker", "BRK.B")),
        ("SPAXX**", ("ticker", "SPAXX")),
        ("BTC/USD", ("ticker", "BTC")),
        ("31617E471", ("cusip", "31617E471")),
        ("", ("empty", "")),
        ("***", ("invalid", "")),
        ("TOOLONGTICKER", ("invalid", "TOOLONGTICKER")),
    ],
)
def test_classify_symbol(symbol, expected):
    assert _classify_symbol(symbol) == expected


@pytest.mark.parametrize(
    "name, expected",
    [
        ("ROTH IRA", "roth_ira"),
        ("ROLLOVER IRA", "ira"),
        ("ACME 401K", "401k"),
        ("ACME 401(K) PLAN", "401k"),
        ("HEALTH SAVINGS ACCOUNT", "hsa"),
        ("INDIVIDUAL", "taxable"),
    ],
)
def test_account_type(name, expected):
    assert _account_type(name) == expected


def test_synthetic_ticker_is_stable_and_short():
    ticker = _synthetic_ticker("Sample Target-Date 2050 Fund (Class K)")
    assert ticker == _synthetic_ticker("Sample Target-Date 2050 Fund (Class K)")
    assert ticker == "SAMPLE_TARGETDATE_20"  # first 4 words, punctuation removed, max 20 chars
