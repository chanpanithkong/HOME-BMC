"""Idempotent bootstrap & sample operational data seeder for HOME-BMC."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import generate_secure_token, hash_password
from app.models.models import (
    AuditLog,
    FileVersion,
    Group,
    GroupMember,
    Node,
    Permission,
    ShareLink,
    SystemSetting,
    User,
    UserFavorite,
)
from app.services.storage_service import create_blank_ooxml, extract_searchable_text, storage_service


async def seed_database(db: AsyncSession) -> None:
    settings = get_settings()

    # Check if users already exist (FR-AUTH-008)
    count = (await db.execute(select(func.count(User.id)))).scalar() or 0
    if count > 0:
        return

    now = datetime.now(timezone.utc)

    # 1. Users (Super Admin, Team Manager, 2 Members)
    admin = User(
        email=settings.BOOTSTRAP_ADMIN_EMAIL,
        username=settings.BOOTSTRAP_ADMIN_USERNAME,
        display_name="Rithy Vann (Super Admin)",
        password_hash=hash_password(settings.BOOTSTRAP_ADMIN_PASSWORD),
        role="SUPER_ADMIN",
        preferred_locale="en",
        storage_quota_bytes=107_374_182_400,  # 100 GB
        must_change_password=False,
    )
    manager = User(
        email="manager@home.bmc.local",
        username="manager",
        display_name="Dara Sok (Team Manager)",
        password_hash=hash_password("Manager@HomeBMC2026!"),
        role="TEAM_MANAGER",
        preferred_locale="km",
        storage_quota_bytes=53_687_091_200,  # 50 GB
    )
    member = User(
        email="member@home.bmc.local",
        username="sokha",
        display_name="Sokha Chan",
        password_hash=hash_password("Member@HomeBMC2026!"),
        role="MEMBER",
        preferred_locale="en",
        storage_quota_bytes=53_687_091_200,
    )
    bopha = User(
        email="bopha@home.bmc.local",
        username="bopha",
        display_name="Bopha Keo",
        password_hash=hash_password("Member@HomeBMC2026!"),
        role="MEMBER",
        preferred_locale="km",
        storage_quota_bytes=21_474_836_480,  # 20 GB
    )
    db.add_all([admin, manager, member, bopha])
    await db.flush()

    # 2. Groups & Memberships
    eng_grp = Group(name="Engineering", description="Platform & Infrastructure Engineering", manager_id=manager.id)
    fin_grp = Group(name="Finance & Operations", description="Accounting, Procurement & Budgets", manager_id=manager.id)
    exec_grp = Group(name="Executive Team", description="ICT BMC Leadership", manager_id=admin.id)
    db.add_all([eng_grp, fin_grp, exec_grp])
    await db.flush()

    db.add_all([
        GroupMember(group_id=eng_grp.id, user_id=admin.id),
        GroupMember(group_id=eng_grp.id, user_id=manager.id),
        GroupMember(group_id=eng_grp.id, user_id=member.id),
        GroupMember(group_id=fin_grp.id, user_id=manager.id),
        GroupMember(group_id=fin_grp.id, user_id=bopha.id),
        GroupMember(group_id=exec_grp.id, user_id=admin.id),
    ])

    # 3. Default System Settings
    for k, v in {
        "default_user_quota_gb": "50",
        "max_upload_mb": "5120",
        "trash_retention_days": "30",
        "onlyoffice_max_connections": "20",
        "ldap_enabled": "false",
        "clamav_enabled": "false",
    }.items():
        db.add(SystemSetting(key=k, value=v, updated_by=admin.id))

    # 4. Seed Folders & Real OOXML / Text / PDF Files
    async def add_file(owner: User, parent_id: str | None, name: str, data: bytes, mime: str, trigger: str = "initial_upload") -> Node:
        node_id = str(uuid.uuid4())
        ver_id = str(uuid.uuid4())
        obj_key = storage_service.build_blob_key(owner.id, node_id, ver_id)
        digest = storage_service.put_bytes(settings.MINIO_BUCKET_BLOBS, obj_key, data, mime)
        node = Node(
            id=node_id,
            parent_id=parent_id,
            owner_id=owner.id,
            node_type="file",
            name=name,
            mime_type=mime,
            size_bytes=len(data),
            current_version_id=ver_id,
            content_text=extract_searchable_text(name, data),
        )
        ver = FileVersion(
            id=ver_id,
            node_id=node_id,
            version_number=1,
            minio_object_key=obj_key,
            size_bytes=len(data),
            sha256_hash=digest,
            source_trigger=trigger,
            created_by=owner.id,
        )
        owner.storage_used_bytes += len(data)
        db.add_all([node, ver])
        return node

    # Folders for member (Sokha)
    f_policies = Node(owner_id=member.id, node_type="folder", name="Company Policies")
    f_reports = Node(owner_id=member.id, node_type="folder", name="Q4 Financial Reports")
    f_projects = Node(owner_id=member.id, node_type="folder", name="Project Proposals")
    db.add_all([f_policies, f_reports, f_projects])
    await db.flush()

    docx_bytes, docx_mime, _ = create_blank_ooxml("docx", "HOME-BMC On-Premise Architecture Proposal")
    xlsx_bytes, xlsx_mime, _ = create_blank_ooxml("xlsx", "Q4 2026 Departmental Budget")
    pptx_bytes, pptx_mime, _ = create_blank_ooxml("pptx", "ICT BMC Quarterly Roadmap Deck")
    md_bytes = b"# HOME-BMC Deployment Checklist\n\n- Docker Compose internal_net verified\n- ONLYOFFICE JWT_SECRET configured\n- Khmer Noto Sans fonts bundled\n"

    n_doc = await add_file(member, f_projects.id, "Architecture_Proposal.docx", docx_bytes, docx_mime)
    n_xls = await add_file(member, f_reports.id, "Q4_Budget_2026.xlsx", xlsx_bytes, xlsx_mime)
    n_ppt = await add_file(member, None, "Quarterly_Roadmap.pptx", pptx_bytes, pptx_mime)
    n_md = await add_file(member, f_policies.id, "Deployment_Runbook.md", md_bytes, "text/markdown")

    # Folders for admin
    f_admin = Node(owner_id=admin.id, node_type="folder", name="ICT BMC Shared Templates")
    db.add(f_admin)
    await db.flush()
    n_admin_doc = await add_file(admin, f_admin.id, "Security_Policy_2026.docx", docx_bytes, docx_mime)

    # Share admin folder with Engineering group + share n_doc with Bopha + create a share link
    db.add_all([
        Permission(node_id=f_admin.id, grantee_group_id=eng_grp.id, permission_level="editor", granted_by=admin.id),
        Permission(node_id=n_doc.id, grantee_user_id=bopha.id, permission_level="editor", granted_by=member.id),
        UserFavorite(user_id=member.id, node_id=n_doc.id),
        UserFavorite(user_id=member.id, node_id=n_xls.id),
        ShareLink(
            node_id=n_ppt.id,
            token=generate_secure_token(24),
            permission_level="viewer",
            allow_download=True,
            expires_at=now + timedelta(days=30),
            created_by=member.id,
        ),
    ])

    # Seed realistic audit trail entries over the past 7 days for Recharts analytics
    sample_events = [
        (admin, "SYSTEM_BOOTSTRAPPED", "system", None, 6),
        (admin, "USER_CREATED", "user", member.id, 5),
        (member, "FILE_UPLOADED", "node", n_doc.id, 4),
        (member, "FILE_OFFICE_SAVED", "node", n_doc.id, 3),
        (member, "SHARE_CREATED", "node", n_doc.id, 2),
        (bopha, "FILE_OFFICE_SAVED", "node", n_doc.id, 1),
        (manager, "GROUP_UPDATED", "group", eng_grp.id, 0),
    ]
    for actor, act, ttype, tid, days_ago in sample_events:
        db.add(
            AuditLog(
                actor_id=actor.id,
                actor_role=actor.role,
                action=act,
                target_type=ttype,
                target_id=tid,
                ip_address="192.168.10.25",
                user_agent="HOME-BMC-Seeder/1.0",
                meta={"seeded": True},
                created_at=now - timedelta(days=days_ago),
            )
        )

    await db.commit()
