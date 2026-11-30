import { z } from 'zod';
import { LANGUAGES, NOTIFICATION_CHANNELS, NOTIFICATION_STATUSES, USER_ROLES } from './enums.js';

export const NluIntentSchema = z.enum([
  'create_pickup',
  'confirm_booking',
  'modify_booking',
  'cancel_booking',
  'booking_status',
  'van_status',
  'collector_accept',
  'collector_reject',
  'update_collection_status',
  'general_question',
  'unknown',
]);
export type NluIntent = z.infer<typeof NluIntentSchema>;

export const NluEntitiesSchema = z
  .object({
    wetBags: z.number().int().min(0).max(50).nullable().default(null),
    dryBags: z.number().int().min(0).max(50).nullable().default(null),
    otherBags: z.number().int().min(0).max(50).nullable().default(null),
    clearCategories: z.array(z.enum(['wet', 'dry', 'other'])).default([]),
    pickupDate: z.string().nullable().default(null),
    pickupTime24h: z.string().nullable().default(null),
    timeWindow: z.string().nullable().default(null),
    addressRef: z.string().nullable().default(null),
    bookingRef: z.string().nullable().default(null),
    targetStatus: z.string().nullable().default(null),
    negated: z.boolean().default(false),
    missingFields: z.array(z.string()).default([]),
    ambiguityReason: z.string().nullable().default(null),
  })
  .strict();

export const NluResultSchema = z
  .object({
    intent: NluIntentSchema,
    detectedLanguage: z.enum(['en', 'hi', 'kn', 'mixed']),
    replyLanguage: z.enum(LANGUAGES),
    confidence: z.number().min(0).max(1),
    entities: NluEntitiesSchema,
    provider: z.string().min(1),
    isMock: z.boolean(),
    mockNotice: z.string().optional(),
  })
  .strict();

export type NluResult = z.infer<typeof NluResultSchema>;

export interface SttInput {
  audioBuffer: Uint8Array;
  mimeType: string;
  languageHint?: (typeof LANGUAGES)[number];
}

export interface SttResult {
  transcript: string;
  detectedLanguage: 'en' | 'hi' | 'kn' | 'mixed';
  confidence: number;
  provider: string;
  isMock: boolean;
  mockNotice?: string;
}

export interface SttProvider {
  readonly name: string;
  readonly isMock: boolean;
  transcribe(input: SttInput): Promise<SttResult>;
}

export interface NluInput {
  text: string;
  userRole: (typeof USER_ROLES)[number];
  preferredLang: (typeof LANGUAGES)[number];
  languageLocked?: boolean;
  activeDraftSummary?: {
    status: 'DRAFT' | 'AWAITING_CONFIRMATION';
    wetBags: number;
    dryBags: number;
    otherBags: number;
    slotLabel: string | null;
  } | null;
}

export interface NluProvider {
  readonly name: string;
  readonly isMock: boolean;
  parse(input: NluInput): Promise<NluResult>;
}

export interface NotificationMessage {
  userId: string;
  channel: (typeof NOTIFICATION_CHANNELS)[number];
  locale: (typeof LANGUAGES)[number];
  eventType: string;
  title: string;
  body: string;
  metadata?: Record<string, unknown>;
}

export interface NotificationDeliveryResult {
  status: (typeof NOTIFICATION_STATUSES)[number];
  adapter: string;
  isMockOrDev: boolean;
  providerRef: string | null;
}

export interface NotificationAdapter {
  readonly name: string;
  readonly isDevOnly: boolean;
  send(message: NotificationMessage): Promise<NotificationDeliveryResult>;
}
