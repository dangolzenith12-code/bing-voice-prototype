import {
  LoginSchema,
  PasswordResetConfirmSchema,
  PasswordResetRequestSchema,
  RegisterCollectorSchema,
  RegisterResidentSchema,
  type NotificationAdapter,
} from '@bing/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../../config.js';
import type { AppDatabase } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { createAuthGuards } from '../../middleware/auth.js';
import { AuthService } from './service.js';

export const REFRESH_COOKIE_NAME = 'bing_refresh_token';

function isLocalLoopbackOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function assertCookieRequestOrigin(
  request: FastifyRequest,
  allowedOrigins: string[],
  nodeEnv: AppConfig['NODE_ENV'],
): void {
  const originHeader = request.headers.origin;
  if (!originHeader) {
    return;
  }
  if (allowedOrigins.includes(originHeader)) {
    return;
  }
  if (nodeEnv !== 'production' && isLocalLoopbackOrigin(originHeader)) {
    return;
  }
  throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'Cross-origin cookie request rejected');
}

function setRefreshCookie(reply: FastifyReply, refreshToken: string, config: AppConfig): void {
  const isProd = config.NODE_ENV === 'production';
  reply.setCookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    path: '/api/v1/auth',
    maxAge: config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60,
  });
}

function clearRefreshCookie(reply: FastifyReply, config: AppConfig): void {
  const isProd = config.NODE_ENV === 'production';
  reply.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    path: '/api/v1/auth',
  });
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  deps: { db: AppDatabase; config: AppConfig; notifications: NotificationAdapter },
): Promise<void> {
  const service = new AuthService(deps.db, deps.config, deps.notifications);
  const { requireAuth } = createAuthGuards(deps.db, deps.config);
  const allowedOrigins = deps.config.CORS_ORIGIN.split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  app.post('/auth/register/resident', async (request, reply) => {
    if (!deps.config.PUBLIC_REGISTRATION_ENABLED) {
      throw new AppError(
        403,
        'REGISTRATION_DISABLED',
        'Public registration is disabled on this demo instance; please use a demo account.',
      );
    }
    const input = RegisterResidentSchema.parse(request.body);
    const result = await service.registerResident(input, request.headers['user-agent']);
    setRefreshCookie(reply, result.refreshToken, deps.config);
    return reply.status(201).send({
      accessToken: result.accessToken,
      user: result.user,
    });
  });

  app.post('/auth/register/collector', async (request, reply) => {
    if (!deps.config.PUBLIC_REGISTRATION_ENABLED) {
      throw new AppError(
        403,
        'REGISTRATION_DISABLED',
        'Public collector registration is disabled on this demo instance; please use the demo collector account.',
      );
    }
    const input = RegisterCollectorSchema.parse(request.body);
    const result = await service.registerCollector(input, request.headers['user-agent']);
    setRefreshCookie(reply, result.refreshToken, deps.config);
    return reply.status(201).send({
      accessToken: result.accessToken,
      user: result.user,
    });
  });

  app.post(
    '/auth/login',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const input = LoginSchema.parse(request.body);
      const result = await service.login(input, request.headers['user-agent']);
      setRefreshCookie(reply, result.refreshToken, deps.config);
      return reply.status(200).send({
        accessToken: result.accessToken,
        user: result.user,
      });
    },
  );

  app.post('/auth/refresh', async (request, reply) => {
    assertCookieRequestOrigin(request, allowedOrigins, deps.config.NODE_ENV);
    const rawRefresh = request.cookies[REFRESH_COOKIE_NAME];
    if (!rawRefresh) {
      throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh session cookie is missing');
    }
    try {
      const result = await service.refresh(rawRefresh, request.headers['user-agent']);
      setRefreshCookie(reply, result.refreshToken, deps.config);
      return reply.status(200).send({
        accessToken: result.accessToken,
        user: result.user,
      });
    } catch (err) {
      clearRefreshCookie(reply, deps.config);
      throw err;
    }
  });

  app.post('/auth/logout', async (request, reply) => {
    assertCookieRequestOrigin(request, allowedOrigins, deps.config.NODE_ENV);
    const rawRefresh = request.cookies[REFRESH_COOKIE_NAME];
    await service.logout(rawRefresh);
    clearRefreshCookie(reply, deps.config);
    return reply.status(200).send({ ok: true });
  });

  app.post('/auth/password-reset/request', async (request, reply) => {
    const input = PasswordResetRequestSchema.parse(request.body);
    await service.requestPasswordReset(input.identifier);
    return reply.status(200).send({
      accepted: true,
      message: 'If a matching account exists, password reset instructions were queued.',
    });
  });

  app.post('/auth/password-reset/confirm', async (request, reply) => {
    const input = PasswordResetConfirmSchema.parse(request.body);
    await service.confirmPasswordReset(input.token, input.newPassword);
    clearRefreshCookie(reply, deps.config);
    return reply.status(200).send({ ok: true });
  });

  app.get('/auth/me', { preHandler: [requireAuth] }, async (request, reply) => {
    const user = await service.buildUserDto(request.authUser!.id);
    return reply.status(200).send({ user });
  });
}
