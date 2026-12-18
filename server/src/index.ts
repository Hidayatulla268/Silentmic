import http from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool, runMigrations } from './db/index.js';
import { closeSocketServer, initSocketServer } from './realtime/socketServer.js';

async function bootstrap(): Promise<void> {
  try {
    await runMigrations();
    console.log('✅ PostgreSQL schema verified / migrated.');
  } catch (err) {
    console.error('❌ Database migration failed on startup:', err);
    process.exit(1);
  }

  const app = createApp();
  const httpServer = http.createServer(app);

  await initSocketServer(httpServer);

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

void bootstrap();
