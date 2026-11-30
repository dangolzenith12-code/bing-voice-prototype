import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

export function loadWorkspaceEnv(): void {
  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
  ];
  for (const envPath of candidates) {
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath });
    }
  }
}

const ConfigSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required and must point to PostgreSQL')
    .refine(
      (url) => url.startsWith('postgres://') || url.startsWith('postgresql://'),
      'DATABASE_URL must be a PostgreSQL connection string (SQLite is not permitted)',
    ),
  CORS_ORIGIN: z.string().default('http://127.0.0.1:5173,http://localhost:5173'),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be set via environment and be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  RATE_LIMIT_MAX: z.coerce.number().int().min(10).default(120),
  ALLOW_DEMO_SEED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),
  PUBLIC_REGISTRATION_ENABLED: z.enum(['true', 'false']).optional(),
  STT_PROVIDER: z.enum(['mock']).default('mock'),
  NLU_PROVIDER: z.enum(['local-rule', 'mock']).default('local-rule'),
  NOTIFICATION_ADAPTER: z.enum(['devlog']).default('devlog'),
});

export type AppConfig = Omit<
  z.infer<typeof ConfigSchema>,
  'HOST' | 'PUBLIC_REGISTRATION_ENABLED' | 'COOKIE_SECURE' | 'COOKIE_SAME_SITE'
> & {
  HOST: string;
  PUBLIC_REGISTRATION_ENABLED: boolean;
  COOKIE_SECURE: boolean;
  COOKIE_SAME_SITE: 'lax' | 'strict' | 'none';
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  loadWorkspaceEnv();
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid application configuration: ${issues}`);
  }
  const data = parsed.data;
  const host = data.HOST ?? (data.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');
  const publicRegistrationEnabled =
    data.PUBLIC_REGISTRATION_ENABLED !== undefined
      ? data.PUBLIC_REGISTRATION_ENABLED === 'true'
      : data.NODE_ENV !== 'production';

  const cookieSecure =
    data.COOKIE_SECURE !== undefined
      ? data.COOKIE_SECURE === 'true'
      : data.NODE_ENV === 'production';
  const cookieSameSite: 'lax' | 'strict' | 'none' =
    data.COOKIE_SAME_SITE ?? (cookieSecure ? 'none' : 'lax');

  if (data.NODE_ENV === 'production') {
    const origins = data.CORS_ORIGIN.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (origins.length === 0 || origins.includes('*')) {
      throw new Error('In production, CORS_ORIGIN must list explicit frontend origins (not *)');
    }
  }

  return {
    ...data,
    HOST: host,
    PUBLIC_REGISTRATION_ENABLED: publicRegistrationEnabled,
    COOKIE_SECURE: cookieSecure,
    COOKIE_SAME_SITE: cookieSameSite,
  };
}
