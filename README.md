# SilentMic — Live Auditorium Q&A & Polling for Google Meet

> **Every student's phone becomes a private, zero-login microphone connected in real time to the speaker's Google Meet side panel and live floating QR code.**

**Live App:** [https://silentmic.vercel.app](https://silentmic.vercel.app)  
**Host Side Panel:** [https://silentmic.vercel.app/meet/side-panel](https://silentmic.vercel.app/meet/side-panel) · **Student Join:** [https://silentmic.vercel.app/join](https://silentmic.vercel.app/join)

---

## Problem Statement

In 100+ seat college auditoriums, guest seminars, and hybrid Google Meet talks, a single handheld microphone creates a participation bottleneck:
- Shy or introverted students rarely walk up to a mic in front of 100+ peers.
- Passing a physical mic wastes 2–3 minutes per question.
- Remote speakers over Google Meet cannot easily read the room, gauge comprehension, or manage chaotic chat floods.

## Solution Overview

**SilentMic** is a production-ready **Google Meet Add-on** (`@googleworkspace/meet-addons`) paired with a mobile-first **zero-login PWA**:
- **Host Side Panel (`/meet/side-panel`)**: Compact 320px-ready moderator console to create/start fresh rooms, approve/hide questions, highlight/pin questions, push live MCQ or short-text polls, switch **Student Identity Policy** (`Allow Anonymous` vs. `Require Name / Roll No.`), toggle slow mode / session lock, view live connected student counts, and export post-session CSV/JSON reports.
- **Built-In Popup & Floating QR Widget**: Opens automatically as a high-contrast popup when a session starts, and can be minimized into a draggable floating corner QR card (`Minimize`, `Maximize`, `Hide`, and `Copy link`).
- **Student Mobile PWA (`/join/:roomCode`)**: Opens straight from scanning the QR code with zero sign-up. Uses a persistent `localStorage` device UUID for fair one-vote-per-device upvoting and polling, with real-time Socket.IO + automatic HTTP live-sync fallback on serverless hosts.

---

## Architecture Diagram

```mermaid
flowchart LR
  subgraph Meet["Google Meet (Host Laptop + Projector)"]
    SP["Side Panel (/meet/side-panel)<br/>@googleworkspace/meet-addons"]
    MS["Main Stage (/meet/main-stage)<br/>QR Code + Pinned Q&A + Live Poll"]
  end

  subgraph Phones["Auditorium Audience (100–2000+ Students)"]
    PWA["Mobile PWA (/join/:roomCode)<br/>Zero-Login + Device UUID"]
  end

  subgraph Backend["SilentMic Backend Cluster (Node.js + Express)"]
    API["REST API + Zod + Helmet + Rate Limiter<br/>Host JWT Auth & Safety Filter"]
    SIO["Socket.IO Server<br/>Room Namespaces (/room:CODE)"]
  end

  subgraph Data["Scalable State & Persistence"]
    PG[("PostgreSQL<br/>sessions, questions, upvotes, polls")]
    RD[("Redis Pub/Sub<br/>@socket.io/redis-adapter")]
  end

  SP -- "HTTPS REST (JWT) & WSS" --> API
  SP -- "startActivity()" --> MS
  MS -- "WSS /room:CODE" --> SIO
  PWA -- "HTTPS REST & WSS /room:CODE" --> API
  PWA <-- "Real-time Updates" --> SIO
  API <--> PG
  SIO <--> RD
```

---

## Monorepo Structure

```text
silentmic/
├── client/                     # React + TypeScript + Vite + Tailwind + PWA
│   ├── src/pages/
│   │   ├── LandingPage.tsx
│   │   ├── MeetSidePanelPage.tsx   # Google Meet Side Panel host console
│   │   ├── MeetMainStagePage.tsx   # Projector QR & spotlight view
│   │   └── StudentJoinPage.tsx     # Zero-login mobile PWA
│   ├── Dockerfile & nginx.conf
├── server/                     # Node.js + Express + Socket.IO + Drizzle ORM
│   ├── drizzle/0000_initial.sql    # Indexed PostgreSQL schema
│   ├── src/
│   │   ├── db/                     # Pool, Drizzle schema, migration runner
│   │   ├── middleware/             # Rate limits, error handler
│   │   ├── realtime/               # Socket.IO /room:{code} + Redis adapter
│   │   ├── routes/                 # /healthz, /api/sessions, /questions, /polls
│   │   ├── services/               # Business logic, analytics, CSV/JSON export
│   │   └── utils/                  # Sanitization, profanity filter, Host JWT
│   └── tests/                      # Vitest unit & route security tests
├── docs/ARCHITECTURE.md
├── meet-addon-manifest.json        # Sample Google Workspace Meet Add-on manifest
├── docker-compose.yml              # Postgres + Redis + Server + Client
└── .env.example
```

---

## Quick Start (Docker Compose — One Command)

```bash
cp .env.example .env
docker compose up --build
```

Services started:
- **Frontend & Reverse Proxy**: `http://localhost:3000`
- **Backend API & Healthcheck**: `http://localhost:4000/healthz`
- **PostgreSQL 16**: `localhost:5432`
- **Redis 7**: `localhost:6379`

Open `http://localhost:3000/meet/side-panel` to start a room, open the Main Stage preview, and scan the QR code from your phone (or open `/join/ROOM-CODE` in another tab).

---

## Local Development (Without Docker)

### Prerequisites
- Node.js `>= 20`
- PostgreSQL 15+ (and optional Redis 7+ if testing multi-instance scaling)

### 1. Install Dependencies & Configure Env

```bash
cp .env.example .env
npm install
```

Update `DATABASE_URL` in `.env` to point to your local PostgreSQL instance.

### 2. Run Migrations & Start Dev Servers

```bash
npm run db:migrate
npm run dev
```

- Client dev server: `http://localhost:5173`
- Server API & Socket.IO: `http://localhost:4000`

### 3. Typecheck, Build & Tests

```bash
npm run typecheck
npm run test
npm run build
```

---

## Testing Inside Google Meet via Cloudflare Tunnel

Google Meet requires all add-on URIs (`sidePanelUri`, `mainStageUri`) to be served over **HTTPS** with valid TLS certificates. For local development against live Google Meet:

1. Start SilentMic locally (`npm run dev`, client on port `5173`).
2. Expose port `5173` (which already proxies `/api` and `/socket.io` to `localhost:4000` via Vite):
   ```bash
   cloudflared tunnel --url http://localhost:5173
   ```
3. Copy the generated `https://<random>.trycloudflare.com` URL.
4. Update `VITE_PUBLIC_JOIN_BASE_URL` in `.env` to that HTTPS URL (so QR codes work from mobile phones over 4G!) and restart `npm run dev`.
5. Use `https://<random>.trycloudflare.com/meet/side-panel` and `https://<random>.trycloudflare.com/meet/main-stage` in your Google Meet Add-on manifest.

---

## Google Cloud Console Setup (Meet Add-ons SDK)

1. **Create a Google Cloud Project**
   - Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (e.g., `silentmic-prod`).
   - Note your **Project Number** from the Cloud Console Dashboard and set it as `VITE_GOOGLE_CLOUD_PROJECT_NUMBER`.
2. **Enable Required APIs**
   - Enable **Google Workspace Add-ons API** (`workspaceaddons.googleapis.com`) and **Google Meet REST API** (`meet.googleapis.com`).
3. **Configure OAuth Consent Screen**
   - Navigate to **APIs & Services → OAuth consent screen**.
   - Choose **Internal** (for college Google Workspace domain testing) or **External** (add test users while in Testing status).
   - Add your app name (`SilentMic`), support email, and authorized domain.
4. **Configure Google Workspace Add-on Deployment**
   - Open **Google Workspace Add-ons → Create / Configure** (or deploy via `gcloud workspace-add-ons deployments`).
   - Use the provided [`meet-addon-manifest.json`](./meet-addon-manifest.json) as your template, replacing `https://your-domain.example.com` with your HTTPS production or Cloudflare Tunnel URL:
     - `sidePanelUri`: `https://<your-domain>/meet/side-panel`
     - `mainStageUri`: `https://<your-domain>/meet/main-stage`
     - `addOnOrigins`: `["https://<your-domain>"]`
   - Note: Google Meet strictly requires HTTPS (`https://`) and matching `addOnOrigins` for iframe embedding.
5. **Install & Test in Google Meet**
   - Install the test deployment for your Google account, join a Google Meet call, open **Activities → Add-ons → SilentMic**, and click **Present Stage**.

---

## Production Deployment

### Option A: Google Cloud Run (Recommended for Meet Add-ons)
1. Provision managed **Cloud SQL (PostgreSQL)** and **Memorystore (Redis)**.
2. Build and deploy `server/Dockerfile` to Cloud Run with `--session-affinity` (or WebSocket support enabled), setting `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `CORS_ORIGIN`, and `PUBLIC_CLIENT_URL`.
3. Deploy `client/Dockerfile` to Cloud Run (or deploy `client/` to Vercel with `VITE_API_URL` and `VITE_SOCKET_URL` pointing to the Cloud Run backend URL).

### Option B: Render + Vercel
1. **Backend (`server/`) on Render**:
   - Create a **Web Service** rooted at `server/` (or using `server/Dockerfile`), attach a Render PostgreSQL database and optional Render Key Value (Redis).
   - Health check path: `/healthz`.
2. **Frontend (`client/`) on Vercel**:
   - Import the repository with root directory `client/`, build command `npm run build`, output directory `dist`.
   - Set `VITE_API_URL`, `VITE_SOCKET_URL`, `VITE_PUBLIC_JOIN_BASE_URL`, and `VITE_GOOGLE_CLOUD_PROJECT_NUMBER`.
   - Add a `vercel.json` rewrite `/(.*) -> /index.html` for SPA client routing (`/join/:roomCode`, `/meet/side-panel`, `/meet/main-stage`).
