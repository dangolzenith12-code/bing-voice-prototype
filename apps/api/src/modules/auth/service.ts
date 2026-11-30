import crypto from 'node:crypto';
import type {
  AuthUserDto,
  LoginInput,
  NotificationAdapter,
  PreferredLang,
  RegisterCollectorInput,
  RegisterResidentInput,
} from '@bing/shared';
import { and, eq, isNull, or } from 'drizzle-orm';
import type { AppConfig } from '../../config.js';
import type { AppDatabase } from '../../db/client.js';
import {
  collectorProfiles,
  passwordResetTokens,
  refreshTokens,
  residentProfiles,
  users,
} from '../../db/schema.js';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  signAccessJwt,
  verifyPassword,
} from '../../lib/crypto.js';
import { AppError, isPgUniqueViolation } from '../../lib/errors.js';

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  user: AuthUserDto;
}

export class AuthService {
  constructor(
    private readonly db: AppDatabase,
    private readonly config: AppConfig,
    private readonly notifications: NotificationAdapter,
  ) {}

  async buildUserDto(userId: string): Promise<AuthUserDto> {
    const [userRow] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!userRow) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }

    let residentProfile: AuthUserDto['residentProfile'] = null;
    let collectorProfile: AuthUserDto['collectorProfile'] = null;

    if (userRow.role === 'RESIDENT') {
      const [rp] = await this.db
        .select()
        .from(residentProfiles)
        .where(eq(residentProfiles.userId, userId))
        .limit(1);
      if (rp) {
        residentProfile = {
          fullName: rp.fullName,
          householdSize: rp.householdSize,
          defaultAddressId: rp.defaultAddressId,
        };
      }
    } else if (userRow.role === 'COLLECTOR') {
      const [cp] = await this.db
        .select()
        .from(collectorProfiles)
        .where(eq(collectorProfiles.userId, userId))
        .limit(1);
      if (cp) {
        collectorProfile = {
          fullName: cp.fullName,
          vehicleType: cp.vehicleType,
          vehicleNumber: cp.vehicleNumber,
          verificationStatus: cp.verificationStatus,
          availabilityStatus: cp.availabilityStatus,
          serviceWards: cp.serviceWards,
        };
      }
    }

    return {
      id: userRow.id,
      email: userRow.email,
      phone: userRow.phone,
      role: userRow.role,
      preferredLang: userRow.preferredLang,
      status: userRow.status,
      residentProfile,
      collectorProfile,
    };
  }

  private async createSessionTokens(
    userId: string,
    role: AuthUserDto['role'],
    preferredLang: PreferredLang,
    userAgent?: string,
    existingFamilyId?: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const accessToken = await signAccessJwt(
      { sub: userId, role, preferredLang },
      this.config.JWT_SECRET,
      this.config.JWT_ACCESS_TTL,
    );

    const { rawToken, tokenHash } = generateOpaqueToken(32);
    const expiresAt = new Date(
      Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    await this.db.insert(refreshTokens).values({
      userId,
      tokenHash,
      familyId: existingFamilyId ?? crypto.randomUUID(),
      expiresAt,
      userAgent: userAgent ?? null,
    });

    return { accessToken, refreshToken: rawToken };
  }

  async registerResident(
    input: RegisterResidentInput,
    userAgent?: string,
  ): Promise<AuthSessionResult> {
    const passwordHash = await hashPassword(input.password);
    let userId: string;

    try {
      userId = await this.db.transaction(async (tx) => {
        const [insertedUser] = await tx
          .insert(users)
          .values({
            email: input.email ?? null,
            phone: input.phone ?? null,
            passwordHash,
            role: 'RESIDENT',
            preferredLang: input.preferredLang,
            status: 'ACTIVE',
          })
          .returning({ id: users.id });

        if (!insertedUser) {
          throw new Error('Failed to insert resident user');
        }

        await tx.insert(residentProfiles).values({
          userId: insertedUser.id,
          fullName: input.fullName,
          householdSize: input.householdSize ?? null,
        });

        return insertedUser.id;
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new AppError(409, 'ACCOUNT_EXISTS', 'An account with this email or phone already exists');
      }
      throw err;
    }

    const tokens = await this.createSessionTokens(
      userId,
      'RESIDENT',
      input.preferredLang,
      userAgent,
    );
    const user = await this.buildUserDto(userId);
    return { ...tokens, user };
  }

  async registerCollector(
    input: RegisterCollectorInput,
    userAgent?: string,
  ): Promise<AuthSessionResult> {
    const passwordHash = await hashPassword(input.password);
    let userId: string;

    try {
      userId = await this.db.transaction(async (tx) => {
        const [insertedUser] = await tx
          .insert(users)
          .values({
            email: input.email ?? null,
            phone: input.phone ?? null,
            passwordHash,
            role: 'COLLECTOR',
            preferredLang: input.preferredLang,
            status: 'ACTIVE',
          })
          .returning({ id: users.id });

        if (!insertedUser) {
          throw new Error('Failed to insert collector user');
        }

        await tx.insert(collectorProfiles).values({
          userId: insertedUser.id,
          fullName: input.fullName,
          vehicleType: input.vehicleType,
          vehicleNumber: input.vehicleNumber,
          identityDocType: input.identityDocType,
          identityDocLast4: input.identityDocLast4,
          verificationStatus: 'PENDING',
          availabilityStatus: 'OFFLINE',
          serviceWards: input.serviceWards,
        });

        return insertedUser.id;
      });
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new AppError(409, 'ACCOUNT_EXISTS', 'An account with this email or phone already exists');
      }
      throw err;
    }

    const tokens = await this.createSessionTokens(
      userId,
      'COLLECTOR',
      input.preferredLang,
      userAgent,
    );
    const user = await this.buildUserDto(userId);
    return { ...tokens, user };
  }

  async login(input: LoginInput, userAgent?: string): Promise<AuthSessionResult> {
    const normalized = input.identifier.trim().toLowerCase();
    const [userRow] = await this.db
      .select()
      .from(users)
      .where(or(eq(users.email, normalized), eq(users.phone, input.identifier.trim())))
      .limit(1);

    if (!userRow) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
    }

    const valid = await verifyPassword(input.password, userRow.passwordHash);
    if (!valid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
    }

    if (userRow.status === 'SUSPENDED') {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Account has been suspended');
    }

    const tokens = await this.createSessionTokens(
      userRow.id,
      userRow.role,
      userRow.preferredLang,
      userAgent,
    );
    const user = await this.buildUserDto(userRow.id);
    return { ...tokens, user };
  }

  async refresh(rawRefreshToken: string, userAgent?: string): Promise<AuthSessionResult> {
    const tokenHash = sha256Hex(rawRefreshToken);
    const now = new Date();

    const [tokenRow] = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);

    if (!tokenRow) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session is invalid');
    }

    if (tokenRow.revokedAt !== null) {
      await this.db
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(and(eq(refreshTokens.familyId, tokenRow.familyId), isNull(refreshTokens.revokedAt)));
      throw new AppError(
        401,
        'TOKEN_REUSE_DETECTED',
        'Refresh token reuse detected; session family revoked',
      );
    }

    if (tokenRow.expiresAt <= now) {
      await this.db
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(eq(refreshTokens.id, tokenRow.id));
      throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh session has expired');
    }

    const [userRow] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, tokenRow.userId))
      .limit(1);

    if (!userRow || userRow.status === 'SUSPENDED') {
      await this.db
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(eq(refreshTokens.familyId, tokenRow.familyId));
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'Account cannot refresh session');
    }

    const { rawToken: nextRawToken, tokenHash: nextTokenHash } = generateOpaqueToken(32);
    const nextExpiresAt = new Date(
      Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    );

    const rotated = await this.db.transaction(async (tx) => {
      const updated = await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(and(eq(refreshTokens.id, tokenRow.id), isNull(refreshTokens.revokedAt)))
        .returning({ id: refreshTokens.id });

      if (updated.length === 0) {
        return false;
      }

      await tx.insert(refreshTokens).values({
        userId: userRow.id,
        tokenHash: nextTokenHash,
        familyId: tokenRow.familyId,
        expiresAt: nextExpiresAt,
        userAgent: userAgent ?? null,
      });

      return true;
    });

    if (!rotated) {
      await this.db
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(and(eq(refreshTokens.familyId, tokenRow.familyId), isNull(refreshTokens.revokedAt)));
      throw new AppError(
        401,
        'TOKEN_REUSE_DETECTED',
        'Concurrent refresh token reuse detected; session family revoked',
      );
    }

    const accessToken = await signAccessJwt(
      { sub: userRow.id, role: userRow.role, preferredLang: userRow.preferredLang },
      this.config.JWT_SECRET,
      this.config.JWT_ACCESS_TTL,
    );
    const user = await this.buildUserDto(userRow.id);
    return {
      accessToken,
      refreshToken: nextRawToken,
      user,
    };
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) return;
    const tokenHash = sha256Hex(rawRefreshToken);
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.tokenHash, tokenHash), isNull(refreshTokens.revokedAt)));
  }

  async requestPasswordReset(identifier: string): Promise<void> {
    const normalized = identifier.trim().toLowerCase();
    const [userRow] = await this.db
      .select()
      .from(users)
      .where(or(eq(users.email, normalized), eq(users.phone, identifier.trim())))
      .limit(1);

    if (!userRow) {
      return;
    }

    const { rawToken, tokenHash } = generateOpaqueToken(32);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await this.db.insert(passwordResetTokens).values({
      userId: userRow.id,
      tokenHash,
      expiresAt,
    });

    await this.notifications.send({
      userId: userRow.id,
      channel: 'IN_APP',
      locale: userRow.preferredLang,
      eventType: 'auth.password_reset_requested',
      title: 'BinG Password Reset',
      body: `Use this single-use reset token within 15 minutes: ${rawToken}`,
      metadata: {
        tokenHashPrefix: tokenHash.slice(0, 8),
        expiresAt: expiresAt.toISOString(),
      },
    });
  }

  async confirmPasswordReset(token: string, newPassword: string): Promise<void> {
    const tokenHash = sha256Hex(token);
    const now = new Date();

    const [resetRow] = await this.db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, tokenHash))
      .limit(1);

    if (!resetRow || resetRow.usedAt !== null || resetRow.expiresAt <= now) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Password reset token is invalid or expired');
    }

    const passwordHash = await hashPassword(newPassword);

    await this.db.transaction(async (tx) => {
      const consumed = await tx
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(
          and(eq(passwordResetTokens.id, resetRow.id), isNull(passwordResetTokens.usedAt)),
        )
        .returning({ id: passwordResetTokens.id });

      if (consumed.length === 0) {
        throw new AppError(400, 'INVALID_RESET_TOKEN', 'Password reset token was already used');
      }

      await tx
        .update(users)
        .set({ passwordHash, updatedAt: now })
        .where(eq(users.id, resetRow.userId));

      await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(and(eq(refreshTokens.userId, resetRow.userId), isNull(refreshTokens.revokedAt)));
    });
  }
}
