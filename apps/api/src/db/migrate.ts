import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadWorkspaceEnv } from '../config.js';
import { createDb, createDbPool } from './client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function runMigrations(databaseUrl: string, maxRetries = 10): Promise<void> {
  const migrationsFolder = path.resolve(__dirname, '../../drizzle');
  let attempt = 0;
  while (true) {
    attempt++;
    const pool = createDbPool(databaseUrl);
    const db = createDb(pool);
    try {
      await migrate(db, { migrationsFolder });
      await pool.end();
      return;
    } catch (err) {
      await pool.end().catch(() => {});
      if (attempt >= maxRetries) {
        throw err;
      }
      console.log(
        `Database not yet ready for migrations (attempt ${attempt}/${maxRetries}). Retrying in 2s...`,
      );
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

async function main(): Promise<void> {
  loadWorkspaceEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required to run migrations');
  }
  await runMigrations(databaseUrl);
  console.log('Drizzle migrations applied successfully.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  });
}
