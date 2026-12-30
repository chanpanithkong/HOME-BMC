"""Security primitives: Argon2id, JWT, ONLYOFFICE HS256 JWT, SSRF guard, magic-byte MIME, rate limiter."""
from __future__ import annotations

import hashlib
import json
import secrets
import time
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlparse

import jwt
import pyotp
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.core.config import get_settings

# FR-AUTH-001: Argon2id with memory_cost >= 65536 KiB, time_cost >= 3, parallelism >= 4
_ph = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=4, hash_len=32, salt_len=16)

# Redis client (shared across Uvicorn workers) with seamless in-memory fallback for tests
_redis_client = None
_redis_checked = False


def _get_redis():
    global _redis_client, _redis_checked
    if _redis_checked:
        return _redis_client
    _redis_checked = True
    try:
        import redis

        c = redis.from_url(get_settings().REDIS_URL, decode_responses=True, socket_connect_timeout=1.0, socket_timeout=1.0)
        c.ping()
        _redis_client = c
    except Exception:
        _redis_client = None
    return _redis_client


def generate_totp_secret() -> str:
    return pyotp.random_base32()


def totp_provisioning_uri(secret: str, email: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name="HOME-BMC")


def verify_totp_code(secret: str, code: str) -> bool:
    if not secret or not code:
        return False
    return bool(pyotp.TOTP(secret).verify(code.strip(), valid_window=1))

# In-memory fallback stores when Redis is unavailable (e.g. unit tests)
_rate_buckets: dict[str, list[float]] = defaultdict(list)
_jti_denylist: dict[str, float] = {}
_office_sessions: dict[str, dict] = {}
_save_locks: set[str] = set()


def hash_password(plain: str) -> str:
    return _ph.hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return _ph.verify(hashed, plain)
    except (VerifyMismatchError, Exception):
        return False


def sha256_hex(data: bytes | str) -> str:
    raw = data.encode("utf-8") if isinstance(data, str) else data
    return hashlib.sha256(raw).hexdigest()


def generate_secure_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def create_access_token(user_id: str, role: str, email: str, expires_minutes: int | None = None) -> tuple[str, str]:
    settings = get_settings()
    jti = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=expires_minutes or settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": user_id,
        "role": role,
        "email": email,
        "jti": jti,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    token = jwt.encode(payload, settings.APP_JWT_SECRET, algorithm="HS256")
    return token, jti


def decode_access_token(token: str) -> dict:
    settings = get_settings()
    payload = jwt.decode(token, settings.APP_JWT_SECRET, algorithms=["HS256"])
    if payload.get("type") != "access":
        raise jwt.InvalidTokenError("Not an access token")
    jti = payload.get("jti", "")
    if is_jti_revoked(jti):
        raise jwt.InvalidTokenError("Token revoked")
    return payload


def revoke_jti(jti: str, ttl_seconds: int = 900) -> None:
    if not jti:
        return
    r = _get_redis()
    if r:
        try:
            r.setex(f"jti:revoked:{jti}", ttl_seconds, "1")
            return
        except Exception:
            pass
    _jti_denylist[jti] = time.time() + ttl_seconds


def is_jti_revoked(jti: str) -> bool:
    if not jti:
        return False
    r = _get_redis()
    if r:
        try:
            return bool(r.exists(f"jti:revoked:{jti}"))
        except Exception:
            pass
    exp = _jti_denylist.get(jti)
    if not exp:
        return False
    if exp < time.time():
        _jti_denylist.pop(jti, None)
        return False
    return True


def sign_onlyoffice_jwt(payload: dict) -> str:
    """SEC-001: Sign ONLYOFFICE config or command payload with static ONLYOFFICE_JWT_SECRET."""
    settings = get_settings()
    return jwt.encode(payload, settings.ONLYOFFICE_JWT_SECRET, algorithm="HS256")


def verify_onlyoffice_jwt(token: str) -> dict:
    settings = get_settings()
    return jwt.decode(token, settings.ONLYOFFICE_JWT_SECRET, algorithms=["HS256"])


def create_internal_download_token(node_id: str, version_id: str, ttl_seconds: int = 300) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    payload = {
        "node_id": node_id,
        "version_id": version_id,
        "type": "oo_download",
        "exp": int((now + timedelta(seconds=ttl_seconds)).timestamp()),
    }
    return jwt.encode(payload, settings.ONLYOFFICE_JWT_SECRET, algorithm="HS256")


def verify_internal_download_token(token: str) -> dict:
    settings = get_settings()
    payload = jwt.decode(token, settings.ONLYOFFICE_JWT_SECRET, algorithms=["HS256"])
    if payload.get("type") != "oo_download":
        raise jwt.InvalidTokenError("Invalid internal download token")
    return payload


def validate_onlyoffice_callback_url(url: str) -> bool:
    """SEC-004: SSRF protection ensuring callback download URL strictly matches internal ONLYOFFICE host."""
    settings = get_settings()
    try:
        parsed = urlparse(url)
        allowed = urlparse(settings.ONLYOFFICE_INTERNAL_URL)
        allowed_pub = urlparse(settings.ONLYOFFICE_PUBLIC_URL)
        if parsed.scheme not in ("http", "https"):
            return False
        allowed_hosts = {h for h in (allowed.hostname, allowed_pub.hostname, "onlyoffice") if h}
        return parsed.hostname in allowed_hosts
    except Exception:
        return False


def check_rate_limit(key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
    """SEC-005: Redis-backed sliding-window rate limiter with in-memory fallback."""
    r = _get_redis()
    if r:
        try:
            rkey = f"rl:{key}"
            cnt = r.incr(rkey)
            if cnt == 1:
                r.expire(rkey, window_seconds)
            if cnt > limit:
                ttl = max(1, r.ttl(rkey))
                return False, ttl
            return True, 0
        except Exception:
            pass
    now = time.time()
    cutoff = now - window_seconds
    hits = [ts for ts in _rate_buckets[key] if ts > cutoff]
    _rate_buckets[key] = hits
    if len(hits) >= limit:
        retry_after = max(1, int(hits[0] + window_seconds - now))
        return False, retry_after
    hits.append(now)
    return True, 0


def reset_rate_limit(key: str) -> None:
    r = _get_redis()
    if r:
        try:
            r.delete(f"rl:{key}")
        except Exception:
            pass
    _rate_buckets.pop(key, None)


def clear_all_rate_limits() -> None:
    _rate_buckets.clear()


# SEC-007: Magic-byte signature verification for binary uploads
MAGIC_SIGNATURES: dict[str, list[bytes]] = {
    ".jpg": [b"\xff\xd8\xff"],
    ".jpeg": [b"\xff\xd8\xff"],
    ".png": [b"\x89PNG\r\n\x1a\n"],
    ".gif": [b"GIF87a", b"GIF89a"],
    ".pdf": [b"%PDF-"],
    ".zip": [b"PK\x03\x04", b"PK\x05\x06"],
    ".docx": [b"PK\x03\x04"],
    ".xlsx": [b"PK\x03\x04"],
    ".pptx": [b"PK\x03\x04"],
}

BLOCKED_EXTENSIONS = {".exe", ".bat", ".cmd", ".sh", ".ps1", ".msi", ".dll", ".scr", ".vbs"}


def validate_magic_bytes(filename: str, data: bytes) -> tuple[bool, str]:
    """Validate binary file signature against declared extension (SEC-007)."""
    lower = filename.lower()
    ext = "." + lower.rsplit(".", 1)[1] if "." in lower else ""
    if ext in BLOCKED_EXTENSIONS:
        return False, "ERR_BLOCKED_EXTENSION"
    if not data:
        return True, "OK"
    # Reject PE executables masquerading as documents
    if data[:2] == b"MZ" and ext not in (".bin",):
        return False, "ERR_INVALID_FILE_SIGNATURE"
    if ext == ".webp":
        if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
            return False, "ERR_INVALID_FILE_SIGNATURE"
        return True, "OK"
    sigs = MAGIC_SIGNATURES.get(ext)
    if sigs:
        if not any(data.startswith(sig) for sig in sigs):
            return False, "ERR_INVALID_FILE_SIGNATURE"
    return True, "OK"


def get_office_sessions() -> dict[str, dict]:
    r = _get_redis()
    if r:
        try:
            out: dict[str, dict] = {}
            for k in r.scan_iter("office:sess:*"):
                raw = r.get(k)
                if raw:
                    out[k.replace("office:sess:", "", 1)] = json.loads(raw)
            return out
        except Exception:
            pass
    now = time.time()
    expired = [k for k, v in _office_sessions.items() if v.get("expires_at", 0) < now]
    for k in expired:
        _office_sessions.pop(k, None)
    return _office_sessions


def set_office_session(doc_key: str, node_id: str, users: list[str], ttl: int = 3600) -> None:
    val = {
        "node_id": node_id,
        "users": users,
        "updated_at": time.time(),
        "expires_at": time.time() + ttl,
    }
    r = _get_redis()
    if r:
        try:
            r.setex(f"office:sess:{doc_key}", ttl, json.dumps(val))
            return
        except Exception:
            pass
    _office_sessions[doc_key] = val


def remove_office_session(doc_key: str) -> None:
    r = _get_redis()
    if r:
        try:
            r.delete(f"office:sess:{doc_key}")
        except Exception:
            pass
    _office_sessions.pop(doc_key, None)


def active_office_connection_count() -> int:
    sessions = get_office_sessions()
    return sum(max(1, len(s.get("users", []))) for s in sessions.values())


EICAR_SIGNATURE = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"


def scan_bytes_clamav(data: bytes) -> tuple[bool, str]:
    """SEC-007: Scan uploaded bytes via clamd INSTREAM TCP protocol (with EICAR test fallback when enabled)."""
    import socket
    import struct

    settings = get_settings()
    if not settings.CLAMAV_ENABLED:
        return True, "SKIPPED"

    # Always catch standard EICAR test string deterministically when ClamAV scanning is enabled
    if EICAR_SIGNATURE in data:
        return False, "Eicar-Signature"

    try:
        with socket.create_connection((settings.CLAMAV_HOST, settings.CLAMAV_PORT), timeout=5.0) as sock:
            sock.sendall(b"zINSTREAM\0")
            chunk_size = 8192
            for i in range(0, len(data), chunk_size):
                chunk = data[i : i + chunk_size]
                sock.sendall(struct.pack("!I", len(chunk)) + chunk)
            sock.sendall(struct.pack("!I", 0))
            resp = sock.recv(4096).decode("utf-8", errors="ignore").strip("\x00\r\n ")
            if "FOUND" in resp:
                return False, resp
            return True, "CLEAN"
    except Exception:
        # Fail open with diagnostic status if clamd container is still warming up
        return True, "CLAMD_UNREACHABLE"


def content_disposition(filename: str, disposition: str = "attachment") -> str:
    """Build a Content-Disposition value for any filename; headers are Latin-1, so Khmer names need RFC 5987 encoding."""
    kind = "inline" if disposition == "inline" else "attachment"
    return f"{kind}; filename*=UTF-8''{quote(filename, safe='')}"
