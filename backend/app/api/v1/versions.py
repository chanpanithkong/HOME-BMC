"""File Version History, Download, and Non-Destructive Restore (FR-VERSION)."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.i18n import localized_error
from app.core.rbac import ACL_RANK, resolve_node_acl
from app.core.security import content_disposition
from app.models.models import FileVersion, Node, User
from app.services.audit_service import write_audit
from app.services.storage_service import storage_service

router = APIRouter(tags=["Versions"])


@router.get("/nodes/{node_id}/versions")
async def list_versions(node_id: str, request: Request, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Node).where(Node.id == node_id))
    node = res.scalar_one_or_none()
    if not node or node.node_type != "file":
        raise localized_error("ERR_NOT_FOUND", 404, request)
    acl = await resolve_node_acl(db, node, user)
    if not acl:
        raise localized_error("ERR_FORBIDDEN", 403, request)

    v_res = await db.execute(select(FileVersion).where(FileVersion.node_id == node_id).order_by(FileVersion.version_number.desc()))
    versions = v_res.scalars().all()
    users = {u.id: u.display_name for u in (await db.execute(select(User))).scalars().all()}

    items = []
    for idx, v in enumerate(versions):
        prev_size = versions[idx + 1].size_bytes if idx + 1 < len(versions) else 0
        items.append({
            "id": v.id,
            "node_id": v.node_id,
            "version_number": v.version_number,
            "size_bytes": v.size_bytes,
            "size_delta_bytes": v.size_bytes - prev_size,
            "sha256_hash": v.sha256_hash,
            "source_trigger": v.source_trigger,
            "created_by_name": users.get(v.created_by, "System"),
            "is_current": v.id == node.current_version_id,
            "created_at": v.created_at.isoformat(),
        })
    return {"items": items}


@router.get("/nodes/{node_id}/versions/{version_id}/download")
async def download_version(
    node_id: str,
    version_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    res = await db.execute(select(Node).where(Node.id == node_id))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    if not await resolve_node_acl(db, node, user):
        raise localized_error("ERR_FORBIDDEN", 403, request)

    v_res = await db.execute(select(FileVersion).where(FileVersion.id == version_id, FileVersion.node_id == node_id))
    ver = v_res.scalar_one_or_none()
    if not ver:
        raise localized_error("ERR_NOT_FOUND", 404, request)

    data = storage_service.get_bytes(settings.MINIO_BUCKET_BLOBS, ver.minio_object_key)
    return Response(
        content=data,
        media_type=node.mime_type,
        headers={"Content-Disposition": content_disposition(f"v{ver.version_number}_{node.name}")},
    )


@router.post("/nodes/{node_id}/versions/{version_id}/restore", status_code=201)
async def restore_version(
    node_id: str,
    version_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """FR-VERSION-004: Non-destructive restore creates new head version v(latest+1) and increments edit_epoch."""
    settings = get_settings()
    res = await db.execute(select(Node).where(Node.id == node_id, Node.deleted_at.is_(None)))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    acl = await resolve_node_acl(db, node, user)
    if not acl or ACL_RANK[acl] < ACL_RANK["editor"]:
        raise localized_error("ERR_FORBIDDEN", 403, request)

    target_res = await db.execute(select(FileVersion).where(FileVersion.id == version_id, FileVersion.node_id == node_id))
    target = target_res.scalar_one_or_none()
    if not target:
        raise localized_error("ERR_NOT_FOUND", 404, request)

    latest_res = await db.execute(select(FileVersion).where(FileVersion.node_id == node_id).order_by(FileVersion.version_number.desc()))
    latest = latest_res.scalars().first()
    next_num = (latest.version_number + 1) if latest else 1

    raw = storage_service.get_bytes(settings.MINIO_BUCKET_BLOBS, target.minio_object_key)
    new_vid = str(uuid.uuid4())
    new_key = storage_service.build_blob_key(node.owner_id, node.id, new_vid)
    digest = storage_service.put_bytes(settings.MINIO_BUCKET_BLOBS, new_key, raw, node.mime_type)

    restored = FileVersion(
        id=new_vid,
        node_id=node.id,
        version_number=next_num,
        minio_object_key=new_key,
        size_bytes=len(raw),
        sha256_hash=digest,
        source_trigger="restore",
        created_by=user.id,
    )
    node.current_version_id = new_vid
    node.size_bytes = len(raw)
    node.edit_epoch += 1
    node.updated_at = datetime.now(timezone.utc)
    db.add(restored)

    owner_res = await db.execute(select(User).where(User.id == node.owner_id))
    owner = owner_res.scalar_one_or_none()
    if owner:
        owner.storage_used_bytes += len(raw)

    await write_audit(
        db,
        action="VERSION_RESTORED",
        target_type="node",
        target_id=node.id,
        actor=user,
        request=request,
        metadata={"restored_from_version": target.version_number, "new_version": next_num},
    )
    await db.commit()
    return {"id": new_vid, "version_number": next_num, "edit_epoch": node.edit_epoch}
