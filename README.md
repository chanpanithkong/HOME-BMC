# HOME-BMC: On-Premise Cloud Drive & Collaborative Office Suite

Self-hosted, air-gapped-ready alternative to Google Drive (Docs/Sheets/Slides) and Microsoft 365 built from [docs/SRS.md](docs/SRS.md) (`ICTBMC-HOME-SRS-2026-001`).

## Architecture Overview

- **`/docs`** — ISO/IEC/IEEE 29148 SRS (`SRS.md`, `ICT_BMC_HOME_BMC_SRS_v1.0.docx`, `ICT_BMC_HOME_BMC_SRS_v1.0.pdf`).
- **`/backend`** — FastAPI (Python 3.12), async SQLAlchemy 2.0, Alembic, PostgreSQL 16, Redis 7, MinIO S3, ONLYOFFICE CE JWT integration & `status` 1–7 callback processor, background worker (`app.worker`).
- **`/frontend-web`** — End-user Cloud Drive & embedded ONLYOFFICE workspace (`Next.js` App Router, TypeScript, Tailwind CSS, bilingual EN/KH with SVG flag dropdown).
- **`/frontend-admin`** — Separated Admin Console (`Next.js` App Router, sticky collapsible AppShell, Recharts analytics, Users/Quotas, Groups, 3-view RBAC Matrix, Immutable Audit Logs, live Service Health).
- **`/nginx`** — Dual-port ingress (`:8080` Drive Web, `:8081` Admin Console, `/onlyoffice/`, `/storage/`, `/api/v1/`) + `nginx.tls.conf` TLS 1.3/HSTS blueprint.

## Quick Start (Docker Compose)

```bash
docker compose up -d --build
```

### Live Local URLs
- **End-User Cloud Drive (`frontend-web`):** `http://localhost:8090`
- **Admin Console (`frontend-admin`):** `http://localhost:8091/login`
- **Backend OpenAPI Docs:** `http://localhost:8090/api/v1/docs`
- **Health Readiness:** `http://localhost:8090/health/ready`

### Seeded Demo Accounts
| Role | Email | Password |
| :--- | :--- | :--- |
| **Super Admin** | `admin@home.bmc.local` | `Admin@HomeBMC2026!` |
| **Team Manager** | `manager@home.bmc.local` | `Manager@HomeBMC2026!` |
| **Member** | `member@home.bmc.local` | `Member@HomeBMC2026!` |
| **Member** | `bopha@home.bmc.local` | `Member@HomeBMC2026!` |

## Verification Commands

```bash
# Backend Alembic migrations & pytest acceptance suite
cd backend && python -m alembic history && python -m pytest -v

# Frontend TypeScript checks
pnpm --dir frontend-web exec tsc --noEmit
pnpm --dir frontend-admin exec tsc --noEmit
```
