---
title: SilentMic API
emoji: 🎙️
colorFrom: indigo
colorTo: purple
sdk: docker
app_port: 7860
pinned: false
---

# SilentMic Backend (Hugging Face Docker Space)

Real-time Express + Socket.IO + PostgreSQL backend for the **SilentMic** Google Meet Add-on.

## Required Space Secrets / Variables
- `DATABASE_URL` (Neon PostgreSQL connection string with `?sslmode=require`)
- `DATABASE_SSL` = `true`
- `JWT_SECRET` (random 32+ char string)
- `CORS_ORIGIN` = `https://<your-vercel-app>.vercel.app,https://*.vercel.app,https://meet.google.com`
- `PUBLIC_CLIENT_URL` = `https://<your-vercel-app>.vercel.app`
- `NODE_ENV` = `production`
