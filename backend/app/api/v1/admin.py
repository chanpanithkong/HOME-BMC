"""Administration Console APIs: Dashboard Analytics, Users/Quotas, Groups, RBAC Matrix, Audit Logs, Health, Settings (FR-ADMIN)."""
from __future__ import annotations

import csv
import io
import os
import time
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import require_roles
from app.core.i18n import localized_error
from app.core.rbac import CAPABILITIES, DEFAULT_RBAC_MATRIX, RBAC_MODULES, ROLE_DEFINITIONS
from app.core.security import active_office_connection_count, hash_password
from app.models.models import (
    AuditLog,
    FileVersion,
    Group,
    GroupMember,
    Node,
    RefreshToken,
    RolePermissionOverride,
    SystemSetting,
    User,
)
from app.services.audit_service import write_audit
from app.services.storage_service import storage_service

router = APIRouter(prefix="/admin", tags=["Admin"])


class CreateUserRequest(BaseModel):
    email: str
    username: str
    display_name: str
    password: str
    role: str = "MEMBER"
    storage_quota_gb: float = 50.0
    preferred_locale: str = "en"


class UpdateUserRequest(BaseModel):
    display_name: str | None = None
    role: str | None = None
    is_active: bool | None = None
    storage_quota_gb: float | None = None
    reset_password: str | None = None


class CreateGroupRequest(BaseModel):
    name: str
    description: str = ""
    member_ids: list[str] = []


class UpdateRbacRequest(BaseModel):
    role_code: str
    permissions: dict[str, list[str]]


class UpdateSettingsRequest(BaseModel):
    settings: dict[str, str]


@router.get("/dashboard/summary")
async def dashboard_summary(
    period: str = Query(default="7D"),  # TODAY | 7D | MTD | YTD
    user: User = Depends(require_roles("SUPER_ADMIN", "TEAM_MANAGER")),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    now = datetime.now(timezone.utc)
    days = {"TODAY": 1, "7D": 7, "MTD": 30, "YTD": 90}.get(period.upper(), 7)
    since = now - timedelta(days=days)

    users = (await db.execute(select(User))).scalars().all()
    nodes = (await db.execute(select(Node).where(Node.deleted_at.is_(None)))).scalars().all()
    audits = (await db.execute(select(AuditLog).where(AuditLog.created_at >= since).order_by(AuditLog.created_at.desc()))).scalars().all()

    total_quota = sum(u.storage_quota_bytes for u in users)
    total_used = sum(u.storage_used_bytes for u in users)
    file_nodes = [n for n in nodes if n.node_type == "file"]

    # File type mix for Recharts Donut
    mix_counts = {"Office Docs": 0, "PDF & Text": 0, "Media & Images": 0, "Other": 0}
    for f in file_nodes:
        ext = f.name.rsplit(".", 1)[1].lower() if "." in f.name else ""
        if ext in ("docx", "xlsx", "pptx"):
            mix_counts["Office Docs"] += 1
        elif ext in ("pdf", "md", "txt", "csv", "json"):
            mix_counts["PDF & Text"] += 1
        elif f.mime_type.startswith(("image/", "video/", "audio/")):
            mix_counts["Media & Images"] += 1
        else:
            mix_counts["Other"] += 1

    # Daily activity trend for Recharts AreaChart
    trend_buckets: dict[str, dict] = {}
    for offset in range(min(days, 14) - 1, -1, -1):
        d_str = (now - timedelta(days=offset)).strftime("%b %d")
        trend_buckets[d_str] = {"label": d_str, "uploads": 0, "office_saves": 0}
    for a in audits:
        d_str = a.created_at.strftime("%b %d")
        if d_str in trend_buckets:
            if "UPLOAD" in a.action or "CREATED" in a.action:
                trend_buckets[d_str]["uploads"] += 1
            if "OFFICE" in a.action or "VERSION" in a.action:
                trend_buckets[d_str]["office_saves"] += 1

    return {
        "period": period.upper(),
        "kpis": {
            "total_users": len(users),
            "active_users": sum(1 for u in users if u.is_active),
            "total_files": len(file_nodes),
            "total_folders": len(nodes) - len(file_nodes),
            "storage_used_bytes": total_used,
            "storage_quota_bytes": total_quota,
            "active_office_sessions": active_office_connection_count(),
            "max_office_sessions": settings.ONLYOFFICE_MAX_CONNECTIONS,
            "audit_events_period": len(audits),
        },
        "trend": list(trend_buckets.values()),
        "file_mix": [{"name": k, "value": v} for k, v in mix_counts.items()],
        "recent_audit": [
            {
                "id": a.id,
                "action": a.action,
                "actor_role": a.actor_role,
                "target_type": a.target_type,
                "ip_address": a.ip_address,
                "created_at": a.created_at.isoformat(),
            }
            for a in audits[:10]
        ],
    }


@router.get("/users")
async def list_users(
    user: User = Depends(require_roles("SUPER_ADMIN", "TEAM_MANAGER")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(User).order_by(User.created_at.desc()))
    items = []
    for u in res.scalars().all():
        pct = round((u.storage_used_bytes / u.storage_quota_bytes) * 100, 1) if u.storage_quota_bytes else 0.0
        items.append({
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
            "totp_enabled": u.totp_enabled,
            "auth_provider": u.auth_provider,
            "created_at": u.created_at.isoformat(),
        })
    return {"items": items}


@router.post("/users", status_code=201)
async def create_user(
    payload: CreateUserRequest,
    request: Request,
    admin: User = Depends(require_roles("SUPER_ADMIN")),
    db: AsyncSession = Depends(get_db),
):
    if payload.role not in ("SUPER_ADMIN", "TEAM_MANAGER", "MEMBER"):
        raise localized_error("ERR_FORBIDDEN", 400, request)
    dup = (await db.execute(select(User).where((User.email == payload.email.lower()) | (User.username == payload.username.lower())))).scalar_one_or_none()
    if dup:
        raise localized_error("ERR_DUPLICATE_NAME", 409, request)

    new_user = User(
        email=payload.email.lower().strip(),
        username=payload.username.lower().strip(),
        display_name=payload.display_name.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        preferred_locale=payload.preferred_locale if payload.preferred_locale in ("en", "km") else "en",
        storage_quota_bytes=int(payload.storage_quota_gb * 1024 * 1024 * 1024),
    )
    db.add(new_user)
    await db.flush()
    await write_audit(db, action="USER_CREATED", target_type="user", target_id=new_user.id, actor=admin, request=request, metadata={"email": new_user.email, "role": new_user.role})
    await db.commit()
    return {"id": new_user.id, "email": new_user.email, "role": new_user.role}


@router.patch("/users/{user_id}")
async def update_user(
    user_id: str,
    payload: UpdateUserRequest,
    request: Request,
    admin: User = Depends(require_roles("SUPER_ADMIN")),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(User).where(User.id == user_id))
    target = res.scalar_one_or_none()
    if not target:
        raise localized_error("ERR_NOT_FOUND", 404, request)

    if payload.display_name is not None:
        target.display_name = payload.display_name.strip()
    if payload.role in ("SUPER_ADMIN", "TEAM_MANAGER", "MEMBER"):
        target.role = payload.role
    if payload.storage_quota_gb is not None:
        target.storage_quota_bytes = int(payload.storage_quota_gb * 1024 * 1024 * 1024)
        await write_audit(db, action="QUOTA_CHANGED", target_type="user", target_id=target.id, actor=admin, request=request, metadata={"quota_gb": payload.storage_quota_gb})
    if payload.is_active is not None:
        target.is_active = payload.is_active
        if not payload.is_active:
            now = datetime.now(timezone.utc)
            await db.execute(update(RefreshToken).where(RefreshToken.user_id == target.id, RefreshToken.revoked_at.is_(None)).values(revoked_at=now))
            await write_audit(db, action="USER_SUSPENDED", target_type="user", target_id=target.id, actor=admin, request=request)
    if payload.reset_password:
        target.password_hash = hash_password(payload.reset_password)
        target.must_change_password = True
        await write_audit(db, action="PASSWORD_RESET_BY_ADMIN", target_type="user", target_id=target.id, actor=admin, request=request)

    await db.commit()
    return {"id": target.id, "is_active": target.is_active, "storage_quota_bytes": target.storage_quota_bytes}


@router.get("/groups")
async def list_groups(
    user: User = Depends(require_roles("SUPER_ADMIN", "TEAM_MANAGER")),
    db: AsyncSession = Depends(get_db),
):
    groups = (await db.execute(select(Group).order_by(Group.name))).scalars().all()
    gms = (await db.execute(select(GroupMember))).scalars().all()
    users = {u.id: u.display_name for u in (await db.execute(select(User))).scalars().all()}
    members_by_group: dict[str, list[dict]] = {}
    for gm in gms:
        members_by_group.setdefault(gm.group_id, []).append({"user_id": gm.user_id, "display_name": users.get(gm.user_id, "")})
    return {
        "items": [
            {
                "id": g.id,
                "name": g.name,
                "description": g.description,
                "member_count": len(members_by_group.get(g.id, [])),
                "members": members_by_group.get(g.id, []),
                "created_at": g.created_at.isoformat(),
            }
            for g in groups
        ]
    }


@router.post("/groups", status_code=201)
async def create_group(
    payload: CreateGroupRequest,
    request: Request,
    admin: User = Depends(require_roles("SUPER_ADMIN", "TEAM_MANAGER")),
    db: AsyncSession = Depends(get_db),
):
    grp = Group(name=payload.name.strip(), description=payload.description.strip(), manager_id=admin.id)
    db.add(grp)
    await db.flush()
    for uid in payload.member_ids:
        db.add(GroupMember(group_id=grp.id, user_id=uid))
    await write_audit(db, action="GROUP_CREATED", target_type="group", target_id=grp.id, actor=admin, request=request, metadata={"name": grp.name})
    await db.commit()
    return {"id": grp.id, "name": grp.name}


@router.get("/rbac")
async def get_rbac_matrix(
    admin: User = Depends(require_roles("SUPER_ADMIN", "TEAM_MANAGER")),
    db: AsyncSession = Depends(get_db),
):
    overrides = (await db.execute(select(RolePermissionOverride))).scalars().all()
    matrix = {r: {m: list(caps) for m, caps in mods.items()} for r, mods in DEFAULT_RBAC_MATRIX.items()}
    for ov in overrides:
        if ov.role_code in matrix:
            matrix[ov.role_code][ov.module_key] = list(ov.capabilities)
    return {
        "roles": ROLE_DEFINITIONS,
        "modules": RBAC_MODULES,
        "capabilities": CAPABILITIES,
        "matrix": matrix,
    }


@router.put("/rbac")
async def update_rbac_role(
    payload: UpdateRbacRequest,
    request: Request,
    admin: User = Depends(require_roles("SUPER_ADMIN")),
    db: AsyncSession = Depends(get_db),
):
    if payload.role_code not in DEFAULT_RBAC_MATRIX:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    for mod_key, caps in payload.permissions.items():
        res = await db.execute(
            select(RolePermissionOverride).where(
                RolePermissionOverride.role_code == payload.role_code,
                RolePermissionOverride.module_key == mod_key,
            )
        )
        ov = res.scalar_one_or_none()
        clean_caps = [c for c in caps if c in CAPABILITIES]
        if ov:
            ov.capabilities = clean_caps
        else:
            db.add(RolePermissionOverride(role_code=payload.role_code, module_key=mod_key, capabilities=clean_caps))
    await write_audit(db, action="RBAC_UPDATED", target_type="rbac", target_id=payload.role_code, actor=admin, request=request)
    await db.commit()
    return {"status": "updated", "role_code": payload.role_code}


@router.get("/audit-logs")
async def list_audit_logs(
    action: str | None = Query(default=None),
    q: str | None = Query(default=None),
    export_format: str | None = Query(default=None, alias="format"),
    limit: int = Query(default=100, le=500),
    admin: User = Depends(require_roles("SUPER_ADMIN")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(AuditLog).order_by(AuditLog.created_at.desc())
    if action:
        stmt = stmt.where(AuditLog.action == action)
    if q:
        stmt = stmt.where(AuditLog.action.ilike(f"%{q}%") | AuditLog.ip_address.ilike(f"%{q}%"))
    logs = (await db.execute(stmt.limit(limit))).scalars().all()
    users = {u.id: u.display_name for u in (await db.execute(select(User))).scalars().all()}

    rows = [
        {
            "id": a.id,
            "actor_name": users.get(a.actor_id, "System") if a.actor_id else "System",
            "actor_role": a.actor_role,
            "action": a.action,
            "target_type": a.target_type,
            "target_id": a.target_id or "",
            "ip_address": a.ip_address,
            "metadata": a.meta,
            "created_at": a.created_at.isoformat(),
        }
        for a in logs
    ]

    if export_format == "csv":
        buf = io.StringIO()
        buf.write("\ufeff")  # UTF-8 BOM for Khmer display in Excel/ONLYOFFICE (FR-ADMIN-005)
        writer = csv.DictWriter(buf, fieldnames=["id", "created_at", "actor_name", "actor_role", "action", "target_type", "target_id", "ip_address"])
        writer.writeheader()
        for r in rows:
            writer.writerow({k: r[k] for k in writer.fieldnames})
        return Response(
            content=buf.getvalue().encode("utf-8"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="home_bmc_audit_logs.csv"'},
        )
    return {"items": rows}


@router.get("/health")
async def admin_service_health(
    admin: User = Depends(require_roles("SUPER_ADMIN", "TEAM_MANAGER")),
    db: AsyncSession = Depends(get_db),
):
    """FR-ADMIN-006: Live container/service health checks for PostgreSQL, Redis, MinIO, ONLYOFFICE, PG_BACKUP."""
    settings = get_settings()

    # 1. PostgreSQL
    t0 = time.perf_counter()
    pg_ok = True
    try:
        await db.execute(text("SELECT 1"))
    except Exception:
        pg_ok = False
    pg_ms = round((time.perf_counter() - t0) * 1000, 1)

    # 2. Redis
    redis_status = "DOWN"
    redis_mem = "n/a"
    try:
        import redis.asyncio as aioredis

        rc = aioredis.from_url(settings.REDIS_URL, socket_connect_timeout=1.5)
        if await rc.ping():
            redis_status = "UP"
            info = await rc.info("memory")
            redis_mem = info.get("used_memory_human", "n/a")
        await rc.aclose()
    except Exception:
        redis_status = "DEGRADED"

    # 3. MinIO
    minio_ok = storage_service.reset_probe()

    # 4. ONLYOFFICE
    oo_status = "DOWN"
    try:
        async with httpx.AsyncClient(timeout=2.0) as client:
            r = await client.get(f"{settings.ONLYOFFICE_INTERNAL_URL}/healthcheck")
            if r.status_code == 200 and "true" in r.text.lower():
                oo_status = "UP"
    except Exception:
        oo_status = "DEGRADED"

    # 5. PG Backup sidecar archive presence
    backup_files = []
    if os.path.isdir(settings.BACKUP_DIR):
        backup_files = sorted([f for f in os.listdir(settings.BACKUP_DIR) if f.endswith(".dump.gz")], reverse=True)

    return {
        "services": [
            {"name": "PostgreSQL 16", "status": "UP" if pg_ok else "DOWN", "latency_ms": pg_ms, "detail": "Primary metadata & RBAC store"},
            {"name": "Redis 7", "status": redis_status, "latency_ms": 0, "detail": f"Memory: {redis_mem}"},
            {"name": "MinIO S3", "status": "UP" if minio_ok else "LOCAL_FALLBACK", "latency_ms": 0, "detail": f"Bucket: {settings.MINIO_BUCKET_BLOBS}"},
            {
                "name": "ONLYOFFICE CE",
                "status": oo_status,
                "latency_ms": 0,
                "detail": f"Active sessions: {active_office_connection_count()} / {settings.ONLYOFFICE_MAX_CONNECTIONS}",
            },
            {
                "name": "PG Backup Sidecar",
                "status": "UP" if backup_files else "PENDING",
                "latency_ms": 0,
                "detail": f"Latest: {backup_files[0]}" if backup_files else "Waiting for first scheduled dump",
            },
            {
                "name": "ClamAV Scanner",
                "status": "UP" if settings.CLAMAV_ENABLED else "OPTIONAL_OFF",
                "latency_ms": 0,
                "detail": f"{settings.CLAMAV_HOST}:{settings.CLAMAV_PORT}" if settings.CLAMAV_ENABLED else "Enable via --profile security & CLAMAV_ENABLED=true",
            },
        ],
        "active_office_connections": active_office_connection_count(),
        "max_office_connections": settings.ONLYOFFICE_MAX_CONNECTIONS,
    }


@router.get("/settings")
async def get_system_settings(
    admin: User = Depends(require_roles("SUPER_ADMIN")),
    db: AsyncSession = Depends(get_db),
):
    rows = (await db.execute(select(SystemSetting))).scalars().all()
    return {"settings": {r.key: r.value for r in rows}}


@router.put("/settings")
async def update_system_settings(
    payload: UpdateSettingsRequest,
    request: Request,
    admin: User = Depends(require_roles("SUPER_ADMIN")),
    db: AsyncSession = Depends(get_db),
):
    for k, v in payload.settings.items():
        res = await db.execute(select(SystemSetting).where(SystemSetting.key == k))
        row = res.scalar_one_or_none()
        if row:
            row.value = str(v)
            row.updated_by = admin.id
        else:
            db.add(SystemSetting(key=k, value=str(v), updated_by=admin.id))
    await write_audit(db, action="SETTINGS_UPDATED", target_type="system", actor=admin, request=request, metadata=payload.settings)
    await db.commit()
    return {"status": "saved"}
