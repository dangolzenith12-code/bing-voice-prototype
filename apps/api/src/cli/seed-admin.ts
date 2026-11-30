import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { EmailSchema, PasswordSchema, PhoneSchema } from '@bing/shared';
import { eq, or } from 'drizzle-orm';
import { loadWorkspaceEnv } from '../config.js';
import { createDb, createDbPool, type AppDatabase } from '../db/client.js';
import { adminAuditLogs, users } from '../db/schema.js';
import { hashPassword } from '../lib/crypto.js';

export interface BootstrapAdminInput {
  email?: string;
  phone?: string;
  password: string;
}

export interface BootstrapAdminResult {
  created: boolean;
  userId: string;
  email: string | null;
  phone: string | null;
}

export async function bootstrapAdmin(
  db: AppDatabase,
  input: BootstrapAdminInput,
): Promise<BootstrapAdminResult> {
  const email = input.email ? EmailSchema.parse(input.email) : undefined;
  const phone = input.phone ? PhoneSchema.parse(input.phone) : undefined;

  if (!email && !phone) {
    throw new Error('Either email or phone must be provided for the admin account');
  }

  const password = PasswordSchema.parse(input.password);

  const conditions = [];
  if (email) conditions.push(eq(users.email, email));
  if (phone) conditions.push(eq(users.phone, phone));

  const [existing] = await db
    .select()
    .from(users)
    .where(conditions.length === 2 ? or(conditions[0]!, conditions[1]!) : conditions[0]!)
    .limit(1);

  if (existing) {
    if (existing.role !== 'ADMIN') {
      throw new Error(
        `An existing non-ADMIN account (${existing.role}) already uses that identifier`,
      );
    }
    return {
      created: false,
      userId: existing.id,
      email: existing.email,
      phone: existing.phone,
    };
  }

  const passwordHash = await hashPassword(password);

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(users)
      .values({
        email: email ?? null,
        phone: phone ?? null,
        passwordHash,
        role: 'ADMIN',
        preferredLang: 'en',
        status: 'ACTIVE',
      })
      .returning();

    if (!created) {
      throw new Error('Failed to create admin user');
    }

    await tx.insert(adminAuditLogs).values({
      adminUserId: created.id,
      action: 'ADMIN_BOOTSTRAPPED',
      targetType: 'USER',
      targetId: created.id,
      reason: 'Secure CLI admin setup',
      metadata: {
        via: 'cli-seed-admin',
      },
    });

    return {
      created: true,
      userId: created.id,
      email: created.email,
      phone: created.phone,
    };
  });
}

function promptQuestion(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function promptHiddenPassword(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new Error(
      'BING_ADMIN_PASSWORD must be provided via environment variable when running non-interactively',
    );
  }
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    let value = '';
    stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const onData = (ch: string) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        resolve(value);
      } else if (ch === '\u0003') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        reject(new Error('Admin setup cancelled by user'));
      } else if (ch === '\u007f' || ch === '\b') {
        value = value.slice(0, -1);
      } else {
        value += ch;
      }
    };

    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  loadWorkspaceEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  let email = process.env.BING_ADMIN_EMAIL?.trim() || undefined;
  let phone = process.env.BING_ADMIN_PHONE?.trim() || undefined;
  let password = process.env.BING_ADMIN_PASSWORD;

  if (!email && !phone) {
    if (!process.stdin.isTTY) {
      throw new Error(
        'Provide BING_ADMIN_EMAIL and/or BING_ADMIN_PHONE via environment variables (no hardcoded defaults allowed)',
      );
    }
    const emailInput = await promptQuestion('Admin Email (leave blank to use phone): ');
    if (emailInput) email = emailInput;
    const phoneInput = await promptQuestion('Admin Phone (+91... optional if email provided): ');
    if (phoneInput) phone = phoneInput;
  }

  if (!password) {
    password = await promptHiddenPassword('Admin Password (min 8 characters): ');
  }

  const pool = createDbPool(databaseUrl);
  const db = createDb(pool);
  try {
    const result = await bootstrapAdmin(db, { email, phone, password });
    if (result.created) {
      console.log(`Admin account created cleanly (id=${result.userId}).`);
    } else {
      console.log(`Admin account already exists (id=${result.userId}); no changes made.`);
    }
  } finally {
    await pool.end();
  }
}

const __filename = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('Admin seed failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
