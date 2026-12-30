#!/usr/bin/env bash
# Disaster Recovery Restore Script for HOME-BMC (RTO <= 60 min)
# Usage: ./scripts/restore.sh /srv/home-bmc/backups/20261230_020000
set -euo pipefail

SRC="${1:?Usage: $0 <backup_directory>}"
[[ -f "${SRC}/postgres.dump.gz" ]] || { echo "Missing ${SRC}/postgres.dump.gz"; exit 1; }
[[ -f "${SRC}/minio_data.tar.gz" ]] || { echo "Missing ${SRC}/minio_data.tar.gz"; exit 1; }

echo "[HOME-BMC] Stopping application writers..."
docker compose stop backend arq_worker frontend_web frontend_admin nginx

echo "[HOME-BMC] Restoring PostgreSQL..."
docker compose up -d postgres
sleep 5
gunzip -c "${SRC}/postgres.dump.gz" | docker compose exec -T postgres \
  pg_restore -U "${POSTGRES_USER:-home_app}" -d "${POSTGRES_DB:-home_bmc}" --clean --if-exists --no-owner

echo "[HOME-BMC] Restoring MinIO object storage..."
docker compose stop minio
docker run --rm -v home-bmc_minio_data:/data -v "${SRC}:/in:ro" alpine:3 \
  sh -c "rm -rf /data/* && tar -xzf /in/minio_data.tar.gz -C /data"

echo "[HOME-BMC] Starting full stack..."
docker compose up -d
echo "[HOME-BMC] Restore complete. Verify http://localhost:8090/health/ready"
