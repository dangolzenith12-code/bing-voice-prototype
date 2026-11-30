import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb, createDbPool } from './db/client.js';

async function start(): Promise<void> {
  const config = loadConfig();
  const pool = createDbPool(config.DATABASE_URL);
  const db = createDb(pool);

  const app = await buildApp({ config, db });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Shutting down API server');
    await app.close();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await app.listen({ host: config.HOST, port: config.PORT });
}

start().catch((err) => {
  console.error('Failed to start API server:', err);
  process.exit(1);
});
