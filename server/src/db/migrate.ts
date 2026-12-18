import { pool, runMigrations } from './index.js';

async function main(): Promise<void> {
  console.log('Running SilentMic database migrations...');
  await runMigrations();
  console.log('Migrations applied successfully.');
  await pool.end();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
