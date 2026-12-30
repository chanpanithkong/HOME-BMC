"""Enterprise upgrades: TOTP 2FA, full-text content indexing, and SHA-256 blob deduplication.

Revision ID: 20261230_0002
Revises: 20261230_0001
Create Date: 2026-12-30
"""
from alembic import op
import sqlalchemy as sa

revision = "20261230_0002"
down_revision = "20261230_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("totp_secret", sa.String(64), nullable=True))
    op.add_column("users", sa.Column("totp_enabled", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("nodes", sa.Column("content_text", sa.Text(), nullable=False, server_default=""))

    op.create_table(
        "storage_blobs",
        sa.Column("sha256_hash", sa.String(64), primary_key=True),
        sa.Column("minio_object_key", sa.String(400), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("ref_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )

    if op.get_bind().dialect.name == "postgresql":
        op.execute(
            "CREATE INDEX IF NOT EXISTS idx_nodes_content_trgm "
            "ON nodes USING GIN (content_text gin_trgm_ops) WHERE deleted_at IS NULL;"
        )


def downgrade() -> None:
    op.drop_table("storage_blobs")
    op.drop_column("nodes", "content_text")
    op.drop_column("users", "totp_enabled")
    op.drop_column("users", "totp_secret")
