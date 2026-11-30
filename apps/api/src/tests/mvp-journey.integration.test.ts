import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { seedMvpDemoAccounts } from '../cli/seed-mvp.js';
import { loadConfig, type AppConfig } from '../config.js';
import { createDb, createDbPool, type AppDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import {
  bookings,
  bookingStatusHistory,
  collectionRecords,
  collectorProfiles,
  users,
} from '../db/schema.js';
import { hashPassword } from '../lib/crypto.js';

const TEST_DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://bing:bing_dev_password@127.0.0.1:5432/bing_dev';

function createTestConfig(): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '4002',
    DATABASE_URL: TEST_DATABASE_URL,
    CORS_ORIGIN: 'http://127.0.0.1:5173',
    JWT_SECRET: `test-mvp-secret-${crypto.randomBytes(24).toString('hex')}`,
    JWT_ACCESS_TTL: '15m',
    REFRESH_TOKEN_TTL_DAYS: '14',
    RATE_LIMIT_MAX: '500',
    STT_PROVIDER: 'mock',
    NLU_PROVIDER: 'mock',
    NOTIFICATION_ADAPTER: 'devlog',
  });
}

describe('One-Hour MVP End-to-End Acceptance Journey (PostgreSQL)', () => {
  const runSuffix = crypto.randomUUID().slice(0, 8);
  const cleanupBookingIds: string[] = [];
  const cleanupUserIds: string[] = [];

  let pool: ReturnType<typeof createDbPool>;
  let db: AppDatabase;
  let app: FastifyInstance;

  let collector2Id = '';
  let collector2Token = '';
  let otherResidentToken = '';

  before(async () => {
    await runMigrations(TEST_DATABASE_URL);
    pool = createDbPool(TEST_DATABASE_URL);
    db = createDb(pool);
    await seedMvpDemoAccounts(db);

    // Seed an ephemeral second APPROVED collector + second RESIDENT to test concurrency & isolation
    const pwHash = await hashPassword('TestUser123!');
    const [col2User] = await db
      .insert(users)
      .values({
        email: `col2-${runSuffix}@bing.local`,
        passwordHash: pwHash,
        role: 'COLLECTOR',
        preferredLang: 'en',
        status: 'ACTIVE',
      })
      .returning();
    collector2Id = col2User!.id;
    cleanupUserIds.push(collector2Id);

    await db.insert(collectorProfiles).values({
      userId: collector2Id,
      fullName: 'Second Collector',
      vehicleType: 'Tipper',
      vehicleNumber: 'KA05XY9999',
      identityDocType: 'DL',
      identityDocLast4: '9999',
      verificationStatus: 'APPROVED',
      availabilityStatus: 'ONLINE',
      serviceWards: ['Indiranagar'],
    });

    app = await buildApp({
      config: createTestConfig(),
      db,
      logger: false,
    });

    const col2Login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: `col2-${runSuffix}@bing.local`, password: 'TestUser123!' },
    });
    assert.equal(col2Login.statusCode, 200);
    collector2Token = col2Login.json().accessToken;

    const res2Reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/resident',
      payload: {
        email: `other-res-${runSuffix}@bing.local`,
        password: 'TestUser123!',
        fullName: 'Other Resident',
      },
    });
    assert.equal(res2Reg.statusCode, 201);
    otherResidentToken = res2Reg.json().accessToken;
    cleanupUserIds.push(res2Reg.json().user.id);
  });

  after(async () => {
    if (cleanupBookingIds.length > 0) {
      await db.delete(bookings).where(inArray(bookings.id, cleanupBookingIds));
    }
    if (cleanupUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, cleanupUserIds));
    }
    await app.close();
    await pool.end();
  });

  it('completes Resident -> PostgreSQL -> Collector Accept -> COLLECTED -> Resident verification and enforces locks & isolation', async () => {
    // 1. Log in as seeded Resident
    const resLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: 'resident@bing.local',
        password: 'ResidentDemo123!',
      },
    });
    assert.equal(resLogin.statusCode, 200);
    const residentToken = resLogin.json().accessToken as string;

    // 2. Create pickup request
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${residentToken}` },
      payload: {
        address: {
          label: 'Home',
          flatOrHouse: 'Flat 204',
          streetLine: '12th Main Road',
          wardOrArea: 'Indiranagar',
          city: 'Bengaluru',
          pincode: '560038',
        },
        wetBags: 2,
        dryBags: 1,
        otherBags: 0,
        scheduledDate: '2026-12-01',
        slotLabel: 'Evening (6:00 PM - 8:00 PM)',
        notes: 'Keep by gate',
      },
    });
    assert.equal(createRes.statusCode, 201);
    const bookingId = createRes.json().booking.id as string;
    cleanupBookingIds.push(bookingId);
    assert.equal(createRes.json().booking.status, 'CONFIRMED');

    // 3. Confirm directly in PostgreSQL
    const [pgBooking] = await db
      .select()
      .from(bookings)
      .where(eq(bookings.id, bookingId))
      .limit(1);
    assert.ok(pgBooking);
    assert.equal(pgBooking.status, 'CONFIRMED');
    assert.equal(pgBooking.wetBags, 2);
    assert.equal(pgBooking.dryBags, 1);

    // Other resident cannot access this booking
    const otherResRead = await app.inject({
      method: 'GET',
      url: `/api/v1/bookings/${bookingId}`,
      headers: { authorization: `Bearer ${otherResidentToken}` },
    });
    assert.equal(otherResRead.statusCode, 404);

    // Resident cannot accept own booking via collector endpoint
    const residentAcceptAttempt = await app.inject({
      method: 'POST',
      url: `/api/v1/collector/jobs/${bookingId}/accept`,
      headers: { authorization: `Bearer ${residentToken}` },
    });
    assert.equal(residentAcceptAttempt.statusCode, 403);

    // 4. Log in as seeded Collector
    const colLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: 'collector@bing.local',
        password: 'CollectorDemo123!',
      },
    });
    assert.equal(colLogin.statusCode, 200);
    const collectorToken = colLogin.json().accessToken as string;

    // 5. Collector sees request & opens details
    const queueRes = await app.inject({
      method: 'GET',
      url: '/api/v1/collector/jobs',
      headers: { authorization: `Bearer ${collectorToken}` },
    });
    assert.equal(queueRes.statusCode, 200);
    assert.ok(
      (queueRes.json().availableJobs as Array<{ id: string }>).some((j) => j.id === bookingId),
    );

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/collector/jobs/${bookingId}`,
      headers: { authorization: `Bearer ${collectorToken}` },
    });
    assert.equal(detailRes.statusCode, 200);
    assert.equal(detailRes.json().job.address.pincode, '560038');

    // Collector cannot create a resident booking
    const colCreateAttempt = await app.inject({
      method: 'POST',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${collectorToken}` },
      payload: {
        address: {
          flatOrHouse: '1',
          streetLine: 'Street',
          wardOrArea: 'Indiranagar',
          pincode: '560038',
        },
        wetBags: 1,
        scheduledDate: '2026-12-01',
        slotLabel: 'Evening',
      },
    });
    assert.equal(colCreateAttempt.statusCode, 403);

    // 6. Concurrent accept test between demo Collector and Collector 2 -> strictly 1 succeeds, 1 gets 409
    const [r1, r2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/v1/collector/jobs/${bookingId}/accept`,
        headers: { authorization: `Bearer ${collectorToken}` },
      }),
      app.inject({
        method: 'POST',
        url: `/api/v1/collector/jobs/${bookingId}/accept`,
        headers: { authorization: `Bearer ${collector2Token}` },
      }),
    ]);

    const sorted = [r1, r2].sort((a, b) => a.statusCode - b.statusCode);
    assert.equal(sorted[0]!.statusCode, 200);
    assert.equal(sorted[1]!.statusCode, 409);
    assert.equal(sorted[1]!.json().error.code, 'JOB_ALREADY_CLAIMED');

    // Identify winning collector token for subsequent updates
    const winnerIsDemo = r1.statusCode === 200;
    const winnerToken = winnerIsDemo ? collectorToken : collector2Token;
    const loserToken = winnerIsDemo ? collector2Token : collectorToken;

    // Non-assigned collector cannot see or update the already-claimed job
    const loserDetail = await app.inject({
      method: 'GET',
      url: `/api/v1/collector/jobs/${bookingId}`,
      headers: { authorization: `Bearer ${loserToken}` },
    });
    assert.equal(loserDetail.statusCode, 404);

    const loserUpdate = await app.inject({
      method: 'PATCH',
      url: `/api/v1/collector/jobs/${bookingId}/status`,
      headers: { authorization: `Bearer ${loserToken}` },
      payload: { status: 'ON_THE_WAY' },
    });
    assert.equal(loserUpdate.statusCode, 403);
    assert.equal(loserUpdate.json().error.code, 'NOT_ASSIGNED_COLLECTOR');

    // 7. Invalid status skip (ACCEPTED -> COLLECTED) is blocked
    const skipRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/collector/jobs/${bookingId}/status`,
      headers: { authorization: `Bearer ${winnerToken}` },
      payload: { status: 'COLLECTED' },
    });
    assert.equal(skipRes.statusCode, 409);
    assert.equal(skipRes.json().error.code, 'INVALID_STATUS_TRANSITION');

    // 8. Valid progression: ACCEPTED -> ON_THE_WAY -> ARRIVED -> COLLECTED
    for (const nextStatus of ['ON_THE_WAY', 'ARRIVED', 'COLLECTED'] as const) {
      const stepRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/collector/jobs/${bookingId}/status`,
        headers: { authorization: `Bearer ${winnerToken}` },
        payload: { status: nextStatus },
      });
      assert.equal(stepRes.statusCode, 200);
      assert.equal(stepRes.json().job.status, nextStatus);
    }

    // Verify PostgreSQL audit history & collection record
    const historyRows = await db
      .select()
      .from(bookingStatusHistory)
      .where(eq(bookingStatusHistory.bookingId, bookingId));
    assert.deepEqual(
      historyRows.map((h) => h.toStatus).sort(),
      ['ACCEPTED', 'ARRIVED', 'COLLECTED', 'CONFIRMED', 'ON_THE_WAY'],
    );

    const [recordRow] = await db
      .select()
      .from(collectionRecords)
      .where(eq(collectionRecords.bookingId, bookingId))
      .limit(1);
    assert.ok(recordRow);
    assert.equal(recordRow.outcome, 'COLLECTED');

    // 9. Log back in as Resident & verify COLLECTED status is visible
    const resRelogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        identifier: 'resident@bing.local',
        password: 'ResidentDemo123!',
      },
    });
    assert.equal(resRelogin.statusCode, 200);

    const resBookings = await app.inject({
      method: 'GET',
      url: '/api/v1/bookings',
      headers: { authorization: `Bearer ${resRelogin.json().accessToken}` },
    });
    assert.equal(resBookings.statusCode, 200);
    const updatedBooking = (resBookings.json().bookings as Array<{ id: string; status: string }>).find(
      (b) => b.id === bookingId,
    );
    assert.ok(updatedBooking);
    assert.equal(updatedBooking.status, 'COLLECTED');
  });
});
