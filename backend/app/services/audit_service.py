"""Immutable append-only AuditLog writer (SEC-008)."""
from __future__ import annotations

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.models import AuditLog, User


async def write_audit(
    db: AsyncSession,
    *,
    action: str,
    target_type: str = "node",
    target_id: str | None = None,
    actor: User | None = None,
    actor_role: str | None = None,
    request: Request | None = None,
    metadata: dict | None = None,
) -> AuditLog:
    ip = ""
    ua = ""
    if request:
        ip = request.headers.get("x-real-ip") or (request.client.host if request.client else "")
        ua = (request.headers.get("user-agent") or "")[:290]

    entry = AuditLog(
        actor_id=actor.id if actor else None,
        actor_role=actor_role or (actor.role if actor else "SYSTEM"),
        action=action,
        target_type=target_type,
        target_id=target_id,
        ip_address=ip,
        user_agent=ua,
        meta=metadata or {},
    )
    db.add(entry)
    return entry
