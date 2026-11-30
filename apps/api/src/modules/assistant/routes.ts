import { AssistantMessageInputSchema, type NluProvider } from '@bing/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../../config.js';
import type { AppDatabase } from '../../db/client.js';
import { AppError } from '../../lib/errors.js';
import { createAuthGuards } from '../../middleware/auth.js';
import { AssistantService } from './service.js';

const DraftIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export async function registerAssistantRoutes(
  app: FastifyInstance,
  deps: { db: AppDatabase; config: AppConfig; nlu: NluProvider },
): Promise<void> {
  const { requireRole, requireApprovedCollector } = createAuthGuards(deps.db, deps.config);
  const onlyResident = requireRole('RESIDENT');
  const residentOrCollector = requireRole('RESIDENT', 'COLLECTOR');
  const service = new AssistantService(deps.db, deps.nlu);

  app.get('/assistant/state', { preHandler: [residentOrCollector] }, async (request, reply) => {
    if (request.authUser!.role === 'COLLECTOR') {
      await requireApprovedCollector(request, reply);
      const state = await service.getCollectorState(request.authUser!.id);
      return reply.status(200).send(state);
    }
    const state = await service.getState(request.authUser!.id);
    return reply.status(200).send(state);
  });

  app.post(
    '/assistant/message',
    {
      preHandler: [residentOrCollector],
      config: { rateLimit: { max: 40, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
    const input = AssistantMessageInputSchema.parse(request.body);
    if (request.authUser!.role === 'COLLECTOR') {
      await requireApprovedCollector(request, reply);
      const result = await service.handleCollectorMessage(
        request.authUser!.id,
        request.authUser!.preferredLang,
        input,
      );
      return reply.status(200).send(result);
    }
    if (request.authUser!.role !== 'RESIDENT') {
      throw new AppError(403, 'FORBIDDEN', 'Role not supported by assistant');
    }
    const result = await service.handleMessage(
      request.authUser!.id,
      request.authUser!.preferredLang,
      input,
    );
    return reply.status(200).send(result);
  });

  app.delete('/assistant/session', { preHandler: [residentOrCollector] }, async (request, reply) => {
    if (request.authUser!.role === 'COLLECTOR') {
      await requireApprovedCollector(request, reply);
      await service.clearCollectorSession(request.authUser!.id);
      return reply.status(200).send({ cleared: true });
    }
    await service.clearSession(request.authUser!.id);
    return reply.status(200).send({ cleared: true });
  });

  app.post('/pickup-drafts/:id/confirm', { preHandler: [onlyResident] }, async (request, reply) => {
    const { id } = DraftIdParamsSchema.parse(request.params);
    const booking = await service.confirmDraft(request.authUser!.id, id);
    return reply.status(201).send({ booking });
  });

  app.delete('/pickup-drafts/:id', { preHandler: [onlyResident] }, async (request, reply) => {
    const { id } = DraftIdParamsSchema.parse(request.params);
    await service.discardDraft(request.authUser!.id, id);
    return reply.status(200).send({ abandoned: true });
  });
}
