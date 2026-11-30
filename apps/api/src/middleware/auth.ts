import type { PreferredLang, UserRole, UserStatus } from '@bing/shared';
import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config.js';
import type { AppDatabase } from '../db/client.js';
import { collectorProfiles, users } from '../db/schema.js';
import { verifyAccessJwt } from '../lib/crypto.js';
import { AppError } from '../lib/errors.js';

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  preferredLang: PreferredLang;
  status: UserStatus;
}

declare module 'fastify' {
  interface FastifyRequest {
    authUser: AuthenticatedUser | null;
  }
}

export function createAuthGuards(db: AppDatabase, config: AppConfig) {
  async function requireAuth(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError(401, 'UNAUTHORIZED', 'Missing or malformed Bearer access token');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Missing Bearer access token');
    }

    let claims;
    try {
      claims = await verifyAccessJwt(token, config.JWT_SECRET);
    } catch {
      throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid or expired');
    }

    const [userRow] = await db
      .select({
        id: users.id,
        role: users.role,
        preferredLang: users.preferredLang,
        status: users.status,
      })
      .from(users)
      .where(eq(users.id, claims.sub))
      .limit(1);

    if (!userRow) {
      throw new AppError(401, 'UNAUTHORIZED', 'Account no longer exists');
    }
    if (userRow.status === 'SUSPENDED') {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Account has been suspended');
    }

    request.authUser = {
      id: userRow.id,
      role: userRow.role,
      preferredLang: userRow.preferredLang,
      status: userRow.status,
    };
  }

  function requireRole(...allowedRoles: UserRole[]) {
    return async function roleGuard(
      request: FastifyRequest,
      reply: FastifyReply,
    ): Promise<void> {
      if (!request.authUser) {
        await requireAuth(request, reply);
      }
      if (!request.authUser || !allowedRoles.includes(request.authUser.role)) {
        throw new AppError(403, 'FORBIDDEN', 'Insufficient permissions for this resource');
      }
    };
  }

  async function requireApprovedCollector(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    if (!request.authUser) {
      await requireAuth(request, reply);
    }
    if (!request.authUser || request.authUser.role !== 'COLLECTOR') {
      throw new AppError(403, 'FORBIDDEN', 'Collector role required');
    }

    const [profile] = await db
      .select({
        verificationStatus: collectorProfiles.verificationStatus,
      })
      .from(collectorProfiles)
      .where(eq(collectorProfiles.userId, request.authUser.id))
      .limit(1);

    if (!profile) {
      throw new AppError(403, 'COLLECTOR_PROFILE_MISSING', 'Collector profile is not initialized');
    }
    if (profile.verificationStatus === 'PENDING') {
      throw new AppError(
        403,
        'COLLECTOR_NOT_APPROVED',
        'Collector verification is pending administrator approval',
      );
    }
    if (profile.verificationStatus === 'SUSPENDED') {
      throw new AppError(
        403,
        'COLLECTOR_SUSPENDED',
        'Collector account is suspended and cannot access operational jobs',
      );
    }
  }

  return {
    requireAuth,
    requireRole,
    requireApprovedCollector,
  };
}
