import crypto from 'node:crypto';
import type { PreferredLang, UserRole } from '@bing/shared';
import { SignJWT, jwtVerify } from 'jose';

const ARGON2_MEMORY_KIB = 19456;
const ARGON2_PASSES = 2;
const ARGON2_PARALLELISM = 1;
const ARGON2_TAG_LENGTH = 32;

type NodeArgon2Fn = (
  algorithm: 'argon2d' | 'argon2i' | 'argon2id',
  parameters: {
    message: string | Buffer;
    nonce: Buffer;
    memory: number;
    passes: number;
    parallelism: number;
    tagLength: number;
  },
  callback: (err: Error | null, derivedKey: Buffer) => void,
) => void;

const nodeArgon2 = (crypto as unknown as { argon2?: NodeArgon2Fn }).argon2;

function argon2idDerive(
  password: string,
  nonce: Buffer,
  memory: number,
  passes: number,
  parallelism: number,
  tagLength: number,
): Promise<Buffer> {
  if (typeof nodeArgon2 !== 'function') {
    throw new Error('Node crypto.argon2 is required (Node 24.7+/26+)');
  }
  return new Promise((resolve, reject) => {
    nodeArgon2(
      'argon2id',
      {
        message: password,
        nonce,
        memory,
        passes,
        parallelism,
        tagLength,
      },
      (err: Error | null, derivedKey: Buffer) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(derivedKey);
      },
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await argon2idDerive(
    password,
    salt,
    ARGON2_MEMORY_KIB,
    ARGON2_PASSES,
    ARGON2_PARALLELISM,
    ARGON2_TAG_LENGTH,
  );
  return `$argon2id$v=19$m=${ARGON2_MEMORY_KIB},t=${ARGON2_PASSES},p=${ARGON2_PARALLELISM}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  const parts = encodedHash.split('$');
  if (parts.length !== 6 || parts[1] !== 'argon2id' || parts[2] !== 'v=19') {
    return false;
  }

  const paramsPart = parts[3] ?? '';
  const saltPart = parts[4] ?? '';
  const hashPart = parts[5] ?? '';

  const match = /^m=(\d+),t=(\d+),p=(\d+)$/.exec(paramsPart);
  if (!match) {
    return false;
  }

  const memory = Number(match[1]);
  const passes = Number(match[2]);
  const parallelism = Number(match[3]);
  const salt = Buffer.from(saltPart, 'base64');
  const expectedHash = Buffer.from(hashPart, 'base64');
  if (salt.length < 8 || expectedHash.length < 16) {
    return false;
  }

  const computedHash = await argon2idDerive(
    password,
    salt,
    memory,
    passes,
    parallelism,
    expectedHash.length,
  );

  if (computedHash.length !== expectedHash.length) {
    return false;
  }
  return crypto.timingSafeEqual(computedHash, expectedHash);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateOpaqueToken(byteLength = 32): {
  rawToken: string;
  tokenHash: string;
} {
  const rawToken = crypto.randomBytes(byteLength).toString('base64url');
  return {
    rawToken,
    tokenHash: sha256Hex(rawToken),
  };
}

export interface AccessTokenClaims {
  sub: string;
  role: UserRole;
  preferredLang: PreferredLang;
}

export async function signAccessJwt(
  claims: AccessTokenClaims,
  jwtSecret: string,
  expiresIn = '15m',
): Promise<string> {
  const secretKey = new TextEncoder().encode(jwtSecret);
  return new SignJWT({
    role: claims.role,
    preferredLang: claims.preferredLang,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(secretKey);
}

export async function verifyAccessJwt(
  token: string,
  jwtSecret: string,
): Promise<AccessTokenClaims> {
  const secretKey = new TextEncoder().encode(jwtSecret);
  const { payload } = await jwtVerify(token, secretKey, {
    algorithms: ['HS256'],
  });
  if (
    typeof payload.sub !== 'string' ||
    (payload.role !== 'RESIDENT' && payload.role !== 'COLLECTOR' && payload.role !== 'ADMIN') ||
    (payload.preferredLang !== 'en' &&
      payload.preferredLang !== 'hi' &&
      payload.preferredLang !== 'kn')
  ) {
    throw new Error('Malformed JWT claims');
  }
  return {
    sub: payload.sub,
    role: payload.role,
    preferredLang: payload.preferredLang,
  };
}
