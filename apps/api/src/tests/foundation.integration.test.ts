import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { NotificationAdapter, NotificationMessage } from '@bing/shared';
import { inArray } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../app.js';
import { bootstrapAdmin } from '../cli/seed-admin.js';
import { loadConfig, type AppConfig } from '../config.js';
import { createDb, createDbPool, type AppDatabase } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { adminAuditLogs, users } from '../db/schema.js';
import { REFRESH_COOKIE_NAME } from '../modules/auth/routes.js';

const TEST_DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://bing:bing_dev_password@127.0.0.1:5432/bing_dev';

function createTestConfig(): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '4001',
    DATABASE_URL: TEST_DATABASE_URL,
    CORS_ORIGIN: 'http://127.0.0.1:5173',
    JWT_SECRET: `test-secret-${crypto.randomBytes(24).toString('hex')}`,
    JWT_ACCESS_TTL: '15m',
    REFRESH_TOKEN_TTL_DAYS: '14',
    RATE_LIMIT_MAX: '500',
    STT_PROVIDER: 'mock',
    NLU_PROVIDER: 'mock',
    NOTIFICATION_ADAPTER: 'devlog',
  });
}

function extractRefreshCookie(setCookieHeader: string | string[] | undefined): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  for (const raw of list) {
    if (raw.startsWith(`${REFRESH_COOKIE_NAME}=`)) {
      return raw.slice(`${REFRESH_COOKIE_NAME}=`.length).split(';')[0] ?? '';
    }
  }
  return '';
}

describe('Milestone 2 Foundation PostgreSQL Integration Tests', () => {
  const runSuffix = crypto.randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const sentMessages: NotificationMessage[] = [];

  const spyNotifications: NotificationAdapter = {
    name: 'test-devlog-spy',
    isDevOnly: true,
    async send(message) {
      sentMessages.push(message);
      return {
        status: 'DEV_LOGGED',
        adapter: 'test-devlog-spy',
        isMockOrDev: true,
        providerRef: `spy-${sentMessages.length}`,
      };
    },
  };

  let pool: ReturnType<typeof createDbPool>;
  let db: AppDatabase;
  let app: FastifyInstance;

  let resident1Token = '';
  let resident1Id = '';
  let resident2Token = '';
  let collectorToken = '';
  let collectorId = '';
  let adminToken = '';
  let adminId = '';

  before(async () => {
    await runMigrations(TEST_DATABASE_URL);
    pool = createDbPool(TEST_DATABASE_URL);
    db = createDb(pool);
    app = await buildApp({
      config: createTestConfig(),
      db,
      logger: false,
      providers: { notifications: spyNotifications },
    });
  });

  after(async () => {
    if (createdUserIds.length > 0) {
      await db.delete(adminAuditLogs).where(inArray(adminAuditLogs.adminUserId, createdUserIds));
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await app.close();
    await pool.end();
  });

  it('rejects non-PostgreSQL config (never silently falls back to SQLite)', () => {
    assert.throws(() =>
      loadConfig({
        DATABASE_URL: 'sqlite://./dev.db',
        JWT_SECRET: 'a-very-long-secret-at-least-32-chars-ok',
      }),
    );
  });

  it('serves /healthz with live PostgreSQL check and mock provider flags', async () => {
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.status, 'ok');
    assert.equal(body.database, 'ok');
    assert.equal(body.providers.stt.isMock, true);
    assert.equal(body.providers.nlu.isMock, true);
    assert.equal(body.providers.notifications.isDevOnly, true);
  });

  it('registers resident, enforces unique identifier, and rotates refresh tokens with reuse revocation', async () => {
    const email = `res1-${runSuffix}@example.com`;
    const reg = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/resident',
      payload: {
        email,
        password: 'StrongPassword123!',
        fullName: 'Resident One',
        preferredLang: 'en',
      },
    });
    assert.equal(reg.statusCode, 201);
    const regJson = reg.json();
    resident1Id = regJson.user.id;
    resident1Token = regJson.accessToken;
    createdUserIds.push(resident1Id);
    assert.equal(regJson.user.role, 'RESIDENT');

    const cookie1 = extractRefreshCookie(reg.headers['set-cookie']);
    assert.ok(cookie1.length > 10);

    // Duplicate registration rejected
    const dup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/resident',
      payload: {
        email,
        password: 'StrongPassword123!',
        fullName: 'Resident Dup',
      },
    });
    assert.equal(dup.statusCode, 409);

    // Rotate refresh token once
    const refresh1 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: {
        cookie: `${REFRESH_COOKIE_NAME}=${cookie1}`,
      },
    });
    assert.equal(refresh1.statusCode, 200);
    const cookie2 = extractRefreshCookie(refresh1.headers['set-cookie']);
    assert.ok(cookie2.length > 10 && cookie2 !== cookie1);

    // Replaying cookie1 triggers reuse detection and revokes family
    const replay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: {
        cookie: `${REFRESH_COOKIE_NAME}=${cookie1}`,
      },
    });
    assert.equal(replay.statusCode, 401);
    assert.equal(replay.json().error.code, 'TOKEN_REUSE_DETECTED');

    // Newer sibling cookie2 in same family must also be revoked now
    const afterRevoke = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: {
        cookie: `${REFRESH_COOKIE_NAME}=${cookie2}`,
      },
    });
    assert.equal(afterRevoke.statusCode, 401);
  });

  it('supports password reset request + confirm and invalidates prior refresh tokens', async () => {
    const email = `res1-${runSuffix}@example.com`;
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: email, password: 'StrongPassword123!' },
    });
    assert.equal(loginRes.statusCode, 200);
    const activeRefreshCookie = extractRefreshCookie(loginRes.headers['set-cookie']);

    const reqReset = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/request',
      payload: { identifier: email },
    });
    assert.equal(reqReset.statusCode, 200);
    assert.equal(reqReset.json().accepted, true);

    const lastMsg = sentMessages.findLast((m) => m.eventType === 'auth.password_reset_requested');
    assert.ok(lastMsg);
    const match = /within 15 minutes:\s+(\S+)$/.exec(lastMsg.body);
    assert.ok(match?.[1]);
    const resetToken = match[1];

    const confirmRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password-reset/confirm',
      payload: { token: resetToken, newPassword: 'NewStrongPassword456!' },
    });
    assert.equal(confirmRes.statusCode, 200);

    // Old refresh cookie revoked by password reset
    const staleRefresh = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `${REFRESH_COOKIE_NAME}=${activeRefreshCookie}` },
    });
    assert.equal(staleRefresh.statusCode, 401);

    // Login with new password succeeds
    const relogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: email, password: 'NewStrongPassword456!' },
    });
    assert.equal(relogin.statusCode, 200);
    resident1Token = relogin.json().accessToken;
  });

  it('registers collector as PENDING and blocks operational jobs until Admin approves', async () => {
    const collectorEmail = `col-${runSuffix}@example.com`;
    const regCol = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/collector',
      payload: {
        email: collectorEmail,
        password: 'CollectorPass123!',
        fullName: 'Mahesh Collector',
        vehicleType: 'Mini Tipper',
        vehicleNumber: 'KA03MN4321',
        identityDocType: 'Aadhaar',
        identityDocLast4: '7788',
        serviceWards: ['Indiranagar', 'Domlur'],
        preferredLang: 'kn',
      },
    });
    assert.equal(regCol.statusCode, 201);
    const regColBody = regCol.json();
    collectorId = regColBody.user.id;
    collectorToken = regColBody.accessToken;
    createdUserIds.push(collectorId);
    assert.equal(regColBody.user.role, 'COLLECTOR');
    assert.equal(regColBody.user.collectorProfile.verificationStatus, 'PENDING');

    // Pending collector can view own profile
    const colProfile = await app.inject({
      method: 'GET',
      url: '/api/v1/collector/profile',
      headers: { authorization: `Bearer ${collectorToken}` },
    });
    assert.equal(colProfile.statusCode, 200);
    assert.equal(colProfile.json().profile.verificationStatus, 'PENDING');

    // Pending collector is blocked from operational jobs
    const blockedJobs = await app.inject({
      method: 'GET',
      url: '/api/v1/collector/jobs',
      headers: { authorization: `Bearer ${collectorToken}` },
    });
    assert.equal(blockedJobs.statusCode, 403);
    assert.equal(blockedJobs.json().error.code, 'COLLECTOR_NOT_APPROVED');

    // Resident cannot access collector or admin endpoints
    const resBlockedCol = await app.inject({
      method: 'GET',
      url: '/api/v1/collector/jobs',
      headers: { authorization: `Bearer ${resident1Token}` },
    });
    assert.equal(resBlockedCol.statusCode, 403);

    const resBlockedAdmin = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/collectors',
      headers: { authorization: `Bearer ${resident1Token}` },
    });
    assert.equal(resBlockedAdmin.statusCode, 403);

    // Bootstrap Admin securely via CLI helper & reject empty/non-admin overwrite
    await assert.rejects(() => bootstrapAdmin(db, { password: 'AdminPassword123!' }));
    await assert.rejects(() =>
      bootstrapAdmin(db, {
        email: `res1-${runSuffix}@example.com`,
        password: 'AdminPassword123!',
      }),
    );

    const adminEmail = `admin-${runSuffix}@example.com`;
    const seeded = await bootstrapAdmin(db, {
      email: adminEmail,
      password: 'AdminPassword123!',
    });
    assert.equal(seeded.created, true);
    adminId = seeded.userId;
    createdUserIds.push(adminId);

    // Idempotent repeat does not overwrite or error
    const seededRepeat = await bootstrapAdmin(db, {
      email: adminEmail,
      password: 'AdminPassword123!',
    });
    assert.equal(seededRepeat.created, false);
    assert.equal(seededRepeat.userId, adminId);

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: adminEmail, password: 'AdminPassword123!' },
    });
    assert.equal(adminLogin.statusCode, 200);
    adminToken = adminLogin.json().accessToken;
    assert.equal(adminLogin.json().user.role, 'ADMIN');

    // Admin approves collector
    const approveRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/collectors/${collectorId}/verification`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        verificationStatus: 'APPROVED',
        reason: 'Verified documents cleanly',
      },
    });
    assert.equal(approveRes.statusCode, 200);
    assert.equal(approveRes.json().collector.verificationStatus, 'APPROVED');

    // Approved collector can now access /collector/jobs
    const allowedJobs = await app.inject({
      method: 'GET',
      url: '/api/v1/collector/jobs',
      headers: { authorization: `Bearer ${collectorToken}` },
    });
    assert.equal(allowedJobs.statusCode, 200);
    assert.equal(allowedJobs.json().verificationStatus, 'APPROVED');

    // Admin suspends collector
    const suspendRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/admin/collectors/${collectorId}/verification`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        verificationStatus: 'SUSPENDED',
        reason: 'Compliance check',
      },
    });
    assert.equal(suspendRes.statusCode, 200);
    assert.equal(suspendRes.json().collector.verificationStatus, 'SUSPENDED');

    // Suspended collector is blocked from operational jobs
    const blockedSuspended = await app.inject({
      method: 'GET',
      url: '/api/v1/collector/jobs',
      headers: { authorization: `Bearer ${collectorToken}` },
    });
    assert.equal(blockedSuspended.statusCode, 403);
    assert.equal(blockedSuspended.json().error.code, 'COLLECTOR_SUSPENDED');

    // Audit log recorded ADMIN_BOOTSTRAPPED, COLLECTOR_APPROVED, COLLECTOR_SUSPENDED
    const auditRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/audit-logs',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(auditRes.statusCode, 200);
    const actions = (auditRes.json().auditLogs as Array<{ action: string; targetId: string }>)
      .filter((entry) => entry.targetId === collectorId || entry.targetId === adminId)
      .map((entry) => entry.action);
    assert.ok(actions.includes('COLLECTOR_APPROVED'));
    assert.ok(actions.includes('COLLECTOR_SUSPENDED'));
    assert.ok(actions.includes('ADMIN_BOOTSTRAPPED'));
  });

  it('enforces resident ownership on saved addresses (prevents cross-resident IDOR)', async () => {
    const regRes2 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/resident',
      payload: {
        email: `res2-${runSuffix}@example.com`,
        password: 'StrongPassword123!',
        fullName: 'Resident Two',
      },
    });
    assert.equal(regRes2.statusCode, 201);
    resident2Token = regRes2.json().accessToken;
    createdUserIds.push(regRes2.json().user.id);

    const createAddr = await app.inject({
      method: 'POST',
      url: '/api/v1/resident/addresses',
      headers: { authorization: `Bearer ${resident1Token}` },
      payload: {
        label: 'Home',
        flatOrHouse: '204B',
        streetLine: '100 Feet Road',
        wardOrArea: 'Indiranagar',
        pincode: '560038',
      },
    });
    assert.equal(createAddr.statusCode, 201);
    const addrId = createAddr.json().address.id as string;
    assert.equal(createAddr.json().address.isDefault, true);

    // Resident 2 lists addresses -> sees none of Resident 1's addresses
    const res2List = await app.inject({
      method: 'GET',
      url: '/api/v1/resident/addresses',
      headers: { authorization: `Bearer ${resident2Token}` },
    });
    assert.equal(res2List.statusCode, 200);
    assert.equal(res2List.json().addresses.length, 0);

    // Resident 2 cannot modify or delete Resident 1's address
    const res2Patch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/resident/addresses/${addrId}`,
      headers: { authorization: `Bearer ${resident2Token}` },
      payload: { label: 'Hijacked' },
    });
    assert.equal(res2Patch.statusCode, 404);

    const res2Delete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/resident/addresses/${addrId}`,
      headers: { authorization: `Bearer ${resident2Token}` },
    });
    assert.equal(res2Delete.statusCode, 404);

    // Resident 1 deletes own address cleanly
    const res1Delete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/resident/addresses/${addrId}`,
      headers: { authorization: `Bearer ${resident1Token}` },
    });
    assert.equal(res1Delete.statusCode, 200);
  });
});
