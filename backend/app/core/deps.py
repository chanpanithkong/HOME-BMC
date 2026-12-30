"""FastAPI auth and RBAC dependencies."""
from __future__ import annotations

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.i18n import localized_error
from app.core.security import decode_access_token
from app.models.models import User

bearer_scheme = HTTPBearer(auto_error=False)


async def get_current_user(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    token = creds.credentials if creds else request.query_params.get("access_token")
    if not token:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)
    try:
        payload = decode_access_token(token)
    except Exception:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)

    user_id = payload.get("sub")
    res = await db.execute(select(User).where(User.id == user_id))
    user = res.scalar_one_or_none()
    if not user:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)
    if not user.is_active:
        raise localized_error("ERR_ACCOUNT_SUSPENDED", 403, request)
    request.state.jwt_jti = payload.get("jti", "")
    return user


def require_roles(*roles: str):
    async def _guard(request: Request, user: User = Depends(get_current_user)) -> User:
        if user.role not in roles:
            raise localized_error("ERR_FORBIDDEN", 403, request)
        return user

    return _guard
