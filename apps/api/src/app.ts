import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyInstance } from 'fastify';
import type { AppConfig } from './config.js';
import type { AppDatabase } from './db/client.js';
import { registerErrorHandler } from './lib/errors.js';
import { registerAdminRoutes } from './modules/admin/routes.js';
import { registerAssistantRoutes } from './modules/assistant/routes.js';
import { registerAuthRoutes } from './modules/auth/routes.js';
import { registerBookingRoutes } from './modules/bookings/routes.js';
import { registerCollectorRoutes } from './modules/collectors/routes.js';
import { registerResidentRoutes } from './modules/residents/routes.js';
import { createProviders, type ProviderRegistry } from './providers/registry.js';

export interface BuildAppOptions {
  config: AppConfig;
  db: AppDatabase;
  providers?: Partial<ProviderRegistry>;
  logger?: boolean;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { config, db } = options;
  const providers = createProviders(config, options.providers);

  const app = Fastify({
    trustProxy: true,
    logger:
      options.logger === false
        ? false
        : {
            level: config.NODE_ENV === 'production' ? 'info' : 'debug',
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                'res.headers["set-cookie"]',
              ],
              censor: '[REDACTED]',
            },
          },
  });

  app.decorateRequest('authUser', null);

  const allowedOrigins = config.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin) {
        cb(null, true);
        return;
      }
      if (allowedOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      if (
        config.NODE_ENV !== 'production' &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      ) {
        cb(null, true);
        return;
      }
      cb(new Error('Origin not allowed by CORS'), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  });

  await app.register(cookie);

  await app.register(rateLimit, {
    max: config.RATE_LIMIT_MAX,
    timeWindow: '1 minute',
  });

  app.setErrorHandler(registerErrorHandler);

  const healthHandler = async () => {
    await db.execute(sql`SELECT 1`);
    return {
      status: 'ok',
      database: 'ok',
      providers: {
        stt: { name: providers.stt.name, isMock: providers.stt.isMock },
        nlu: { name: providers.nlu.name, isMock: providers.nlu.isMock },
        notifications: {
          name: providers.notifications.name,
          isDevOnly: providers.notifications.isDevOnly,
        },
      },
    };
  };

  app.get('/healthz', healthHandler);
  app.get('/api/v1/healthz', healthHandler);

  await app.register(
    async (v1) => {
      await registerAuthRoutes(v1, {
        db,
        config,
        notifications: providers.notifications,
      });
      await registerResidentRoutes(v1, { db, config });
      await registerAssistantRoutes(v1, { db, config, nlu: providers.nlu });
      await registerBookingRoutes(v1, { db, config });
      await registerCollectorRoutes(v1, { db, config });
      await registerAdminRoutes(v1, { db, config });
    },
    { prefix: '/api/v1' },
  );

  return app;
}
