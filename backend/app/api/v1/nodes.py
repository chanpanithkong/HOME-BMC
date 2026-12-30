"""Cloud Drive CRUD, chunked uploads, Trash, Search, Favorites, Quotas, Bulk ZIP, and Byte-Range Previews (FR-DRIVE, FR-PREVIEW)."""
from __future__ import annotations

import io
import mimetypes
import uuid
import zipfile
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import and_, delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.i18n import localized_error
from app.core.rbac import ACL_RANK, resolve_node_acl
from app.core.security import content_disposition, scan_bytes_clamav, validate_magic_bytes
from app.models.models import AuditLog, FileVersion, GroupMember, Node, Permission, User, UserFavorite
from app.services.audit_service import write_audit
from app.services.storage_service import (
    extract_searchable_text,
    release_deduplicated_blob,
    storage_service,
    store_deduplicated_blob,
)
from app.services.ws_hub import ws_hub

router = APIRouter(tags=["Drive"])

# Disk-backed chunked upload staging (zero RAM buffering for multi-GB uploads)
_chunk_sessions: dict[str, dict] = {}


class CreateFolderRequest(BaseModel):
    name: str
    parent_id: str | None = None


class UpdateNodeRequest(BaseModel):
    name: str | None = None
    parent_id: str | None = None
    move_to_root: bool = False


class CopyNodeRequest(BaseModel):
    destination_parent_id: str | None = None


class BulkActionRequest(BaseModel):
    node_ids: list[str]
    destination_parent_id: str | None = None


class ChunkInitRequest(BaseModel):
    filename: str
    size_bytes: int
    mime_type: str | None = None
    parent_id: str | None = None
    conflict_mode: str = "fail"  # fail | new_version | rename


def _serialize_node(n: Node, starred_ids: set[str], effective_role: str = "owner", owner_name: str | None = None) -> dict:
    ext = n.name.rsplit(".", 1)[1].lower() if "." in n.name and n.node_type == "file" else ""
    return {
        "id": n.id,
        "parent_id": n.parent_id,
        "owner_id": n.owner_id,
        "owner_name": owner_name,
        "node_type": n.node_type,
        "name": n.name,
        "extension": ext,
        "mime_type": n.mime_type,
        "size_bytes": n.size_bytes,
        "current_version_id": n.current_version_id,
        "edit_epoch": n.edit_epoch,
        "is_office": ext in ("docx", "xlsx", "pptx"),
        "is_starred": n.id in starred_ids,
        "effective_role": effective_role,
        "has_thumbnail": bool(n.thumbnail_key),
        "deleted_at": n.deleted_at.isoformat() if n.deleted_at else None,
        "created_at": n.created_at.isoformat(),
        "updated_at": n.updated_at.isoformat(),
    }


async def _get_starred_ids(db: AsyncSession, user_id: str) -> set[str]:
    res = await db.execute(select(UserFavorite.node_id).where(UserFavorite.user_id == user_id))
    return {r[0] for r in res.all()}


async def _check_duplicate(db: AsyncSession, owner_id: str, parent_id: str | None, name: str, exclude_id: str | None = None) -> Node | None:
    q = select(Node).where(
        Node.owner_id == owner_id,
        Node.parent_id == parent_id,
        Node.deleted_at.is_(None),
    )
    res = await db.execute(q)
    for item in res.scalars().all():
        if item.name.lower() == name.lower() and item.id != exclude_id:
            return item
    return None


async def _is_descendant(db: AsyncSession, candidate_parent_id: str, node_id: str) -> bool:
    curr = candidate_parent_id
    depth = 0
    while curr and depth < 64:
        if curr == node_id:
            return True
        res = await db.execute(select(Node.parent_id).where(Node.id == curr))
        row = res.first()
        curr = row[0] if row else None
        depth += 1
    return False


async def _breadcrumbs(db: AsyncSession, node_id: str | None) -> list[dict]:
    trail = []
    curr = node_id
    depth = 0
    while curr and depth < 32:
        res = await db.execute(select(Node.id, Node.name, Node.parent_id).where(Node.id == curr))
        row = res.first()
        if not row:
            break
        trail.append({"id": row[0], "name": row[1]})
        curr = row[2]
        depth += 1
    trail.reverse()
    return trail


@router.get("/nodes")
async def list_nodes(
    parent_id: str | None = Query(default=None),
    view: str = Query(default="drive"),  # drive | trash | starred | recent | shared
    sort: str = Query(default="name"),
    order: str = Query(default="asc"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    starred = await _get_starred_ids(db, user.id)
    breadcrumbs: list[dict] = []

    if view == "trash":
        res = await db.execute(
            select(Node).where(Node.owner_id == user.id, Node.deleted_at.is_not(None)).order_by(Node.deleted_at.desc())
        )
        nodes = res.scalars().all()
        return {"items": [_serialize_node(n, starred) for n in nodes], "breadcrumbs": []}

    if view == "starred":
        if not starred:
            return {"items": [], "breadcrumbs": []}
        res = await db.execute(select(Node).where(Node.id.in_(starred), Node.deleted_at.is_(None)))
        nodes = res.scalars().all()
        items = []
        for n in nodes:
            acl = await resolve_node_acl(db, n, user)
            if acl:
                items.append(_serialize_node(n, starred, acl))
        return {"items": items, "breadcrumbs": []}

    if view == "recent":
        res = await db.execute(
            select(Node)
            .where(Node.owner_id == user.id, Node.node_type == "file", Node.deleted_at.is_(None))
            .order_by(Node.updated_at.desc())
            .limit(30)
        )
        nodes = res.scalars().all()
        return {"items": [_serialize_node(n, starred) for n in nodes], "breadcrumbs": []}

    if view == "shared":
        gm_res = await db.execute(select(GroupMember.group_id).where(GroupMember.user_id == user.id))
        group_ids = [r[0] for r in gm_res.all()]
        cond = [Permission.grantee_user_id == user.id]
        if group_ids:
            cond.append(Permission.grantee_group_id.in_(group_ids))
        p_res = await db.execute(select(Permission).where(or_(*cond)))
        perms = p_res.scalars().all()
        node_map: dict[str, str] = {}
        for p in perms:
            cur = node_map.get(p.node_id)
            if not cur or ACL_RANK.get(p.permission_level, 0) > ACL_RANK.get(cur, 0):
                node_map[p.node_id] = p.permission_level
        if not node_map:
            return {"items": [], "breadcrumbs": []}
        n_res = await db.execute(select(Node).where(Node.id.in_(node_map.keys()), Node.deleted_at.is_(None)))
        owners = {u.id: u.display_name for u in (await db.execute(select(User))).scalars().all()}
        items = [
            _serialize_node(n, starred, node_map[n.id], owners.get(n.owner_id))
            for n in n_res.scalars().all()
            if n.owner_id != user.id
        ]
        return {"items": items, "breadcrumbs": []}

    # Standard hierarchical folder view
    if parent_id:
        p_res = await db.execute(select(Node).where(Node.id == parent_id, Node.deleted_at.is_(None)))
        parent_node = p_res.scalar_one_or_none()
        if not parent_node:
            raise localized_error("ERR_NOT_FOUND", 404)
        parent_acl = await resolve_node_acl(db, parent_node, user)
        if not parent_acl:
            raise localized_error("ERR_FORBIDDEN", 403)
        breadcrumbs = await _breadcrumbs(db, parent_id)
        q = select(Node).where(Node.parent_id == parent_id, Node.deleted_at.is_(None))
    else:
        q = select(Node).where(Node.owner_id == user.id, Node.parent_id.is_(None), Node.deleted_at.is_(None))

    res = await db.execute(q)
    nodes = res.scalars().all()
    # Sort folders first, then requested field
    reverse = order.lower() == "desc"
    if sort == "size":
        nodes.sort(key=lambda x: (x.node_type != "folder", x.size_bytes), reverse=reverse)
    elif sort == "updated_at":
        nodes.sort(key=lambda x: (x.node_type != "folder", x.updated_at), reverse=reverse)
    else:
        nodes.sort(key=lambda x: (x.node_type != "folder", x.name.lower()), reverse=reverse)

    items = []
    for n in nodes:
        acl = await resolve_node_acl(db, n, user)
        if acl:
            items.append(_serialize_node(n, starred, acl))
    return {"items": items, "breadcrumbs": breadcrumbs}


@router.get("/nodes/search")
async def search_nodes(
    q: str = Query(default=""),
    file_type: str | None = Query(default=None),
    starred_only: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    starred = await _get_starred_ids(db, user.id)
    stmt = select(Node).where(Node.deleted_at.is_(None))
    if q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.where(or_(Node.name.ilike(term), Node.content_text.ilike(term)))
    if file_type == "folder":
        stmt = stmt.where(Node.node_type == "folder")
    elif file_type == "office":
        stmt = stmt.where(or_(Node.name.ilike("%.docx"), Node.name.ilike("%.xlsx"), Node.name.ilike("%.pptx")))
    elif file_type == "pdf":
        stmt = stmt.where(Node.mime_type == "application/pdf")
    elif file_type == "image":
        stmt = stmt.where(Node.mime_type.ilike("image/%"))
    if starred_only:
        stmt = stmt.where(Node.id.in_(starred or {"__none__"}))

    res = await db.execute(stmt.order_by(Node.updated_at.desc()).limit(100))
    items = []
    for n in res.scalars().all():
        acl = await resolve_node_acl(db, n, user)
        if acl:
            item = _serialize_node(n, starred, acl)
            if q.strip() and n.content_text and q.strip().lower() in n.content_text.lower():
                idx = n.content_text.lower().find(q.strip().lower())
                start = max(0, idx - 40)
                item["snippet"] = n.content_text[start : idx + 100].replace("\n", " ").strip()
            items.append(item)
            if len(items) >= 50:
                break
    return {"items": items}


@router.get("/nodes/{node_id}/activity")
async def get_node_activity(
    node_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Per-file activity timeline (Google Drive Details & Activity panel)."""
    res = await db.execute(select(Node).where(Node.id == node_id))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    if not await resolve_node_acl(db, node, user):
        raise localized_error("ERR_FORBIDDEN", 403, request)
    logs = (
        await db.execute(
            select(AuditLog).where(AuditLog.target_id == node_id).order_by(AuditLog.created_at.desc()).limit(50)
        )
    ).scalars().all()
    users = {u.id: u.display_name for u in (await db.execute(select(User))).scalars().all()}
    return {
        "items": [
            {
                "id": a.id,
                "action": a.action,
                "actor_name": users.get(a.actor_id, "System") if a.actor_id else "System",
                "metadata": a.meta,
                "created_at": a.created_at.isoformat(),
            }
            for a in logs
        ]
    }


@router.post("/nodes/folders", status_code=201)
async def create_folder(
    payload: CreateFolderRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    name = payload.name.strip()
    if not name or "/" in name or "\\" in name:
        raise localized_error("ERR_DUPLICATE_NAME", 400, request, detail="Invalid folder name.")

    owner_id = user.id
    if payload.parent_id:
        p_res = await db.execute(select(Node).where(Node.id == payload.parent_id, Node.deleted_at.is_(None)))
        parent = p_res.scalar_one_or_none()
        if not parent or parent.node_type != "folder":
            raise localized_error("ERR_NOT_FOUND", 404, request)
        acl = await resolve_node_acl(db, parent, user)
        if not acl or ACL_RANK[acl] < ACL_RANK["editor"]:
            raise localized_error("ERR_FORBIDDEN", 403, request)
        owner_id = parent.owner_id

    if await _check_duplicate(db, owner_id, payload.parent_id, name):
        raise localized_error("ERR_DUPLICATE_NAME", 409, request)

    folder = Node(owner_id=owner_id, parent_id=payload.parent_id, node_type="folder", name=name)
    db.add(folder)
    await write_audit(db, action="FOLDER_CREATED", target_type="node", target_id=folder.id, actor=user, request=request, metadata={"name": name})
    await db.commit()
    await db.refresh(folder)
    return _serialize_node(folder, set(), "owner")


@router.get("/nodes/{node_id}")
async def get_node(node_id: str, request: Request, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Node).where(Node.id == node_id))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    acl = await resolve_node_acl(db, node, user)
    if not acl:
        raise localized_error("ERR_FORBIDDEN", 403, request)
    starred = await _get_starred_ids(db, user.id)
    out = _serialize_node(node, starred, acl)
    out["breadcrumbs"] = await _breadcrumbs(db, node.parent_id)
    return out


@router.patch("/nodes/{node_id}")
async def update_node(
    node_id: str,
    payload: UpdateNodeRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Node).where(Node.id == node_id, Node.deleted_at.is_(None)))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    acl = await resolve_node_acl(db, node, user)
    if not acl or ACL_RANK[acl] < ACL_RANK["editor"]:
        raise localized_error("ERR_FORBIDDEN", 403, request)

    target_parent = None if payload.move_to_root else (payload.parent_id if payload.parent_id is not None else node.parent_id)
    target_name = payload.name.strip() if payload.name else node.name

    # FR-DRIVE-002: Cycle detection
    if target_parent and node.node_type == "folder":
        if await _is_descendant(db, target_parent, node.id):
            raise localized_error("ERR_CYCLE_DETECTED", 400, request)

    if await _check_duplicate(db, node.owner_id, target_parent, target_name, exclude_id=node.id):
        raise localized_error("ERR_DUPLICATE_NAME", 409, request)

    node.name = target_name
    node.parent_id = target_parent
    node.updated_at = datetime.now(timezone.utc)
    await write_audit(db, action="NODE_UPDATED", target_type="node", target_id=node.id, actor=user, request=request, metadata={"name": target_name, "parent_id": target_parent})
    await db.commit()
    await db.refresh(node)
    return _serialize_node(node, await _get_starred_ids(db, user.id), acl)


@router.post("/nodes/{node_id}/copy", status_code=201)
async def copy_node(
    node_id: str,
    payload: CopyNodeRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    res = await db.execute(select(Node).where(Node.id == node_id, Node.deleted_at.is_(None)))
    src = res.scalar_one_or_none()
    if not src:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    acl = await resolve_node_acl(db, src, user)
    if not acl:
        raise localized_error("ERR_FORBIDDEN", 403, request)

    # Calculate total bytes to copy
    async def subtree_size(n: Node) -> int:
        if n.node_type == "file":
            return n.size_bytes
        c_res = await db.execute(select(Node).where(Node.parent_id == n.id, Node.deleted_at.is_(None)))
        total = 0
        for ch in c_res.scalars().all():
            total += await subtree_size(ch)
        return total

    needed = await subtree_size(src)
    if user.storage_used_bytes + needed > user.storage_quota_bytes:
        raise localized_error("ERR_QUOTA_EXCEEDED", 413, request)

    async def clone_recursive(item: Node, dest_parent_id: str | None, top_level: bool = False) -> Node:
        new_name = item.name
        if top_level and await _check_duplicate(db, user.id, dest_parent_id, new_name):
            base, dot, ext = new_name.rpartition(".") if ("." in new_name and item.node_type == "file") else (new_name, "", "")
            new_name = f"{base} (Copy){dot}{ext}"
        new_id = str(uuid.uuid4())
        cloned = Node(
            id=new_id,
            parent_id=dest_parent_id,
            owner_id=user.id,
            node_type=item.node_type,
            name=new_name,
            mime_type=item.mime_type,
            size_bytes=item.size_bytes,
        )
        db.add(cloned)
        if item.node_type == "file" and item.current_version_id:
            v_res = await db.execute(select(FileVersion).where(FileVersion.id == item.current_version_id))
            old_v = v_res.scalar_one_or_none()
            if old_v:
                raw = storage_service.get_bytes(settings.MINIO_BUCKET_BLOBS, old_v.minio_object_key)
                new_vid = str(uuid.uuid4())
                new_key = storage_service.build_blob_key(user.id, new_id, new_vid)
                digest = storage_service.put_bytes(settings.MINIO_BUCKET_BLOBS, new_key, raw, item.mime_type)
                db.add(
                    FileVersion(
                        id=new_vid,
                        node_id=new_id,
                        version_number=1,
                        minio_object_key=new_key,
                        size_bytes=len(raw),
                        sha256_hash=digest,
                        source_trigger="initial_upload",
                        created_by=user.id,
                    )
                )
                cloned.current_version_id = new_vid
                user.storage_used_bytes += len(raw)
        elif item.node_type == "folder":
            c_res = await db.execute(select(Node).where(Node.parent_id == item.id, Node.deleted_at.is_(None)))
            for ch in c_res.scalars().all():
                await clone_recursive(ch, new_id, top_level=False)
        return cloned

    created = await clone_recursive(src, payload.destination_parent_id, top_level=True)
    await write_audit(db, action="NODE_COPIED", target_type="node", target_id=created.id, actor=user, request=request, metadata={"source_id": src.id})
    await db.commit()
    return _serialize_node(created, set(), "owner")


@router.delete("/nodes/{node_id}")
async def delete_node(
    node_id: str,
    request: Request,
    permanent: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    res = await db.execute(select(Node).where(Node.id == node_id))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    acl = await resolve_node_acl(db, node, user)
    if not acl or ACL_RANK[acl] < ACL_RANK["editor"]:
        raise localized_error("ERR_FORBIDDEN", 403, request)

    if permanent:
        if node.owner_id != user.id and user.role != "SUPER_ADMIN":
            raise localized_error("ERR_FORBIDDEN", 403, request)
        # Reclaim storage & purge MinIO blobs
        v_res = await db.execute(select(FileVersion).where(FileVersion.node_id == node.id))
        reclaimed = 0
        for v in v_res.scalars().all():
            await release_deduplicated_blob(db, v.sha256_hash, v.minio_object_key)
            reclaimed += v.size_bytes
        if node.thumbnail_key:
            storage_service.delete_object(settings.MINIO_BUCKET_THUMBNAILS, node.thumbnail_key)
        owner_res = await db.execute(select(User).where(User.id == node.owner_id))
        owner = owner_res.scalar_one_or_none()
        if owner:
            owner.storage_used_bytes = max(0, owner.storage_used_bytes - reclaimed)
        await db.delete(node)
        await write_audit(db, action="NODE_PURGED", target_type="node", target_id=node_id, actor=user, request=request, metadata={"reclaimed_bytes": reclaimed})
    else:
        node.deleted_at = datetime.now(timezone.utc)
        node.deleted_by = user.id
        await write_audit(db, action="NODE_DELETE", target_type="node", target_id=node_id, actor=user, request=request, metadata={"soft_delete": True})

    await db.commit()
    return {"status": "purged" if permanent else "trashed", "id": node_id}


@router.post("/nodes/{node_id}/restore")
async def restore_node(node_id: str, request: Request, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Node).where(Node.id == node_id, Node.deleted_at.is_not(None)))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    if node.owner_id != user.id and user.role != "SUPER_ADMIN":
        raise localized_error("ERR_FORBIDDEN", 403, request)
    # If original parent was deleted, restore to Drive root (FR-DRIVE-006)
    if node.parent_id:
        p_res = await db.execute(select(Node).where(Node.id == node.parent_id, Node.deleted_at.is_(None)))
        if not p_res.scalar_one_or_none():
            node.parent_id = None
    node.deleted_at = None
    node.deleted_by = None
    await write_audit(db, action="NODE_RESTORED", target_type="node", target_id=node.id, actor=user, request=request)
    await db.commit()
    return _serialize_node(node, await _get_starred_ids(db, user.id), "owner")


@router.post("/nodes/{node_id}/star")
async def toggle_star(node_id: str, request: Request, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Node).where(Node.id == node_id, Node.deleted_at.is_(None)))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    acl = await resolve_node_acl(db, node, user)
    if not acl:
        raise localized_error("ERR_FORBIDDEN", 403, request)
    fav_res = await db.execute(select(UserFavorite).where(UserFavorite.user_id == user.id, UserFavorite.node_id == node_id))
    fav = fav_res.scalar_one_or_none()
    if fav:
        await db.delete(fav)
        starred = False
    else:
        db.add(UserFavorite(user_id=user.id, node_id=node_id))
        starred = True
    await db.commit()
    return {"id": node_id, "is_starred": starred}


async def _persist_uploaded_bytes(
    db: AsyncSession,
    request: Request,
    user: User,
    filename: str,
    data: bytes,
    mime_type: str,
    parent_id: str | None,
    conflict_mode: str = "fail",
) -> Node:
    settings = get_settings()
    if len(data) > settings.MAX_UPLOAD_BYTES:
        raise localized_error("ERR_QUOTA_EXCEEDED", 413, request)

    # SEC-007: Magic-byte verification & optional ClamAV virus scan
    ok_sig, err_code = validate_magic_bytes(filename, data)
    if not ok_sig:
        raise localized_error(err_code, 400, request)
    ok_av, av_detail = scan_bytes_clamav(data)
    if not ok_av:
        await write_audit(
            db,
            action="SEC_MALWARE_DETECTED",
            target_type="upload",
            actor=user,
            request=request,
            metadata={"filename": filename, "signature": av_detail},
        )
        await db.commit()
        raise localized_error("ERR_MALWARE_DETECTED", 400, request)

    owner = user
    if parent_id:
        p_res = await db.execute(select(Node).where(Node.id == parent_id, Node.deleted_at.is_(None)))
        parent = p_res.scalar_one_or_none()
        if not parent or parent.node_type != "folder":
            raise localized_error("ERR_NOT_FOUND", 404, request)
        acl = await resolve_node_acl(db, parent, user)
        if not acl or ACL_RANK[acl] < ACL_RANK["editor"]:
            raise localized_error("ERR_FORBIDDEN", 403, request)
        if parent.owner_id != user.id:
            o_res = await db.execute(select(User).where(User.id == parent.owner_id))
            owner = o_res.scalar_one()

    # FR-DRIVE-009: Enforce quota
    if owner.storage_used_bytes + len(data) > owner.storage_quota_bytes:
        raise localized_error("ERR_QUOTA_EXCEEDED", 413, request)

    existing = await _check_duplicate(db, owner.id, parent_id, filename)
    if existing and existing.node_type == "file":
        if conflict_mode == "new_version":
            v_res = await db.execute(select(FileVersion).where(FileVersion.node_id == existing.id).order_by(FileVersion.version_number.desc()))
            last_v = v_res.scalars().first()
            next_num = (last_v.version_number + 1) if last_v else 1
            ver_id = str(uuid.uuid4())
            obj_key = storage_service.build_blob_key(owner.id, existing.id, ver_id)
            digest = storage_service.put_bytes(settings.MINIO_BUCKET_BLOBS, obj_key, data, mime_type)
            db.add(
                FileVersion(
                    id=ver_id,
                    node_id=existing.id,
                    version_number=next_num,
                    minio_object_key=obj_key,
                    size_bytes=len(data),
                    sha256_hash=digest,
                    source_trigger="manual_upload",
                    created_by=user.id,
                )
            )
            existing.current_version_id = ver_id
            existing.size_bytes = len(data)
            existing.edit_epoch += 1
            existing.updated_at = datetime.now(timezone.utc)
            owner.storage_used_bytes += len(data)
            await write_audit(db, action="FILE_VERSION_UPLOADED", target_type="node", target_id=existing.id, actor=user, request=request, metadata={"version": next_num})
            await db.commit()
            return existing
        elif conflict_mode == "rename":
            base, dot, ext = filename.rpartition(".") if "." in filename else (filename, "", "")
            counter = 1
            while await _check_duplicate(db, owner.id, parent_id, f"{base} ({counter}){dot}{ext}"):
                counter += 1
            filename = f"{base} ({counter}){dot}{ext}"
        else:
            raise localized_error("ERR_DUPLICATE_NAME", 409, request)

    node_id = str(uuid.uuid4())
    ver_id = str(uuid.uuid4())
    obj_key, digest, deduplicated = await store_deduplicated_blob(db, owner.id, node_id, ver_id, data, mime_type)
    extracted = extract_searchable_text(filename, data)

    thumb_key = None
    if mime_type.startswith("image/") and not mime_type.endswith("svg+xml"):
        webp = storage_service.generate_thumbnail_webp(data)
        if webp:
            thumb_key = storage_service.build_thumbnail_key(node_id, ver_id)
            storage_service.put_bytes(settings.MINIO_BUCKET_THUMBNAILS, thumb_key, webp, "image/webp")

    node = Node(
        id=node_id,
        parent_id=parent_id,
        owner_id=owner.id,
        node_type="file",
        name=filename,
        mime_type=mime_type,
        size_bytes=len(data),
        current_version_id=ver_id,
        thumbnail_key=thumb_key,
        content_text=extracted,
    )
    ver = FileVersion(
        id=ver_id,
        node_id=node_id,
        version_number=1,
        minio_object_key=obj_key,
        size_bytes=len(data),
        sha256_hash=digest,
        source_trigger="initial_upload",
        created_by=user.id,
    )
    owner.storage_used_bytes += len(data)
    db.add_all([node, ver])
    await write_audit(
        db,
        action="FILE_UPLOADED",
        target_type="node",
        target_id=node_id,
        actor=user,
        request=request,
        metadata={"name": filename, "size_bytes": len(data), "deduplicated": deduplicated},
    )
    await db.commit()
    await ws_hub.broadcast("NODE_CREATED", {"node_id": node_id, "name": filename, "parent_id": parent_id})
    return node


@router.post("/uploads/direct", status_code=201)
async def upload_direct(
    request: Request,
    file: UploadFile = File(...),
    parent_id: str | None = Form(default=None),
    conflict_mode: str = Form(default="rename"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    data = await file.read()
    filename = file.filename or "untitled"
    mime = file.content_type or mimetypes.guess_type(filename)[0] or "application/octet-stream"
    node = await _persist_uploaded_bytes(db, request, user, filename, data, mime, parent_id or None, conflict_mode)
    return _serialize_node(node, set(), "owner")


@router.post("/uploads/init")
async def init_chunked_upload(
    payload: ChunkInitRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if user.storage_used_bytes + payload.size_bytes > user.storage_quota_bytes:
        raise localized_error("ERR_QUOTA_EXCEEDED", 413, request)
    upload_id = str(uuid.uuid4())
    _chunk_sessions[upload_id] = {
        "user_id": user.id,
        "filename": payload.filename,
        "mime_type": payload.mime_type or mimetypes.guess_type(payload.filename)[0] or "application/octet-stream",
        "parent_id": payload.parent_id,
        "conflict_mode": payload.conflict_mode,
        "parts": {},
    }
    return {"upload_id": upload_id, "chunk_size_bytes": 5 * 1024 * 1024}


@router.put("/uploads/{upload_id}/part/{part_number}")
async def upload_chunk_part(
    upload_id: str,
    part_number: int,
    request: Request,
    user: User = Depends(get_current_user),
):
    from pathlib import Path

    sess = _chunk_sessions.get(upload_id)
    if not sess or sess["user_id"] != user.id:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    body = await request.body()
    part_dir = Path(get_settings().LOCAL_STORAGE_DIR) / "_chunks" / upload_id
    part_dir.mkdir(parents=True, exist_ok=True)
    part_file = part_dir / f"{part_number:06d}.part"
    part_file.write_bytes(body)
    sess["parts"][part_number] = str(part_file)
    return {"upload_id": upload_id, "part_number": part_number, "received_bytes": len(body)}


@router.post("/uploads/{upload_id}/complete", status_code=201)
async def complete_chunked_upload(
    upload_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    import shutil
    from pathlib import Path

    sess = _chunk_sessions.pop(upload_id, None)
    if not sess or sess["user_id"] != user.id:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    combined = b"".join(Path(sess["parts"][k]).read_bytes() for k in sorted(sess["parts"].keys()))
    shutil.rmtree(Path(get_settings().LOCAL_STORAGE_DIR) / "_chunks" / upload_id, ignore_errors=True)
    node = await _persist_uploaded_bytes(
        db,
        request,
        user,
        sess["filename"],
        combined,
        sess["mime_type"],
        sess["parent_id"],
        sess["conflict_mode"],
    )
    return _serialize_node(node, set(), "owner")


@router.get("/nodes/{node_id}/download")
async def download_node(
    node_id: str,
    request: Request,
    disposition: str = Query(default="attachment"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Stream file with HTTP 206 Partial Content byte-range support (FR-PREVIEW-004, SEC-003)."""
    settings = get_settings()
    res = await db.execute(select(Node).where(Node.id == node_id, Node.deleted_at.is_(None)))
    node = res.scalar_one_or_none()
    if not node or node.node_type != "file":
        raise localized_error("ERR_NOT_FOUND", 404, request)
    acl = await resolve_node_acl(db, node, user)
    if not acl:
        raise localized_error("ERR_FORBIDDEN", 403, request)

    v_res = await db.execute(select(FileVersion).where(FileVersion.id == node.current_version_id))
    ver = v_res.scalar_one_or_none()
    if not ver:
        raise localized_error("ERR_NOT_FOUND", 404, request)

    data = storage_service.get_bytes(settings.MINIO_BUCKET_BLOBS, ver.minio_object_key)
    total = len(data)
    # Force attachment for untrusted HTML/SVG (SEC-007)
    safe_disp = "attachment" if node.mime_type in ("text/html", "image/svg+xml") else disposition
    headers = {
        "Content-Disposition": content_disposition(node.name, safe_disp),
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
    }

    range_hdr = request.headers.get("range")
    if range_hdr and range_hdr.startswith("bytes="):
        parts = range_hdr.replace("bytes=", "").split("-")
        start = int(parts[0]) if parts[0] else 0
        end = int(parts[1]) if len(parts) > 1 and parts[1] else total - 1
        end = min(end, total - 1)
        chunk = data[start : end + 1]
        headers["Content-Range"] = f"bytes {start}-{end}/{total}"
        headers["Content-Length"] = str(len(chunk))
        return Response(content=chunk, status_code=206, media_type=node.mime_type, headers=headers)

    headers["Content-Length"] = str(total)
    return Response(content=data, status_code=200, media_type=node.mime_type, headers=headers)


@router.get("/nodes/{node_id}/thumbnail")
async def get_thumbnail(node_id: str, request: Request, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    settings = get_settings()
    res = await db.execute(select(Node).where(Node.id == node_id, Node.deleted_at.is_(None)))
    node = res.scalar_one_or_none()
    if not node or not node.thumbnail_key:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    if not await resolve_node_acl(db, node, user):
        raise localized_error("ERR_FORBIDDEN", 403, request)
    data = storage_service.get_bytes(settings.MINIO_BUCKET_THUMBNAILS, node.thumbnail_key)
    return Response(content=data, media_type="image/webp")


@router.post("/nodes/bulk/zip")
async def bulk_zip_download(
    payload: BulkActionRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for nid in payload.node_ids[:50]:
            res = await db.execute(select(Node).where(Node.id == nid, Node.deleted_at.is_(None)))
            node = res.scalar_one_or_none()
            if not node or node.node_type != "file" or not await resolve_node_acl(db, node, user):
                continue
            v_res = await db.execute(select(FileVersion).where(FileVersion.id == node.current_version_id))
            ver = v_res.scalar_one_or_none()
            if ver:
                data = storage_service.get_bytes(settings.MINIO_BUCKET_BLOBS, ver.minio_object_key)
                zf.writestr(node.name, data)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="home-bmc-archive.zip"'},
    )
