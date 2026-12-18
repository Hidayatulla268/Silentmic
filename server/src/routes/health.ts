import { Router } from 'express';
import { checkDatabaseHealth } from '../db/index.js';
import { isRedisHealthy } from '../realtime/socketServer.js';

export const healthRouter = Router();

healthRouter.get(['/health', '/healthz'], async (_req, res) => {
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
