# NEXORA – Cloud Deployment & Data Migration Guide (Part 19)

## 1. Recommended Production Architecture
- **Frontend:** Vercel (`NEXORA/frontend`) over HTTPS
- **Backend:** Render / Railway / Fly.io Python Docker container (`NEXORA/backend/Dockerfile`) over HTTPS
- **Database:** Managed PostgreSQL (Neon, Supabase, RDS, or Render Postgres) with TLS (`sslmode=require`)
- **Object Storage (optional):** S3 / R2 / GCS for archived report exports & encrypted DB snapshots

## 2. Environment Variables (Never Commit Real Secrets)
- Backend: copy keys from `NEXORA/backend/.env.production.example` into your cloud secret manager.
  - **CRITICAL:** Preserve your exact `BIOMETRIC_ENCRYPTION_KEY` when migrating existing encrypted face embeddings — losing it makes previously stored embeddings unreadable.
  - Set `ENVIRONMENT=production` (disables public `/docs` & `/redoc`).
  - Set `AUTH_COOKIE_SECURE=true` (HTTPS-only cookies).
  - Set `CORS_ORIGINS` to your exact Vercel HTTPS domain (no `*`).
- Frontend: set `BACKEND_API_URL` in Vercel (from `NEXORA/frontend/.env.production.example`).

## 3. Safe Backup & Migration Workflow (Local SQLite → Managed PostgreSQL)
Always back up and verify before deploying or migrating:

```powershell
# Step 1: Backup local SQLite DB + portable SHA-256 JSON snapshot (biometrics stay encrypted)
NEXORA\backend\.venv\Scripts\python.exe NEXORA\backend\scripts\backup_and_migrate.py backup

# Step 2: Verify SHA-256 checksum and table counts
NEXORA\backend\.venv\Scripts\python.exe NEXORA\backend\scripts\backup_and_migrate.py verify --file NEXORA\backups\<snapshot>.json

# Step 3: Run Alembic migrations on the empty PostgreSQL target database
cd NEXORA\backend
$env:DATABASE_URL="postgresql+psycopg://USER:PASS@HOST:5432/DB?sslmode=require"
.\.venv\Scripts\alembic.exe upgrade head

# Step 4: Dry-run migration first, then restore explicitly
.\.venv\Scripts\python.exe scripts\backup_and_migrate.py restore --file ..\backups\<snapshot>.json --target-url $env:DATABASE_URL --dry-run
.\.venv\Scripts\python.exe scripts\backup_and_migrate.py restore --file ..\backups\<snapshot>.json --target-url $env:DATABASE_URL --confirm-restore
```

`restore` refuses to overwrite a non-empty target database and verifies SHA-256 before writing.

## 4. Monitoring & Automated Backups
- Health endpoint: `GET /health` and `GET /api/v1/health` (checks DB connectivity without exposing credentials).
- Enable daily automated PostgreSQL backups/PITR in your database provider + schedule weekly encrypted off-site snapshots using `backup_and_migrate.py backup`.
- Track 4xx/5xx rates, auth lockout spikes (`429`), and DB latency in your hosting dashboard.

## 5. Pre-Launch Checklist
- [ ] `alembic upgrade head` succeeded on Managed PostgreSQL
- [ ] Backup snapshot verified & test-restored
- [ ] `ENVIRONMENT=production`, `AUTH_COOKIE_SECURE=true`, HTTPS enforced
- [ ] Exact `CORS_ORIGINS` configured
- [ ] `BIOMETRIC_ENCRYPTION_KEY` stored safely in secret manager (with offline recovery copy)
- [ ] ONNX models (`face_detection_yunet_2023mar.onnx`, `face_recognition_sface_2021dec.onnx`) mounted in container at `MODEL_DIR`
- [ ] `GET /api/v1/health` returns `database.connected = true`
