import dotenv from 'dotenv';
import path from 'node:path';
import { z } from 'zod';

dotenv.config();
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Default 8080 for Google Cloud Run portability; Render injects PORT automatically
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://silentmic:silentmic_dev_password@localhost:5432/silentmic'),
  DATABASE_SSL: z.enum(['true', 'false']).optional(),
  REDIS_URL: z.string().optional().default(''),
  JWT_SECRET: z
    .string()
    .min(16, 'JWT_SECRET must be at least 16 characters')
    .default('silentmic-dev-only-jwt-secret-change-me'),
  JWT_EXPIRES_IN: z.string().default('12h'),
  CORS_ORIGIN: z
    .string()
    .default('http://localhost:5173,http://localhost:3000,https://meet.google.com'),
  PUBLIC_CLIENT_URL: z.string().default('http://localhost:5173'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(120),
  QUESTION_COOLDOWN_DEFAULT_SEC: z.coerce.number().int().min(0).max(300).default(10),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const parsedData = parsed.data;

const corsOrigins = parsedData.CORS_ORIGIN.split(',')
  .map((origin) => origin.trim().replace(/\/$/, ''))
  .filter(Boolean);

function matchOriginPattern(pattern: string, origin: string): boolean {
  if (pattern === '*') return true;
  if (pattern === origin) return true;
  if (pattern.includes('*')) {
    const escaped = pattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '[a-zA-Z0-9-]+');
    return new RegExp(`^${escaped}$`).test(origin);
  }
  return false;
}

export function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return true;
  const normalized = origin.replace(/\/$/, '');

  if (corsOrigins.some((pattern) => matchOriginPattern(pattern, normalized))) {
    return true;
  }

  // Allow Vercel deployment / preview hostnames automatically when running on Vercel
  const vercelHosts = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
  ]
    .filter(Boolean)
    .map((host) => `https://${String(host).replace(/^https?:\/\//, '')}`);
  if (vercelHosts.includes(normalized)) {
    return true;
  }

  // Always allow Google Meet host origins for the Add-on iframe
  if (
    normalized === 'https://meet.google.com' ||
    /^https:\/\/[a-z0-9-]+\.meet\.google\.com$/.test(normalized)
  ) {
    return true;
  }

  if (
    parsedData.NODE_ENV === 'development' &&
    (/^https?:\/\/localhost(:\d+)?$/.test(normalized) ||
      /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(normalized))
  ) {
    return true;
  }

  return false;
}

export const env = {
  ...parsedData,
  corsOrigins,
};
