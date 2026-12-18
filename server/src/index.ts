import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { ensureMigrated, pool } from './db/index.js';
import { closeSocketServer, initSocketServer } from './realtime/socketServer.js';

const app = createApp();
const httpServer = http.createServer(app);

let socketInitPromise: Promise<void> | null = null;

function ensureSocketInitialized(): Promise<void> {
  if (!socketInitPromise) {
    socketInitPromise = initSocketServer(httpServer).then(() => undefined);
  }
  return socketInitPromise;
}

async function bootstrap(): Promise<void> {
  try {
    await ensureMigrated();
    console.log('✅ PostgreSQL schema verified / migrated.');
  } catch (err) {
    console.error('❌ Database migration failed on startup:', err);
    process.exit(1);
  }

  await ensureSocketInitialized();

  httpServer.listen(env.PORT, env.HOST, () => {
    console.log(`🎙️ SilentMic API & Socket.IO listening on http://${env.HOST}:${env.PORT}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`\nReceived ${signal}, shutting down SilentMic gracefully...`);
    await closeSocketServer();
    httpServer.close(async () => {
      await pool.end();
      console.log('👋 Shutdown complete.');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

if (process.env.VERCEL !== '1') {
  void bootstrap();
} else {
  void ensureSocketInitialized().catch((err) => {
    console.error('❌ Socket.IO initialization error on Vercel:', err);
  });
}

export default app;
export { app, httpServer };
