"""Authentication, session rotation, revocation, and profile endpoints (FR-AUTH)."""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Cookie, Depends, Request, Response
from pydantic import BaseModel, EmailStr
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.i18n import localized_error
from app.core.security import (
    check_rate_limit,
    create_access_token,
    generate_secure_token,
    generate_totp_secret,
    hash_password,
    reset_rate_limit,
    revoke_jti,
    sha256_hex,
    totp_provisioning_uri,
    verify_password,
    verify_totp_code,
)
from app.models.models import RefreshToken, User
from app.services.audit_service import write_audit

router = APIRouter(prefix="/auth", tags=["Auth"])
REFRESH_COOKIE_NAME = "home_bmc_refresh"


class LoginRequest(BaseModel):
    email: str
    password: str
    totp_code: str | None = None


class TotpVerifyRequest(BaseModel):
    code: str


class UpdateProfileRequest(BaseModel):
    display_name: str | None = None
    preferred_locale: str | None = None
    current_password: str | None = None
    new_password: str | None = None


def _serialize_user(u: User) -> dict:
    pct = round((u.storage_used_bytes / u.storage_quota_bytes) * 100, 1) if u.storage_quota_bytes > 0 else 0.0
    return {
        "id": u.id,
        "email": u.email,
        "username": u.username,
        "display_name": u.display_name,
        "role": u.role,
        "preferred_locale": u.preferred_locale,
        "storage_quota_bytes": u.storage_quota_bytes,
        "storage_used_bytes": u.storage_used_bytes,
        "quota_percent": pct,
        "is_active": u.is_active,
        "must_change_password": u.must_change_password,
        "totp_enabled": u.totp_enabled,
        "auth_provider": u.auth_provider,
        "created_at": u.created_at.isoformat(),
    }


def _set_refresh_cookie(response: Response, raw_token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/api/v1/auth",
    )


def _is_strong_password(pw: str) -> bool:
    return (
        len(pw) >= 12
        and bool(re.search(r"[A-Z]", pw))
        and bool(re.search(r"[a-z]", pw))
        and bool(re.search(r"[0-9]", pw))
    )


@router.post("/login")
async def login(payload: LoginRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    settings = get_settings()
    ip = request.headers.get("x-real-ip") or (request.client.host if request.client else "unknown")
    rate_key = f"login:{ip}:{payload.email.lower().strip()}"
    allowed, retry_after = check_rate_limit(rate_key, limit=5, window_seconds=900)
    if not allowed:
        await write_audit(db, action="LOGIN_RATE_LIMITED", target_type="auth", request=request, metadata={"email": payload.email})
        await db.commit()
        raise localized_error("ERR_RATE_LIMITED", 429, request, headers={"Retry-After": str(retry_after)})

    ident = payload.email.lower().strip()
    res = await db.execute(select(User).where((User.email == ident) | (User.username == ident)))
    user = res.scalar_one_or_none()
    if not user or not verify_password(payload.password, user.password_hash):
        await write_audit(db, action="LOGIN_FAIL", target_type="auth", request=request, metadata={"email": ident})
        await db.commit()
        raise localized_error("ERR_INVALID_CREDENTIALS", 401, request)

    if not user.is_active:
        raise localized_error("ERR_ACCOUNT_SUSPENDED", 403, request)

    if user.totp_enabled:
        if not payload.totp_code:
            raise localized_error("ERR_TOTP_REQUIRED", 401, request)
        if not verify_totp_code(user.totp_secret or "", payload.totp_code):
            raise localized_error("ERR_INVALID_TOTP", 401, request)

    reset_rate_limit(rate_key)
    access_token, _ = create_access_token(user.id, user.role, user.email)
    raw_refresh = generate_secure_token(48)
    family_id = str(uuid.uuid4())
    rt = RefreshToken(
        user_id=user.id,
        token_family_id=family_id,
        token_hash=sha256_hex(raw_refresh),
        user_agent=(request.headers.get("user-agent") or "")[:290],
        ip_address=ip,
        expires_at=datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    )
    db.add(rt)
    await write_audit(db, action="LOGIN_SUCCESS", target_type="user", target_id=user.id, actor=user, request=request)
    await db.commit()

    _set_refresh_cookie(response, raw_refresh)
    return {"access_token": access_token, "token_type": "bearer", "user": _serialize_user(user)}


@router.post("/refresh")
async def refresh_session(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    home_bmc_refresh: str | None = Cookie(default=None),
):
    settings = get_settings()
    if not home_bmc_refresh:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)

    token_hash = sha256_hex(home_bmc_refresh)
    res = await db.execute(select(RefreshToken).where(RefreshToken.token_hash == token_hash))
    rt = res.scalar_one_or_none()
    if not rt:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)

    now = datetime.now(timezone.utc)
    # FR-AUTH-002: Reuse detection — if already revoked, revoke entire family
    if rt.revoked_at is not None:
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.token_family_id == rt.token_family_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await write_audit(
            db,
            action="SEC_TOKEN_REUSE",
            target_type="user",
            target_id=rt.user_id,
            request=request,
            metadata={"token_family_id": rt.token_family_id},
        )
        await db.commit()
        response.delete_cookie(REFRESH_COOKIE_NAME, path="/api/v1/auth")
        raise localized_error("ERR_TOKEN_REUSE", 401, request)

    exp = rt.expires_at if rt.expires_at.tzinfo else rt.expires_at.replace(tzinfo=timezone.utc)
    if exp < now:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)

    u_res = await db.execute(select(User).where(User.id == rt.user_id))
    user = u_res.scalar_one_or_none()
    if not user or not user.is_active:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)

    # Rotate refresh token
    rt.revoked_at = now
    new_raw = generate_secure_token(48)
    new_rt = RefreshToken(
        user_id=user.id,
        token_family_id=rt.token_family_id,
        token_hash=sha256_hex(new_raw),
        user_agent=(request.headers.get("user-agent") or "")[:290],
        ip_address=request.headers.get("x-real-ip") or (request.client.host if request.client else ""),
        expires_at=now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    )
    db.add(new_rt)
    await db.commit()

    access_token, _ = create_access_token(user.id, user.role, user.email)
    _set_refresh_cookie(response, new_raw)
    return {"access_token": access_token, "token_type": "bearer", "user": _serialize_user(user)}


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    home_bmc_refresh: str | None = Cookie(default=None),
):
    now = datetime.now(timezone.utc)
    jti = getattr(request.state, "jwt_jti", "")
    if jti:
        revoke_jti(jti)
    if home_bmc_refresh:
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.token_hash == sha256_hex(home_bmc_refresh))
            .values(revoked_at=now)
        )
    await write_audit(db, action="LOGOUT", target_type="user", target_id=user.id, actor=user, request=request)
    await db.commit()
    response.delete_cookie(REFRESH_COOKIE_NAME, path="/api/v1/auth")
    return {"status": "ok"}


@router.get("/me")
async def get_me(user: User = Depends(get_current_user)):
    return _serialize_user(user)


@router.patch("/me")
async def update_me(
    payload: UpdateProfileRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.display_name is not None and payload.display_name.strip():
        user.display_name = payload.display_name.strip()
    if payload.preferred_locale in ("en", "km"):
        user.preferred_locale = payload.preferred_locale
    if payload.new_password:
        if not payload.current_password or not verify_password(payload.current_password, user.password_hash):
            raise localized_error("ERR_INVALID_CREDENTIALS", 400, request)
        if not _is_strong_password(payload.new_password):
            raise localized_error("ERR_WEAK_PASSWORD", 400, request)
        user.password_hash = hash_password(payload.new_password)
        user.must_change_password = False
        now = datetime.now(timezone.utc)
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        await write_audit(db, action="PASSWORD_CHANGED", target_type="user", target_id=user.id, actor=user, request=request)
    await db.commit()
    await db.refresh(user)
    return _serialize_user(user)


@router.get("/sessions")
async def list_sessions(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    now = datetime.now(timezone.utc)
    res = await db.execute(
        select(RefreshToken)
        .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None), RefreshToken.expires_at > now)
        .order_by(RefreshToken.created_at.desc())
    )
    items = res.scalars().all()
    return {
        "items": [
            {
                "id": s.id,
                "user_agent": s.user_agent,
                "ip_address": s.ip_address,
                "created_at": s.created_at.isoformat(),
                "expires_at": s.expires_at.isoformat(),
            }
            for s in items
        ]
    }


@router.delete("/sessions/{session_id}")
async def revoke_session(
    session_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    if session_id == "all":
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user.id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        jti = getattr(request.state, "jwt_jti", "")
        if jti:
            revoke_jti(jti)
    else:
        res = await db.execute(select(RefreshToken).where(RefreshToken.id == session_id, RefreshToken.user_id == user.id))
        rt = res.scalar_one_or_none()
        if not rt:
            raise localized_error("ERR_NOT_FOUND", 404, request)
        rt.revoked_at = now
    await write_audit(db, action="SESSION_REVOKED", target_type="user", target_id=user.id, actor=user, request=request, metadata={"session_id": session_id})
    await db.commit()
    return {"status": "revoked"}


class SsoJitRequest(BaseModel):
    provider: str  # oidc | ldap
    id_token: str


@router.get("/providers")
async def list_auth_providers():
    """FR-AUTH-007: Report enabled local, LAN LDAP/AD, and OIDC SSO providers."""
    settings = get_settings()
    return {
        "local": True,
        "ldap": {"enabled": settings.LDAP_ENABLED, "url": settings.LDAP_URL if settings.LDAP_ENABLED else None},
        "oidc": {"enabled": settings.OIDC_ENABLED, "issuer_url": settings.OIDC_ISSUER_URL if settings.OIDC_ENABLED else None},
    }


@router.post("/sso/jit")
async def sso_jit_login(
    payload: SsoJitRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """FR-AUTH-007: Verify OIDC/LDAP assertion token and Just-In-Time provision MEMBER account."""
    import jwt as pyjwt

    settings = get_settings()
    if payload.provider == "oidc" and not settings.OIDC_ENABLED:
        raise localized_error("ERR_SSO_DISABLED", 403, request)
    if payload.provider == "ldap" and not settings.LDAP_ENABLED:
        raise localized_error("ERR_SSO_DISABLED", 403, request)

    verify_key = settings.OIDC_SHARED_TEST_SECRET or settings.OIDC_CLIENT_SECRET or settings.APP_JWT_SECRET
    try:
        claims = pyjwt.decode(payload.id_token, verify_key, algorithms=["HS256"])
    except Exception:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)

    email = str(claims.get("email", "")).lower().strip()
    if not email:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)

    res = await db.execute(select(User).where(User.email == email))
    user = res.scalar_one_or_none()
    if not user:
        username = str(claims.get("preferred_username") or email.split("@")[0]).lower()
        display_name = str(claims.get("name") or username)
        user = User(
            email=email,
            username=username,
            display_name=display_name,
            password_hash=hash_password(generate_secure_token(24)),
            role="MEMBER",
            preferred_locale="en",
            storage_quota_bytes=settings.DEFAULT_USER_QUOTA_BYTES,
            auth_provider=payload.provider,
        )
        db.add(user)
        await db.flush()
        await write_audit(db, action="SSO_USER_PROVISIONED", target_type="user", target_id=user.id, actor=user, request=request, metadata={"provider": payload.provider})

    if not user.is_active:
        raise localized_error("ERR_ACCOUNT_SUSPENDED", 403, request)

    if user.totp_enabled:
        if not payload.totp_code:
            raise localized_error("ERR_TOTP_REQUIRED", 401, request)
        if not verify_totp_code(user.totp_secret or "", payload.totp_code):
            raise localized_error("ERR_INVALID_TOTP", 401, request)

    access_token, _ = create_access_token(user.id, user.role, user.email)
    raw_refresh = generate_secure_token(48)
    rt = RefreshToken(
        user_id=user.id,
        token_family_id=str(uuid.uuid4()),
        token_hash=sha256_hex(raw_refresh),
        user_agent=(request.headers.get("user-agent") or "")[:290],
        ip_address=request.headers.get("x-real-ip") or (request.client.host if request.client else ""),
        expires_at=datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    )
    db.add(rt)
    await write_audit(db, action="SSO_LOGIN_SUCCESS", target_type="user", target_id=user.id, actor=user, request=request, metadata={"provider": payload.provider})
    await db.commit()

    _set_refresh_cookie(response, raw_refresh)
    return {"access_token": access_token, "token_type": "bearer", "user": _serialize_user(user)}


@router.post("/2fa/setup")
async def setup_2fa(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    secret = generate_totp_secret()
    user.totp_secret = secret
    await db.commit()
    return {
        "secret": secret,
        "otpauth_uri": totp_provisioning_uri(secret, user.email),
        "totp_enabled": user.totp_enabled,
    }


@router.post("/2fa/enable")
async def enable_2fa(
    payload: TotpVerifyRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not user.totp_secret or not verify_totp_code(user.totp_secret, payload.code):
        raise localized_error("ERR_INVALID_TOTP", 400, request)
    user.totp_enabled = True
    await write_audit(db, action="TOTP_2FA_ENABLED", target_type="user", target_id=user.id, actor=user, request=request)
    await db.commit()
    return {"status": "enabled", "totp_enabled": True}


@router.post("/2fa/disable")
async def disable_2fa(
    payload: TotpVerifyRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if user.totp_enabled and not verify_totp_code(user.totp_secret or "", payload.code):
        raise localized_error("ERR_INVALID_TOTP", 400, request)
    user.totp_enabled = False
    user.totp_secret = None
    await write_audit(db, action="TOTP_2FA_DISABLED", target_type="user", target_id=user.id, actor=user, request=request)
    await db.commit()
    return {"status": "disabled", "totp_enabled": False}

