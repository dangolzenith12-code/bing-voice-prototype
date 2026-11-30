import { z } from 'zod';
import {
  BOOKING_STATUSES,
  COLLECTOR_PROGRESS_STATUSES,
  COLLECTOR_VERIFICATION_STATUSES,
  DISPATCH_STATES,
  DRAFT_STATUSES,
  LANGUAGES,
  SOURCE_CHANNELS,
  USER_ROLES,
  USER_STATUSES,
} from './enums.js';

export const EmailSchema = z.string().trim().email().max(255).toLowerCase();
export const PhoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{10,15}$/, 'Phone must be 10-15 digits (optional leading +)');
export const PasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters');

const ContactFieldsRefine = <T extends { email?: string; phone?: string }>(data: T) =>
  Boolean(data.email || data.phone);

export const RegisterResidentSchema = z
  .object({
    email: EmailSchema.optional(),
    phone: PhoneSchema.optional(),
    password: PasswordSchema,
    fullName: z.string().trim().min(2).max(120),
    householdSize: z.number().int().min(1).max(30).optional(),
    preferredLang: z.enum(LANGUAGES).default('en'),
  })
  .strict()
  .refine(ContactFieldsRefine, {
    message: 'Either email or phone is required',
  });

export type RegisterResidentInput = z.infer<typeof RegisterResidentSchema>;

export const RegisterCollectorSchema = z
  .object({
    email: EmailSchema.optional(),
    phone: PhoneSchema.optional(),
    password: PasswordSchema,
    fullName: z.string().trim().min(2).max(120),
    vehicleType: z.string().trim().min(2).max(60),
    vehicleNumber: z.string().trim().min(4).max(30),
    identityDocType: z.string().trim().min(2).max(40),
    identityDocLast4: z.string().trim().regex(/^[0-9A-Za-z]{4}$/, 'Must be last 4 characters'),
    serviceWards: z.array(z.string().trim().min(2).max(80)).min(1).max(20),
    preferredLang: z.enum(LANGUAGES).default('kn'),
  })
  .strict()
  .refine(ContactFieldsRefine, {
    message: 'Either email or phone is required',
  });

export type RegisterCollectorInput = z.infer<typeof RegisterCollectorSchema>;

export const LoginSchema = z
  .object({
    identifier: z.string().trim().min(3).max(255),
    password: z.string().min(1).max(128),
  })
  .strict();

export type LoginInput = z.infer<typeof LoginSchema>;

export const PasswordResetRequestSchema = z
  .object({
    identifier: z.string().trim().min(3).max(255),
  })
  .strict();

export const PasswordResetConfirmSchema = z
  .object({
    token: z.string().trim().min(32).max(256),
    newPassword: PasswordSchema,
  })
  .strict();

export const UpdateResidentProfileSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    householdSize: z.number().int().min(1).max(30).nullable().optional(),
    preferredLang: z.enum(LANGUAGES).optional(),
  })
  .strict();

export const CreateAddressSchema = z
  .object({
    label: z.string().trim().min(1).max(60),
    flatOrHouse: z.string().trim().min(1).max(80),
    streetLine: z.string().trim().min(2).max(160),
    wardOrArea: z.string().trim().min(2).max(80),
    landmark: z.string().trim().max(120).optional(),
    city: z.string().trim().min(2).max(60).default('Bengaluru'),
    pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, 'Valid 6-digit Indian pincode required'),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    isDefault: z.boolean().optional(),
  })
  .strict();

export const UpdateAddressSchema = CreateAddressSchema.partial();

export const UpdateCollectorVerificationSchema = z
  .object({
    verificationStatus: z.enum(COLLECTOR_VERIFICATION_STATUSES).refine(
      (value) => value === 'APPROVED' || value === 'SUSPENDED',
      'Admin verification transition must be APPROVED or SUSPENDED',
    ),
    reason: z.string().trim().min(2).max(300).optional(),
  })
  .strict();

export const CreateBookingSchema = z
  .object({
    addressId: z.string().uuid().optional(),
    address: z
      .object({
        label: z.string().trim().min(1).max(60).default('Pickup Address'),
        flatOrHouse: z.string().trim().min(1).max(80),
        streetLine: z.string().trim().min(2).max(160),
        wardOrArea: z.string().trim().min(2).max(80),
        landmark: z.string().trim().max(120).optional(),
        city: z.string().trim().min(2).max(60).default('Bengaluru'),
        pincode: z.string().trim().regex(/^[1-9][0-9]{5}$/, 'Valid 6-digit Indian pincode required'),
      })
      .strict()
      .optional(),
    wetBags: z.number().int().min(0).max(50).default(0),
    dryBags: z.number().int().min(0).max(50).default(0),
    otherBags: z.number().int().min(0).max(50).default(0),
    scheduledDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'scheduledDate must be YYYY-MM-DD'),
    slotLabel: z.string().trim().min(2).max(80),
    slotStartAt: z.string().datetime({ offset: true }).optional(),
    slotEndAt: z.string().datetime({ offset: true }).optional(),
    notes: z.string().trim().max(400).optional(),
  })
  .strict()
  .refine((data) => Boolean(data.addressId || data.address), {
    message: 'Either addressId or inline address details must be provided',
  })
  .refine((data) => data.wetBags + data.dryBags + data.otherBags > 0, {
    message: 'At least 1 bag of wet, dry, or other waste is required',
  });

export type CreateBookingInput = z.infer<typeof CreateBookingSchema>;

export const UpdateCollectorJobStatusSchema = z
  .object({
    status: z.enum(COLLECTOR_PROGRESS_STATUSES),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export type UpdateCollectorJobStatusInput = z.infer<typeof UpdateCollectorJobStatusSchema>;

export interface BookingDto {
  id: string;
  residentId: string;
  residentName: string | null;
  assignedCollectorId: string | null;
  assignedCollectorName: string | null;
  assignedCollectorVehicle: string | null;
  status: (typeof BOOKING_STATUSES)[number];
  dispatchState: (typeof DISPATCH_STATES)[number];
  wetBags: number;
  dryBags: number;
  otherBags: number;
  scheduledDate: string;
  slotLabel: string;
  slotStartAt: string;
  slotEndAt: string;
  notes: string | null;
  confirmedAt: string;
  createdAt: string;
  updatedAt: string;
  address: {
    id: string;
    label: string;
    flatOrHouse: string;
    streetLine: string;
    wardOrArea: string;
    landmark: string | null;
    city: string;
    pincode: string;
  };
}

export interface PickupDraftDto {
  id: string;
  residentId: string;
  status: (typeof DRAFT_STATUSES)[number];
  addressId: string | null;
  wetBags: number;
  dryBags: number;
  otherBags: number;
  scheduledDate: string | null;
  slotLabel: string | null;
  slotStartAt: string | null;
  slotEndAt: string | null;
  notes: string | null;
  expiresAt: string;
  updatedAt: string;
  address: {
    id: string;
    label: string;
    flatOrHouse: string;
    streetLine: string;
    wardOrArea: string;
    city: string;
    pincode: string;
  } | null;
}

export const AssistantMessageInputSchema = z
  .object({
    text: z.string().trim().min(1, 'Utterance text cannot be empty').max(600),
    language: z.enum(LANGUAGES).optional(),
    languageLocked: z.boolean().default(false),
    inputMode: z.enum(['VOICE', 'TEXT']).default('TEXT'),
    sessionId: z.string().uuid().optional(),
    targetJobId: z.string().uuid().optional(),
  })
  .strict();

export type AssistantMessageInput = z.infer<typeof AssistantMessageInputSchema>;

export interface AssistantTurnDto {
  id: string;
  inputMode: 'VOICE' | 'TEXT';
  rawTranscript: string;
  detectedLang: string;
  assistantReply: string;
  createdAt: string;
}

export interface AssistantResponseDto {
  sessionId: string;
  intent: string;
  detectedLanguage: 'en' | 'hi' | 'kn' | 'mixed';
  replyLanguage: (typeof LANGUAGES)[number];
  replyText: string;
  sourceChannel: (typeof SOURCE_CHANNELS)[number];
  providerInfo: {
    nluProvider: string;
    isDevelopmentMode: boolean;
    notice: string;
  };
  draft: PickupDraftDto | null;
  confirmedBooking: BookingDto | null;
}

export const UserRoleSchema = z.enum(USER_ROLES);
export const UserStatusSchema = z.enum(USER_STATUSES);

export interface AuthUserDto {
  id: string;
  email: string | null;
  phone: string | null;
  role: z.infer<typeof UserRoleSchema>;
  preferredLang: (typeof LANGUAGES)[number];
  status: z.infer<typeof UserStatusSchema>;
  residentProfile?: {
    fullName: string;
    householdSize: number | null;
    defaultAddressId: string | null;
  } | null;
  collectorProfile?: {
    fullName: string;
    vehicleType: string;
    vehicleNumber: string;
    verificationStatus: (typeof COLLECTOR_VERIFICATION_STATUSES)[number];
    availabilityStatus: 'ONLINE' | 'BUSY' | 'OFFLINE';
    serviceWards: string[];
  } | null;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
