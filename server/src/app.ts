import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { isOriginAllowed } from './config/env.js';
import { ensureMigrated } from './db/index.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { globalApiLimiter } from './middleware/rateLimit.js';
import { healthRouter } from './routes/health.js';
import { pollsRouter } from './routes/polls.js';
import { questionsRouter } from './routes/questions.js';
import { sessionsRouter } from './routes/sessions.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      // Allow Google Meet iframe embedding for Meet routes if served together
      frameguard: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '256kb' }));

  // Health & keep-alive endpoints stay outside rate limiting & migration middleware
  app.use(healthRouter);

  // Ensure PostgreSQL schema is initialized on serverless cold starts
  app.use(async (_req, _res, next) => {
    try {
      await ensureMigrated();
      next();
    } catch (err) {
      next(err);
    }
  });

  app.use(globalApiLimiter);

  app.use('/api/sessions', sessionsRouter);
  app.use('/api', questionsRouter);
  app.use('/api', pollsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const defaultApp = createApp();
export default defaultApp;
