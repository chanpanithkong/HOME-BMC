# Software Requirements Specification (SRS)
## HOME-BMC: On-Premise Cloud Drive & Collaborative Office Suite

| Field | Value |
| :--- | :--- |
| **Document ID** | `ICTBMC-HOME-SRS-2026-001` |
| **Version** | `1.0.0-Draft` |
| **Date** | `2026-12-30` |
| **Status** | Draft — Pending Stakeholder Review |
| **Standard** | ISO/IEC/IEEE 29148:2018 & IEEE Std 830-1998 |
| **Organization** | ICT BMC — Enterprise Software Engineering Division, Cambodia |
| **Deployment Model** | Strictly On-Premise (Docker Compose / Linux VM / Proxmox VE / Air-Gapped LAN) |
| **Localization** | Bilingual English (`en`) & Khmer (`km`) |

### Revision History

| Version | Date | Author | Description |
| :--- | :--- | :--- | :--- |
| `0.1.0` | 2026-12-30 | Principal Software Architect | Initial draft covering ISO/IEC/IEEE 29148 structure, ONLYOFFICE CE integration, data model, security, and on-premise topology. |
| `1.0.0-Draft` | 2026-12-30 | Principal Software Architect | Complete baseline specification ready for engineering and stakeholder review. |

### Document Approvals

| Role | Name | Status | Date |
| :--- | :--- | :--- | :--- |
| Principal Software Architect | *Pending Assignment* | Pending | — |
| Security & Infrastructure Lead | *Pending Assignment* | Pending | — |
| Product Owner / ICT BMC Director | *Pending Assignment* | Pending | — |

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Overall Description](#2-overall-description)
3. [Functional Requirements](#3-functional-requirements)
4. [External Interface Requirements](#4-external-interface-requirements)
5. [Data Model & Storage Architecture](#5-data-model--storage-architecture)
6. [Non-Functional Requirements](#6-non-functional-requirements)
7. [Security Requirements](#7-security-requirements)
8. [Deployment & Operations Topology](#8-deployment--operations-topology)
9. [Appendix: MVP Phase Roadmap](#9-appendix-mvp-phase-roadmap)

---

## 1. Introduction

### 1.1 Purpose

This Software Requirements Specification (SRS) defines the complete functional, external interface, data architecture, non-functional, security, and operational deployment requirements for **HOME-BMC**, an **On-Premise Cloud Drive & Collaborative Office Suite**. It serves as the authoritative engineering contract for backend engineers, frontend engineers, DevOps/infrastructure administrators, QA engineers, and security reviewers responsible for implementing, deploying, and verifying the platform.

### 1.2 Scope

**HOME-BMC** is a self-hosted, privacy-preserving alternative to Google Drive (Docs, Sheets, Slides) and Microsoft 365 (OneDrive, Word, Excel, PowerPoint). It provides hierarchical cloud file storage, chunked uploads, granular access control, in-browser media previews, version history, and real-time multi-user co-authoring of Office Open XML (`.docx`, `.xlsx`, `.pptx`) documents powered by **ONLYOFFICE Document Server (Community Edition)**.

#### In-Scope Capabilities
- **Self-Hosted File Drive:** Hierarchical folders, drag-and-drop chunked uploads, rename/move/copy, soft-delete Trash with automatic retention purge, favorites, full-text filename/metadata search, and per-user storage quotas.
- **Collaborative Office Editing:** Creation and real-time browser-based co-authoring of `.docx`, `.xlsx`, and `.pptx` files with formulas, charts, comments, and automatic versioned persistence via ONLYOFFICE callback webhooks.
- **File Versioning & Previews:** Automatic version history with restore capability, plus native in-browser previews for PDF, images, plain text, audio, and video without launching the office editor.
- **Granular Sharing & RBAC:** User, group, and link-based sharing (`Owner`, `Editor`, `Commenter`, `Viewer`) with optional password protection and expiration dates.
- **Dedicated Admin Console:** Separate administrative web application (`/frontend-admin`) for user/group provisioning, quota management, immutable audit logs, and live container health monitoring.
- **Bilingual UI (EN/KH):** Full English and Khmer localization across both web applications, API error messages, notifications, and self-hosted `Noto Sans Khmer` typography for offline environments.
- **Zero-Public-IP On-Premise Operations:** Docker Compose deployment for Linux VM / Proxmox VE supporting internal LAN DNS, private VPN access (WireGuard/Tailscale), and fully air-gapped operation.

#### Out-of-Scope (v1.0)
- Native desktop file-sync clients (Windows/macOS/Linux filesystem sync daemons) and native iOS/Android mobile apps (responsive web access is in scope; WebDAV/sync clients are deferred post-v1.0).
- Full-text content indexing inside binary `.docx`/`.xlsx`/`.pptx`/PDF bodies (v1.0 indexes filenames, paths, MIME types, and metadata; Apache Tika/Meilisearch body indexing is a post-MVP enhancement).
- Multi-tenant SaaS billing or public self-registration.

#### Monorepo Structure
The codebase shall be organized as a four-folder monorepo:

| Folder | Responsibility | Primary Technologies |
| :--- | :--- | :--- |
| `/docs` | SRS, Mermaid architecture diagrams, OpenAPI specs, deployment & DR runbooks | Markdown, OpenAPI 3.1, Mermaid |
| `/backend` | REST API, WebSocket gateway, ONLYOFFICE callback processor, RBAC, background jobs | Python 3.12+, FastAPI, Pydantic v2, SQLAlchemy 2.0 (async), Alembic, ARQ |
| `/frontend-web` | End-user Cloud Drive workspace, file previews, sharing modals, embedded ONLYOFFICE editor | Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, `next-intl` |
| `/frontend-admin` | Administrative console for users, groups, quotas, audit logs, and service health | Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, `next-intl` |

### 1.3 Definitions, Acronyms, and Abbreviations

| Term / Acronym | Definition |
| :--- | :--- |
| **ACL** | Access Control List — per-node permissions granting `Owner`, `Editor`, `Commenter`, or `Viewer` rights to users or groups. |
| **AGPLv3** | GNU Affero General Public License v3.0 — open-source license governing ONLYOFFICE Document Server Community Edition. |
| **Air-Gapped LAN** | A local network with zero outbound internet access; all fonts, packages, and assets must be served locally. |
| **ARQ** | Async Redis Queue — lightweight Python asyncio background job worker backed by Redis. |
| **CE** | Community Edition (specifically ONLYOFFICE Document Server Community Edition, capped at 20 concurrent editing connections). |
| **Document Key** | A unique string (`document.key`) sent to ONLYOFFICE identifying a specific editable revision of a document; co-authors sharing the same key join the same real-time session. |
| **HTTP-Only Cookie** | A browser cookie inaccessible to JavaScript (`document.cookie`), mitigating XSS token theft for refresh tokens. |
| **JWT** | JSON Web Token (RFC 7519) used for both user session authentication and signing ONLYOFFICE configuration/callback payloads. |
| **MinIO** | Self-hosted, S3-compatible high-performance object storage server storing binary file blobs and versions. |
| **Node** | A unified metadata record in PostgreSQL representing either a `folder` or a `file` in the hierarchical Drive tree. |
| **OOXML** | Office Open XML file formats (`.docx`, `.xlsx`, `.pptx`). |
| **Presigned URL** | A time-limited, cryptographically signed S3/MinIO URL allowing direct browser upload/download after FastAPI validates RBAC. |
| **RBAC** | Role-Based Access Control governing global platform roles (`Super Admin`, `Team Manager`, `Member`, `External/Guest Viewer`). |
| **RPO / RTO** | Recovery Point Objective (maximum acceptable data loss window) / Recovery Time Objective (maximum acceptable downtime). |
| **Split-Horizon DNS** | DNS configuration resolving the same domain name to internal LAN/VPN IP addresses inside the private network. |

### 1.4 Intended Audience

| Audience | Primary Usage of This Document |
| :--- | :--- |
| **Backend Engineers** | Implementing FastAPI endpoints, PostgreSQL schema/Alembic migrations, MinIO presigned flows, Redis locks, ARQ workers, and ONLYOFFICE callback handlers. |
| **Frontend Engineers** | Building `/frontend-web` and `/frontend-admin` with Next.js App Router, shadcn/ui, `next-intl` (EN/KH), chunked uploads, previews, and ONLYOFFICE iframe integration. |
| **DevOps / Homelab Admins** | Configuring Proxmox VE / Linux VM, Docker Compose networks, Caddy/Nginx Proxy Manager, TLS certificates, WireGuard/Tailscale, and automated backup scripts. |
| **QA & Security Reviewers** | Deriving acceptance test cases from `FR-*`, `NFR-*`, and `SEC-*` IDs and verifying RBAC, SSRF, JWT, and network isolation controls. |

### 1.5 References

1. **ISO/IEC/IEEE 29148:2018** — *Systems and software engineering — Life cycle processes — Requirements engineering*.
2. **IEEE Std 830-1998** — *IEEE Recommended Practice for Software Requirements Specifications*.
3. **ONLYOFFICE Document Server API Documentation** — *Editor Configuration, Callback Handler (`status` 1–7), Command Service, and JWT Signature Specification*.
4. **RFC 7519** — *JSON Web Token (JWT)*.
5. **OWASP ASVS v4.0.3** — *Application Security Verification Standard (Level 2)*.
6. **MinIO S3 API & Presigned URL Specification**.

---

## 2. Overall Description

### 2.1 Product Perspective

HOME-BMC is a self-contained, containerized web platform composed of modular services orchestrated via Docker Compose. End users interact exclusively through a reverse proxy (Caddy or Nginx Proxy Manager) that terminates HTTPS and routes traffic to `/frontend-web`, `/frontend-admin`, `/backend` (FastAPI), `/onlyoffice` (ONLYOFFICE Document Server), and optionally proxied presigned object paths for MinIO. All stateful storage tiers—PostgreSQL, Redis, and MinIO—reside on an isolated internal Docker bridge network with no direct external exposure.

### 2.2 System Context Diagram

```mermaid
flowchart TB
    subgraph Clients["Client Devices (LAN / WireGuard / Tailscale)"]
        WebUser["End User Browser<br/>(Member / Team Manager / Guest)"]
        AdminUser["Administrator Browser<br/>(Super Admin)"]
    end

    subgraph Edge["On-Premise Edge Layer"]
        Proxy["Reverse Proxy<br/>(Caddy / Nginx Proxy Manager)<br/>HTTPS + WebSocket Upgrade"]
    end

    subgraph AppTier["Application Tier (Docker Compose)"]
        WebUI["frontend-web<br/>(Next.js App Router + shadcn/ui)"]
        AdminUI["frontend-admin<br/>(Next.js Admin Console)"]
        API["backend<br/>(FastAPI + Pydantic v2)"]
        Worker["arq-worker<br/>(Async Background Jobs)"]
        OO["ONLYOFFICE Document Server CE<br/>(Co-Authoring & Rendering)"]
    end

    subgraph DataTier["Isolated Internal Data Tier (internal_net)"]
        PG[("PostgreSQL 16<br/>Metadata, RBAC, Versions, Audit")]
        Redis[("Redis 7<br/>Sessions, Locks, Rate Limits, Pub/Sub")]
        MinIO[("MinIO S3<br/>File Blobs, Versions, Thumbnails")]
    end

    subgraph OptionalLAN["Optional Corporate LAN Services"]
        LDAP["LAN LDAP / Active Directory<br/>or Internal OIDC IdP"]
        Backup["Off-Box Backup Target<br/>(NAS / Proxmox PBS / S3)"]
    end

    WebUser -->|HTTPS / WSS| Proxy
    AdminUser -->|HTTPS| Proxy

    Proxy -->|"/"| WebUI
    Proxy -->|"/admin"| AdminUI
    Proxy -->|"/api/* & /ws/*"| API
    Proxy -->|"/onlyoffice/*"| OO
    Proxy -->|"/storage/* (Presigned)"| MinIO

    WebUI -->|REST + Cookies| API
    AdminUI -->|REST + Cookies| API
    OO -->|"Callback Webhook (JWT)"| API
    OO -->|"Fetch File Binary (Internal)"| MinIO
    API -->|"Download Saved Binary"| OO

    API --> PG
    API --> Redis
    API --> MinIO
    Worker --> PG
    Worker --> Redis
    Worker --> MinIO
    API -.->|"Optional Auth"| LDAP
    PG -.->|"pg_dump"| Backup
    MinIO -.->|"mc mirror / restic"| Backup
```

### 2.3 User Classes and Roles

| Role Code | Role Name | Access Surface | Core Capabilities & Privileges |
| :--- | :--- | :--- | :--- |
| `SUPER_ADMIN` | **Super Admin** | `/frontend-web` & `/frontend-admin` | Full system control: create/suspend users, assign roles, configure global/per-user storage quotas, manage all groups, view/export global audit logs, monitor container health, manage system settings (retention, LDAP/OIDC, upload caps). |
| `TEAM_MANAGER` | **Team Manager** | `/frontend-web` & scoped `/frontend-admin` | Manage assigned team groups (add/remove members), create shared team root folders, view team storage utilization, and manage sharing policies within their groups. Cannot alter global system config or other teams' quotas. |
| `MEMBER` | **Member** | `/frontend-web` | Standard authenticated user: full CRUD on personal Drive, upload/download up to assigned quota, create/co-author Office documents, view/restore own file versions, share owned files/folders with users, groups, or internal links. |
| `GUEST_VIEWER` | **External / Guest Viewer** | `/frontend-web` (Shared Link View) | Unauthenticated or limited-scope recipient accessing a valid internal share link (with optional password/expiry). Permitted only to preview, comment, edit, or download according to the explicit `share_links` permission grant; no personal Drive or quota. |

### 2.4 Operating Environment

- **Host Server Baseline:** Single physical server or Proxmox VE Linux VM (Ubuntu 24.04 LTS or Debian 12 Bookworm), **4–8 vCPUs**, **16 GB RAM**, **NVMe/SSD storage** (minimum 100 GB OS/container volume + dedicated data partition for MinIO & PostgreSQL).
- **Container Runtime:** Docker Engine `>= 26.0` and Docker Compose v2 (`>= 2.24`).
- **Client Browsers:** Latest two major releases of Chromium (Chrome, Edge, Brave), Firefox, and Safari on desktop (1280×720 minimum recommended for Office editing) and responsive tablet/mobile browsers for Drive browsing/previews.
- **Network Topologies Supported:**
  1. **Corporate / Homelab LAN:** Accessed via internal DNS (e.g., `drive.home.local` or `drive.corp.internal`) resolved by Pi-hole, Unbound, CoreDNS, or Active Directory DNS.
  2. **Zero-Public-IP Remote Access:** Accessed over **WireGuard** or **Tailscale** (MagicDNS / custom split-DNS) without opening inbound router ports (`80`/`443` never exposed to the public internet).
  3. **Air-Gapped LAN:** Zero outbound internet connectivity; local CA certificates, bundled `Noto Sans Khmer` WOFF2 fonts, and locally cached Docker images.

### 2.5 Design and Implementation Constraints

1. **ONLYOFFICE Community Edition License & Connection Cap:** ONLYOFFICE Document Server CE is licensed under **AGPLv3** and enforces a hard technical limit of **20 simultaneous active document editing connections** (browser tabs actively connected to the Document Server). Mobile web editing is restricted in CE (mobile browsers fall back to read-only viewer mode unless upgraded to Enterprise/Developer Edition).
2. **JWT Mandatory Enforcement:** ONLYOFFICE Document Server v7.2+ enables JWT by default. FastAPI and ONLYOFFICE must share a static, high-entropy `JWT_SECRET` (minimum 32 bytes) to sign editor initialization payloads and verify callback webhooks.
3. **Internal vs. External URL Split (No Hairpin NAT Dependency):** In on-premise/VPN setups, the user's browser reaches ONLYOFFICE via the reverse proxy URL (e.g., `https://drive.home.internal/onlyoffice/`), whereas ONLYOFFICE inside Docker must fetch source documents from MinIO/FastAPI and post callbacks to FastAPI over the **internal Docker network** (e.g., `http://backend:8000/api/v1/office/callback`), avoiding hairpin NAT or self-signed TLS failures inside containers.
4. **Offline Khmer Typography:** Standard Linux containers lack Khmer glyphs, causing `.docx`/`.xlsx`/`.pptx` PDF exports and canvas rendering in ONLYOFFICE to display tofu boxes (`□□□`). `Noto Sans Khmer` and `Khmer OS` TTF fonts **must** be mounted into `/usr/share/fonts/truetype/custom/` inside the ONLYOFFICE container and registered via `documentserver-generate-allfonts.sh`.
5. **No Public IP / TLS Constraints:** Browser WebSockets (`wss://`) and `Secure` HTTP-only cookies require HTTPS. On private LANs without public ports, TLS must be provisioned via Let's Encrypt **DNS-01 challenge** (e.g., Cloudflare/Route53 API via Caddy) or an **Internal Enterprise/Homelab CA** (e.g., `step-ca` / Caddy internal PKI) trusted by client devices.

### 2.6 Assumptions and Dependencies

- The host Linux server has synchronized system time via NTP/Chrony (clock skew `> 60 seconds` will invalidate JWTs and S3 presigned URLs).
- PostgreSQL, Redis, MinIO, and ONLYOFFICE persistent data reside on host-backed SSD/NVMe storage with regular automated snapshots or backups.
- For air-gapped deployments, Docker images are pre-pulled and transferred via `docker save` / `docker load` or an internal container registry.

---

## 3. Functional Requirements

> **Priority Legend:**
> - **Must:** Mandatory for MVP launch; system is non-compliant without it.
> - **Should:** High-priority capability expected in production; may be delivered in Phase 2/3.
> - **Could:** Desirable enhancement that does not block core operations.

---

### 3.1 Authentication & User Management (`FR-AUTH`)

| ID | Priority | Requirement Statement | Measurable Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-AUTH-001** | Must | The system shall authenticate users via email/username and password against PostgreSQL using Argon2id password hashing (`memory_cost >= 65536 KiB`, `time_cost >= 3`, `parallelism >= 4`). | Valid credentials return `200 OK` with a short-lived JWT access token (15 min TTL) and set an `HttpOnly`, `Secure`, `SameSite=Lax` refresh cookie (7 day TTL). Invalid credentials return `401 Unauthorized` without disclosing whether the email or password failed. |
| **FR-AUTH-002** | Must | The system shall implement refresh token rotation with reuse detection stored as SHA-256 hashes in PostgreSQL (`refresh_tokens`). | Calling `POST /api/v1/auth/refresh` issues a new access token and rotates the refresh cookie while revoking the previous token. Reusing an already-rotated token immediately revokes the entire token family for that session and logs a `SEC_TOKEN_REUSE` audit event. |
| **FR-AUTH-003** | Must | The system shall allow authenticated users to view all active sessions (device/user-agent, IP address, last active timestamp) and revoke individual sessions or log out from all devices. | Revoking a session marks its `refresh_tokens` record revoked and adds its active access token `jti` to a Redis denylist until expiry; subsequent API calls with that token fail with `401 Unauthorized` within `<= 1 second`. |
| **FR-AUTH-004** | Must | The system shall enforce brute-force lockout protection on login endpoints using Redis counters. | After `5` consecutive failed login attempts for an account or IP within `15 minutes`, the endpoint returns `429 Too Many Requests` with a `Retry-After` header for `15 minutes` and records an audit event. |
| **FR-AUTH-005** | Must | The system shall allow authenticated users to update their display name, preferred language (`en`/`km`), and password (requiring current password verification). | Password changes require minimum `12` characters with mixed character classes, invalidate all other active sessions, and return `200 OK`. |
| **FR-AUTH-006** | Must | The system shall enforce Role-Based Access Control (RBAC) across all API routes distinguishing `SUPER_ADMIN`, `TEAM_MANAGER`, `MEMBER`, and `GUEST_VIEWER`. | Any request by a `MEMBER` or `GUEST_VIEWER` to `/api/v1/admin/*` endpoints returns `403 Forbidden` and logs an `AUTHZ_DENIED` event. |
| **FR-AUTH-007** | Should | The system shall support optional LAN LDAP / Active Directory bind authentication and OIDC SSO (e.g., Authentik, Keycloak) configurable via environment variables and `/frontend-admin`. | When LDAP or OIDC is enabled, valid directory users are Just-In-Time (JIT) provisioned into `users` with default `MEMBER` role and default quota; local `SUPER_ADMIN` break-glass login remains functional if the IdP is unreachable. |
| **FR-AUTH-008** | Must | The system shall support initial bootstrap seeding of the first `SUPER_ADMIN` account via environment variables on first startup when the `users` table is empty. | Starting the backend against an empty database creates the bootstrap `SUPER_ADMIN` exactly once and forces a password change flag (`must_change_password = true`) on first login. |

---

### 3.2 Cloud Drive & File Management (`FR-DRIVE`)

| ID | Priority | Requirement Statement | Measurable Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-DRIVE-001** | Must | The system shall support creating, listing, renaming, moving, and copying hierarchical folders and files represented as `nodes` in PostgreSQL. | Creating a folder under any parent folder updates the tree atomically. Duplicate active sibling names within the same parent folder return `409 Conflict` (or auto-append ` (1)` when explicitly requested by the client). |
| **FR-DRIVE-002** | Must | The system shall prevent cyclic folder hierarchies during move operations. | Attempting to move folder `A` into itself or any descendant `B` of `A` is rejected with `400 Bad Request` (`ERR_CYCLE_DETECTED`) and leaves the tree unmodified. |
| **FR-DRIVE-003** | Must | The system shall support drag-and-drop single and multi-file uploads directly into the active folder, using single presigned `PUT` for files `<= 10 MB` and S3 multipart chunked uploads (5–16 MB chunks) for files `> 10 MB` up to the configured maximum (default `5 GB`). | A `1 GB` file uploads with real-time per-file progress, supports pausing/resuming failed chunks without restarting from byte 0, verifies SHA-256/ETag on completion, and creates the `nodes` + `file_versions` records atomically. |
| **FR-DRIVE-004** | Must | The system shall support deep recursive copying of folders and files while verifying that the destination owner's storage quota is not exceeded. | Copying a folder duplicates all nested metadata nodes and either creates versioned S3 object copies or copy-on-write blob references; if total copied bytes exceed remaining quota, the operation aborts cleanly with `413 Payload Too Large` (`ERR_QUOTA_EXCEEDED`). |
| **FR-DRIVE-005** | Must | The system shall implement a soft-delete Trash / Recycle Bin where deleted nodes set `deleted_at` and `deleted_by` without immediately purging MinIO blobs. | Trashed items disappear from normal Drive listings and search results, appear in `/trash`, retain their original `parent_id` for restoration, and become inaccessible to shared recipients immediately. |
| **FR-DRIVE-006** | Must | The system shall allow users to restore items from Trash or permanently purge them, and shall execute a scheduled ARQ background job to auto-purge trashed items older than the configurable retention period (default `30 days`). | Restoring a trashed item whose original parent was also deleted restores it to the user's Drive root. The daily ARQ purge job deletes expired PostgreSQL records, decrements user `storage_used_bytes`, and removes unreferenced MinIO objects. |
| **FR-DRIVE-007** | Must | The system shall allow users to star/favorite files and folders and view a dedicated "Starred" collection. | Toggling star updates `is_starred` (per-user join table `user_favorites` so shared files can be starred independently) in `< 100 ms`. |
| **FR-DRIVE-008** | Must | The system shall provide fast full-text filename and metadata search (filtering by file type, owner, modified date range, and starred status) supporting both English and Khmer Unicode text. | Using PostgreSQL `pg_trgm` GIN indexes on normalized filenames, search queries return top 50 ACL-filtered matches in `<= 300 ms` across `100,000` nodes; users never see search results for nodes they lack permission to read. |
| **FR-DRIVE-009** | Must | The system shall enforce per-user storage quotas (`storage_quota_bytes` vs `storage_used_bytes`, including active versions and trashed files until purged). | UI displays a visual warning banner at `>= 85%` utilization. At `100%`, new upload initiation and copy requests fail with `413 Payload Too Large` (`ERR_QUOTA_EXCEEDED`) before issuing presigned MinIO URLs. |
| **FR-DRIVE-010** | Must | The system shall support bulk selection actions on multiple nodes: bulk move, bulk trash, bulk restore, and bulk download as a streamed `.zip` archive. | Selecting up to `50` files and clicking Download streams a ZIP archive directly from FastAPI reading MinIO streams without buffering the entire archive in RAM. |
| **FR-DRIVE-011** | Should | The system shall provide a "Recent Files" view ordered by last opened or modified timestamp and breadcrumb navigation for deep folder paths. | Clicking any breadcrumb segment navigates directly to that ancestor folder without full-page reload. |
| **FR-DRIVE-012** | Must | The system shall support uploading a file with the same name as an existing file in the same folder with user choice to "Save as New Version" or "Keep Both (Rename)". | Choosing "Save as New Version" creates `file_versions` entry `v(N+1)` and updates `nodes.current_version_id` while preserving existing ACLs and share links. |

---

### 3.3 Collaborative Office Suite (`FR-OFFICE`)

| ID | Priority | Requirement Statement | Measurable Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-OFFICE-001** | Must | The system shall allow users to create new blank Word (`.docx`), Excel (`.xlsx`), and PowerPoint (`.pptx`) documents directly inside any writable folder from canonical OOXML templates stored in MinIO. | Selecting "New Document / Spreadsheet / Presentation" creates a valid OOXML file in MinIO + PostgreSQL in `< 500 ms` and immediately opens it in the embedded ONLYOFFICE editor. |
| **FR-OFFICE-002** | Must | The system shall embed the ONLYOFFICE Document Server editor inside `/frontend-web/editor/[nodeId]` via the ONLYOFFICE Docs API (`DocsAPI.DocEditor`) with a JWT-signed configuration payload generated exclusively by FastAPI. | `GET /api/v1/office/{nodeId}/config` validates RBAC/ACL permissions, generates a `document`, `documentType`, `editorConfig`, and HS256 `token` signed with `JWT_SECRET`, and returns them; the editor loads and renders the document in `<= 3 seconds` on LAN. |
| **FR-OFFICE-003** | Must | The system shall support real-time multi-user co-authoring by issuing an identical deterministic `document.key` (e.g., `sha256(node_id + ":" + current_version_id + ":" + edit_epoch)[:40]`) to all authorized collaborators opening the same revision. | Two or more users with `Editor` or `Owner` rights opening the same `.docx`/`.xlsx`/`.pptx` see each other's cursors, live character/cell/slide edits, and presence indicators within `< 500 ms` over WebSocket. |
| **FR-OFFICE-004** | Must | The system shall expose a FastAPI callback webhook (`POST /api/v1/office/callback`) that verifies the ONLYOFFICE JWT header/body and handles all ONLYOFFICE `status` codes `1` through `7` deterministically. | Every callback with an invalid/missing JWT returns `401 Unauthorized`. Valid callbacks execute the exact state transitions specified in Section 4.3 and return HTTP `200 OK` with `{"error": 0}` on success (or `{"error": 1}` on persistence failure so ONLYOFFICE retries). |
| **FR-OFFICE-005** | Must | On callback `status == 2` (document ready for saving after all editors close) or `status == 6` (force-save), FastAPI shall acquire a Redis distributed lock on `node_id`, download the updated binary from ONLYOFFICE's internal `url`, verify SHA-256 checksum and quota, upload a new object to MinIO, insert a new `file_versions` row, update `nodes.current_version_id` and `edit_epoch`, and release the lock. | After editing and closing a document, reopening it loads the newly saved content, `file_versions` increments by 1, `storage_used_bytes` updates accurately, and `document.key` changes so stale ONLYOFFICE caches are never served. |
| **FR-OFFICE-006** | Should | The system shall provide an explicit "Save Snapshot Now" button in the editor wrapper that invokes ONLYOFFICE Command Service (`c: "forcesave"`) to trigger a `status == 6` callback without closing active editing sessions. | Clicking "Save Snapshot Now" persists a new `office_forcesave` version in PostgreSQL/MinIO within `<= 3 seconds` while all active collaborators remain connected. |
| **FR-OFFICE-007** | Should | The system shall support exporting `.docx`, `.xlsx`, and `.pptx` files to PDF or ODF (`.odt`, `.ods`, `.odp`) via the ONLYOFFICE Conversion API (`/ConvertService.ashx`) with JWT authentication. | Clicking "Export as PDF" downloads a properly formatted PDF (with Khmer Unicode glyphs rendered accurately) without altering the source OOXML file. |
| **FR-OFFICE-008** | Must | The system shall track active ONLYOFFICE editing sessions in Redis (`office:active_sessions`) and display a clear bilingual warning when the Community Edition 20-connection limit is approached (`>= 18`) or reached (`20`). | When `20` active editing connections exist, additional users opening a document are gracefully offered Read-Only Viewer mode instead of encountering an unhandled ONLYOFFICE error. |

---

### 3.4 File Version History (`FR-VERSION`)

| ID | Priority | Requirement Statement | Measurable Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-VERSION-001** | Must | The system shall automatically record an immutable entry in `file_versions` on initial upload, manual upload overwrite, ONLYOFFICE `status == 2` save, ONLYOFFICE `status == 6` force-save, and version restore. | Every save creates a monotonically increasing `version_number` (`1, 2, 3...`), storing `minio_object_key`, `size_bytes`, `sha256_hash`, `created_by`, `created_at`, and `source_trigger`. |
| **FR-VERSION-002** | Must | The system shall display a Version History drawer for any file showing version number, timestamp (localized), author, file size, byte delta from previous version, and save trigger. | Opening Version History on a file with `10` versions loads metadata in `< 150 ms` ordered newest-first. |
| **FR-VERSION-003** | Must | The system shall allow users with `Viewer` or higher permission to download or preview any historical version without modifying the current head version. | Downloading version `v2` streams the exact MinIO blob matching `v2.sha256_hash`. |
| **FR-VERSION-004** | Must | The system shall allow users with `Editor` or `Owner` permission to restore any historical version non-destructively. | Restoring `v2` when current head is `v5` creates `v6` referencing a copy of `v2`'s content, increments `edit_epoch` (invalidating any cached ONLYOFFICE key), drops active ONLYOFFICE sessions if any, and logs a `VERSION_RESTORED` audit entry. |
| **FR-VERSION-005** | Could | The system shall support configurable per-file version retention pruning (e.g., retain last `50` versions or `90 days`, always keeping `v1` and current head) executed via ARQ background jobs. | Enabling retention pruning removes superseded intermediate blobs and reclaims user `storage_used_bytes` accurately. |

---

### 3.5 Granular Sharing & ACLs (`FR-SHARE`)

| ID | Priority | Requirement Statement | Measurable Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-SHARE-001** | Must | The system shall enforce four hierarchical ACL permission levels on files and folders: `Owner`, `Editor`, `Commenter`, and `Viewer`. | Effective permissions map directly to ONLYOFFICE flags: `Owner`/`Editor` (`edit=true, comment=true, download=true`), `Commenter` (`edit=false, comment=true, review=false, download=true`), `Viewer` (`edit=false, comment=false, download=configurable`). |
| **FR-SHARE-002** | Must | The system shall allow file/folder Owners to grant, modify, or revoke ACL permissions for individual internal users and groups/teams. | Granting `Editor` access to Group "Finance" immediately exposes the folder in every Finance member's "Shared with Me" view; removing a user from the group revokes access on the next API request. |
| **FR-SHARE-003** | Must | The system shall support recursive permission inheritance from parent folders to descendant nodes, resolving multiple grants (e.g., direct user grant + group grant) by selecting the highest privilege unless an explicit revoke/override exists. | Moving a file into a shared folder automatically inherits that folder's ACLs; moving it out immediately removes inherited access. |
| **FR-SHARE-004** | Must | The system shall allow Owners to generate internal shareable links (`/s/{token}` using 256-bit URL-safe random tokens) with configurable permission (`Viewer`, `Commenter`, `Editor`), optional Argon2id-hashed password, optional expiration timestamp, and optional `allow_download` toggle. | Accessing an expired link returns `410 Gone`. Accessing a password-protected link prompts for password; `5` wrong passwords trigger a `15-minute` Redis rate-limit lockout. |
| **FR-SHARE-005** | Must | The system shall immediately terminate active ONLYOFFICE co-authoring sessions for a user whose access to a document is revoked or downgraded from `Editor` to `Viewer`. | Revoking permission calls ONLYOFFICE Command Service (`c: "drop"`, `users: [user_id]`) and logs `SHARE_REVOKED`; the revoked user's editor disconnects within `<= 2 seconds`. |
| **FR-SHARE-006** | Must | The system shall provide a "Shared with Me" view listing all files and folders shared directly with the user or their groups, displaying owner name and granted role. | Items shared with a user cannot be permanently deleted by non-Owners; non-Owners can only remove the share from their own view. |
| **FR-SHARE-007** | Should | The system shall display an active collaborator summary and sharing audit trail inside the file's "Share Settings" modal. | Owners can view all active user grants, group grants, and link access counts (`access_count`, `last_accessed_at`) in a single dialog. |

---

### 3.6 In-Browser Previews (`FR-PREVIEW`)

| ID | Priority | Requirement Statement | Measurable Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-PREVIEW-001** | Must | The system shall render PDF documents in-browser using self-hosted `PDF.js` with page navigation, zoom, text selection, and print/download controls (respecting `allow_download` ACL). | Opening a `10 MB` PDF renders page 1 in `<= 1.5 seconds` on LAN without invoking ONLYOFFICE or consuming an ONLYOFFICE connection slot. |
| **FR-PREVIEW-002** | Must | The system shall display images (`PNG`, `JPEG`, `WebP`, `GIF`, sanitized `SVG`) in an interactive lightbox with zoom, rotate, and next/previous sibling navigation, backed by ARQ-generated WebP thumbnails (`320px` width) for Drive grid views. | Uploading an image triggers an async ARQ thumbnail job completing in `<= 2 seconds`; Drive grid view loads thumbnails from `drive-thumbnails` bucket rather than full-resolution originals. |
| **FR-PREVIEW-003** | Must | The system shall preview plain text, Markdown, JSON, YAML, CSV, and common source code files (`<= 5 MB`) in-browser with UTF-8 encoding (including Khmer script) and syntax highlighting. | Files exceeding `5 MB` display a truncated preview banner with a direct Download button to prevent browser memory exhaustion. |
| **FR-PREVIEW-004** | Must | The system shall stream HTML5 audio (`MP3`, `WAV`, `OGG`, `M4A`) and video (`MP4`, `WebM`) using HTTP `206 Partial Content` byte-range requests via presigned MinIO URLs. | Seeking to any timestamp in a `500 MB` `.mp4` video starts playback in `<= 1 second` without downloading the full file. |
| **FR-PREVIEW-005** | Must | The system shall display a structured fallback preview card for unsupported binary MIME types (e.g., `.zip`, `.iso`, `.exe`) showing filename, verified MIME type, file size, SHA-256 checksum, and Download button. | Clicking an unsupported file never triggers raw browser execution or XSS; download response sets `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`. |

---

### 3.7 Administration Console (`FR-ADMIN`)

| ID | Priority | Requirement Statement | Measurable Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-ADMIN-001** | Must | The system shall provide a dedicated administrative web application (`/frontend-admin`) accessible only to `SUPER_ADMIN` (full access) and `TEAM_MANAGER` (scoped to assigned groups). | Attempting to log into `/frontend-admin` as a `MEMBER` displays a localized access-denied screen and rejects all admin API calls with `403 Forbidden`. |
| **FR-ADMIN-002** | Must | The system shall allow `SUPER_ADMIN` to create, edit, suspend, reactivate, reset passwords for, and force-revoke sessions of any user account. | Suspending a user immediately invalidates all refresh tokens, blacklists active JWTs in Redis, and drops active ONLYOFFICE sessions within `<= 2 seconds`. |
| **FR-ADMIN-003** | Must | The system shall allow `SUPER_ADMIN` and `TEAM_MANAGER` to manage groups/teams and membership assignments. | Creating a group and adding 10 members updates `group_members` atomically and records an audit log entry. |
| **FR-ADMIN-004** | Must | The system shall allow `SUPER_ADMIN` to configure the global default storage quota (e.g., `50 GB`) and set per-user quota overrides, displaying real-time total disk consumption across all users. | Updating a user's quota from `20 GB` to `100 GB` takes effect immediately without requiring the user to re-authenticate. |
| **FR-ADMIN-005** | Must | The system shall provide an immutable Global Audit Log viewer with filtering by actor, action type, target node/user, IP address, and date range, plus CSV and JSON export. | Filtering 100,000 audit records by date range and action returns paginated results in `<= 300 ms`; exported CSV includes UTF-8 BOM for proper Khmer display in Excel/ONLYOFFICE. |
| **FR-ADMIN-006** | Must | The system shall display a live Service & Container Health Dashboard polling `GET /api/v1/admin/health` every 15 seconds for PostgreSQL (connection + latency ms), Redis (ping + memory usage), MinIO (bucket reachability + free/used disk bytes), ARQ worker heartbeat, and ONLYOFFICE Document Server (`/healthcheck` + active editing connection count out of 20). | If any dependency becomes unreachable, its status card transitions to `DEGRADED` or `DOWN` within 15 seconds with diagnostic error details. |
| **FR-ADMIN-007** | Should | The system shall allow `SUPER_ADMIN` to configure runtime system settings (trash retention days, max single upload size, allowed/blocked upload extensions, optional LDAP/OIDC parameters) persisted in PostgreSQL `system_settings`. | Updating trash retention from `30` to `14` days persists across container restarts and applies to the next ARQ purge run. |

---

### 3.8 Bilingual Localization (`FR-I18N`)

| ID | Priority | Requirement Statement | Measurable Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **FR-I18N-001** | Must | Both `/frontend-web` and `/frontend-admin` shall provide a persistent language switcher toggling between **English (`en`)** and **Khmer (`km`)** via `next-intl`, persisted in `users.preferred_locale` and a browser cookie. | Switching from `en` to `km` updates 100% of navigation labels, buttons, table headers, modals, tooltips, and validation messages without losing current route state; zero untranslated raw message keys appear in the UI. |
| **FR-I18N-002** | Must | Both frontend applications shall bundle `Noto Sans Khmer` (WOFF2) locally via `next/font/local` with appropriate line-height (`1.6–1.75`) for Khmer subscript glyphs (`ជើងអក្សរ`), making zero external requests to Google Fonts CDN. | Verifying browser DevTools Network tab in air-gapped mode shows `0` external font/CDN requests and crisp Khmer rendering across Chrome, Firefox, and Safari. |
| **FR-I18N-003** | Must | FastAPI shall return structured error responses containing a machine-readable `error_code` and a localized `message` honoring the `Accept-Language` header (`en` or `km`). | Sending `Accept-Language: km` on a quota-exceeded request returns `{"error_code": "ERR_QUOTA_EXCEEDED", "message": "ទំហំផ្ទុករបស់អ្នកពេញហើយ..."}`. |
| **FR-I18N-004** | Must | The ONLYOFFICE container image/volume shall include installed `Noto Sans Khmer` and `Khmer OS` TTF fonts, and `editorConfig.lang` shall pass the user's active locale (`en` or `km` with fallback to `en` for untranslated toolbar strings). | Typing Khmer Unicode text in `.docx`/`.xlsx`/`.pptx` and exporting to PDF renders Khmer ligatures and subscripts accurately without missing-glyph boxes. |
| **FR-I18N-005** | Should | System emails (password reset, share invitation, quota warning) and in-app notifications shall render in the recipient's `preferred_locale` with localized date/time (`Asia/Phnom_Penh` default) and byte-size formatting. | A user with `preferred_locale = 'km'` receives share notifications in Khmer. |

---

## 4. External Interface Requirements

### 4.1 User Interface Design Principles

- **Design System:** Built with **Tailwind CSS** and **shadcn/ui** (Radix UI primitives) supporting Light and Dark themes, keyboard-first navigation (`Ctrl/Cmd+K` global search, `Del` to trash, `F2` to rename, `Esc` to close modals), and WCAG 2.1 Level AA contrast ratios.
- **Layout Architecture (`/frontend-web`):**
  - **Left Sidebar (240 px collapsible):** "+ New" button (Upload File, Upload Folder, New Folder, New Word/Excel/PowerPoint), My Drive, Shared with Me, Recent, Starred, Trash, and visual Storage Quota progress bar.
  - **Top Bar:** Global search input with filter popover, View toggle (List / Grid), Language toggle (`EN | ខ្មែរ`), Theme toggle, and User Profile menu.
  - **Main Canvas:** Breadcrumb trail, sortable file/folder table or thumbnail grid, drag-and-drop overlay zone, and slide-over Details/Version History/Share drawer.
  - **Editor Route (`/editor/[nodeId]`):** Full-viewport chrome with minimal 40 px top bar (Back to Drive, filename, active collaborators badge, "Save Snapshot Now", Share button, Connection count indicator) above the 100% height ONLYOFFICE iframe.
- **Khmer Typography:** Apply `font-khmer` (`Noto Sans Khmer`, `Inter`, sans-serif) automatically when `locale === 'km'`, increasing line-height by `+0.15` to prevent vertical clipping of Khmer diacritics and stacked consonants.

### 4.2 REST API Contract Summary

All backend endpoints are prefixed with `/api/v1` and return `application/json` (except binary streams). Protected routes require `Authorization: Bearer <access_token>` (or valid share-link session token for guest routes).

| Domain | Method & Path | Roles / Auth | Description |
| :--- | :--- | :--- | :--- |
| **Auth** | `POST /api/v1/auth/login` | Public | Authenticate credentials; return access JWT + set HTTP-only refresh cookie. |
| **Auth** | `POST /api/v1/auth/refresh` | Cookie | Rotate refresh cookie and issue new access JWT. |
| **Auth** | `POST /api/v1/auth/logout` | Authenticated | Revoke current refresh token and denylist current access JWT `jti`. |
| **Auth** | `GET /api/v1/auth/sessions` | Authenticated | List active sessions for current user. |
| **Auth** | `DELETE /api/v1/auth/sessions/{id}` | Authenticated | Revoke a specific session. |
| **Auth** | `PATCH /api/v1/auth/me` | Authenticated | Update display name, `preferred_locale`, or password. |
| **Drive** | `GET /api/v1/nodes` | Authenticated | List folder contents (`parent_id`, `sort`, `order`, `page`, `limit`). |
| **Drive** | `POST /api/v1/nodes/folders` | Authenticated | Create a new folder under `parent_id`. |
| **Drive** | `GET /api/v1/nodes/{id}` | ACL `Viewer+` | Retrieve node metadata, breadcrumb path, and effective user permissions. |
| **Drive** | `PATCH /api/v1/nodes/{id}` | ACL `Editor+` | Rename or move node (`name`, `parent_id`). |
| **Drive** | `POST /api/v1/nodes/{id}/copy` | ACL `Viewer+` | Deep-copy file or folder into a writable destination folder. |
| **Drive** | `DELETE /api/v1/nodes/{id}` | ACL `Owner`/`Editor` | Soft-delete node to Trash (`?permanent=true` only from Trash by Owner). |
| **Drive** | `POST /api/v1/nodes/{id}/restore` | Owner | Restore soft-deleted node from Trash. |
| **Drive** | `GET /api/v1/nodes/search` | Authenticated | Full-text filename/metadata search (`q`, `type`, `starred`, `date_from`, `date_to`). |
| **Drive** | `POST /api/v1/nodes/bulk/zip` | Authenticated | Stream selected readable nodes as a `.zip` archive. |
| **Uploads** | `POST /api/v1/uploads/init` | ACL `Editor+` | Validate quota & MIME; return single presigned `PUT` URL or S3 multipart `upload_id` + part URLs. |
| **Uploads** | `POST /api/v1/uploads/complete` | ACL `Editor+` | Finalize S3 multipart upload, verify size/checksum/magic bytes, create `nodes` + `file_versions`. |
| **Preview** | `GET /api/v1/nodes/{id}/download` | ACL `Viewer+` | Issue short-lived (120 s) presigned MinIO `GET` URL (`?disposition=inline|attachment`). |
| **Office** | `POST /api/v1/office/create` | ACL `Editor+` | Create new blank `.docx`, `.xlsx`, or `.pptx` from template. |
| **Office** | `GET /api/v1/office/{id}/config` | ACL `Viewer+` | Generate JWT-signed ONLYOFFICE `DocEditor` configuration JSON. |
| **Office** | `POST /api/v1/office/callback` | ONLYOFFICE JWT | Receive ONLYOFFICE `status` `1`–`7` events; persist saves to MinIO & PostgreSQL. |
| **Office** | `POST /api/v1/office/{id}/forcesave` | ACL `Editor+` | Trigger ONLYOFFICE Command Service `forcesave`. |
| **Office** | `POST /api/v1/office/{id}/export` | ACL `Viewer+` | Convert OOXML document to PDF/ODF via ONLYOFFICE Conversion API. |
| **Versions** | `GET /api/v1/nodes/{id}/versions` | ACL `Viewer+` | List immutable version history for a file. |
| **Versions** | `POST /api/v1/nodes/{id}/versions/{vid}/restore` | ACL `Editor+` | Non-destructively restore a historical version as the new head. |
| **Shares** | `GET /api/v1/nodes/{id}/permissions` | ACL `Owner` | List user grants, group grants, and active share links for a node. |
| **Shares** | `POST /api/v1/nodes/{id}/permissions` | ACL `Owner` | Grant or update user/group ACL permission (`Viewer`, `Commenter`, `Editor`). |
| **Shares** | `DELETE /api/v1/nodes/{id}/permissions/{pid}` | ACL `Owner` | Revoke user/group ACL and drop active ONLYOFFICE session. |
| **Shares** | `POST /api/v1/nodes/{id}/links` | ACL `Owner` | Create shareable link with optional password, expiry, and permission level. |
| **Shares** | `GET /api/v1/share/{token}` | Public / Password | Resolve share link metadata (or prompt password via `POST /api/v1/share/{token}/unlock`). |
| **Admin** | `GET / POST / PATCH /api/v1/admin/users` | `SUPER_ADMIN` | Provision, update, suspend, or adjust quotas for users. |
| **Admin** | `GET / POST / PATCH /api/v1/admin/groups` | `SUPER_ADMIN` / `TEAM_MANAGER` | Manage teams and group memberships. |
| **Admin** | `GET /api/v1/admin/audit-logs` | `SUPER_ADMIN` | Query and export (`?format=csv|json`) immutable audit trail. |
| **Admin** | `GET /api/v1/admin/health` | `SUPER_ADMIN` | Real-time connectivity and resource metrics for PG, Redis, MinIO, ARQ, ONLYOFFICE. |

### 4.3 ONLYOFFICE Document Server Integration & Callback Specification

#### Editor Configuration Handshake (`GET /api/v1/office/{id}/config`)
FastAPI constructs the configuration object, signs the entire payload with HS256 using `JWT_SECRET`, and attaches the resulting JWT as the top-level `token` property:

```json
{
  "documentType": "word",
  "document": {
    "fileType": "docx",
    "key": "a7f3c9d1e2b4401982ab34cd56ef7890_v004",
    "title": "Q4_Budget_Report.docx",
    "url": "http://backend:8000/api/v1/office/internal-download/a7f3c9d1?token=<short_jwt>",
    "permissions": {
      "edit": true,
      "comment": true,
      "download": true,
      "print": true,
      "review": true
    }
  },
  "editorConfig": {
    "mode": "edit",
    "lang": "en",
    "callbackUrl": "http://backend:8000/api/v1/office/callback",
    "user": {
      "id": "u_0193f4a2-8c1b-7000-8000-000000000042",
      "name": "Sokha Chan"
    },
    "customization": {
      "forcesave": true,
      "autosave": true,
      "compactHeader": false
    }
  },
  "token": "<HS256_JWT_OF_ABOVE_PAYLOAD>"
}
```

> **Internal Network Routing Note:** Both `document.url` and `editorConfig.callbackUrl` use the internal Docker DNS hostname (`http://backend:8000/...`) so ONLYOFFICE fetches source files and delivers callbacks directly across `internal_net` without leaving the host or failing on internal CA certificates.

#### Callback Webhook State Matrix (`POST /api/v1/office/callback`)

FastAPI **must** validate the `Authorization: Bearer <jwt>` header (and/or body `token`) using `JWT_SECRET` before processing any payload:

| `status` | ONLYOFFICE Meaning | FastAPI Required Action | Response |
| :--- | :--- | :--- | :--- |
| **`1`** | Document is being edited (user connected/disconnected) | Update Redis `office:active_sessions:{key}` with `payload.users` array and refresh TTL (`3600s`). | `{"error": 0}` |
| **`2`** | Document is ready for saving (all users closed editor) | Acquire Redis lock `lock:office_save:{node_id}`. Validate `payload.url` host matches internal ONLYOFFICE container. Download binary, verify SHA-256 & quota, upload new blob to MinIO, insert `file_versions` (`trigger='office_save'`), update `nodes.current_version_id` & increment `edit_epoch`, clear Redis session set, write `FILE_OFFICE_SAVED` audit log. | `{"error": 0}` (or `{"error": 1}` on transient failure) |
| **`3`** | Document saving error occurred in ONLYOFFICE | Log structured error (`OFFICE_SAVE_ERROR`) with `key` and `users`; do not overwrite head version. | `{"error": 0}` |
| **`4`** | Document closed with no changes | Remove `key` from Redis `office:active_sessions`. No MinIO/DB write. | `{"error": 0}` |
| **`6`** | Document is being edited, but current state is force-saved | Execute the same atomic save pipeline as `status == 2` with `trigger='office_forcesave'`, keeping `office:active_sessions:{key}` active. | `{"error": 0}` |
| **`7`** | Error occurred while force-saving the document | Log structured error (`OFFICE_FORCESAVE_ERROR`); notify triggering user via WebSocket toast. | `{"error": 0}` |

### 4.4 MinIO S3 Internal Interface

- **Internal Endpoint:** `http://minio:9000` on `internal_net` (never exposed directly on host ports in production).
- **Browser Presigned Access:** MinIO presigned URLs are generated with a public/LAN base URL routed through the reverse proxy (e.g., `https://drive.home.internal/storage/...` stripped/proxied to `http://minio:9000` with `Host` header preserved so AWS Signature V4 validation succeeds).
- **Buckets:**
  - `drive-blobs`: Private bucket for all user file versions.
  - `drive-thumbnails`: Private bucket for ARQ-generated image/PDF thumbnails.
  - `drive-templates`: Read-only bucket for canonical blank `.docx`, `.xlsx`, `.pptx` templates.

### 4.5 Reverse Proxy & WebSocket Requirements

The reverse proxy (Caddy v2 or Nginx Proxy Manager) shall enforce:
1. **HTTPS Termination:** TLS 1.2/1.3 only; automatic HTTP (`80`) → HTTPS (`443`) redirect.
2. **WebSocket Upgrade Support:** Required for ONLYOFFICE co-authoring (`/onlyoffice/doc/*/c/*`) and FastAPI real-time notifications (`/ws/*`), forwarding `Upgrade`, `Connection: upgrade`, `X-Forwarded-Host`, `X-Forwarded-Proto: https`, and `X-Real-IP`.
3. **Large Body & Streaming Support:** Disable request buffering for `/storage/*` and `/api/v1/uploads/*`, supporting single requests up to `5 GB` and read/write timeouts `>= 300s` for slow LAN/VPN uploads.
4. **Path Routing Table:**
   - `/` → `frontend-web:3000`
   - `/admin/*` → `frontend-admin:3001`
   - `/api/*`, `/ws/*` → `backend:8000`
   - `/onlyoffice/*` → `onlyoffice:80` (with `X-Forwarded-Host` and path prefix stripping or `X-Forwarded-Prefix: /onlyoffice`)
   - `/storage/*` → `minio:9000` (preserving `Host` header for S3 SigV4 verification)

---

## 5. Data Model & Storage Architecture

### 5.1 Core PostgreSQL Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "holds"
    users ||--o{ group_members : "belongs_to"
    groups ||--o{ group_members : "contains"
    users ||--o{ nodes : "owns"
    nodes ||--o{ nodes : "parent_of"
    nodes ||--o{ file_versions : "has_versions"
    nodes ||--o{ permissions : "protected_by"
    users ||--o{ permissions : "granted_to_user"
    groups ||--o{ permissions : "granted_to_group"
    nodes ||--o{ share_links : "shared_via"
    users ||--o{ share_links : "created_by"
    users ||--o{ user_favorites : "stars"
    nodes ||--o{ user_favorites : "starred_in"
    users ||--o{ audit_logs : "performs"

    users {
        uuid id PK
        varchar email UK
        varchar username UK
        varchar display_name
        varchar password_hash
        varchar role
        varchar preferred_locale
        bigint storage_quota_bytes
        bigint storage_used_bytes
        boolean is_active
        boolean must_change_password
        varchar auth_provider
        timestamptz created_at
        timestamptz updated_at
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        uuid token_family_id
        varchar token_hash UK
        varchar user_agent
        inet ip_address
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }

    groups {
        uuid id PK
        varchar name UK
        text description
        uuid manager_id FK
        timestamptz created_at
    }

    group_members {
        uuid group_id PK,FK
        uuid user_id PK,FK
        timestamptz added_at
    }

    nodes {
        uuid id PK
        uuid parent_id FK
        uuid owner_id FK
        varchar node_type
        varchar name
        varchar mime_type
        bigint size_bytes
        uuid current_version_id FK
        int edit_epoch
        varchar thumbnail_key
        timestamptz deleted_at
        uuid deleted_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    file_versions {
        uuid id PK
        uuid node_id FK
        int version_number
        varchar minio_object_key
        bigint size_bytes
        varchar sha256_hash
        varchar source_trigger
        uuid created_by FK
        timestamptz created_at
    }

    permissions {
        uuid id PK
        uuid node_id FK
        uuid grantee_user_id FK
        uuid grantee_group_id FK
        varchar permission_level
        uuid granted_by FK
        timestamptz created_at
        timestamptz updated_at
    }

    share_links {
        uuid id PK
        uuid node_id FK
        varchar token UK
        varchar permission_level
        varchar password_hash
        boolean allow_download
        int max_downloads
        int access_count
        timestamptz expires_at
        timestamptz revoked_at
        uuid created_by FK
        timestamptz created_at
    }

    user_favorites {
        uuid user_id PK,FK
        uuid node_id PK,FK
        timestamptz created_at
    }

    audit_logs {
        bigserial id PK
        uuid actor_id FK
        varchar actor_role
        varchar action
        varchar target_type
        uuid target_id
        inet ip_address
        varchar user_agent
        jsonb metadata
        timestamptz created_at
    }
```

### 5.2 Key Table Constraints & Indexing Strategy

1. **`users`:**
   - `role` constrained via `CHECK (role IN ('SUPER_ADMIN', 'TEAM_MANAGER', 'MEMBER'))`.
   - `preferred_locale` constrained via `CHECK (preferred_locale IN ('en', 'km'))`.
   - `storage_used_bytes >= 0` updated inside database transactions using `SELECT ... FOR UPDATE` on upload completion, copy, version creation, and permanent purge to guarantee quota consistency.
2. **`nodes`:**
   - `node_type` constrained via `CHECK (node_type IN ('folder', 'file'))`.
   - **Active Sibling Uniqueness:** Partial unique index `CREATE UNIQUE INDEX uq_nodes_active_sibling ON nodes (owner_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'), LOWER(name)) WHERE deleted_at IS NULL;`.
   - **Fast Search:** `pg_trgm` GIN index `CREATE INDEX idx_nodes_name_trgm ON nodes USING GIN (name gin_trgm_ops) WHERE deleted_at IS NULL;` supporting fast substring matching for both English and Khmer Unicode filenames.
   - **Trash Purge Index:** `CREATE INDEX idx_nodes_deleted_at ON nodes (deleted_at) WHERE deleted_at IS NOT NULL;`.
3. **`file_versions`:**
   - Composite unique constraint `UNIQUE (node_id, version_number)`.
   - `source_trigger` constrained via `CHECK (source_trigger IN ('initial_upload', 'manual_upload', 'office_save', 'office_forcesave', 'restore'))`.
4. **`permissions`:**
   - Mutually exclusive grantee constraint: `CHECK ((grantee_user_id IS NOT NULL AND grantee_group_id IS NULL) OR (grantee_user_id IS NULL AND grantee_group_id IS NOT NULL))`.
   - `permission_level` constrained via `CHECK (permission_level IN ('owner', 'editor', 'commenter', 'viewer'))`.
5. **`audit_logs`:**
   - Append-only table partitioned monthly by `created_at` (optional at >10M rows) with a PostgreSQL trigger blocking `UPDATE` and `DELETE` for the application database role (`home_app`).

### 5.3 MinIO Bucket & Object Key Naming Strategy

Objects in MinIO are **immutable** once written; filenames and folder hierarchies are purely metadata in PostgreSQL so rename and move operations execute in `O(1)` without copying gigabytes of binary data.

| Bucket Name | Access Policy | Object Key Pattern | Example |
| :--- | :--- | :--- | :--- |
| `drive-blobs` | Private | `v1/{owner_uuid_prefix}/{node_uuid}/{version_uuid}` | `v1/0193/a7f3c9d1-.../b9e14f20-...` |
| `drive-thumbnails` | Private | `thumbs/{node_uuid}/{version_uuid}_320w.webp` | `thumbs/a7f3c9d1-.../b9e14f20-..._320w.webp` |
| `drive-templates` | Private (Read-only) | `ooxml/blank_{lang}.{ext}` | `ooxml/blank_en.docx`, `ooxml/blank_km.docx` |

- **Orphan Object Garbage Collection:** An ARQ weekly reconciliation job compares `drive-blobs` keys older than `24 hours` against `file_versions.minio_object_key` and deletes aborted multipart uploads or orphaned blobs left by crashed client uploads.

---

## 6. Non-Functional Requirements

### 6.1 Performance & Latency Targets

| ID | Category | Requirement | Target / Verification Metric |
| :--- | :--- | :--- | :--- |
| **NFR-PERF-001** | API Metadata | Drive folder listing (`50` items), breadcrumb resolution, and ACL checks shall maintain low latency on the baseline hardware. | `p95 <= 150 ms`, `p99 <= 300 ms` under 50 concurrent API users. |
| **NFR-PERF-002** | Search | Full-text filename/metadata search across `100,000` nodes with ACL filtering shall return paginated results quickly. | `p95 <= 300 ms`. |
| **NFR-PERF-003** | Presigned URLs | Upload initiation and download presigned URL generation shall not buffer file bytes through FastAPI. | `p95 <= 100 ms`; LAN transfer throughput `>= 80 MB/s` on Gigabit Ethernet / NVMe. |
| **NFR-PERF-004** | Office Editor Open | Opening a `<= 5 MB` `.docx`/`.xlsx`/`.pptx` in ONLYOFFICE on LAN shall complete initial render promptly. | `<= 3.0 seconds` cold open; `<= 1.5 seconds` warm session join. |
| **NFR-PERF-005** | Co-Authoring Sync | Keystroke, cell formula, and slide updates between concurrent ONLYOFFICE collaborators on LAN shall propagate in near real time. | `<= 500 ms` end-to-end WebSocket propagation. |

### 6.2 Concurrent Editing Capacity & Scaling Path

| ID | Category | Requirement | Target / Verification Metric |
| :--- | :--- | :--- | :--- |
| **NFR-CAP-001** | Baseline Concurrency | On the target single-server baseline (`4–8 vCPU`, `16 GB RAM`, SSD/NVMe), the platform shall reliably sustain up to **20 concurrent active ONLYOFFICE CE editing connections** alongside **50+ concurrent Drive browsing/preview users** without OOM kills or swap thrashing. | Load test with 20 simultaneous WebSocket editing sessions + 50 Drive readers maintains CPU `< 80%` and RAM `< 13 GB`. |
| **NFR-CAP-002** | Documented Scaling Path | The architecture shall support vertical and horizontal scaling without code rewrites when exceeding 20 concurrent editors. | Scaling path: (1) Upgrade ONLYOFFICE to Enterprise/Developer Edition (or shard ONLYOFFICE instances behind sticky-session proxy), (2) scale FastAPI/ARQ replicas statelessly via Redis, (3) migrate MinIO to 4-node erasure-coded cluster, (4) add PostgreSQL read replicas. |

### 6.3 On-Premise Reliability & Offline / Air-Gapped Resilience

| ID | Category | Requirement | Target / Verification Metric |
| :--- | :--- | :--- | :--- |
| **NFR-REL-001** | Zero Internet Dependency | All application features (UI, `Noto Sans Khmer` fonts, icons, PDF.js, ONLYOFFICE editing, Khmer PDF export, auth) shall operate with `100%` fidelity when the host has **zero outbound internet access**. | Verified by blocking outbound WAN traffic at the firewall and executing the full end-to-end acceptance suite with `0` failed network requests. |
| **NFR-REL-002** | Internal DNS Resilience | All container-to-container communication shall rely solely on Docker's embedded DNS (`postgres`, `redis`, `minio`, `backend`, `onlyoffice`) and never depend on external DNS resolvers. | Unplugging upstream WAN does not interrupt active co-authoring or callback saves. |
| **NFR-REL-003** | Graceful Degradation | If ONLYOFFICE Document Server is restarting or unavailable, Drive file browsing, uploads, downloads, sharing, and native PDF/image/media previews shall continue functioning uninterrupted. | Stopping the `onlyoffice` container leaves `GET /api/v1/nodes` and `GET /api/v1/nodes/{id}/download` returning `200 OK` while Office open attempts return a clean bilingual `503 Service Unavailable` toast. |
| **NFR-REL-004** | Container Auto-Recovery | All production containers shall define Docker `healthcheck` probes and `restart: unless-stopped` policies. | Rebooting the host Linux VM restores all services to `healthy` automatically within `<= 90 seconds`. |

### 6.4 Automated Backup & Disaster Recovery

| ID | Category | Requirement | Target / Verification Metric |
| :--- | :--- | :--- | :--- |
| **NFR-BDR-001** | RPO & RTO | The backup and recovery architecture shall achieve an **RPO <= 24 hours** (daily automated snapshots; optional `<= 1 hour` with PostgreSQL WAL archiving) and an **RTO <= 60 minutes** on replacement hardware. | Measured during quarterly bare-metal/VM restore drills. |
| **NFR-BDR-002** | Coordinated Multi-Tier Backup | A scheduled host cron/systemd backup job (documented in `/docs/runbooks/backup.md`) shall execute: (1) consistent `pg_dump --format=custom` of PostgreSQL, (2) incremental `mc mirror` or `restic` snapshot of MinIO data volume, and (3) archive of `.env`, Caddy TLS config, and custom ONLYOFFICE Khmer fonts. | Backup script exits `0`, verifies archive integrity, and logs completion status; failures trigger an admin alert. |
| **NFR-BDR-003** | Encrypted Off-Box Storage | Backups shall be encrypted at rest (AES-256 via `restic` or `age`) before replication to an off-box target (secondary LAN NAS, Proxmox Backup Server, or encrypted external USB drive for air-gapped sites). | Restoring from off-box target without the encryption key is cryptographically infeasible. |

### 6.5 Maintainability & Observability

| ID | Category | Requirement | Target / Verification Metric |
| :--- | :--- | :--- | :--- |
| **NFR-MNT-001** | Structured Logging | FastAPI and ARQ workers shall emit JSON-formatted structured logs to `stdout` containing `timestamp`, `level`, `request_id`, `user_id`, `latency_ms`, and `error_code` (never logging passwords, JWTs, or presigned URL signatures). | Logs are directly ingestible by Docker `json-file` rotation (`max-size: 50m`, `max-file: 5`) or Loki/Promtail. |
| **NFR-MNT-002** | Schema Migrations | All PostgreSQL schema changes shall be managed exclusively via reversible **Alembic** migrations committed in `/backend/alembic/versions`. | Running `alembic upgrade head` on a fresh database reproduces the complete schema cleanly with zero manual SQL steps. |
| **NFR-MNT-003** | Code Quality Gates | Each monorepo package shall enforce automated linting and type checking (`ruff` + `mypy` + `pytest` for `/backend`; `eslint` + `tsc --noEmit` for `/frontend-web` and `/frontend-admin`). | CI pipeline fails on any type error, lint violation, or failing unit/integration test. |

---

## 7. Security Requirements

| ID | Control Area | Requirement Statement | Verification Method |
| :--- | :--- | :--- | :--- |
| **SEC-001** | ONLYOFFICE Static JWT | ONLYOFFICE Document Server shall run with `JWT_ENABLED=true`, `JWT_HEADER=Authorization`, `JWT_IN_BODY=true`, and a static, cryptographically random `JWT_SECRET` (`>= 256 bits` / 64 hex chars) shared exclusively with `/backend`. | Unsigned or tampered requests to ONLYOFFICE or `POST /api/v1/office/callback` are rejected with `401 Unauthorized`. |
| **SEC-002** | Cookie & Token Security | Refresh tokens shall be stored exclusively in `HttpOnly`, `Secure`, `SameSite=Lax` cookies scoped to `/api/v1/auth`; access tokens (`HS256` or `EdDSA`, `15 min` TTL) shall be held in memory (never `localStorage`) to neutralize XSS persistence. | Security inspection confirms zero tokens in `localStorage`/`sessionStorage` and `HttpOnly; Secure` flags present on `Set-Cookie`. |
| **SEC-003** | Pre-Presign RBAC/ACL Enforcement | FastAPI shall evaluate RBAC role, node ownership, inherited folder ACLs, or validated share-link tokens **before** minting any presigned MinIO URL; presigned URLs shall expire in `<= 120 seconds` for downloads and `<= 900 seconds` for multipart chunk uploads. | Attempting to request a download URL for an unshared node returns `403 Forbidden`; replaying an expired presigned URL returns MinIO `403 AccessDenied`. |
| **SEC-004** | Callback SSRF Protection | When processing ONLYOFFICE callback `status == 2` or `6`, FastAPI shall parse `payload.url` and strictly validate that its scheme and hostname match the configured internal ONLYOFFICE container (`http://onlyoffice` / container IP) before fetching the file binary. | Injecting an arbitrary internal URL (e.g., `http://minio:9000/...` or `http://169.254.169.254/...`) in a test callback payload is rejected with `400 Bad Request` (`ERR_SSRF_BLOCKED`). |
| **SEC-005** | Redis Rate Limiting | FastAPI shall enforce Redis sliding-window rate limits on sensitive endpoints: Login (`5 req / 15 min` per IP+account), Share-Link Unlock (`5 req / 15 min`), Upload Init (`60 req / min` per user), and General API (`300 req / min` per user). | Exceeding any threshold returns `429 Too Many Requests` with `Retry-After` header. |
| **SEC-006** | Docker Network Isolation | Docker Compose shall define an `internal_net` with `internal: true` housing `postgres`, `redis`, `minio`, and `arq-worker`. None of these containers shall bind ports to `0.0.0.0` on the host. | `ss -tulpn` on the host shows only ports `80`/`443` (Reverse Proxy) listening; PostgreSQL (`5432`), Redis (`6379`), and MinIO (`9000`/`9001`) are unreachable from the LAN. |
| **SEC-007** | Upload MIME & Malware Validation | On upload completion, FastAPI/ARQ shall inspect file magic bytes (`python-magic` / `libmagic`) to verify actual MIME type against the declared extension, reject blocked executable extensions if configured, sanitize SVGs, serve untrusted HTML/SVG downloads with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`, and provide an optional **ClamAV (`clamd`)** async virus-scanning hook that quarantines infected blobs. | Uploading a renamed `.exe` as `.pdf` is flagged/rejected on magic-byte mismatch; uploading the EICAR test string with ClamAV enabled quarantines the node and logs `SEC_MALWARE_DETECTED`. |
| **SEC-008** | Immutable Audit Logging | All security-relevant events (`LOGIN_SUCCESS`, `LOGIN_FAIL`, `TOKEN_REUSE`, `NODE_DELETE`, `SHARE_CREATED`, `SHARE_REVOKED`, `QUOTA_CHANGED`, `USER_SUSPENDED`, `FILE_OFFICE_SAVED`, `VERSION_RESTORED`) shall be written to PostgreSQL `audit_logs`, protected by a DB trigger denying `UPDATE`/`DELETE` to the application role. | Attempting `DELETE FROM audit_logs` using the `home_app` database user raises a PostgreSQL permission/trigger error. |
| **SEC-009** | Security Headers & CSP | The reverse proxy and Next.js apps shall emit `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a Content-Security-Policy restricting `frame-src` strictly to `'self'` (same-origin `/onlyoffice/`). | HTTP header audit confirms all required security headers on every HTML/API response. |
| **SEC-010** | Secrets Hygiene | All secrets (`POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `MINIO_ROOT_PASSWORD`, `APP_JWT_SECRET`, `ONLYOFFICE_JWT_SECRET`) shall be injected via Docker secrets or a host `.env` file with `chmod 600`, excluded from Git via `.gitignore`, with `.env.example` containing only non-functional documentation placeholders. | Automated secret scan (`gitleaks`) reports `0` committed credentials. |

---

## 8. Deployment & Operations Topology

### 8.1 On-Premise Deployment Diagram

```mermaid
flowchart TB
    subgraph Access["Zero-Public-IP Access Layer"]
        LAN["Corporate / Homelab LAN<br/>(Split-Horizon DNS: drive.home.internal)"]
        VPN["Remote Clients via WireGuard / Tailscale<br/>(Private VPN Tunnel — No Open WAN Ports)"]
    end

    subgraph Host["Linux VM / Proxmox VE Host (4-8 vCPU, 16 GB RAM, NVMe SSD)"]
        subgraph EdgeNet["Docker Network: edge_net"]
            Proxy["caddy / npm<br/>(:80, :443 TLS + WSS)"]
            Web["frontend-web<br/>(Next.js :3000)"]
            Admin["frontend-admin<br/>(Next.js :3001)"]
            Backend["backend<br/>(FastAPI :8000)"]
            OO["onlyoffice-ds<br/>(ONLYOFFICE CE :80)"]
        end

        subgraph InternalNet["Docker Network: internal_net (internal: true)"]
            Worker["arq-worker<br/>(Thumbnails, Purge, ClamAV)"]
            PG[("postgres:16-alpine<br/>(:5432)")]
            Redis[("redis:7-alpine<br/>(:6379)")]
            MinIO[("minio/minio<br/>(:9000)")]
        end

        subgraph Volumes["Host Persistent NVMe Volumes (/srv/home-bmc/data)"]
            V_PG["pg_data"]
            V_MinIO["minio_data"]
            V_OO["onlyoffice_data & custom_fonts"]
            V_Caddy["caddy_data (TLS certs)"]
        end
    end

    LAN -->|HTTPS / WSS| Proxy
    VPN -->|HTTPS / WSS| Proxy

    Proxy --> Web
    Proxy --> Admin
    Proxy --> Backend
    Proxy --> OO
    Proxy -->|"/storage/*"| MinIO

    Backend --> PG
    Backend --> Redis
    Backend --> MinIO
    Backend <-->|"JWT Config / Callback / Command"| OO
    OO -->|"Internal Fetch"| Backend

    Worker --> PG
    Worker --> Redis
    Worker --> MinIO

    PG --- V_PG
    MinIO --- V_MinIO
    OO --- V_OO
    Proxy --- V_Caddy
```

### 8.2 Persistent Volume Mapping

| Container | Container Mount Path | Host Path / Docker Volume | Backup Priority | Sizing Guidance |
| :--- | :--- | :--- | :--- | :--- |
| `postgres` | `/var/lib/postgresql/data` | `/srv/home-bmc/data/postgres` | **Critical** (via `pg_dump`) | 5–20 GB (metadata, versions, audit logs) |
| `minio` | `/data` | `/srv/home-bmc/data/minio` | **Critical** (`mc mirror` / `restic`) | Scales with user quotas (e.g., 500 GB – 4 TB+) |
| `redis` | `/data` | `/srv/home-bmc/data/redis` | Low (ephemeral cache/queue) | 1 GB (AOF enabled for ARQ jobs) |
| `onlyoffice-ds` | `/var/www/onlyoffice/Data` | `/srv/home-bmc/data/onlyoffice` | Medium (config/certs) | 5 GB (active edit cache) |
| `onlyoffice-ds` | `/usr/share/fonts/truetype/custom` | `/srv/home-bmc/fonts/khmer:ro` | Medium (reproducible) | 50 MB (`Noto Sans Khmer`, `Khmer OS`) |
| `caddy` | `/data`, `/config` | `/srv/home-bmc/data/caddy` | Medium (TLS certs/CA) | 100 MB |

### 8.3 Container Resource Budget (16 GB RAM Baseline)

| Service | CPU Limit | Memory Limit | Notes |
| :--- | :--- | :--- | :--- |
| `onlyoffice-ds` (CE) | `3.0 vCPU` | `4.50 GB` | Document conversion & up to 20 active co-authoring sessions |
| `postgres` | `1.5 vCPU` | `2.00 GB` | `shared_buffers=512MB`, `effective_cache_size=1536MB` |
| `minio` | `1.0 vCPU` | `1.50 GB` | S3 object streaming & multipart assembly |
| `backend` (FastAPI) | `1.5 vCPU` | `1.50 GB` | 2–4 Uvicorn workers (`--workers 4`) |
| `arq-worker` | `1.0 vCPU` | `1.00 GB` | Async thumbnails, trash purge, optional ClamAV scan |
| `frontend-web` | `0.5 vCPU` | `1.00 GB` | Next.js standalone production server |
| `frontend-admin` | `0.5 vCPU` | `0.50 GB` | Next.js standalone admin server |
| `redis` | `0.5 vCPU` | `0.50 GB` | `maxmemory 256mb`, `allkeys-lru` for cache / dedicated DB for ARQ |
| `caddy` | `0.5 vCPU` | `0.25 GB` | TLS termination & WebSocket reverse proxy |
| **OS + Page Cache Headroom** | Shared | `3.25 GB` | Linux kernel, Docker daemon, NVMe filesystem cache |
| **Total Allocated Baseline** | **4–8 vCPU** | **16.00 GB** | Exact fit within 16 GB single-server specification |

### 8.4 Zero-Public-IP Remote Access & TLS Topologies

1. **Tailscale (Recommended for Homelab / SMB):** Install `tailscaled` on the Linux VM, advertise the server via Tailscale MagicDNS (e.g., `drive.tailnet-name.ts.net`) or a private domain with Caddy **Let's Encrypt DNS-01** challenge (zero inbound ports `80`/`443` opened on the router).
2. **WireGuard VPN:** Run a WireGuard peer on the Proxmox router/VM; remote clients connect to the private subnet (`10.10.0.0/24`) and resolve `drive.home.internal` via internal Pi-hole/Unbound DNS.
3. **Air-Gapped Corporate LAN:** Run Caddy with `tls internal` (or import the organization's Active Directory Enterprise CA certificate) and distribute the Root CA `.crt` to client OS/browser trust stores via GPO/MDM so HTTPS and WSS operate with zero browser warnings offline.

---

## 9. Appendix: MVP Phase Roadmap

| Phase | Target Scope & Deliverables | Key Requirement IDs | Exit / Acceptance Criteria |
| :--- | :--- | :--- | :--- |
| **Phase 1: Core Drive & Foundation** *(Weeks 1–4)* | 4-folder monorepo scaffold; Docker Compose (`edge_net` + `internal_net`); PostgreSQL + Alembic schema; Auth (Argon2id, JWT + HTTP-only refresh cookies, RBAC, session revocation); Folder/File CRUD; MinIO single & multipart chunked uploads; Trash + ARQ auto-purge; Favorites; `pg_trgm` Search; Per-user Quotas; EN/KH `next-intl` + local `Noto Sans Khmer`. | `FR-AUTH-001..006, 008`<br/>`FR-DRIVE-001..012`<br/>`FR-I18N-001..003`<br/>`SEC-002, 003, 005, 006, 010` | Users can register/login (seeded admin), switch EN/KH offline, upload a 1 GB file via chunked upload, organize folders, search in Khmer/English, enforce 100% quota block, and restore/purge Trash. |
| **Phase 2: ONLYOFFICE Integration, Versioning & Sharing** *(Weeks 5–8)* | ONLYOFFICE CE container with mounted Khmer fonts; Create blank `.docx`/`.xlsx`/`.pptx`; JWT-signed editor config handshake; Real-time co-authoring; FastAPI callback webhook (`status` 1–7) with SSRF guard & Redis save lock; Force-save & PDF export; Automatic Version History & non-destructive Restore; Granular User/Group ACLs & Share Links (password + expiry + session drop); Native PDF/Image/Text/Audio/Video Previews. | `FR-OFFICE-001..008`<br/>`FR-VERSION-001..004`<br/>`FR-SHARE-001..007`<br/>`FR-PREVIEW-001..005`<br/>`FR-I18N-004`<br/>`SEC-001, 004, 007` | Two users co-author a `.docx` containing Khmer text simultaneously, force-save and close cleanly (`status == 6` and `2`), see new version in history, restore prior version, share via password-protected link, and preview PDF/MP4 without ONLYOFFICE. |
| **Phase 3: Admin Console, Hardening & Production Operations** *(Weeks 9–11)* | Dedicated `/frontend-admin` Next.js console; User/Group lifecycle & Quota management UI; Immutable Global Audit Log viewer + CSV/JSON export; Live Service Health Dashboard (PG, Redis, MinIO, ARQ, ONLYOFFICE + active connection gauge); Optional LDAP/OIDC & ClamAV hooks; Automated encrypted Backup & DR scripts; Air-gapped & WireGuard/Tailscale verification; Load testing (20 concurrent editors). | `FR-AUTH-007`<br/>`FR-ADMIN-001..007`<br/>`FR-I18N-005`<br/>`NFR-PERF-*`, `NFR-CAP-*`, `NFR-REL-*`, `NFR-BDR-*`<br/>`SEC-008, 009` | Zero-internet air-gapped test passes 100%; 20-editor load test stays `< 13 GB` RAM; full PostgreSQL + MinIO restore drill succeeds within `<= 60 min` RTO; all `SEC-001..010` security checks pass. |
