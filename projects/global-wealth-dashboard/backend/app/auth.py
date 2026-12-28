"""Login for a single-user, local-first app.

* **On the Mac** (requests that really come from loopback): Touch ID only, via WebAuthn passkeys.
  Password login is refused for local requests, so there is no password to guess or phish on the Mac.
* **On the phone / other devices** (requests from the LAN): username + password. The password is set
  from the Mac, stored as a salted scrypt hash, and can be turned off.
* A successful login sets an HttpOnly, SameSite=Lax cookie carrying an HMAC-signed expiry token.
  Every data endpoint answers 401 without it (see `auth_middleware`).
* First-time setup (registering the fingerprint) is only possible from the Mac itself.
* Repeated failures lock that client out for a few minutes.

Secrets live in a private file (`.ow_auth.json`, mode 600, git-ignored), never in the database.
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel
from starlette.responses import JSONResponse, RedirectResponse
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.structs import (
    AuthenticatorAttachment,
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

# OW_AUTH=off disables the login screen entirely (the published run.sh does this for a plain local install).
AUTH_ENABLED = os.getenv("OW_AUTH", "on").strip().lower() not in ("off", "0", "false", "no")
AUTH_FILE = Path(os.getenv("OW_AUTH_FILE", Path(__file__).resolve().parent.parent / ".ow_auth.json"))
COOKIE = "ow_session"
TTL = 30 * 86400
MIN_LEN = 8
MAX_FAILS = 5
LOCK_SECONDS = 300
RP_ID = "localhost"          # Touch ID / passkeys only work on the Mac at http://localhost
RP_NAME = "Global Wealth Dashboard"

router = APIRouter(prefix="/auth", tags=["auth"])
_lock = threading.Lock()
_fails: dict[str, list[float]] = {}          # ip -> [count, locked_until]
_challenges: dict[str, tuple[bytes, float]] = {}  # id -> (challenge, expiry)
_handoffs: dict[str, float] = {}                  # one-time token -> expiry

# Paths that need a session. Everything else (SPA shell, static files, /auth/*, /health) is public.
_API_PREFIXES = ("/networth", "/holdings", "/india", "/liabilities", "/goals", "/chat", "/sync", "/cashflows", "/insights", "/backup", "/docs", "/redoc", "/openapi.json")


def is_protected(path: str) -> bool:
    if path.startswith(_API_PREFIXES):
        return True
    if path == "/assets" or path.startswith("/assets/"):
        last = path.rsplit("/", 1)[-1]
        # /assets/<file.ext> is the built frontend; /assets/, /assets/5, /assets/gold-price are the API
        return not (path.startswith("/assets/") and "." in last)
    return False


# ── storage ──────────────────────────────────────────────────────────────────

def _load() -> dict | None:
    try:
        return json.loads(AUTH_FILE.read_text())
    except Exception:
        return None


def _save(d: dict) -> None:
    AUTH_FILE.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(AUTH_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(d, f)
    os.chmod(AUTH_FILE, 0o600)


def _fresh() -> dict:
    return {"secret": secrets.token_hex(32), "pwv": secrets.token_hex(8), "passkeys": [], "password": None, "user_id": secrets.token_hex(16)}


def is_configured() -> bool:
    rec = _load()
    return bool(rec and rec.get("passkeys"))


# ── passwords ────────────────────────────────────────────────────────────────

def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)


def _make_password(username: str, password: str) -> dict:
    salt = secrets.token_bytes(16)
    return {"username": username.strip().lower(), "salt": salt.hex(), "hash": _scrypt(password, salt).hex()}


def _check_password(rec: dict, username: str, password: str) -> bool:
    pw = rec.get("password")
    if not pw:
        # still burn time so a missing password isn't distinguishable by timing
        _scrypt(password, b"\x00" * 16)
        return False
    ok_pw = hmac.compare_digest(_scrypt(password, bytes.fromhex(pw["salt"])).hex(), pw["hash"])
    ok_user = hmac.compare_digest(pw["username"], username.strip().lower())
    return ok_pw and ok_user


# ── sessions ─────────────────────────────────────────────────────────────────

def _sign(rec: dict, payload: str) -> str:
    return hmac.new(bytes.fromhex(rec["secret"]), payload.encode(), hashlib.sha256).hexdigest()


def _make_token(rec: dict) -> str:
    payload = base64.urlsafe_b64encode(json.dumps({"exp": int(time.time()) + TTL, "pwv": rec["pwv"]}).encode()).decode()
    return f"{payload}.{_sign(rec, payload)}"


def valid_token(token: str | None) -> bool:
    rec = _load()
    if not rec or not token or "." not in token:
        return False
    payload, sig = token.rsplit(".", 1)
    if not hmac.compare_digest(sig, _sign(rec, payload)):
        return False
    try:
        data = json.loads(base64.urlsafe_b64decode(payload.encode()))
    except Exception:
        return False
    return data.get("pwv") == rec["pwv"] and data.get("exp", 0) > time.time()


def _set_cookie(resp: Response, rec: dict) -> None:
    resp.set_cookie(COOKIE, _make_token(rec), max_age=TTL, httponly=True, samesite="lax", path="/")


def client_ip(request: Request) -> str:
    # The backend only listens on 127.0.0.1, so the only thing that can set X-Real-IP is our own nginx.
    return request.headers.get("x-real-ip") or (request.client.host if request.client else "unknown")


def _own_ips() -> set[str]:
    """Addresses that belong to this Mac, so opening the app via its own Wi-Fi IP still counts as 'the Mac'."""
    import socket

    ips = {"127.0.0.1", "::1"}
    try:
        ips.update(socket.gethostbyname_ex(socket.gethostname())[2])
    except Exception:
        pass
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))  # no packet is sent; just asks the OS which interface it would use
            ips.add(s.getsockname()[0])
    except Exception:
        pass
    return ips


def is_local(request: Request) -> bool:
    return client_ip(request) in _own_ips()


def _authed(request: Request) -> bool:
    return valid_token(request.cookies.get(COOKIE))


async def auth_middleware(request: Request, call_next):
    if not AUTH_ENABLED or request.method == "OPTIONS" or not is_protected(request.url.path):
        return await call_next(request)
    if _authed(request):
        return await call_next(request)
    return JSONResponse({"detail": "Not authenticated"}, status_code=401)


# ── rate limiting / challenges ───────────────────────────────────────────────

def _check_lock(ip: str) -> None:
    with _lock:
        entry = _fails.get(ip)
        if entry and entry[1] > time.time():
            raise HTTPException(status_code=429, detail=f"Too many attempts. Try again in {int(entry[1] - time.time()) + 1}s.")


def _record_fail(ip: str) -> None:
    with _lock:
        entry = _fails.setdefault(ip, [0, 0.0])
        entry[0] += 1
        if entry[0] >= MAX_FAILS:
            entry[0] = 0
            entry[1] = time.time() + LOCK_SECONDS


def _clear_fails(ip: str) -> None:
    with _lock:
        _fails.pop(ip, None)


def _put_challenge(challenge: bytes) -> str:
    cid = secrets.token_urlsafe(16)
    with _lock:
        now = time.time()
        for k in [k for k, (_, exp) in _challenges.items() if exp < now]:
            _challenges.pop(k, None)
        _challenges[cid] = (challenge, now + 120)
    return cid


def _pop_challenge(cid: str) -> bytes:
    with _lock:
        item = _challenges.pop(cid, None)
    if not item or item[1] < time.time():
        raise HTTPException(status_code=400, detail="That attempt expired. Please try again.")
    return item[0]


def _require_local(request: Request, what: str) -> None:
    if not is_local(request):
        raise HTTPException(status_code=403, detail=f"{what} can only be done on the Mac itself (open http://localhost there).")


def _origin(request: Request) -> str:
    origin = request.headers.get("origin", "")
    host = urlparse(origin).hostname
    if host != "localhost":
        raise HTTPException(status_code=400, detail="Touch ID only works at http://localhost on the Mac.")
    return origin


# ── routes ───────────────────────────────────────────────────────────────────

class CredentialBody(BaseModel):
    challenge_id: str
    credential: dict


class PasswordBody(BaseModel):
    username: str
    password: str


@router.get("/status")
def status(request: Request):
    rec = _load()
    if not AUTH_ENABLED:
        return {"enabled": False, "configured": True, "authenticated": True, "is_local": True, "has_password": False, "username": None}
    return {
        "enabled": True,
        "configured": bool(rec and rec.get("passkeys")),
        "authenticated": _authed(request),
        "is_local": is_local(request),
        "has_password": bool(rec and rec.get("password")),
        "username": rec["password"]["username"] if rec and rec.get("password") and _authed(request) else None,
    }


@router.post("/passkey/register/options")
def register_options(request: Request):
    """Start registering a fingerprint. Allowed on the Mac, and only for first-time setup or when already signed in."""
    _require_local(request, "Setting up Touch ID")
    rec = _load()
    if rec and rec.get("passkeys") and not _authed(request):
        raise HTTPException(status_code=401, detail="Sign in first.")
    rec = rec or _fresh()
    opts = generate_registration_options(
        rp_id=RP_ID,
        rp_name=RP_NAME,
        user_id=bytes.fromhex(rec["user_id"]),
        user_name="owner",
        user_display_name="Global Wealth Dashboard owner",
        authenticator_selection=AuthenticatorSelectionCriteria(
            authenticator_attachment=AuthenticatorAttachment.PLATFORM,  # the Mac's built-in Touch ID
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.REQUIRED,      # must be a real fingerprint, not just a tap
        ),
        exclude_credentials=[PublicKeyCredentialDescriptor(id=base64url_to_bytes(p["id"])) for p in rec.get("passkeys", [])],
    )
    return {"challenge_id": _put_challenge(opts.challenge), "options": json.loads(options_to_json(opts))}


@router.post("/passkey/register/verify")
def register_verify(body: CredentialBody, request: Request, response: Response):
    _require_local(request, "Setting up Touch ID")
    rec = _load()
    if rec and rec.get("passkeys") and not _authed(request):
        raise HTTPException(status_code=401, detail="Sign in first.")
    rec = rec or _fresh()
    challenge = _pop_challenge(body.challenge_id)
    try:
        v = verify_registration_response(
            credential=body.credential,
            expected_challenge=challenge,
            expected_rp_id=RP_ID,
            expected_origin=_origin(request),
            require_user_verification=True,
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Couldn't verify the fingerprint: {e}")
    rec["passkeys"].append({
        "id": bytes_to_base64url(v.credential_id),
        "public_key": bytes_to_base64url(v.credential_public_key),
        "sign_count": v.sign_count,
        "created": int(time.time()),
    })
    _save(rec)
    _set_cookie(response, rec)
    return {"ok": True}


@router.post("/passkey/login/options")
def login_options(request: Request):
    _require_local(request, "Touch ID sign-in")
    rec = _load()
    if not rec or not rec.get("passkeys"):
        raise HTTPException(status_code=409, detail="Touch ID isn't set up yet.")
    _check_lock(client_ip(request))
    opts = generate_authentication_options(
        rp_id=RP_ID,
        user_verification=UserVerificationRequirement.REQUIRED,
        allow_credentials=[PublicKeyCredentialDescriptor(id=base64url_to_bytes(p["id"])) for p in rec["passkeys"]],
    )
    return {"challenge_id": _put_challenge(opts.challenge), "options": json.loads(options_to_json(opts))}


@router.post("/passkey/login/verify")
def login_verify(body: CredentialBody, request: Request, response: Response):
    _require_local(request, "Touch ID sign-in")
    rec = _load()
    ip = client_ip(request)
    _check_lock(ip)
    if not rec or not rec.get("passkeys"):
        raise HTTPException(status_code=409, detail="Touch ID isn't set up yet.")
    challenge = _pop_challenge(body.challenge_id)
    cred_id = body.credential.get("id", "")
    pk = next((p for p in rec["passkeys"] if p["id"] == cred_id), None)
    if not pk:
        _record_fail(ip)
        raise HTTPException(status_code=401, detail="Unknown fingerprint.")
    try:
        v = verify_authentication_response(
            credential=body.credential,
            expected_challenge=challenge,
            expected_rp_id=RP_ID,
            expected_origin=_origin(request),
            credential_public_key=base64url_to_bytes(pk["public_key"]),
            credential_current_sign_count=pk["sign_count"],
            require_user_verification=True,
        )
    except Exception as e:
        _record_fail(ip)
        raise HTTPException(status_code=401, detail=f"Fingerprint check failed: {e}")
    pk["sign_count"] = v.new_sign_count
    _save(rec)
    _clear_fails(ip)
    _set_cookie(response, rec)
    return {"ok": True}


@router.post("/login")
def login(body: PasswordBody, request: Request, response: Response):
    """Phone / LAN sign-in. Refused on the Mac, where Touch ID is the only way in."""
    if is_local(request):
        raise HTTPException(status_code=403, detail="On the Mac, sign in with Touch ID.")
    rec = _load()
    if not rec or not rec.get("password"):
        raise HTTPException(status_code=403, detail="Mobile login isn't enabled. Turn it on from the Mac (lock icon → Mobile login).")
    ip = client_ip(request)
    _check_lock(ip)
    if not _check_password(rec, body.username, body.password):
        _record_fail(ip)
        time.sleep(0.6)
        raise HTTPException(status_code=401, detail="Wrong username or password.")
    _clear_fails(ip)
    _set_cookie(response, rec)
    return {"ok": True}


@router.post("/mobile-login")
def set_mobile_login(body: PasswordBody, request: Request, response: Response):
    """Create or replace the phone username/password. Mac only, while signed in with Touch ID."""
    _require_local(request, "Changing mobile login")
    rec = _load()
    if not rec or not _authed(request):
        raise HTTPException(status_code=401, detail="Not authenticated")
    user = body.username.strip()
    if len(user) < 3:
        raise HTTPException(status_code=400, detail="Username must be at least 3 characters.")
    if len(body.password) < MIN_LEN:
        raise HTTPException(status_code=400, detail=f"Password must be at least {MIN_LEN} characters.")
    rec["password"] = _make_password(user, body.password)
    rec["pwv"] = secrets.token_hex(8)  # signs out every other device
    _save(rec)
    _set_cookie(response, rec)
    return {"ok": True}


@router.delete("/mobile-login")
def disable_mobile_login(request: Request, response: Response):
    _require_local(request, "Changing mobile login")
    rec = _load()
    if not rec or not _authed(request):
        raise HTTPException(status_code=401, detail="Not authenticated")
    rec["password"] = None
    rec["pwv"] = secrets.token_hex(8)
    _save(rec)
    _set_cookie(response, rec)
    return {"ok": True}


@router.post("/handoff")
def make_handoff(request: Request):
    """After Touch ID at http://localhost, mint a one-time token so the session can move to wealth.local."""
    _require_local(request, "Handing off a session")
    if not _authed(request):
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = secrets.token_urlsafe(24)
    with _lock:
        now = time.time()
        for k in [k for k, exp in _handoffs.items() if exp < now]:
            _handoffs.pop(k, None)
        _handoffs[token] = now + 30
    return {"token": token}


@router.get("/handoff")
def redeem_handoff(token: str, request: Request):
    """Top-level navigation target on the other hostname: trade the one-time token for a session cookie."""
    with _lock:
        exp = _handoffs.pop(token, 0)
    rec = _load()
    resp = RedirectResponse("/", status_code=303)
    if exp > time.time() and rec and is_local(request):
        _set_cookie(resp, rec)
    return resp


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}
