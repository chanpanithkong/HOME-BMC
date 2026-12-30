"""Background worker for Trash retention auto-purge and housekeeping (FR-DRIVE-006)."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.models.models import FileVersion, Node, User
from app.services.storage_service import storage_service

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s [worker] %(message)s")
logger = logging.getLogger("home_bmc.worker")


async def purge_expired_trash() -> int:
    settings = get_settings()
    cutoff = datetime.now(timezone.utc) - timedelta(days=settings.TRASH_RETENTION_DAYS)
    purged = 0
    async with AsyncSessionLocal() as db:
        res = await db.execute(select(Node).where(Node.deleted_at.is_not(None), Node.deleted_at < cutoff))
        expired_nodes = res.scalars().all()
        for node in expired_nodes:
            v_res = await db.execute(select(FileVersion).where(FileVersion.node_id == node.id))
            reclaimed = 0
            for v in v_res.scalars().all():
                storage_service.delete_object(settings.MINIO_BUCKET_BLOBS, v.minio_object_key)
                reclaimed += v.size_bytes
            owner = (await db.execute(select(User).where(User.id == node.owner_id))).scalar_one_or_none()
            if owner:
                owner.storage_used_bytes = max(0, owner.storage_used_bytes - reclaimed)
            await db.delete(node)
            purged += 1
        await db.commit()
    return purged


async def run_forever() -> None:
    logger.info("HOME-BMC background worker started.")
    while True:
        try:
            count = await purge_expired_trash()
            if count:
                logger.info("Auto-purged %d expired Trash nodes.", count)
        except Exception as exc:
            logger.warning("Worker sweep error: %s", exc)
        await asyncio.sleep(300)


if __name__ == "__main__":
    asyncio.run(run_forever())
