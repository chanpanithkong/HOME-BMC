"""End-to-end SRS Acceptance Test Suite for HOME-BMC (ICTBMC-HOME-SRS-2026-001)."""
from __future__ import annotations

import os
import tempfile

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

# Configure isolated SQLite test DB & local temp storage before importing app
_tmp = tempfile.mkdtemp(prefix="home_bmc_test_")
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_tmp}/test.db"
os.environ["LOCAL_STORAGE_DIR"] = os.path.join(_tmp, "storage")
os.environ["MINIO_INTERNAL_ENDPOINT"] = "http://127.0.0.1:19999"

from app.core.database import AsyncSessionLocal, Base, engine  # noqa: E402
from app.core.security import clear_all_rate_limits, sign_onlyoffice_jwt  # noqa: E402
from app.main import app  # noqa: E402
from app.services.seed import seed_database  # noqa: E402
from app.services.storage_service import create_blank_ooxml  # noqa: E402


@pytest_asyncio.fixture(scope="module")
async def client():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as db:
        await seed_database(db)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


async def _login(client: AsyncClient, email: str, password: str) -> tuple[dict, str]:
    clear_all_rate_limits()
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    data = r.json()
    return {"Authorization": f"Bearer {data['access_token']}"}, r.cookies.get("home_bmc_refresh", "")


@pytest.mark.asyncio
async def test_health_endpoints(client: AsyncClient):
    r1 = await client.get("/health/live")
    assert r1.status_code == 200
    r2 = await client.get("/health/ready")
    assert r2.status_code == 200


@pytest.mark.asyncio
async def test_auth_login_refresh_rotation_and_i18n(client: AsyncClient):
    # FR-I18N-003: Khmer localized error message
    r_bad = await client.post(
        "/api/v1/auth/login",
        json={"email": "member@home.bmc.local", "password": "WrongPassword123"},
        headers={"Accept-Language": "km"},
    )
    assert r_bad.status_code == 401
    assert r_bad.json()["detail"]["error_code"] == "ERR_INVALID_CREDENTIALS"
    assert "មិនត្រឹមត្រូវ" in r_bad.json()["detail"]["message"]

    # FR-AUTH-001 & FR-AUTH-002: Login + refresh rotation + reuse detection
    headers, cookie1 = await _login(client, "member@home.bmc.local", "Member@HomeBMC2026!")
    assert cookie1

    r_ref = await client.post("/api/v1/auth/refresh", cookies={"home_bmc_refresh": cookie1})
    assert r_ref.status_code == 200
    cookie2 = r_ref.cookies.get("home_bmc_refresh")
    assert cookie2 and cookie2 != cookie1

    # Reusing already-rotated cookie1 triggers SEC_TOKEN_REUSE
    r_reuse = await client.post("/api/v1/auth/refresh", cookies={"home_bmc_refresh": cookie1})
    assert r_reuse.status_code == 401
    assert r_reuse.json()["detail"]["error_code"] == "ERR_TOKEN_REUSE"

    # FR-AUTH-006: Member forbidden from /admin/*
    r_forb = await client.get("/api/v1/admin/users", headers=headers)
    assert r_forb.status_code == 403


@pytest.mark.asyncio
async def test_drive_crud_cycle_magic_bytes_chunked_and_range(client: AsyncClient):
    headers, _ = await _login(client, "member@home.bmc.local", "Member@HomeBMC2026!")

    # Create parent and child folder
    f1 = (await client.post("/api/v1/nodes/folders", json={"name": "Alpha"}, headers=headers)).json()
    f2 = (await client.post("/api/v1/nodes/folders", json={"name": "Beta", "parent_id": f1["id"]}, headers=headers)).json()

    # FR-DRIVE-002: Cycle detection
    r_cyc = await client.patch(f"/api/v1/nodes/{f1['id']}", json={"parent_id": f2["id"]}, headers=headers)
    assert r_cyc.status_code == 400
    assert r_cyc.json()["detail"]["error_code"] == "ERR_CYCLE_DETECTED"

    # SEC-007: Reject spoofed .exe masquerading as .pdf
    r_spoof = await client.post(
        "/api/v1/uploads/direct",
        files={"file": ("malware.pdf", b"MZ\x90\x00fake_pe_binary", "application/pdf")},
        data={"parent_id": f1["id"]},
        headers=headers,
    )
    assert r_spoof.status_code == 400
    assert r_spoof.json()["detail"]["error_code"] == "ERR_INVALID_FILE_SIGNATURE"

    # FR-DRIVE-003: Chunked upload
    init_r = await client.post(
        "/api/v1/uploads/init",
        json={"filename": "notes.txt", "size_bytes": 24, "parent_id": f1["id"], "conflict_mode": "rename"},
        headers=headers,
    )
    assert init_r.status_code == 200
    uid = init_r.json()["upload_id"]
    await client.put(f"/api/v1/uploads/{uid}/part/1", content=b"Hello HOME-", headers=headers)
    await client.put(f"/api/v1/uploads/{uid}/part/2", content=b"BMC Cloud!!", headers=headers)
    comp_r = await client.post(f"/api/v1/uploads/{uid}/complete", headers=headers)
    assert comp_r.status_code == 201
    file_node = comp_r.json()

    # FR-PREVIEW-004: HTTP 206 Partial Content byte range
    r_part = await client.get(
        f"/api/v1/nodes/{file_node['id']}/download?disposition=inline",
        headers={**headers, "Range": "bytes=0-4"},
    )
    assert r_part.status_code == 206
    assert r_part.content == b"Hello"

    # FR-DRIVE-005 & FR-DRIVE-006: Trash & Restore
    r_del = await client.delete(f"/api/v1/nodes/{file_node['id']}", headers=headers)
    assert r_del.status_code == 200
    r_res = await client.post(f"/api/v1/nodes/{file_node['id']}/restore", headers=headers)
    assert r_res.status_code == 200


@pytest.mark.asyncio
async def test_office_config_callback_ssrf_and_version_restore(client: AsyncClient):
    headers, _ = await _login(client, "member@home.bmc.local", "Member@HomeBMC2026!")

    # FR-OFFICE-001: Create blank .docx
    r_create = await client.post("/api/v1/office/create", json={"doc_type": "docx", "title": "Spec_Draft"}, headers=headers)
    assert r_create.status_code == 201
    doc_id = r_create.json()["id"]

    # FR-OFFICE-002: JWT-signed editor config
    r_cfg = await client.get(f"/api/v1/office/{doc_id}/config", headers=headers)
    assert r_cfg.status_code == 200
    cfg = r_cfg.json()["config"]
    assert cfg["documentType"] == "word"
    assert cfg["token"]

    # FR-OFFICE-004: Callback status=1 (editing) with valid ONLYOFFICE JWT
    cb_payload = {"status": 1, "key": cfg["document"]["key"], "users": ["u1"]}
    cb_token = sign_onlyoffice_jwt(cb_payload)
    r_cb1 = await client.post(
        f"/api/v1/office/callback?node_id={doc_id}",
        json=cb_payload,
        headers={"Authorization": f"Bearer {cb_token}"},
    )
    assert r_cb1.status_code == 200 and r_cb1.json() == {"error": 0}

    # SEC-004: SSRF block on untrusted callback URL
    ssrf_payload = {"status": 2, "key": cfg["document"]["key"], "url": "http://169.254.169.254/latest/meta-data"}
    ssrf_token = sign_onlyoffice_jwt(ssrf_payload)
    r_ssrf = await client.post(
        f"/api/v1/office/callback?node_id={doc_id}",
        json=ssrf_payload,
        headers={"Authorization": f"Bearer {ssrf_token}"},
    )
    assert r_ssrf.status_code == 400
    assert r_ssrf.json()["detail"]["error_code"] == "ERR_SSRF_BLOCKED"

    # FR-VERSION-001 & FR-VERSION-004: Upload v2 & restore v1
    docx_v2, mime, _ = create_blank_ooxml("docx", "Spec_Draft_v2")
    r_v2 = await client.post(
        "/api/v1/uploads/direct",
        files={"file": ("Spec_Draft.docx", docx_v2, mime)},
        data={"conflict_mode": "new_version"},
        headers=headers,
    )
    assert r_v2.status_code == 201
    vers = (await client.get(f"/api/v1/nodes/{doc_id}/versions", headers=headers)).json()["items"]
    assert len(vers) == 2
    v1_id = vers[-1]["id"]
    r_rest = await client.post(f"/api/v1/nodes/{doc_id}/versions/{v1_id}/restore", headers=headers)
    assert r_rest.status_code == 201
    assert r_rest.json()["version_number"] == 3


@pytest.mark.asyncio
async def test_share_links_and_admin_console_apis(client: AsyncClient):
    m_headers, _ = await _login(client, "member@home.bmc.local", "Member@HomeBMC2026!")
    nodes = (await client.get("/api/v1/nodes", headers=m_headers)).json()["items"]
    target_file = next(n for n in nodes if n["node_type"] == "file")

    # FR-SHARE-004: Password-protected share link
    r_lk = await client.post(
        f"/api/v1/nodes/{target_file['id']}/links",
        json={"permission_level": "viewer", "password": "SharePass2026!", "expires_in_days": 7, "allow_download": True},
        headers=m_headers,
    )
    assert r_lk.status_code == 201
    token = r_lk.json()["token"]
    r_pub = await client.get(f"/api/v1/share/{token}")
    assert r_pub.status_code == 200 and r_pub.json()["requires_password"] is True
    r_unlk = await client.post(f"/api/v1/share/{token}/unlock", json={"password": "SharePass2026!"})
    assert r_unlk.status_code == 200 and r_unlk.json()["unlocked"] is True

    # FR-ADMIN-001..006: Super Admin dashboard, RBAC, audit CSV, and health
    a_headers, _ = await _login(client, "admin@home.bmc.local", "Admin@HomeBMC2026!")
    r_dash = await client.get("/api/v1/admin/dashboard/summary?period=7D", headers=a_headers)
    assert r_dash.status_code == 200 and r_dash.json()["kpis"]["total_users"] >= 4
    r_rbac = await client.get("/api/v1/admin/rbac", headers=a_headers)
    assert r_rbac.status_code == 200 and "SUPER_ADMIN" in r_rbac.json()["matrix"]
    r_csv = await client.get("/api/v1/admin/audit-logs?format=csv", headers=a_headers)
    assert r_csv.status_code == 200 and r_csv.content.startswith(b"\xef\xbb\xbf")
    r_hlth = await client.get("/api/v1/admin/health", headers=a_headers)
    assert r_hlth.status_code == 200 and len(r_hlth.json()["services"]) == 5
