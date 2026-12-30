"""RBAC definitions, 3-view RBAC Matrix defaults, and recursive node ACL resolver."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.models import GroupMember, Node, Permission, User

ROLE_DEFINITIONS = [
    {"code": "SUPER_ADMIN", "name": "Super Admin", "description": "Full platform, user, quota, audit, and system control"},
    {"code": "TEAM_MANAGER", "name": "Team Manager", "description": "Manage assigned team groups, shared folders, and team policies"},
    {"code": "MEMBER", "name": "Member", "description": "Personal Drive CRUD, Office co-authoring, versioning, and sharing"},
    {"code": "GUEST_VIEWER", "name": "External / Guest Viewer", "description": "Scoped access via internal share links only"},
]

RBAC_MODULES = [
    {"key": "drive", "domain": "Workspace", "label": "Cloud Drive & Files"},
    {"key": "office", "domain": "Workspace", "label": "ONLYOFFICE Co-Authoring"},
    {"key": "versions", "domain": "Workspace", "label": "Version History & Restore"},
    {"key": "shares", "domain": "Collaboration", "label": "Sharing & Share Links"},
    {"key": "groups", "domain": "Administration", "label": "Groups & Teams"},
    {"key": "users", "domain": "Administration", "label": "Users & Quotas"},
    {"key": "audit", "domain": "Governance", "label": "Immutable Audit Logs"},
    {"key": "system", "domain": "Governance", "label": "System Health & Settings"},
]

CAPABILITIES = ["view", "create", "update", "delete", "share", "export", "manage", "admin"]

DEFAULT_RBAC_MATRIX: dict[str, dict[str, list[str]]] = {
    "SUPER_ADMIN": {m["key"]: list(CAPABILITIES) for m in RBAC_MODULES},
    "TEAM_MANAGER": {
        "drive": ["view", "create", "update", "delete", "share", "export"],
        "office": ["view", "create", "update", "share", "export"],
        "versions": ["view", "update", "export"],
        "shares": ["view", "create", "update", "delete", "share"],
        "groups": ["view", "create", "update", "delete", "manage"],
        "users": ["view"],
        "audit": ["view"],
        "system": ["view"],
    },
    "MEMBER": {
        "drive": ["view", "create", "update", "delete", "share", "export"],
        "office": ["view", "create", "update", "share", "export"],
        "versions": ["view", "update", "export"],
        "shares": ["view", "create", "update", "delete", "share"],
        "groups": ["view"],
        "users": [],
        "audit": [],
        "system": [],
    },
    "GUEST_VIEWER": {
        "drive": ["view"],
        "office": ["view"],
        "versions": [],
        "shares": [],
        "groups": [],
        "users": [],
        "audit": [],
        "system": [],
    },
}

ACL_RANK = {"viewer": 1, "commenter": 2, "editor": 3, "owner": 4}


def acl_to_onlyoffice_permissions(level: str, allow_download: bool = True) -> dict:
    if level in ("owner", "editor"):
        return {"edit": True, "comment": True, "review": True, "download": allow_download, "print": allow_download}
    if level == "commenter":
        return {"edit": False, "comment": True, "review": False, "download": allow_download, "print": allow_download}
    return {"edit": False, "comment": False, "review": False, "download": allow_download, "print": allow_download}


async def resolve_node_acl(db: AsyncSession, node: Node, user: User) -> str | None:
    """Resolve effective ACL level ('owner', 'editor', 'commenter', 'viewer') with parent folder inheritance."""
    if node.owner_id == user.id:
        return "owner"
    if user.role == "SUPER_ADMIN":
        return "owner"

    # Collect user's group IDs
    gm_res = await db.execute(select(GroupMember.group_id).where(GroupMember.user_id == user.id))
    group_ids = [r[0] for r in gm_res.all()]

    # Walk from node up to root to gather ancestor IDs
    ancestor_ids = [node.id]
    curr_parent = node.parent_id
    depth = 0
    while curr_parent and depth < 32:
        ancestor_ids.append(curr_parent)
        p_res = await db.execute(select(Node.parent_id, Node.owner_id).where(Node.id == curr_parent))
        row = p_res.first()
        if not row:
            break
        if row[1] == user.id:
            return "owner"
        curr_parent = row[0]
        depth += 1

    # Query direct user or group permissions on any ancestor
    perms_res = await db.execute(select(Permission).where(Permission.node_id.in_(ancestor_ids)))
    best_rank = 0
    best_level: str | None = None
    for perm in perms_res.scalars().all():
        if perm.grantee_user_id == user.id or (perm.grantee_group_id and perm.grantee_group_id in group_ids):
            rank = ACL_RANK.get(perm.permission_level, 0)
            if rank > best_rank:
                best_rank = rank
                best_level = perm.permission_level
    return best_level
