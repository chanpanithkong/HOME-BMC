"""Granular ACL permissions and password/expiry-protected share links (FR-SHARE)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.i18n import localized_error
from app.core.security import check_rate_limit, content_disposition, generate_secure_token, hash_password, verify_password
from app.models.models import FileVersion, Group, Node, Permission, ShareLink, User
from app.services.audit_service import write_audit
from app.services.storage_service import storage_service

router = APIRouter(tags=["Shares"])


class GrantPermissionRequest(BaseModel):
    grantee_user_id: str | None = None
    grantee_email: str | None = None
    grantee_group_id: str | None = None
    permission_level: str = "viewer"  # viewer | commenter | editor


class CreateShareLinkRequest(BaseModel):
    permission_level: str = "viewer"
    password: str | None = None
    expires_in_days: int | None = 7
    allow_download: bool = True
    max_downloads: int | None = None


class UnlockShareLinkRequest(BaseModel):
    password: str


async def _ensure_owner(db: AsyncSession, node_id: str, user: User, request: Request) -> Node:
    res = await db.execute(select(Node).where(Node.id == node_id, Node.deleted_at.is_(None)))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    if node.owner_id != user.id and user.role != "SUPER_ADMIN":
        raise localized_error("ERR_FORBIDDEN", 403, request)
    return node


@router.get("/nodes/{node_id}/permissions")
async def list_node_permissions(node_id: str, request: Request, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await _ensure_owner(db, node_id, user, request)
    p_res = await db.execute(select(Permission).where(Permission.node_id == node_id))
    l_res = await db.execute(select(ShareLink).where(ShareLink.node_id == node_id, ShareLink.revoked_at.is_(None)))

    users = {u.id: u for u in (await db.execute(select(User))).scalars().all()}
    groups = {g.id: g for g in (await db.execute(select(Group))).scalars().all()}

    perms = []
    for p in p_res.scalars().all():
        u = users.get(p.grantee_user_id) if p.grantee_user_id else None
        g = groups.get(p.grantee_group_id) if p.grantee_group_id else None
        perms.append({
            "id": p.id,
            "grantee_type": "user" if u else "group",
            "grantee_id": p.grantee_user_id or p.grantee_group_id,
            "grantee_name": u.display_name if u else (g.name if g else "Unknown"),
            "grantee_email": u.email if u else None,
            "permission_level": p.permission_level,
            "created_at": p.created_at.isoformat(),
        })

    links = [
        {
            "id": lk.id,
            "token": lk.token,
            "permission_level": lk.permission_level,
            "has_password": bool(lk.password_hash),
            "allow_download": lk.allow_download,
            "max_downloads": lk.max_downloads,
            "access_count": lk.access_count,
            "expires_at": lk.expires_at.isoformat() if lk.expires_at else None,
            "created_at": lk.created_at.isoformat(),
        }
        for lk in l_res.scalars().all()
    ]
    return {"permissions": perms, "links": links}


@router.post("/nodes/{node_id}/permissions", status_code=201)
async def grant_permission(
    node_id: str,
    payload: GrantPermissionRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_owner(db, node_id, user, request)
    if payload.permission_level not in ("viewer", "commenter", "editor"):
        raise localized_error("ERR_FORBIDDEN", 400, request)

    uid = payload.grantee_user_id
    gid = payload.grantee_group_id
    if payload.grantee_email and not uid:
        u_res = await db.execute(select(User).where(User.email == payload.grantee_email.lower().strip()))
        u = u_res.scalar_one_or_none()
        if not u:
            raise localized_error("ERR_NOT_FOUND", 404, request)
        uid = u.id

    if not uid and not gid:
        raise localized_error("ERR_NOT_FOUND", 400, request)

    # Upsert existing grant
    q = select(Permission).where(Permission.node_id == node_id)
    if uid:
        q = q.where(Permission.grantee_user_id == uid)
    else:
        q = q.where(Permission.grantee_group_id == gid)
    existing = (await db.execute(q)).scalar_one_or_none()
    if existing:
        existing.permission_level = payload.permission_level
        existing.updated_at = datetime.now(timezone.utc)
        perm = existing
    else:
        perm = Permission(
            node_id=node_id,
            grantee_user_id=uid,
            grantee_group_id=gid,
            permission_level=payload.permission_level,
            granted_by=user.id,
        )
        db.add(perm)

    await write_audit(
        db,
        action="SHARE_CREATED",
        target_type="node",
        target_id=node_id,
        actor=user,
        request=request,
        metadata={"grantee_user_id": uid, "grantee_group_id": gid, "level": payload.permission_level},
    )
    await db.commit()
    await db.refresh(perm)
    return {"id": perm.id, "permission_level": perm.permission_level}


@router.delete("/nodes/{node_id}/permissions/{perm_id}")
async def revoke_permission(
    node_id: str,
    perm_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_owner(db, node_id, user, request)
    res = await db.execute(select(Permission).where(Permission.id == perm_id, Permission.node_id == node_id))
    perm = res.scalar_one_or_none()
    if not perm:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    await db.delete(perm)
    await write_audit(db, action="SHARE_REVOKED", target_type="node", target_id=node_id, actor=user, request=request, metadata={"permission_id": perm_id})
    await db.commit()
    return {"status": "revoked"}


@router.post("/nodes/{node_id}/links", status_code=201)
async def create_share_link(
    node_id: str,
    payload: CreateShareLinkRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_owner(db, node_id, user, request)
    if payload.permission_level not in ("viewer", "commenter", "editor"):
        raise localized_error("ERR_FORBIDDEN", 400, request)

    expires_at = datetime.now(timezone.utc) + timedelta(days=payload.expires_in_days) if payload.expires_in_days else None
    link = ShareLink(
        node_id=node_id,
        token=generate_secure_token(32),
        permission_level=payload.permission_level,
        password_hash=hash_password(payload.password) if payload.password else None,
        allow_download=payload.allow_download,
        max_downloads=payload.max_downloads,
        expires_at=expires_at,
        created_by=user.id,
    )
    db.add(link)
    await write_audit(db, action="SHARE_LINK_CREATED", target_type="node", target_id=node_id, actor=user, request=request, metadata={"has_password": bool(payload.password)})
    await db.commit()
    await db.refresh(link)
    return {
        "id": link.id,
        "token": link.token,
        "permission_level": link.permission_level,
        "has_password": bool(link.password_hash),
        "allow_download": link.allow_download,
        "expires_at": link.expires_at.isoformat() if link.expires_at else None,
    }


@router.delete("/nodes/{node_id}/links/{link_id}")
async def revoke_share_link(
    node_id: str,
    link_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _ensure_owner(db, node_id, user, request)
    res = await db.execute(select(ShareLink).where(ShareLink.id == link_id, ShareLink.node_id == node_id))
    lk = res.scalar_one_or_none()
    if not lk:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    lk.revoked_at = datetime.now(timezone.utc)
    await write_audit(db, action="SHARE_REVOKED", target_type="share_link", target_id=link_id, actor=user, request=request)
    await db.commit()
    return {"status": "revoked"}


async def _load_valid_link(db: AsyncSession, token: str, request: Request) -> tuple[ShareLink, Node]:
    res = await db.execute(select(ShareLink).where(ShareLink.token == token))
    lk = res.scalar_one_or_none()
    if not lk or lk.revoked_at is not None:
        raise localized_error("ERR_LINK_EXPIRED", 410, request)
    now = datetime.now(timezone.utc)
    if lk.expires_at:
        exp = lk.expires_at if lk.expires_at.tzinfo else lk.expires_at.replace(tzinfo=timezone.utc)
        if exp < now:
            raise localized_error("ERR_LINK_EXPIRED", 410, request)
    n_res = await db.execute(select(Node).where(Node.id == lk.node_id, Node.deleted_at.is_(None)))
    node = n_res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_LINK_EXPIRED", 410, request)
    return lk, node


@router.get("/share/{token}")
async def resolve_share_link(token: str, request: Request, db: AsyncSession = Depends(get_db)):
    lk, node = await _load_valid_link(db, token, request)
    if lk.password_hash:
        return {
            "requires_password": True,
            "name": node.name,
            "node_type": node.node_type,
            "permission_level": lk.permission_level,
        }
    lk.access_count += 1
    await db.commit()
    return {
        "requires_password": False,
        "node_id": node.id,
        "name": node.name,
        "node_type": node.node_type,
        "mime_type": node.mime_type,
        "size_bytes": node.size_bytes,
        "permission_level": lk.permission_level,
        "allow_download": lk.allow_download,
        "access_count": lk.access_count,
    }


@router.post("/share/{token}/unlock")
async def unlock_share_link(token: str, payload: UnlockShareLinkRequest, request: Request, db: AsyncSession = Depends(get_db)):
    ip = request.headers.get("x-real-ip") or (request.client.host if request.client else "unknown")
    allowed, retry = check_rate_limit(f"share_unlock:{ip}:{token}", limit=5, window_seconds=900)
    if not allowed:
        raise localized_error("ERR_RATE_LIMITED", 429, request, headers={"Retry-After": str(retry)})

    lk, node = await _load_valid_link(db, token, request)
    if lk.password_hash and not verify_password(payload.password, lk.password_hash):
        raise localized_error("ERR_INVALID_CREDENTIALS", 401, request)

    lk.access_count += 1
    await db.commit()
    return {
        "unlocked": True,
        "node_id": node.id,
        "name": node.name,
        "mime_type": node.mime_type,
        "size_bytes": node.size_bytes,
        "permission_level": lk.permission_level,
        "allow_download": lk.allow_download,
    }


@router.get("/share/{token}/download")
async def download_shared_file(token: str, request: Request, password: str | None = None, db: AsyncSession = Depends(get_db)):
    settings = get_settings()
    lk, node = await _load_valid_link(db, token, request)
    if not lk.allow_download:
        raise localized_error("ERR_FORBIDDEN", 403, request)
    if lk.password_hash and (not password or not verify_password(password, lk.password_hash)):
        raise localized_error("ERR_LINK_PASSWORD_REQUIRED", 401, request)
    v_res = await db.execute(select(FileVersion).where(FileVersion.id == node.current_version_id))
    ver = v_res.scalar_one_or_none()
    if not ver:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    data = storage_service.get_bytes(settings.MINIO_BUCKET_BLOBS, ver.minio_object_key)
    return Response(
        content=data,
        media_type=node.mime_type,
        headers={"Content-Disposition": content_disposition(node.name), "X-Content-Type-Options": "nosniff"},
    )
