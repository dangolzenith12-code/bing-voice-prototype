import {
  COLLECTOR_VERIFICATION_STATUSES,
  UpdateCollectorVerificationSchema,
} from '@bing/shared';
import { desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../../config.js';
import type { AppDatabase } from '../../db/client.js';
import { adminAuditLogs, collectorProfiles, users } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { createAuthGuards } from '../../middleware/auth.js';

const CollectorListQuerySchema = z.object({
  verificationStatus: z.enum(COLLECTOR_VERIFICATION_STATUSES).optional(),
});

const CollectorIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export async function registerAdminRoutes(
  app: FastifyInstance,
  deps: { db: AppDatabase; config: AppConfig },
): Promise<void> {
  const { requireRole } = createAuthGuards(deps.db, deps.config);
  const onlyAdmin = requireRole('ADMIN');

  app.get('/admin/collectors', { preHandler: [onlyAdmin] }, async (request, reply) => {
    const query = CollectorListQuerySchema.parse(request.query);
    const baseQuery = deps.db
      .select({
        userId: collectorProfiles.userId,
        email: users.email,
        phone: users.phone,
        userStatus: users.status,
        fullName: collectorProfiles.fullName,
        vehicleType: collectorProfiles.vehicleType,
        vehicleNumber: collectorProfiles.vehicleNumber,
        identityDocType: collectorProfiles.identityDocType,
        identityDocLast4: collectorProfiles.identityDocLast4,
        verificationStatus: collectorProfiles.verificationStatus,
        verifiedByAdminId: collectorProfiles.verifiedByAdminId,
        verifiedAt: collectorProfiles.verifiedAt,
        availabilityStatus: collectorProfiles.availabilityStatus,
        serviceWards: collectorProfiles.serviceWards,
        createdAt: users.createdAt,
      })
      .from(collectorProfiles)
      .innerJoin(users, eq(users.id, collectorProfiles.userId));

    const rows = query.verificationStatus
      ? await baseQuery
          .where(eq(collectorProfiles.verificationStatus, query.verificationStatus))
          .orderBy(desc(users.createdAt))
      : await baseQuery.orderBy(desc(users.createdAt));

    return reply.status(200).send({ collectors: rows });
  });

  app.patch(
    '/admin/collectors/:id/verification',
    { preHandler: [onlyAdmin] },
    async (request, reply) => {
      const { id } = CollectorIdParamsSchema.parse(request.params);
      const input = UpdateCollectorVerificationSchema.parse(request.body);
      const adminUserId = request.authUser!.id;
      const now = new Date();

      const updatedCollector = await deps.db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(collectorProfiles)
          .where(eq(collectorProfiles.userId, id))
          .limit(1);

        if (!existing) {
          throw new AppError(404, 'COLLECTOR_NOT_FOUND', 'Collector account not found');
        }

        const [updated] = await tx
          .update(collectorProfiles)
          .set({
            verificationStatus: input.verificationStatus,
            verifiedByAdminId: adminUserId,
            verifiedAt: now,
            ...(input.verificationStatus === 'SUSPENDED'
              ? { availabilityStatus: 'OFFLINE', shiftLat: null, shiftLng: null }
              : {}),
            updatedAt: now,
          })
          .where(eq(collectorProfiles.userId, id))
          .returning();

        await tx.insert(adminAuditLogs).values({
          adminUserId,
          action:
            input.verificationStatus === 'APPROVED'
              ? 'COLLECTOR_APPROVED'
              : 'COLLECTOR_SUSPENDED',
          targetType: 'COLLECTOR',
          targetId: id,
          reason: input.reason ?? null,
          metadata: {
            previousStatus: existing.verificationStatus,
            newStatus: input.verificationStatus,
          },
        });

        return updated;
      });

      return reply.status(200).send({ collector: updatedCollector });
    },
  );

  app.get('/admin/audit-logs', { preHandler: [onlyAdmin] }, async (_request, reply) => {
    const logs = await deps.db
      .select()
      .from(adminAuditLogs)
      .orderBy(desc(adminAuditLogs.createdAt))
      .limit(100);

    return reply.status(200).send({ auditLogs: logs });
  });
}
