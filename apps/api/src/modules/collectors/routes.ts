import { UpdateCollectorJobStatusSchema } from '@bing/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../../config.js';
import type { AppDatabase } from '../../db/client.js';
import { collectorProfiles, users } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { createAuthGuards } from '../../middleware/auth.js';
import {
  acceptCollectorJobTx,
  advanceCollectorJobStatusTx,
  fetchCollectorJobById,
  listCollectorQueues,
} from './service.js';

const JobIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export async function registerCollectorRoutes(
  app: FastifyInstance,
  deps: { db: AppDatabase; config: AppConfig },
): Promise<void> {
  const { requireRole, requireApprovedCollector } = createAuthGuards(deps.db, deps.config);
  const onlyCollector = requireRole('COLLECTOR');

  app.get('/collector/profile', { preHandler: [onlyCollector] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const [profile] = await deps.db
      .select({
        userId: collectorProfiles.userId,
        fullName: collectorProfiles.fullName,
        vehicleType: collectorProfiles.vehicleType,
        vehicleNumber: collectorProfiles.vehicleNumber,
        verificationStatus: collectorProfiles.verificationStatus,
        availabilityStatus: collectorProfiles.availabilityStatus,
        serviceWards: collectorProfiles.serviceWards,
        verifiedAt: collectorProfiles.verifiedAt,
        preferredLang: users.preferredLang,
      })
      .from(collectorProfiles)
      .innerJoin(users, eq(users.id, collectorProfiles.userId))
      .where(eq(collectorProfiles.userId, userId))
      .limit(1);

    if (!profile) {
      throw new AppError(404, 'COLLECTOR_PROFILE_NOT_FOUND', 'Collector profile not found');
    }

    return reply.status(200).send({ profile });
  });

  app.get(
    '/collector/jobs',
    { preHandler: [onlyCollector, requireApprovedCollector] },
    async (request, reply) => {
      const collectorId = request.authUser!.id;
      const { availableJobs, assignedJobs } = await listCollectorQueues(deps.db, collectorId);

      return reply.status(200).send({
        collectorId,
        verificationStatus: 'APPROVED',
        availableJobs,
        assignedJobs,
        jobs: [...assignedJobs, ...availableJobs],
      });
    },
  );

  app.get(
    '/collector/jobs/:id',
    { preHandler: [onlyCollector, requireApprovedCollector] },
    async (request, reply) => {
      const { id } = JobIdParamsSchema.parse(request.params);
      const job = await fetchCollectorJobById(deps.db, id, request.authUser!.id);
      if (!job) {
        throw new AppError(404, 'JOB_NOT_FOUND', 'Pickup request not found or not accessible');
      }
      return reply.status(200).send({ job });
    },
  );

  app.post(
    '/collector/jobs/:id/accept',
    { preHandler: [onlyCollector, requireApprovedCollector] },
    async (request, reply) => {
      const { id } = JobIdParamsSchema.parse(request.params);
      const job = await acceptCollectorJobTx(deps.db, id, request.authUser!.id);
      return reply.status(200).send({ job });
    },
  );

  app.patch(
    '/collector/jobs/:id/status',
    { preHandler: [onlyCollector, requireApprovedCollector] },
    async (request, reply) => {
      const { id } = JobIdParamsSchema.parse(request.params);
      const input = UpdateCollectorJobStatusSchema.parse(request.body);
      const job = await advanceCollectorJobStatusTx(
        deps.db,
        id,
        request.authUser!.id,
        input.status,
        input.notes,
      );
      return reply.status(200).send({ job });
    },
  );
}
