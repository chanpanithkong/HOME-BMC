#!/usr/bin/env bash
# Coordinated Multi-Tier Backup Script for HOME-BMC (NFR-BDR-001..003)
# Backs up PostgreSQL (pg_dump -Fc), MinIO data volume, .env, and custom Khmer fonts.
set -euo pipefail

BACKUP_ROOT="${BACKUP_ROOT:-/srv/home-bmc/backups}"
TS="$(date +%Y%m%d_%H%M%S)"
DEST="${BACKUP_ROOT}/${TS}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

mkdir -p "${DEST}"
echo "[HOME-BMC] Starting coordinated backup -> ${DEST}"

# 1. PostgreSQL consistent custom-format dump
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-home_app}" -d "${POSTGRES_DB:-home_bmc}" -Fc \
  | gzip > "${DEST}/postgres.dump.gz"

# 2. MinIO data volume archive
docker run --rm -v home-bmc_minio_data:/data:ro -v "${DEST}:/out" alpine:3 \
  tar -czf /out/minio_data.tar.gz -C /data .

# 3. Environment, TLS configs, and Khmer fonts
tar -czf "${DEST}/config_and_fonts.tar.gz" .env nginx/ caddy/ docker/fonts/khmer/

# 4. Optional AES-256 encryption via `age` if AGE_RECIPIENT is set
if [[ -n "${AGE_RECIPIENT:-}" ]] && command -v age >/dev/null 2>&1; then
  tar -cf - -C "${BACKUP_ROOT}" "${TS}" | age -r "${AGE_RECIPIENT}" > "${BACKUP_ROOT}/home_bmc_${TS}.tar.age"
  rm -rf "${DEST}"
  echo "[HOME-BMC] Encrypted backup created: ${BACKUP_ROOT}/home_bmc_${TS}.tar.age"
else
  echo "[HOME-BMC] Backup completed: ${DEST}"
fi

# 5. Enforce retention policy
find "${BACKUP_ROOT}" -maxdepth 1 -mtime +"${RETENTION_DAYS}" -exec rm -rf {} +
echo "[HOME-BMC] Retention cleanup complete (${RETENTION_DAYS} days)."
