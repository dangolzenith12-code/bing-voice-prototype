import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    email: text('email').unique(),
    phone: text('phone').unique(),
    passwordHash: text('password_hash').notNull(),
    role: text('role', { enum: ['RESIDENT', 'COLLECTOR', 'ADMIN'] }).notNull(),
    preferredLang: text('preferred_lang', { enum: ['en', 'hi', 'kn'] })
      .notNull()
      .default('en'),
    status: text('status', { enum: ['ACTIVE', 'SUSPENDED'] })
      .notNull()
      .default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      'users_email_or_phone_required',
      sql`${table.email} IS NOT NULL OR ${table.phone} IS NOT NULL`,
    ),
  ],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    familyId: uuid('family_id').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('refresh_tokens_user_idx').on(table.userId),
    index('refresh_tokens_family_idx').on(table.familyId),
  ],
);

export const passwordResetTokens = pgTable(
  'password_reset_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('password_reset_tokens_user_idx').on(table.userId)],
);

export const residentProfiles = pgTable('resident_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  fullName: text('full_name').notNull(),
  householdSize: integer('household_size'),
  defaultAddressId: uuid('default_address_id'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const collectorProfiles = pgTable('collector_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  fullName: text('full_name').notNull(),
  vehicleType: text('vehicle_type').notNull(),
  vehicleNumber: text('vehicle_number').notNull(),
  identityDocType: text('identity_doc_type').notNull(),
  identityDocLast4: text('identity_doc_last4').notNull(),
  verificationStatus: text('verification_status', {
    enum: ['PENDING', 'APPROVED', 'SUSPENDED'],
  })
    .notNull()
    .default('PENDING'),
  verifiedByAdminId: uuid('verified_by_admin_id').references(() => users.id),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  availabilityStatus: text('availability_status', {
    enum: ['ONLINE', 'BUSY', 'OFFLINE'],
  })
    .notNull()
    .default('OFFLINE'),
  serviceWards: text('service_wards').array().notNull(),
  shiftLat: doublePrecision('shift_lat'),
  shiftLng: doublePrecision('shift_lng'),
  lastAssignedAt: timestamp('last_assigned_at', { withTimezone: true }),
  completedCount: integer('completed_count').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const addresses = pgTable(
  'addresses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    residentId: uuid('resident_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    flatOrHouse: text('flat_or_house').notNull(),
    streetLine: text('street_line').notNull(),
    wardOrArea: text('ward_or_area').notNull(),
    landmark: text('landmark'),
    city: text('city').notNull().default('Bengaluru'),
    pincode: text('pincode').notNull(),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('addresses_resident_idx').on(table.residentId)],
);

export const pickupDrafts = pgTable(
  'pickup_drafts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    residentId: uuid('resident_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetBookingId: uuid('target_booking_id').references((): AnyPgColumn => bookings.id),
    status: text('status', {
      enum: ['DRAFT', 'AWAITING_CONFIRMATION', 'CONFIRMED_CONSUMED', 'ABANDONED', 'EXPIRED'],
    })
      .notNull()
      .default('DRAFT'),
    addressId: uuid('address_id').references(() => addresses.id),
    wetBags: integer('wet_bags').notNull().default(0),
    dryBags: integer('dry_bags').notNull().default(0),
    otherBags: integer('other_bags').notNull().default(0),
    scheduledDate: date('scheduled_date'),
    slotStartAt: timestamp('slot_start_at', { withTimezone: true }),
    slotEndAt: timestamp('slot_end_at', { withTimezone: true }),
    slotLabel: text('slot_label'),
    notes: text('notes'),
    sourceChannel: text('source_channel', { enum: ['VOICE', 'TEXT', 'UI'] }).notNull(),
    sourceLang: text('source_lang', { enum: ['en', 'hi', 'kn'] }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('pickup_drafts_resident_status_idx').on(table.residentId, table.status)],
);

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    residentId: uuid('resident_id')
      .notNull()
      .references(() => users.id),
    addressId: uuid('address_id')
      .notNull()
      .references(() => addresses.id),
    sourceDraftId: uuid('source_draft_id')
      .unique()
      .references(() => pickupDrafts.id),
    assignedCollectorId: uuid('assigned_collector_id').references(() => users.id),
    idempotencyKey: text('idempotency_key'),
    status: text('status', {
      enum: [
        'CONFIRMED',
        'ACCEPTED',
        'ASSIGNED',
        'ON_THE_WAY',
        'ARRIVED',
        'COLLECTED',
        'UNABLE_TO_COLLECT',
        'CANCELLED',
      ],
    })
      .notNull()
      .default('CONFIRMED'),
    dispatchState: text('dispatch_state', {
      enum: ['PENDING_DISPATCH', 'OFFERED', 'AWAITING_COLLECTOR', 'ASSIGNED', 'CLOSED'],
    })
      .notNull()
      .default('PENDING_DISPATCH'),
    wetBags: integer('wet_bags').notNull(),
    dryBags: integer('dry_bags').notNull(),
    otherBags: integer('other_bags').notNull(),
    scheduledDate: date('scheduled_date').notNull(),
    slotStartAt: timestamp('slot_start_at', { withTimezone: true }).notNull(),
    slotEndAt: timestamp('slot_end_at', { withTimezone: true }).notNull(),
    slotLabel: text('slot_label').notNull(),
    notes: text('notes'),
    sourceChannel: text('source_channel', { enum: ['VOICE', 'TEXT', 'UI'] }).notNull(),
    sourceLang: text('source_lang', { enum: ['en', 'hi', 'kn'] }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('bookings_resident_idempotency_idx')
      .on(table.residentId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check(
      'bookings_total_bags_positive',
      sql`${table.wetBags} + ${table.dryBags} + ${table.otherBags} > 0`,
    ),
    index('bookings_resident_idx').on(table.residentId),
    index('bookings_dispatch_idx').on(table.dispatchState, table.status),
  ],
);

export const bookingStatusHistory = pgTable(
  'booking_status_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    actorRole: text('actor_role').notNull(),
    note: text('note'),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('booking_status_history_booking_idx').on(table.bookingId)],
);

export const collectorAssignments = pgTable(
  'collector_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .notNull()
      .references(() => bookings.id, { onDelete: 'cascade' }),
    collectorId: uuid('collector_id')
      .notNull()
      .references(() => users.id),
    waveNumber: integer('wave_number').notNull().default(1),
    status: text('status', {
      enum: ['OFFERED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'REASSIGNED', 'COMPLETED'],
    }).notNull(),
    distanceKm: doublePrecision('distance_km'),
    offeredAt: timestamp('offered_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
  },
  (table) => [
    uniqueIndex('collector_assignments_one_accepted_idx')
      .on(table.bookingId)
      .where(sql`${table.status} = 'ACCEPTED'`),
    index('collector_assignments_collector_idx').on(table.collectorId, table.status),
  ],
);

export const collectionRecords = pgTable('collection_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  bookingId: uuid('booking_id')
    .notNull()
    .unique()
    .references(() => bookings.id, { onDelete: 'cascade' }),
  collectorId: uuid('collector_id')
    .notNull()
    .references(() => users.id),
  actualWetBags: integer('actual_wet_bags').notNull(),
  actualDryBags: integer('actual_dry_bags').notNull(),
  actualOtherBags: integer('actual_other_bags').notNull(),
  outcome: text('outcome', { enum: ['COLLECTED', 'UNABLE_TO_COLLECT'] }).notNull(),
  unableReason: text('unable_reason'),
  collectorNotes: text('collector_notes'),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
});

export const wardSchedules = pgTable('ward_schedules', {
  id: uuid('id').defaultRandom().primaryKey(),
  wardOrArea: text('ward_or_area').notNull().unique(),
  scheduleSummaryEn: text('schedule_summary_en').notNull(),
  scheduleSummaryHi: text('schedule_summary_hi').notNull(),
  scheduleSummaryKn: text('schedule_summary_kn').notNull(),
  typicalWindowStart: text('typical_window_start').notNull(),
  typicalWindowEnd: text('typical_window_end').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  updatedByAdminId: uuid('updated_by_admin_id').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const wardVanObservations = pgTable(
  'ward_van_observations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    wardOrArea: text('ward_or_area').notNull(),
    streetOrLandmark: text('street_or_landmark'),
    reportedByUserId: uuid('reported_by_user_id').references(() => users.id),
    reporterRole: text('reporter_role', { enum: ['RESIDENT', 'COLLECTOR', 'ADMIN'] }).notNull(),
    observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('ward_van_observations_ward_idx').on(table.wardOrArea, table.observedAt)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bookingId: uuid('booking_id').references(() => bookings.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(),
    channel: text('channel', { enum: ['IN_APP', 'SMS', 'WHATSAPP', 'PUSH'] }).notNull(),
    locale: text('locale', { enum: ['en', 'hi', 'kn'] }).notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    status: text('status', { enum: ['QUEUED', 'DEV_LOGGED', 'SENT', 'FAILED', 'READ'] }).notNull(),
    providerRef: text('provider_ref'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
  },
  (table) => [index('notifications_user_idx').on(table.userId, table.createdAt)],
);

export const conversationTurns = pgTable(
  'conversation_turns',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roleContext: text('role_context', { enum: ['RESIDENT', 'COLLECTOR'] }).notNull(),
    draftId: uuid('draft_id').references(() => pickupDrafts.id, { onDelete: 'set null' }),
    inputMode: text('input_mode', { enum: ['VOICE', 'TEXT'] }).notNull(),
    rawTranscript: text('raw_transcript').notNull(),
    detectedLang: text('detected_lang').notNull(),
    mlStructuredJson: jsonb('ml_structured_json').notNull(),
    assistantReply: text('assistant_reply').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('conversation_turns_user_session_idx').on(table.userId, table.sessionId)],
);

export const adminAuditLogs = pgTable(
  'admin_audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => users.id),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    reason: text('reason'),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('admin_audit_logs_created_idx').on(table.createdAt)],
);
