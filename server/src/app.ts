import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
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
        if (!origin) {
          return callback(null, true);
        }
        if (env.corsOrigins.includes('*') || env.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        // Allow localhost / Cloudflare tunnel previews in development
        if (
          env.NODE_ENV === 'development' &&
          (/^https?:\/\/localhost(:\d+)?$/.test(origin) ||
            /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(origin))
        ) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '256kb' }));
  app.use(globalApiLimiter);

  app.use(healthRouter);
  app.use('/api/sessions', sessionsRouter);
  app.use('/api', questionsRouter);
  app.use('/api', pollsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
