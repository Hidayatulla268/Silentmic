# SilentMic Architecture & API Overview

## Real-Time Data Flow

1. **Host Side Panel (`/meet/side-panel`)** initializes `@googleworkspace/meet-addons` (`meet.addon.createAddonSession` -> `createSidePanelClient()`).
2. The side panel calls `POST /api/sessions/meet` with `meetingId` to create or resume a live session. The server returns the `session` record and a room-scoped **Host JWT** (`role: 'host'`).
3. When the host clicks **Present Stage**, `sidePanelClient.startActivity()` opens `/meet/main-stage?room=CODE` on the shared Meet stage (projected onto the auditorium screen).
4. **Students** scan the stage QR code to open `/join/:roomCode` (zero-login PWA). A persistent UUID stored in `localStorage` (`silentmic_device_uuid_v1`) is hashed server-side (`SHA-256`) and enforced via PostgreSQL unique constraints (`upvotes_question_device_uidx`, `poll_responses_poll_device_uidx`).
5. **Socket.IO Room-Scoped Namespaces (`/room:{roomCode}`)** push approved questions, upvotes, pinned stage spotlights, settings changes, and live polls in sub-second real time. Host moderation queues (`pending` and `flagged` questions) are isolated in a JWT-authenticated `host:{roomCode}` room inside the namespace.
6. **Horizontal Scaling**: Setting `REDIS_URL` enables `@socket.io/redis-adapter` so multiple Node.js backend replicas stay synchronized across thousands of concurrent student connections.

## REST API Endpoints

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/healthz` | Public | Postgres & Redis readiness probe |
| `POST` | `/api/sessions/meet` | Public | Create or resume session by `meetingId` |
| `GET` | `/api/sessions/:roomCode` | Public | Get session metadata, settings, metrics, join URL |
| `PATCH` | `/api/sessions/:roomCode/settings` | Host JWT | Update moderation, anonymity, slow mode, lock |
| `POST` | `/api/sessions/:roomCode/end` | Host JWT | End live session & close active polls |
| `GET` | `/api/sessions/:roomCode/export?format=csv\|json` | Host JWT | Export Q&A, upvotes, and poll analytics |
| `GET` | `/api/sessions/:roomCode/questions` | Public / Host JWT | List questions (hosts also see `pending`/`hidden`) |
| `POST` | `/api/sessions/:roomCode/questions` | Public + Device ID | Submit a question (validated, filtered, slow-mode checked) |
| `POST` | `/api/questions/:id/upvote` | Public + Device ID | Atomic upvote toggle (1 per device) |
| `PATCH` | `/api/sessions/:roomCode/questions/:id/moderate` | Host JWT | Approve, hide, pin to stage, or mark answered |
| `GET` | `/api/sessions/:roomCode/polls` | Public | List polls with aggregated option counts |
| `POST` | `/api/sessions/:roomCode/polls` | Host JWT | Create and push a live MCQ or short-text poll |
| `POST` | `/api/polls/:id/respond` | Public + Device ID | Submit 1 vote or text response per device |
| `POST` | `/api/sessions/:roomCode/polls/:id/close` | Host JWT | Close an active poll |
