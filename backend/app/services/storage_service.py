"""MinIO S3 storage service with automatic local fallback, OOXML generators, and thumbnail generation."""
from __future__ import annotations

import io
import os
from pathlib import Path
from typing import BinaryIO

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError

from app.core.config import get_settings
from app.core.security import sha256_hex


class StorageService:
    def __init__(self) -> None:
        self.settings = get_settings()
        self._s3 = None
        self._minio_available: bool | None = None
        self._local_root = Path(self.settings.LOCAL_STORAGE_DIR)
        self._local_root.mkdir(parents=True, exist_ok=True)

    def _client(self):
        if self._s3 is None:
            self._s3 = boto3.client(
                "s3",
                endpoint_url=self.settings.MINIO_INTERNAL_ENDPOINT,
                aws_access_key_id=self.settings.MINIO_ROOT_USER,
                aws_secret_access_key=self.settings.MINIO_ROOT_PASSWORD,
                config=Config(signature_version="s3v4", connect_timeout=2, read_timeout=5, retries={"max_attempts": 1}),
                region_name="us-east-1",
            )
        return self._s3

    def _use_minio(self) -> bool:
        if self._minio_available is not None:
            return self._minio_available
        try:
            c = self._client()
            existing = {b["Name"] for b in c.list_buckets().get("Buckets", [])}
            for bkt in (
                self.settings.MINIO_BUCKET_BLOBS,
                self.settings.MINIO_BUCKET_THUMBNAILS,
                self.settings.MINIO_BUCKET_TEMPLATES,
            ):
                if bkt not in existing:
                    c.create_bucket(Bucket=bkt)
            self._minio_available = True
        except Exception:
            self._minio_available = False
        return self._minio_available

    def reset_probe(self) -> bool:
        self._minio_available = None
        return self._use_minio()

    def build_blob_key(self, owner_id: str, node_id: str, version_id: str) -> str:
        prefix = owner_id[:4]
        return f"v1/{prefix}/{node_id}/{version_id}"

    def build_thumbnail_key(self, node_id: str, version_id: str) -> str:
        return f"thumbs/{node_id}/{version_id}_320w.webp"

    def put_bytes(self, bucket: str, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        digest = sha256_hex(data)
        if self._use_minio():
            self._client().put_object(Bucket=bucket, Key=key, Body=data, ContentType=content_type)
        else:
            path = self._local_root / bucket / key
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        return digest

    def get_bytes(self, bucket: str, key: str) -> bytes:
        if self._use_minio():
            resp = self._client().get_object(Bucket=bucket, Key=key)
            return resp["Body"].read()
        path = self._local_root / bucket / key
        if not path.exists():
            raise FileNotFoundError(key)
        return path.read_bytes()

    def delete_object(self, bucket: str, key: str) -> None:
        if self._use_minio():
            try:
                self._client().delete_object(Bucket=bucket, Key=key)
            except ClientError:
                pass
        else:
            path = self._local_root / bucket / key
            if path.exists():
                path.unlink(missing_ok=True)

    def presigned_get_url(self, bucket: str, key: str, expires_seconds: int = 120) -> str | None:
        if not self._use_minio():
            return None
        url = self._client().generate_presigned_url(
            "get_object",
            Params={"Bucket": bucket, "Key": key},
            ExpiresIn=expires_seconds,
        )
        # Rewrite internal MinIO host to reverse-proxied public storage path
        return url.replace(self.settings.MINIO_INTERNAL_ENDPOINT, self.settings.MINIO_PUBLIC_ENDPOINT)

    def generate_thumbnail_webp(self, image_bytes: bytes, max_width: int = 320) -> bytes | None:
        try:
            from PIL import Image

            im = Image.open(io.BytesIO(image_bytes))
            im.thumbnail((max_width, max_width))
            if im.mode not in ("RGB", "RGBA"):
                im = im.convert("RGB")
            buf = io.BytesIO()
            im.save(buf, format="WEBP", quality=80)
            return buf.getvalue()
        except Exception:
            return None


def create_blank_ooxml(doc_type: str, title: str = "Untitled") -> tuple[bytes, str, str]:
    """Generate canonical valid OOXML bytes for .docx, .xlsx, or .pptx (FR-OFFICE-001)."""
    buf = io.BytesIO()
    if doc_type == "docx":
        import docx as py_docx

        d = py_docx.Document()
        d.add_heading(title, level=1)
        d.add_paragraph("Created with HOME-BMC On-Premise Collaborative Office Suite.")
        d.save(buf)
        return buf.getvalue(), "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"
    if doc_type == "xlsx":
        import openpyxl

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Sheet1"
        ws["A1"] = title
        ws["A2"] = "Item"
        ws["B2"] = "Amount (USD)"
        wb.save(buf)
        return buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"
    if doc_type == "pptx":
        from pptx import Presentation

        prs = Presentation()
        slide = prs.slides.add_slide(prs.slide_layouts[0])
        slide.shapes.title.text = title
        if len(slide.placeholders) > 1:
            slide.placeholders[1].text = "HOME-BMC Collaborative Presentation"
        prs.save(buf)
        return buf.getvalue(), "application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx"
    raise ValueError(f"Unsupported office type: {doc_type}")


storage_service = StorageService()
