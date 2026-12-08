# IT & Internal Server Deployment Guide — HE AI VISION INSPECTION PRO

> **Pre-Production Mandatory Notice**: Do **not** declare this system production-ready on plant lines `HE1`–`HE5` until all four gates are completed:
> 1. Station hardware & optical lighting trials (USB/IP cameras verified on physical coils)
> 2. Trained AI models validated against approved Golden Samples (`AI Model Management`)
> 3. IT security hardening (HTTPS reverse proxy, authentication/RBAC, network segmentation)
> 4. Formal QC sign-off on **Pre-Trial Checklist** (`READY FOR TRIAL` + `Gate 2` approval)

---

## 1. Recommended Internal Network Topology

```text
[Inspection PCs / Tablets (HE1-HE5)]
         | HTTPS (TLS 1.2/1.3 via Nginx/Caddy)
         v
[Internal App Server (Ubuntu 22.04/24.04 LTS)]
  - Node.js 22+ Express (127.0.0.1:3000, NODE_ENV=production)
  - PostgreSQL 15+ (db/postgres_schema.sql) or WAL SQLite for single-line pilot
  - MediaMTX RTSP-to-WebRTC/HLS Bridge (if using IP/GigE cameras)
         | Isolated Internal VLAN (allowlisted in INTERNAL_AI_ALLOWLIST)
         v
[Internal Vision AI Server (Python FastAPI + GPU)]
  - uvicorn main:app --host <internal-ip> --port 8000
```

---

## 2. Production Server Setup (Linux + systemd)

1. **Clone & Build Application**:
   ```bash
   git clone <internal-git-repo-url> /opt/he-ai-vision
   cd /opt/he-ai-vision
   npm ci
   npm run build
   ```
2. **Configure Environment (`/opt/he-ai-vision/.env`)** *(permissions `chmod 600`)*:
   ```ini
   NODE_ENV=production
   PORT=3000
   LOG_LEVEL=info
   APP_URL=https://he-vision.internal.company
   SQLITE_DB_PATH=/var/lib/he-vision/he_vision.db
   PYTHON_AI_ENGINE_URL=http://10.20.5.30:8000
   INTERNAL_AI_ALLOWLIST=127.0.0.1,localhost,10.20.5.30
   ```
3. **Create Dedicated Service User & Storage Directory**:
   ```bash
   sudo useradd -r -s /usr/sbin/nologin hevision
   sudo mkdir -p /var/lib/he-vision
   sudo chown -R hevision:hevision /opt/he-ai-vision /var/lib/he-vision
   ```
4. **Systemd Unit (`/etc/systemd/system/he-ai-vision.service`)**:
   ```ini
   [Unit]
   Description=HE AI VISION INSPECTION PRO Web & API Server
   After=network.target

   [Service]
   Type=simple
   User=hevision
   WorkingDirectory=/opt/he-ai-vision
   EnvironmentFile=/opt/he-ai-vision/.env
   ExecStart=/usr/bin/npm start
   Restart=on-failure
   RestartSec=5
   StandardOutput=journal
   StandardError=journal

   [Install]
   WantedBy=multi-user.target
   ```
   Enable and start:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now he-ai-vision
   ```

---

## 3. Nginx Reverse Proxy with Internal TLS (Required for Camera API)

Browser `MediaDevices` webcam capture requires **HTTPS** on non-localhost origins.

```nginx
server {
    listen 443 ssl http2;
    server_name he-vision.internal.company;

    ssl_certificate     /etc/ssl/internal/he-vision.crt;
    ssl_certificate_key /etc/ssl/internal/he-vision.key;

    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 4. Security & Confidentiality Checklist for IT

- **Authentication & RBAC (Required Before Multi-User LAN Rollout)**: Add corporate SSO/OIDC or authenticated session middleware in front of `/api/*`, enforcing roles matching `Users.role` (`admin`, `engineer`, `qa_inspector`, `operator`).
- **Confidential Manufacturing Data**:
  - Never expose this server to the public internet.
  - Ensure Git repositories never receive `./data/*.db*`, captured images, `.env`, or trained `.pt`/`.onnx` weights (enforced by `.gitignore`).
- **PLC Safety Lock**: Keep `plc_integration_enabled = false` until hardware interlocks, fail-safe watchdogs, and safety engineering reviews are separately approved.
- **Database Migration**: Switch to PostgreSQL using `db/postgres_schema.sql` before concurrent multi-line deployment (`HE1`–`HE5`).
- **Backups & Logs**: Rotate `journalctl -u he-ai-vision` logs and schedule nightly encrypted database backups to internal IT storage.
