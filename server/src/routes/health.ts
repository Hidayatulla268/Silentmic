import { Router } from 'express';
import { checkDatabaseHealth } from '../db/index.js';
import { isRedisHealthy } from '../realtime/socketServer.js';

export const healthRouter = Router();

// Root readiness probe (required by Hugging Face Docker Spaces on port 7860)
healthRouter.get('/', (_req, res) => {
  res.status(200).json({
    ok: true,
    service: 'silentmic-server',
    health: '/health',
    ping: '/ping',
  });
});

// Lightweight keep-alive endpoint (does NOT query Neon DB so free DB compute isn't burned)
healthRouter.get('/ping', (_req, res) => {
  res.status(200).json({
    ok: true,
    service: 'silentmic-server',
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

healthRouter.get(['/health', '/healthz'], async (_req, res) => {
  const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
  const usingLocalDefaultDb = /@(localhost|127\.0\.0\.1)(:|\/)/i.test(
    process.env.DATABASE_URL || 'postgresql://localhost:5432',
  );
  if (isVercel && usingLocalDefaultDb) {
    res.status(503).json({
      status: 'misconfigured',
      service: 'silentmic-server',
      message: 'DATABASE_URL environment variable is not configured in Vercel.',
      checks: { postgres: 'unconfigured', redis: 'disabled' },
    });
    return;
  }

  const dbOk = await checkDatabaseHealth();
  const redisStatus = isRedisHealthy();

  const healthy = dbOk && (redisStatus === null || redisStatus === true);

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    service: 'silentmic-server',
    timestamp: new Date().toISOString(),
    checks: {
      postgres: dbOk ? 'up' : 'down',
      redis: redisStatus === null ? 'disabled' : redisStatus ? 'up' : 'down',
    },
  });
});
