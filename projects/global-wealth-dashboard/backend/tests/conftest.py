"""Shared test setup.

Environment variables are set before the app is imported, so every test run uses a
throwaway SQLite database and auth file instead of the real ones.
"""
import os
import pathlib
import tempfile

_TMP = tempfile.mkdtemp(prefix="gwd-tests-")
os.environ["DATABASE_URL"] = f"sqlite:///{_TMP}/test.db"
os.environ["OW_AUTH"] = "on"
os.environ["OW_AUTH_FILE"] = f"{_TMP}/auth.json"

import pytest  # noqa: E402

SAMPLE_CSV = pathlib.Path(__file__).resolve().parents[2] / "sample_data" / "fidelity_positions_sample.csv"

HEADER = "Account Number,Account Name,Symbol,Description,Quantity,Last Price,Current Value,Average Cost Basis,Cost Basis Total"


@pytest.fixture
def sample_csv_bytes() -> bytes:
    return SAMPLE_CSV.read_bytes()


@pytest.fixture
def make_csv():
    """Build a Fidelity-style CSV from data rows, with the standard header."""
    def _make(*rows: str, header: str = HEADER) -> bytes:
        return ("\n".join([header, *rows]) + "\n").encode("utf-8")
    return _make


@pytest.fixture
def client(monkeypatch):
    """API client with the background price-sync scheduler switched off."""
    from fastapi.testclient import TestClient
    import app.main as main

    class _NoScheduler:
        def shutdown(self):
            pass

    monkeypatch.setattr(main, "start_scheduler", lambda: _NoScheduler())
    with TestClient(main.app) as c:
        yield c
