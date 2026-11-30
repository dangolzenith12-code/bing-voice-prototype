import { CreateBookingSchema, type BookingDto } from '@bing/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../../config.js';
import type { AppDatabase } from '../../db/client.js';
import {
  addresses,
  bookings,
  bookingStatusHistory,
  collectorProfiles,
  residentProfiles,
} from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { createAuthGuards } from '../../middleware/auth.js';

const BookingIdParamsSchema = z.object({
  id: z.string().uuid(),
});

function buildSlotRange(
  scheduledDate: string,
  slotLabel: string,
  slotStartAt?: string,
  slotEndAt?: string,
): { start: Date; end: Date } {
  if (slotStartAt && slotEndAt) {
    return { start: new Date(slotStartAt), end: new Date(slotEndAt) };
  }
  const lower = slotLabel.toLowerCase();
  let startHour = 9;
  let endHour = 11;
  if (lower.includes('morning')) {
    startHour = 8;
    endHour = 10;
  } else if (lower.includes('afternoon') || lower.includes('midday')) {
    startHour = 13;
    endHour = 15;
  } else if (lower.includes('evening')) {
    startHour = 18;
    endHour = 20;
  }
  const startIso = `${scheduledDate}T${String(startHour).padStart(2, '0')}:00:00+05:30`;
  const endIso = `${scheduledDate}T${String(endHour).padStart(2, '0')}:00:00+05:30`;
  return { start: new Date(startIso), end: new Date(endIso) };
}

export async function queryBookingsForResident(
  db: AppDatabase,
  residentId: string,
  bookingId?: string,
): Promise<BookingDto[]> {
  const condition = bookingId
    ? and(eq(bookings.residentId, residentId), eq(bookings.id, bookingId))
    : eq(bookings.residentId, residentId);

  const rows = await db
    .select({
      booking: bookings,
      address: addresses,
      residentName: residentProfiles.fullName,
      collectorName: collectorProfiles.fullName,
      collectorVehicle: collectorProfiles.vehicleNumber,
    })
    .from(bookings)
    .innerJoin(addresses, eq(addresses.id, bookings.addressId))
    .leftJoin(residentProfiles, eq(residentProfiles.userId, bookings.residentId))
    .leftJoin(collectorProfiles, eq(collectorProfiles.userId, bookings.assignedCollectorId))
    .where(condition)
    .orderBy(desc(bookings.createdAt));

  return rows.map((row) => ({
    id: row.booking.id,
    residentId: row.booking.residentId,
    residentName: row.residentName ?? null,
    assignedCollectorId: row.booking.assignedCollectorId,
    assignedCollectorName: row.collectorName ?? null,
    assignedCollectorVehicle: row.collectorVehicle ?? null,
    status: row.booking.status,
    dispatchState: row.booking.dispatchState,
    wetBags: row.booking.wetBags,
    dryBags: row.booking.dryBags,
    otherBags: row.booking.otherBags,
    scheduledDate: row.booking.scheduledDate,
    slotLabel: row.booking.slotLabel,
    slotStartAt: row.booking.slotStartAt.toISOString(),
    slotEndAt: row.booking.slotEndAt.toISOString(),
    notes: row.booking.notes,
    confirmedAt: row.booking.confirmedAt.toISOString(),
    createdAt: row.booking.createdAt.toISOString(),
    updatedAt: row.booking.updatedAt.toISOString(),
    address: {
      id: row.address.id,
      label: row.address.label,
      flatOrHouse: row.address.flatOrHouse,
      streetLine: row.address.streetLine,
      wardOrArea: row.address.wardOrArea,
      landmark: row.address.landmark,
      city: row.address.city,
      pincode: row.address.pincode,
    },
  }));
}

export async function registerBookingRoutes(
  app: FastifyInstance,
  deps: { db: AppDatabase; config: AppConfig },
): Promise<void> {
  const { requireRole } = createAuthGuards(deps.db, deps.config);
  const onlyResident = requireRole('RESIDENT');

  app.post('/bookings', { preHandler: [onlyResident] }, async (request, reply) => {
    const residentId = request.authUser!.id;
    const input = CreateBookingSchema.parse(request.body);
    const { start, end } = buildSlotRange(
      input.scheduledDate,
      input.slotLabel,
      input.slotStartAt,
      input.slotEndAt,
    );
    const now = new Date();

    const createdBookingId = await deps.db.transaction(async (tx) => {
      let resolvedAddressId = input.addressId ?? '';

      if (input.addressId) {
        const [ownedAddress] = await tx
          .select({ id: addresses.id })
          .from(addresses)
          .where(
            and(
              eq(addresses.id, input.addressId),
              eq(addresses.residentId, residentId),
              isNull(addresses.deletedAt),
            ),
          )
          .limit(1);

        if (!ownedAddress) {
          throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Pickup address not found');
        }
        resolvedAddressId = ownedAddress.id;
      } else if (input.address) {
        const [insertedAddr] = await tx
          .insert(addresses)
          .values({
            residentId,
            label: input.address.label,
            flatOrHouse: input.address.flatOrHouse,
            streetLine: input.address.streetLine,
            wardOrArea: input.address.wardOrArea,
            landmark: input.address.landmark ?? null,
            city: input.address.city,
            pincode: input.address.pincode,
            isDefault: false,
          })
          .returning({ id: addresses.id });

        if (!insertedAddr) {
          throw new Error('Failed to persist pickup address');
        }
        resolvedAddressId = insertedAddr.id;
      }

      const [insertedBooking] = await tx
        .insert(bookings)
        .values({
          residentId,
          addressId: resolvedAddressId,
          status: 'CONFIRMED',
          dispatchState: 'PENDING_DISPATCH',
          wetBags: input.wetBags,
          dryBags: input.dryBags,
          otherBags: input.otherBags,
          scheduledDate: input.scheduledDate,
          slotStartAt: start,
          slotEndAt: end,
          slotLabel: input.slotLabel,
          notes: input.notes ?? null,
          sourceChannel: 'UI',
          sourceLang: request.authUser!.preferredLang,
          confirmedAt: now,
        })
        .returning({ id: bookings.id });

      if (!insertedBooking) {
        throw new Error('Failed to persist booking');
      }

      await tx.insert(bookingStatusHistory).values({
        bookingId: insertedBooking.id,
        fromStatus: null,
        toStatus: 'CONFIRMED',
        actorUserId: residentId,
        actorRole: 'RESIDENT',
        note: 'Booking submitted and confirmed by resident',
      });

      return insertedBooking.id;
    });

    const [booking] = await queryBookingsForResident(deps.db, residentId, createdBookingId);
    return reply.status(201).send({ booking });
  });

  app.get('/bookings', { preHandler: [onlyResident] }, async (request, reply) => {
    const items = await queryBookingsForResident(deps.db, request.authUser!.id);
    return reply.status(200).send({ bookings: items });
  });

  app.get('/bookings/:id', { preHandler: [onlyResident] }, async (request, reply) => {
    const { id } = BookingIdParamsSchema.parse(request.params);
    const [booking] = await queryBookingsForResident(deps.db, request.authUser!.id, id);
    if (!booking) {
      throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
    }
    return reply.status(200).send({ booking });
  });
}
