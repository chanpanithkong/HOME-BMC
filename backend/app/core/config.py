"""Application settings loaded from environment / .env."""
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_NAME: str = "HOME-BMC"
    APP_ENV: str = "production"
    TZ: str = "Asia/Phnom_Penh"

    DATABASE_URL: str = "sqlite+aiosqlite:///./home_bmc_dev.db"
    REDIS_URL: str = "redis://localhost:6379/0"

    MINIO_ROOT_USER: str = "home_minio_admin"
    MINIO_ROOT_PASSWORD: str = "home_bmc_minio_secure_2026"
    MINIO_INTERNAL_ENDPOINT: str = "http://minio:9000"
    MINIO_PUBLIC_ENDPOINT: str = "http://localhost:8080/storage"
    MINIO_BUCKET_BLOBS: str = "drive-blobs"
    MINIO_BUCKET_THUMBNAILS: str = "drive-thumbnails"
    MINIO_BUCKET_TEMPLATES: str = "drive-templates"
    LOCAL_STORAGE_DIR: str = "/tmp/home_bmc_storage"

    APP_JWT_SECRET: str = "9f3a8c7e1b4d2f6a0e5c8b3d7f1a4e9c2b6d8f0a3e5c7b9d1f3a5c7e9b1d3f5a"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    COOKIE_SECURE: bool = False
    COOKIE_SAMESITE: str = "lax"

    ONLYOFFICE_JWT_SECRET: str = "4c8e2a6f0b9d1e3a5c7f9b2d4e6a8c0f1b3d5e7a9c1f3b5d7e9a1c3f5b7d9e1a"
    ONLYOFFICE_INTERNAL_URL: str = "http://onlyoffice:80"
    ONLYOFFICE_PUBLIC_URL: str = "http://localhost:8080/onlyoffice"
    BACKEND_INTERNAL_URL: str = "http://backend:8000"
    ONLYOFFICE_MAX_CONNECTIONS: int = 20

    DEFAULT_USER_QUOTA_BYTES: int = 53_687_091_200  # 50 GB
    MAX_UPLOAD_BYTES: int = 5_368_709_120  # 5 GB
    TRASH_RETENTION_DAYS: int = 30
    BACKUP_DIR: str = "/backups"

    BOOTSTRAP_ADMIN_EMAIL: str = "admin@home.bmc.local"
    BOOTSTRAP_ADMIN_USERNAME: str = "admin"
    BOOTSTRAP_ADMIN_PASSWORD: str = "Admin@HomeBMC2026!"

    # Optional Enterprise Security & Identity (Phase 3)
    CLAMAV_ENABLED: bool = False
    CLAMAV_HOST: str = "clamav"
    CLAMAV_PORT: int = 3310

    LDAP_ENABLED: bool = False
    LDAP_URL: str = "ldap://ad.corp.internal:389"
    LDAP_BASE_DN: str = "dc=corp,dc=internal"
    LDAP_USER_DN_TEMPLATE: str = "uid={username},ou=users,dc=corp,dc=internal"

    OIDC_ENABLED: bool = False
    OIDC_ISSUER_URL: str = ""
    OIDC_CLIENT_ID: str = ""
    OIDC_CLIENT_SECRET: str = ""
    OIDC_SHARED_TEST_SECRET: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()
