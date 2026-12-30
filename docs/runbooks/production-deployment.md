# HOME-BMC Production On-Premise Deployment & Operations Runbook

## 1. Registering Khmer TTF Fonts in ONLYOFFICE (`FR-I18N-004`)
Custom Khmer fonts (`KhmerOS*.ttf`, `KhmerUI*.ttf`) are mounted read-only into `onlyoffice:/usr/share/fonts/truetype/custom`. After starting or upgrading the `onlyoffice` container, regenerate ONLYOFFICE's font cache:

```bash
docker compose exec onlyoffice /usr/bin/documentserver-generate-allfonts.sh
```

## 2. Enabling Optional Enterprise Security & Identity (`FR-AUTH-007`, `SEC-007`)
- **ClamAV Virus Scanning:** Set `CLAMAV_ENABLED=true` in `.env` and start with the `security` profile:
  ```bash
  docker compose --profile security up -d
  ```
- **LAN LDAP / OIDC SSO:** Configure `LDAP_ENABLED=true` / `OIDC_ENABLED=true` and your internal IdP URLs in `.env`. Local `SUPER_ADMIN` break-glass login remains active even if the IdP is unreachable.

## 3. Zero-Public-IP Remote Access (WireGuard / Tailscale)
1. **Tailscale (Recommended):**
   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up --hostname=home-bmc
   ```
   Point `caddy/Caddyfile` to your Tailscale MagicDNS name or private domain with Let's Encrypt DNS-01 (`CF_API_TOKEN`) — zero router ports (`80`/`443`) need to be opened.
2. **Air-Gapped LAN:**
   Use `caddy/Caddyfile` with `tls internal` and distribute Caddy's Root CA certificate (`/data/caddy/pki/authorities/local/root.crt`) to client workstations via GPO/MDM.

## 4. Automated Backup & Disaster Recovery (`NFR-BDR-001..003`)
Add a daily cron job on the Linux / Proxmox host (02:00 AM):
```cron
0 2 * * * cd /srv/home-bmc && ./scripts/backup.sh >> /var/log/home-bmc-backup.log 2>&1
```
To test disaster recovery (target RTO <= 60 min):
```bash
./scripts/restore.sh /srv/home-bmc/backups/<TIMESTAMP>
```
