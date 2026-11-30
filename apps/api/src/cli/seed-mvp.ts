import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq, isNull } from 'drizzle-orm';
import { loadWorkspaceEnv } from '../config.js';
import { createDb, createDbPool, type AppDatabase } from '../db/client.js';
import {
  addresses,
  collectorProfiles,
  residentProfiles,
  users,
} from '../db/schema.js';
import { hashPassword } from '../lib/crypto.js';

export interface SeedMvpResult {
  residentEmail: string;
  residentPassword: string;
  residentUserId: string;
  collectorEmail: string;
  collectorPassword: string;
  collectorUserId: string;
}

export async function seedMvpDemoAccounts(
  db: AppDatabase,
  options?: {
    residentEmail?: string;
    residentPassword?: string;
    collectorEmail?: string;
    collectorPassword?: string;
  },
): Promise<SeedMvpResult> {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error(
      'Set ALLOW_DEMO_SEED=true explicitly if intentionally seeding demonstration accounts in production',
    );
  }

  const residentEmail = (options?.residentEmail ?? 'resident@bing.local').toLowerCase();
  const residentPassword = options?.residentPassword ?? 'ResidentDemo123!';
  const collectorEmail = (options?.collectorEmail ?? 'collector@bing.local').toLowerCase();
  const collectorPassword = options?.collectorPassword ?? 'CollectorDemo123!';

  const residentHash = await hashPassword(residentPassword);
  const collectorHash = await hashPassword(collectorPassword);

  return db.transaction(async (tx) => {
    let [residentRow] = await tx
      .select()
      .from(users)
      .where(eq(users.email, residentEmail))
      .limit(1);

    if (!residentRow) {
      [residentRow] = await tx
        .insert(users)
        .values({
          email: residentEmail,
          phone: '+919845000101',
          passwordHash: residentHash,
          role: 'RESIDENT',
          preferredLang: 'en',
          status: 'ACTIVE',
        })
        .returning();

      await tx.insert(residentProfiles).values({
        userId: residentRow!.id,
        fullName: 'Asha Rao (Demo Resident)',
        householdSize: 3,
      });

      const [addr] = await tx
        .insert(addresses)
        .values({
          residentId: residentRow!.id,
          label: 'Demo Home Address',
          flatOrHouse: 'Demo Flat 204',
          streetLine: '12th Main Sample Road (Demo)',
          wardOrArea: 'Indiranagar',
          landmark: 'Near BDA Complex (Demo)',
          city: 'Bengaluru',
          pincode: '560038',
          isDefault: true,
        })
        .returning();

      if (addr) {
        await tx
          .update(residentProfiles)
          .set({ defaultAddressId: addr.id })
          .where(eq(residentProfiles.userId, residentRow!.id));
      }
    } else {
      await tx
        .update(users)
        .set({ passwordHash: residentHash, status: 'ACTIVE', updatedAt: new Date() })
        .where(eq(users.id, residentRow.id));

      const existingAddresses = await tx
        .select({ id: addresses.id })
        .from(addresses)
        .where(and(eq(addresses.residentId, residentRow.id), isNull(addresses.deletedAt)))
        .limit(1);

      if (existingAddresses.length === 0) {
        await tx.insert(addresses).values({
          residentId: residentRow.id,
          label: 'Demo Home Address',
          flatOrHouse: 'Demo Flat 204',
          streetLine: '12th Main Sample Road (Demo)',
          wardOrArea: 'Indiranagar',
          landmark: 'Near BDA Complex (Demo)',
          city: 'Bengaluru',
          pincode: '560038',
          isDefault: true,
        });
      }
    }

    let [collectorRow] = await tx
      .select()
      .from(users)
      .where(eq(users.email, collectorEmail))
      .limit(1);

    if (!collectorRow) {
      [collectorRow] = await tx
        .insert(users)
        .values({
          email: collectorEmail,
          phone: '+919845000202',
          passwordHash: collectorHash,
          role: 'COLLECTOR',
          preferredLang: 'en',
          status: 'ACTIVE',
        })
        .returning();

      await tx.insert(collectorProfiles).values({
        userId: collectorRow!.id,
        fullName: 'Ravi Kumar (Demo Collector)',
        vehicleType: 'Auto Tipper (Demo)',
        vehicleNumber: 'KA01DEMO1',
        identityDocType: 'DL',
        identityDocLast4: '1234',
        verificationStatus: 'APPROVED',
        availabilityStatus: 'ONLINE',
        serviceWards: ['Indiranagar', 'Koramangala', 'Domlur', 'Jayanagar'],
      });
    } else {
      await tx
        .update(users)
        .set({ passwordHash: collectorHash, status: 'ACTIVE', updatedAt: new Date() })
        .where(eq(users.id, collectorRow.id));

      await tx
        .update(collectorProfiles)
        .set({
          verificationStatus: 'APPROVED',
          availabilityStatus: 'ONLINE',
          updatedAt: new Date(),
        })
        .where(eq(collectorProfiles.userId, collectorRow.id));
    }

    return {
      residentEmail,
      residentPassword,
      residentUserId: residentRow!.id,
      collectorEmail,
      collectorPassword,
      collectorUserId: collectorRow!.id,
    };
  });
}

async function main(): Promise<void> {
  loadWorkspaceEnv();
  const databaseUrl =
    process.env.DATABASE_URL ?? 'postgresql://bing:bing_dev_password@127.0.0.1:5432/bing_dev';

  const pool = createDbPool(databaseUrl);
  const db = createDb(pool);
  try {
    const result = await seedMvpDemoAccounts(db, {
      residentEmail: process.env.BING_DEMO_RESIDENT_EMAIL,
      residentPassword: process.env.BING_DEMO_RESIDENT_PASSWORD,
      collectorEmail: process.env.BING_DEMO_COLLECTOR_EMAIL,
      collectorPassword: process.env.BING_DEMO_COLLECTOR_PASSWORD,
    });
    console.log('Seeded MVP development accounts:');
    console.log(`  Resident:  ${result.residentEmail}`);
    console.log(`  Collector: ${result.collectorEmail} (APPROVED / ONLINE)`);
  } finally {
    await pool.end();
  }
}

const __filename = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('MVP seed failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
