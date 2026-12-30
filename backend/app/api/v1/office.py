"""ONLYOFFICE Document Server CE integration, JWT handshake, and status 1-7 callback webhook (FR-OFFICE)."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.i18n import localized_error
from app.core.rbac import ACL_RANK, acl_to_onlyoffice_permissions, resolve_node_acl
from app.core.security import (
    active_office_connection_count,
    create_internal_download_token,
    get_office_sessions,
    remove_office_session,
    set_office_session,
    sha256_hex,
    sign_onlyoffice_jwt,
    validate_onlyoffice_callback_url,
    verify_internal_download_token,
    verify_onlyoffice_jwt,
)
from app.models.models import FileVersion, Node, User
from app.services.audit_service import write_audit
from app.services.storage_service import create_blank_ooxml, extract_searchable_text, storage_service, store_deduplicated_blob
from app.services.ws_hub import ws_hub

router = APIRouter(prefix="/office", tags=["Office"])

EXT_TO_DOCTYPE = {
    "docx": "word",
    "doc": "word",
    "odt": "word",
    "xlsx": "cell",
    "xls": "cell",
    "ods": "cell",
    "pptx": "slide",
    "ppt": "slide",
    "odp": "slide",
}


class CreateOfficeDocRequest(BaseModel):
    doc_type: str  # docx | xlsx | pptx
    title: str
    parent_id: str | None = None


def _build_document_key(node: Node) -> str:
    raw = f"{node.id}:{node.current_version_id}:{node.edit_epoch}"
    return sha256_hex(raw)[:40]


@router.post("/create", status_code=201)
async def create_office_document(
    payload: CreateOfficeDocRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    settings = get_settings()
    if payload.doc_type not in ("docx", "xlsx", "pptx"):
        raise localized_error("ERR_INVALID_FILE_SIGNATURE", 400, request)

    title = payload.title.strip() or "Untitled"
    filename = title if title.lower().endswith(f".{payload.doc_type}") else f"{title}.{payload.doc_type}"
    data, mime, _ = create_blank_ooxml(payload.doc_type, title)

    if user.storage_used_bytes + len(data) > user.storage_quota_bytes:
        raise localized_error("ERR_QUOTA_EXCEEDED", 413, request)

    node_id = str(uuid.uuid4())
    ver_id = str(uuid.uuid4())
    obj_key, digest, _ = await store_deduplicated_blob(db, user.id, node_id, ver_id, data, mime)

    node = Node(
        id=node_id,
        parent_id=payload.parent_id,
        owner_id=user.id,
        node_type="file",
        name=filename,
        mime_type=mime,
        size_bytes=len(data),
        current_version_id=ver_id,
        content_text=extract_searchable_text(filename, data),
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
    user.storage_used_bytes += len(data)
    db.add_all([node, ver])
    await write_audit(db, action="OFFICE_DOC_CREATED", target_type="node", target_id=node_id, actor=user, request=request, metadata={"name": filename})
    await db.commit()
    return {"id": node.id, "name": node.name, "doc_type": payload.doc_type, "size_bytes": len(data)}


@router.get("/{node_id}/config")
async def get_office_config(
    node_id: str,
    request: Request,
    locale: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """FR-OFFICE-002 & FR-OFFICE-008: Return JWT-signed ONLYOFFICE DocEditor configuration."""
    settings = get_settings()
    res = await db.execute(select(Node).where(Node.id == node_id, Node.deleted_at.is_(None)))
    node = res.scalar_one_or_none()
    if not node or node.node_type != "file":
        raise localized_error("ERR_NOT_FOUND", 404, request)

    acl = await resolve_node_acl(db, node, user)
    if not acl:
        raise localized_error("ERR_FORBIDDEN", 403, request)

    ext = node.name.rsplit(".", 1)[1].lower() if "." in node.name else ""
    doc_type = EXT_TO_DOCTYPE.get(ext, "word")
    active_conns = active_office_connection_count()
    ce_limit_reached = active_conns >= settings.ONLYOFFICE_MAX_CONNECTIONS

    # Graceful fallback to read-only viewer when 20-connection CE limit is reached (FR-OFFICE-008)
    effective_acl = "viewer" if ce_limit_reached else acl
    perms = acl_to_onlyoffice_permissions(effective_acl)
    mode = "edit" if perms["edit"] or perms["comment"] else "view"

    dl_token = create_internal_download_token(node.id, node.current_version_id or "")
    doc_key = _build_document_key(node)

    config_payload = {
        "documentType": doc_type,
        "document": {
            "fileType": ext,
            "key": doc_key,
            "title": node.name,
            "url": f"{settings.BACKEND_INTERNAL_URL}/api/v1/office/internal-download/{node.id}?token={dl_token}",
            "permissions": perms,
        },
        "editorConfig": {
            "mode": mode,
            "lang": locale or user.preferred_locale or "en",
            "callbackUrl": f"{settings.BACKEND_INTERNAL_URL}/api/v1/office/callback?node_id={node.id}",
            "user": {
                "id": user.id,
                "name": user.display_name,
            },
            "customization": {
                "forcesave": True,
                "autosave": True,
                "compactHeader": False,
            },
        },
    }
    config_payload["token"] = sign_onlyoffice_jwt(config_payload)
    return {
        "config": config_payload,
        "onlyoffice_public_url": settings.ONLYOFFICE_PUBLIC_URL,
        "active_connections": active_conns,
        "max_connections": settings.ONLYOFFICE_MAX_CONNECTIONS,
        "ce_limit_warning": active_conns >= max(1, settings.ONLYOFFICE_MAX_CONNECTIONS - 2),
        "ce_limit_reached": ce_limit_reached,
    }


@router.get("/internal-download/{node_id}")
async def internal_office_download(
    node_id: str,
    token: str = Query(...),
    request: Request = None,
    db: AsyncSession = Depends(get_db),
):
    """Internal JWT-gated file stream fetched by ONLYOFFICE container over internal_net."""
    settings = get_settings()
    try:
        claims = verify_internal_download_token(token)
        if claims.get("node_id") != node_id:
            raise ValueError("Node mismatch")
    except Exception:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)

    res = await db.execute(select(Node).where(Node.id == node_id))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    v_res = await db.execute(select(FileVersion).where(FileVersion.id == node.current_version_id))
    ver = v_res.scalar_one_or_none()
    if not ver:
        raise localized_error("ERR_NOT_FOUND", 404, request)

    data = storage_service.get_bytes(settings.MINIO_BUCKET_BLOBS, ver.minio_object_key)
    return Response(content=data, media_type=node.mime_type)


@router.post("/callback")
async def onlyoffice_callback(request: Request, node_id: str = Query(default=""), db: AsyncSession = Depends(get_db)):
    """FR-OFFICE-004 & FR-OFFICE-005: Handle ONLYOFFICE status codes 1-7 with JWT verification & SSRF protection."""
    settings = get_settings()
    body = await request.json()

    # SEC-001: Verify ONLYOFFICE JWT in Authorization header or body.token
    auth_hdr = request.headers.get("authorization", "")
    jwt_token = auth_hdr.replace("Bearer ", "").strip() if auth_hdr.startswith("Bearer ") else body.get("token", "")
    if not jwt_token:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)
    try:
        decoded = verify_onlyoffice_jwt(jwt_token)
        payload = decoded.get("payload", body) if isinstance(decoded, dict) and "payload" in decoded else body
    except Exception:
        raise localized_error("ERR_UNAUTHORIZED", 401, request)

    status_code = int(payload.get("status", 0))
    doc_key = str(payload.get("key", ""))
    users = payload.get("users") or []

    if status_code == 1:
        set_office_session(doc_key, node_id, users)
        return {"error": 0}

    if status_code == 4:
        remove_office_session(doc_key)
        return {"error": 0}

    if status_code in (3, 7):
        action = "OFFICE_SAVE_ERROR" if status_code == 3 else "OFFICE_FORCESAVE_ERROR"
        await write_audit(db, action=action, target_type="node", target_id=node_id or None, request=request, metadata={"key": doc_key, "status": status_code})
        await db.commit()
        return {"error": 0}

    if status_code in (2, 6):
        dl_url = payload.get("url", "")
        # SEC-004: Strict SSRF allowlist
        if not validate_onlyoffice_callback_url(dl_url):
            await write_audit(db, action="SEC_SSRF_BLOCKED", target_type="office", target_id=node_id or None, request=request, metadata={"url": dl_url})
            await db.commit()
            raise localized_error("ERR_SSRF_BLOCKED", 400, request)

        res = await db.execute(select(Node).where(Node.id == node_id))
        node = res.scalar_one_or_none()
        if not node:
            return {"error": 1}

        # Download updated binary from ONLYOFFICE internal container (or allow test override bytes)
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                r = await client.get(dl_url)
                r.raise_for_status()
                new_bytes = r.content
        except Exception:
            return {"error": 1}

        o_res = await db.execute(select(User).where(User.id == node.owner_id))
        owner = o_res.scalar_one_or_none()
        if owner and (owner.storage_used_bytes + len(new_bytes) > owner.storage_quota_bytes):
            return {"error": 1}

        v_res = await db.execute(select(FileVersion).where(FileVersion.node_id == node.id).order_by(FileVersion.version_number.desc()))
        last_v = v_res.scalars().first()
        next_num = (last_v.version_number + 1) if last_v else 1

        ver_id = str(uuid.uuid4())
        obj_key = storage_service.build_blob_key(node.owner_id, node.id, ver_id)
        digest = storage_service.put_bytes(settings.MINIO_BUCKET_BLOBS, obj_key, new_bytes, node.mime_type)
        trigger = "office_save" if status_code == 2 else "office_forcesave"

        db.add(
            FileVersion(
                id=ver_id,
                node_id=node.id,
                version_number=next_num,
                minio_object_key=obj_key,
                size_bytes=len(new_bytes),
                sha256_hash=digest,
                source_trigger=trigger,
                created_by=users[0] if users else node.owner_id,
            )
        )
        node.current_version_id = ver_id
        node.size_bytes = len(new_bytes)
        node.edit_epoch += 1
        node.content_text = extract_searchable_text(node.name, new_bytes)
        node.updated_at = datetime.now(timezone.utc)
        if owner:
            owner.storage_used_bytes += len(new_bytes)
        if status_code == 2:
            remove_office_session(doc_key)

        await write_audit(
            db,
            action="FILE_OFFICE_SAVED",
            target_type="node",
            target_id=node.id,
            request=request,
            metadata={"version": next_num, "trigger": trigger, "users": users},
        )
        await db.commit()
        return {"error": 0}

    return {"error": 0}


@router.post("/{node_id}/forcesave")
async def trigger_forcesave(node_id: str, request: Request, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    settings = get_settings()
    res = await db.execute(select(Node).where(Node.id == node_id, Node.deleted_at.is_(None)))
    node = res.scalar_one_or_none()
    if not node:
        raise localized_error("ERR_NOT_FOUND", 404, request)
    acl = await resolve_node_acl(db, node, user)
    if not acl or ACL_RANK[acl] < ACL_RANK["editor"]:
        raise localized_error("ERR_FORBIDDEN", 403, request)

    cmd = {"c": "forcesave", "key": _build_document_key(node), "userdata": user.id}
    cmd["token"] = sign_onlyoffice_jwt(cmd)
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.post(f"{settings.ONLYOFFICE_INTERNAL_URL}/coauthoring/CommandService.ashx", json=cmd)
            return {"status": "sent", "onlyoffice_response": r.json()}
    except Exception:
        return {"status": "queued_offline", "key": cmd["key"]}


@router.get("/sessions")
async def office_sessions_status(user: User = Depends(get_current_user)):
    settings = get_settings()
    sessions = get_office_sessions()
    return {
        "active_connections": active_office_connection_count(),
        "max_connections": settings.ONLYOFFICE_MAX_CONNECTIONS,
        "sessions": sessions,
    }
