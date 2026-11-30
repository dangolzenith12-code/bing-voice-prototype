import type { BookingDto, CollectorProgressStatus } from '@bing/shared';
import { and, desc, eq, isNull, or } from 'drizzle-orm';
import type { AppDatabase } from '../../db/client.js';
import {
  addresses,
  bookings,
  bookingStatusHistory,
  collectionRecords,
  collectorAssignments,
  collectorProfiles,
  residentProfiles,
} from '../../db/schema.js';
import { AppError, isPgUniqueViolation } from '../../lib/errors.js';

const ALLOWED_NEXT_STATUS: Record<string, CollectorProgressStatus> = {
  ACCEPTED: 'ON_THE_WAY',
  ON_THE_WAY: 'ARRIVED',
  ARRIVED: 'COLLECTED',
};

function mapCollectorRow(row: {
  booking: typeof bookings.$inferSelect;
  address: typeof addresses.$inferSelect;
  residentName: string | null;
  collectorName: string | null;
  collectorVehicle: string | null;
}): BookingDto {
  return {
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
  };
}

export async function listCollectorQueues(
  db: AppDatabase,
  collectorId: string,
): Promise<{ availableJobs: BookingDto[]; assignedJobs: BookingDto[] }> {
  const availableRows = await db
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
    .where(and(eq(bookings.status, 'CONFIRMED'), isNull(bookings.assignedCollectorId)))
    .orderBy(desc(bookings.createdAt));

  const assignedRows = await db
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
    .where(eq(bookings.assignedCollectorId, collectorId))
    .orderBy(desc(bookings.updatedAt));

  return {
    availableJobs: availableRows.map(mapCollectorRow),
    assignedJobs: assignedRows.map(mapCollectorRow),
  };
}

export async function fetchCollectorJobById(
  db: AppDatabase,
  bookingId: string,
  collectorId: string,
): Promise<BookingDto | null> {
  const [row] = await db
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
    .where(
      and(
        eq(bookings.id, bookingId),
        or(
          and(eq(bookings.status, 'CONFIRMED'), isNull(bookings.assignedCollectorId)),
          eq(bookings.assignedCollectorId, collectorId),
        ),
      ),
    )
    .limit(1);

  return row ? mapCollectorRow(row) : null;
}

export async function acceptCollectorJobTx(
  db: AppDatabase,
  bookingId: string,
  collectorId: string,
): Promise<BookingDto> {
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      const [lockedBooking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .for('update');

      if (!lockedBooking) {
        throw new AppError(404, 'JOB_NOT_FOUND', 'Pickup request not found');
      }

      if (lockedBooking.status !== 'CONFIRMED' || lockedBooking.assignedCollectorId !== null) {
        throw new AppError(
          409,
          'JOB_ALREADY_CLAIMED',
          'This pickup request has already been accepted by another collector',
        );
      }

      await tx.insert(collectorAssignments).values({
        bookingId: lockedBooking.id,
        collectorId,
        waveNumber: 1,
        status: 'ACCEPTED',
        offeredAt: now,
        expiresAt: new Date(now.getTime() + 5 * 60 * 1000),
        respondedAt: now,
      });

      await tx
        .update(bookings)
        .set({
          status: 'ACCEPTED',
          dispatchState: 'ASSIGNED',
          assignedCollectorId: collectorId,
          version: lockedBooking.version + 1,
          updatedAt: now,
        })
        .where(eq(bookings.id, lockedBooking.id));

      await tx.insert(bookingStatusHistory).values({
        bookingId: lockedBooking.id,
        fromStatus: lockedBooking.status,
        toStatus: 'ACCEPTED',
        actorUserId: collectorId,
        actorRole: 'COLLECTOR',
        note: 'Collector accepted pickup request',
      });

      await tx
        .update(collectorProfiles)
        .set({ lastAssignedAt: now, updatedAt: now })
        .where(eq(collectorProfiles.userId, collectorId));
    });
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      throw new AppError(
        409,
        'JOB_ALREADY_CLAIMED',
        'This pickup request has already been accepted by another collector',
      );
    }
    throw err;
  }

  const job = await fetchCollectorJobById(db, bookingId, collectorId);
  if (!job) {
    throw new AppError(404, 'JOB_NOT_FOUND', 'Accepted pickup request could not be loaded');
  }
  return job;
}

export async function advanceCollectorJobStatusTx(
  db: AppDatabase,
  bookingId: string,
  collectorId: string,
  nextStatus: CollectorProgressStatus,
  notes?: string,
): Promise<BookingDto> {
  const now = new Date();
  await db.transaction(async (tx) => {
    const [lockedBooking] = await tx
      .select()
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .for('update');

    if (!lockedBooking) {
      throw new AppError(404, 'JOB_NOT_FOUND', 'Pickup request not found');
    }

    if (lockedBooking.assignedCollectorId !== collectorId) {
      throw new AppError(
        403,
        'NOT_ASSIGNED_COLLECTOR',
        'Only the assigned collector may update this pickup status',
      );
    }

    const expectedNext = ALLOWED_NEXT_STATUS[lockedBooking.status];
    if (!expectedNext || expectedNext !== nextStatus) {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `Cannot transition booking from ${lockedBooking.status} to ${nextStatus}`,
      );
    }

    await tx
      .update(bookings)
      .set({
        status: nextStatus,
        ...(nextStatus === 'COLLECTED' ? { dispatchState: 'CLOSED' as const } : {}),
        version: lockedBooking.version + 1,
        updatedAt: now,
      })
      .where(eq(bookings.id, lockedBooking.id));

    await tx.insert(bookingStatusHistory).values({
      bookingId: lockedBooking.id,
      fromStatus: lockedBooking.status,
      toStatus: nextStatus,
      actorUserId: collectorId,
      actorRole: 'COLLECTOR',
      note: notes ?? `Collector marked pickup as ${nextStatus}`,
    });

    if (nextStatus === 'COLLECTED') {
      await tx
        .update(collectorAssignments)
        .set({ status: 'COMPLETED' })
        .where(
          and(
            eq(collectorAssignments.bookingId, lockedBooking.id),
            eq(collectorAssignments.collectorId, collectorId),
            eq(collectorAssignments.status, 'ACCEPTED'),
          ),
        );

      await tx.insert(collectionRecords).values({
        bookingId: lockedBooking.id,
        collectorId,
        actualWetBags: lockedBooking.wetBags,
        actualDryBags: lockedBooking.dryBags,
        actualOtherBags: lockedBooking.otherBags,
        outcome: 'COLLECTED',
        collectorNotes: notes ?? null,
        recordedAt: now,
      });
    }
  });

  const job = await fetchCollectorJobById(db, bookingId, collectorId);
  if (!job) {
    throw new AppError(404, 'JOB_NOT_FOUND', 'Updated pickup request could not be loaded');
  }
  return job;
}
