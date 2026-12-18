import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { env } from '../config/env.js';
import * as schema from './schema.js';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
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
    throw new Error('Could not locate drizzle/0000_initial.sql migration file');
  }

  await pool.query(sqlContent);
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
