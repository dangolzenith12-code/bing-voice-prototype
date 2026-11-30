import {
  CreateAddressSchema,
  UpdateAddressSchema,
  UpdateResidentProfileSchema,
} from '@bing/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../../config.js';
import type { AppDatabase } from '../../db/client.js';
import { addresses, residentProfiles, users } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { createAuthGuards } from '../../middleware/auth.js';

const AddressIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export async function registerResidentRoutes(
  app: FastifyInstance,
  deps: { db: AppDatabase; config: AppConfig },
): Promise<void> {
  const { requireRole } = createAuthGuards(deps.db, deps.config);
  const onlyResident = requireRole('RESIDENT');

  app.get('/resident/profile', { preHandler: [onlyResident] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const [profile] = await deps.db
      .select({
        userId: residentProfiles.userId,
        fullName: residentProfiles.fullName,
        householdSize: residentProfiles.householdSize,
        defaultAddressId: residentProfiles.defaultAddressId,
        preferredLang: users.preferredLang,
        email: users.email,
        phone: users.phone,
        updatedAt: residentProfiles.updatedAt,
      })
      .from(residentProfiles)
      .innerJoin(users, eq(users.id, residentProfiles.userId))
      .where(eq(residentProfiles.userId, userId))
      .limit(1);

    if (!profile) {
      throw new AppError(404, 'PROFILE_NOT_FOUND', 'Resident profile not found');
    }
    return reply.status(200).send({ profile });
  });

  app.patch('/resident/profile', { preHandler: [onlyResident] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const input = UpdateResidentProfileSchema.parse(request.body);
    const now = new Date();

    await deps.db.transaction(async (tx) => {
      if (input.preferredLang !== undefined) {
        await tx
          .update(users)
          .set({ preferredLang: input.preferredLang, updatedAt: now })
          .where(eq(users.id, userId));
      }

      if (input.fullName !== undefined || input.householdSize !== undefined) {
        await tx
          .update(residentProfiles)
          .set({
            ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
            ...(input.householdSize !== undefined ? { householdSize: input.householdSize } : {}),
            updatedAt: now,
          })
          .where(eq(residentProfiles.userId, userId));
      }
    });

    const [profile] = await deps.db
      .select({
        userId: residentProfiles.userId,
        fullName: residentProfiles.fullName,
        householdSize: residentProfiles.householdSize,
        defaultAddressId: residentProfiles.defaultAddressId,
        preferredLang: users.preferredLang,
        updatedAt: residentProfiles.updatedAt,
      })
      .from(residentProfiles)
      .innerJoin(users, eq(users.id, residentProfiles.userId))
      .where(eq(residentProfiles.userId, userId))
      .limit(1);

    return reply.status(200).send({ profile });
  });

  app.get('/resident/addresses', { preHandler: [onlyResident] }, async (request, reply) => {
    const rows = await deps.db
      .select()
      .from(addresses)
      .where(and(eq(addresses.residentId, request.authUser!.id), isNull(addresses.deletedAt)))
      .orderBy(desc(addresses.isDefault), desc(addresses.createdAt));

    return reply.status(200).send({ addresses: rows });
  });

  app.post('/resident/addresses', { preHandler: [onlyResident] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const input = CreateAddressSchema.parse(request.body);

    const created = await deps.db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: addresses.id })
        .from(addresses)
        .where(and(eq(addresses.residentId, userId), isNull(addresses.deletedAt)));

      const makeDefault = input.isDefault === true || existing.length === 0;
      if (makeDefault) {
        await tx
          .update(addresses)
          .set({ isDefault: false })
          .where(and(eq(addresses.residentId, userId), isNull(addresses.deletedAt)));
      }

      const [inserted] = await tx
        .insert(addresses)
        .values({
          residentId: userId,
          label: input.label,
          flatOrHouse: input.flatOrHouse,
          streetLine: input.streetLine,
          wardOrArea: input.wardOrArea,
          landmark: input.landmark ?? null,
          city: input.city,
          pincode: input.pincode,
          lat: input.lat ?? null,
          lng: input.lng ?? null,
          isDefault: makeDefault,
        })
        .returning();

      if (!inserted) {
        throw new Error('Failed to create address');
      }

      if (makeDefault) {
        await tx
          .update(residentProfiles)
          .set({ defaultAddressId: inserted.id, updatedAt: new Date() })
          .where(eq(residentProfiles.userId, userId));
      }

      return inserted;
    });

    return reply.status(201).send({ address: created });
  });

  app.patch('/resident/addresses/:id', { preHandler: [onlyResident] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const { id } = AddressIdParamsSchema.parse(request.params);
    const input = UpdateAddressSchema.parse(request.body);

    const updated = await deps.db.transaction(async (tx) => {
      const [owned] = await tx
        .select()
        .from(addresses)
        .where(and(eq(addresses.id, id), eq(addresses.residentId, userId), isNull(addresses.deletedAt)))
        .limit(1);

      if (!owned) {
        throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found');
      }

      if (input.isDefault === true) {
        await tx
          .update(addresses)
          .set({ isDefault: false })
          .where(and(eq(addresses.residentId, userId), isNull(addresses.deletedAt)));
      }

      const [row] = await tx
        .update(addresses)
        .set({
          ...(input.label !== undefined ? { label: input.label } : {}),
          ...(input.flatOrHouse !== undefined ? { flatOrHouse: input.flatOrHouse } : {}),
          ...(input.streetLine !== undefined ? { streetLine: input.streetLine } : {}),
          ...(input.wardOrArea !== undefined ? { wardOrArea: input.wardOrArea } : {}),
          ...(input.landmark !== undefined ? { landmark: input.landmark } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.pincode !== undefined ? { pincode: input.pincode } : {}),
          ...(input.lat !== undefined ? { lat: input.lat } : {}),
          ...(input.lng !== undefined ? { lng: input.lng } : {}),
          ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        })
        .where(and(eq(addresses.id, id), eq(addresses.residentId, userId)))
        .returning();

      if (input.isDefault === true && row) {
        await tx
          .update(residentProfiles)
          .set({ defaultAddressId: row.id, updatedAt: new Date() })
          .where(eq(residentProfiles.userId, userId));
      }

      return row;
    });

    return reply.status(200).send({ address: updated });
  });

  app.delete('/resident/addresses/:id', { preHandler: [onlyResident] }, async (request, reply) => {
    const userId = request.authUser!.id;
    const { id } = AddressIdParamsSchema.parse(request.params);
    const now = new Date();

    await deps.db.transaction(async (tx) => {
      const deleted = await tx
        .update(addresses)
        .set({ deletedAt: now, isDefault: false })
        .where(and(eq(addresses.id, id), eq(addresses.residentId, userId), isNull(addresses.deletedAt)))
        .returning({ id: addresses.id });

      if (deleted.length === 0) {
        throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Address not found');
      }

      await tx
        .update(residentProfiles)
        .set({ defaultAddressId: null, updatedAt: now })
        .where(
          and(
            eq(residentProfiles.userId, userId),
            eq(residentProfiles.defaultAddressId, id),
          ),
        );
    });

    return reply.status(200).send({ deleted: true });
  });
}
