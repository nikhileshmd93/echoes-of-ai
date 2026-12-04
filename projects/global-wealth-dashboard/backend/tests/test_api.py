"""API smoke tests: the app starts, health is public, and data endpoints need a login."""
import pytest

from app.auth import is_protected


def test_health_is_public(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@pytest.mark.parametrize("path", ["/networth/", "/holdings/", "/goals/", "/liabilities/", "/assets/", "/docs", "/openapi.json"])
def test_data_endpoints_require_login(client, path):
    response = client.get(path)
    assert response.status_code == 401
    assert response.json() == {"detail": "Not authenticated"}


def test_cors_preflight_is_not_blocked_by_auth(client):
    response = client.options(
        "/networth/",
        headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"},
    )
    assert response.status_code == 200


@pytest.mark.parametrize(
    "path, expected",
    [
        ("/networth", True),
        ("/holdings/123", True),
        ("/chat", True),
        ("/assets", True),
        ("/assets/5", True),
        ("/assets/gold-price", True),
        ("/assets/index-abc123.js", False),  # built frontend file
        ("/health", False),
        ("/auth/status", False),
        ("/", False),
    ],
)
def test_is_protected(path, expected):
    assert is_protected(path) is expected
