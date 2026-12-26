# Digital Duty Monitoring System

**One Platform. Every Department. Complete Control.**

A full-stack workforce, duty-point, and biometric face-recognition attendance management platform built with **Next.js (TypeScript + Tailwind CSS)** and **FastAPI (Python + SQLAlchemy 2.x)**.

It supports a three-tier operational hierarchy (**HOD → ZI → GI**), interactive geo-mapping with **Google Street View & Satellite previews**, offline-first PWA attendance queuing, live analytics, PDF/Excel reporting, dynamic **project branding**, and a full **Light / Dark UI theme**.

---

## Key Features

- **Role-Based Portals (Strict Server-Side Authorization)**
  - **HOD (Head of Department):** Full overview across departments, ZIs, GIs, traffic/duty points, employees, transfers, alerts, reports, analytics, interactive map, and customizable project branding.
  - **ZI (Zonal In-charge):** Zone-isolated workspace for assigned GIs, points, employees, attendance, reports, analytics, transfers, alerts, and map.
  - **GI (Ground Inspector):** Point-isolated workspace for assigned staff, face-verified attendance marking, offline sync queue, emergency alerts, reports, and point map.
- **Biometric Face-Recognition Attendance**
  - Powered by **OpenCV Zoo YuNet** (detection) and **SFace** (recognition).
  - Face embeddings encrypted at rest using **Fernet** (`BIOMETRIC_ENCRYPTION_KEY`).
  - Live WebSocket recognition overlay and duplicate-check protection.
- **Interactive Map + Street View**
  - Powered by **Leaflet** with role-aware pin styling (assigned zone/point highlighted in green for ZI/GI).
  - Clicking any marker opens an interactive **Street View / Satellite / Map** preview panel with ZI, GI, staff count, address, coordinate copy, directions, and full Google Street View link.
  - Map controls: **Map Layer switcher** (`Auto`, `Street`, `Minimal`, `Night`, `Satellite`), **Inspect Any Spot** (click anywhere for Street View), **My Location (GPS)**, and **Fit All**.
- **Light / Dark UI Theme**
  - Segmented **`Light | Dark`** UI theme toggle available in the sidebar footer, top header, login, setup, and status pages.
  - Persists in `localStorage` with an anti-flash startup script and automatically themes tables, modals, forms, Recharts dashboards, and Leaflet controls.
- **Customizable Project Name & Branding**
  - HOD can update the project name, sidebar subtitle, and login tagline directly from the sidebar edit icon or profile menu.
  - Persisted server-side via `/api/v1/settings/branding` (`storage/branding.json`) and audited in `ActivityLog`.
- **Offline-First PWA & Reporting**
  - IndexedDB offline queue with idempotent sync for GI attendance.
  - Filtered **PDF** and **Excel (`.xlsx`)** exports, emergency alerts, staff transfer workflows, notifications, and immutable activity logs.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Leaflet, Recharts, Lucide Icons |
| **Backend** | Python 3.11+, FastAPI, Pydantic v2, SQLAlchemy 2.x, Alembic, Uvicorn |
| **Database** | SQLite (local development) / PostgreSQL with `psycopg` v3 (production-ready) |
| **Computer Vision** | OpenCV Contrib, YuNet ONNX (`face_detection_yunet_2023mar.onnx`), SFace ONNX (`face_recognition_sface_2021dec.onnx`) |
| **Security** | HttpOnly JWT cookie sessions, bcrypt/password hashing, account lockouts, Fernet biometric encryption, strict CORS |

---

## Folder Structure

```text
digital-duty-monitoring-system/
├── frontend/               # Next.js App Router frontend (TypeScript, Tailwind CSS)
│   ├── public/             # PWA manifest, service worker & app icons
│   ├── src/
│   │   ├── app/            # Routes: /login, /setup, /status, /dashboard/{hod,zi,gi}
│   │   ├── components/     # AppShell, Map + Street View, Theme toggle, Branding modal, Charts
│   │   └── lib/            # API clients & IndexedDB offline queue
│   ├── vercel.json         # Security headers & service worker config for Vercel
│   └── .env.production.example
├── backend/                # Python FastAPI backend
│   ├── alembic/            # Database migrations
│   ├── app/
│   │   ├── api/routes/     # REST & WebSocket routes (auth, hod, zi, gi, map, faces, settings, etc.)
│   │   ├── core/           # Env settings & security utilities
│   │   ├── db/             # SQLAlchemy session & seeding
│   │   ├── models/         # 15 relational ORM models
│   │   └── services/       # Business logic & OpenCV face engine
│   ├── scripts/            # Backup & SQLite -> PostgreSQL migration helper
│   ├── tests/              # Security, system & WebSocket tests
│   ├── Dockerfile          # Production container image
│   └── .env.production.example
├── database/               # Local SQLite database directory (gitignored)
├── storage/                # Branding config, face samples (gitignored) & reports (gitignored)
├── backups/                # Backup destination (gitignored)
├── documentation/          # Deployment & requirements docs
└── start-nexora.ps1        # Windows PowerShell helper to start backend + frontend
```

---

## Prerequisites

- **Python 3.11+**
- **Node.js 18+** (LTS recommended) and `npm`
- **OpenCV Zoo ONNX models** (for face registration & recognition, not committed to Git):
  - [`face_detection_yunet_2023mar.onnx`](https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet)
  - [`face_recognition_sface_2021dec.onnx`](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface)

Place both `.onnx` files in a local `models/` directory and set `MODEL_DIR` in `backend/.env` to point to that folder.

---

## Quick Start (Local Development)

### 1. Backend Setup (FastAPI)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Generate secrets and update `backend/.env`:

```powershell
# Generate JWT_SECRET_KEY
.\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(48))"

# Generate BIOMETRIC_ENCRYPTION_KEY (keep this safe and never lose it!)
.\.venv\Scripts\python.exe -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

Run migrations and start the API:

```powershell
.\.venv\Scripts\alembic.exe upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

- Health check: `http://127.0.0.1:8000/api/v1/health`
- Interactive API docs (dev only): `http://127.0.0.1:8000/docs`

### 2. Frontend Setup (Next.js)

In a second terminal:

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

- App URL: `http://localhost:3000`
- First visit automatically redirects to `/setup` if no HOD account exists yet.

### One-Command Startup (Windows)

Once both environments are configured, run:

```powershell
.\start-nexora.ps1
```

---

## Cloud Deployment

### Frontend (Vercel)
1. Import this GitHub repository into **Vercel**.
2. Set **Root Directory** to `frontend`.
3. Add environment variable (see `frontend/.env.production.example`):
   ```env
   BACKEND_INTERNAL_URL=https://your-backend-service-url.com
   ```
4. Deploy. `next.config.ts` proxies `/api/v1/*` requests to your backend over HTTPS, preserving `HttpOnly` cookies.

### Backend (Render / Railway / Fly.io with Docker)
1. Create a **Web Service** using `backend/Dockerfile` (Root Directory: `backend`).
2. Provision a managed **PostgreSQL** database (`sslmode=require`).
3. Configure environment variables from `backend/.env.production.example`:
   - `ENVIRONMENT=production`
   - `AUTH_COOKIE_SECURE=true`
   - `CORS_ORIGINS=https://your-vercel-domain.vercel.app`
   - `DATABASE_URL=postgresql+psycopg://USER:PASS@HOST:5432/DB?sslmode=require`
   - `JWT_SECRET_KEY=<strong random secret>`
   - `BIOMETRIC_ENCRYPTION_KEY=<stable Fernet key>`
   - `MODEL_DIR=/app/models` (mount or provide both `.onnx` model files)
4. On startup, the container runs `alembic upgrade head` and launches Uvicorn.

For backup and SQLite → PostgreSQL migration commands, see [documentation/DEPLOYMENT_AND_MIGRATION.md](documentation/DEPLOYMENT_AND_MIGRATION.md).

---

## Verification

```powershell
# Frontend type-check
npm --prefix frontend run lint

# Backend syntax check
backend\.venv\Scripts\python.exe -m compileall -q backend\app

# Backend test suite
backend\.venv\Scripts\python.exe -m unittest discover -s backend\tests -v
```

---

## Security & Privacy Notice

- **Never commit** `.env`, `.env.local`, SQLite databases (`*.db`), backups, biometric face samples, encrypted embeddings, or `.onnx` model binaries.
- Keep `BIOMETRIC_ENCRYPTION_KEY` stored safely in your host secret manager with an offline recovery copy — losing it makes previously stored encrypted face embeddings unreadable.
- Always run production deployments over **HTTPS** with `ENVIRONMENT=production` and `AUTH_COOKIE_SECURE=true`.
