import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { env } from '../config/env.js';
import { INITIAL_SCHEMA_SQL } from './initialSql.js';
import * as schema from './schema.js';

const isLocalDatabase = /@(localhost|127\.0\.0\.1|postgres)(:|\/)/i.test(env.DATABASE_URL);
const useSsl =
  env.DATABASE_SSL === 'true' ||
  (env.DATABASE_SSL !== 'false' &&
    !isLocalDatabase &&
    (/sslmode=(require|verify-ca|verify-full)|neon\.tech|render\.com/i.test(env.DATABASE_URL) ||
      env.NODE_ENV === 'production'));

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30_000,
  // Neon free tier cold starts can take ~2-5s on first wake-up
  connectionTimeoutMillis: 15_000,
});

pool.on('error', (err) => {
  console.error('[PostgreSQL Pool Error]', err);
});

export const db = drizzle(pool, { schema });

export async function runMigrations(): Promise<void> {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, '../../drizzle/0000_initial.sql'),
    path.resolve(process.cwd(), 'drizzle/0000_initial.sql'),
    path.resolve(process.cwd(), 'server/drizzle/0000_initial.sql'),
  ];

  let sqlContent: string | null = null;
  for (const candidate of candidates) {
    try {
      sqlContent = await fs.readFile(candidate, 'utf8');
      break;
    } catch {
      // try next path
    }
  }

  if (!sqlContent) {
    sqlContent = INITIAL_SCHEMA_SQL;
  }

  await pool.query(sqlContent);
}

let migrationPromise: Promise<void> | null = null;

/**
 * Runs migrations at most once per server instance (safe for serverless cold starts).
 */
export function ensureMigrated(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = runMigrations().catch((err) => {
      migrationPromise = null;
      throw err;
    });
  }
  return migrationPromise;
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
