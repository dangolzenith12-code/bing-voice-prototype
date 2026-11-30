export const USER_ROLES = ['RESIDENT', 'COLLECTOR', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const LANGUAGES = ['en', 'hi', 'kn'] as const;
export type PreferredLang = (typeof LANGUAGES)[number];

export const COLLECTOR_VERIFICATION_STATUSES = ['PENDING', 'APPROVED', 'SUSPENDED'] as const;
export type CollectorVerificationStatus = (typeof COLLECTOR_VERIFICATION_STATUSES)[number];

export const COLLECTOR_AVAILABILITY_STATUSES = ['ONLINE', 'BUSY', 'OFFLINE'] as const;
export type CollectorAvailabilityStatus = (typeof COLLECTOR_AVAILABILITY_STATUSES)[number];

export const DRAFT_STATUSES = [
  'DRAFT',
  'AWAITING_CONFIRMATION',
  'CONFIRMED_CONSUMED',
  'ABANDONED',
  'EXPIRED',
] as const;
export type DraftStatus = (typeof DRAFT_STATUSES)[number];

export const BOOKING_STATUSES = [
  'CONFIRMED',
  'ACCEPTED',
  'ASSIGNED',
  'ON_THE_WAY',
  'ARRIVED',
  'COLLECTED',
  'UNABLE_TO_COLLECT',
  'CANCELLED',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const COLLECTOR_PROGRESS_STATUSES = ['ON_THE_WAY', 'ARRIVED', 'COLLECTED'] as const;
export type CollectorProgressStatus = (typeof COLLECTOR_PROGRESS_STATUSES)[number];

export const DISPATCH_STATES = [
  'PENDING_DISPATCH',
  'OFFERED',
  'AWAITING_COLLECTOR',
  'ASSIGNED',
  'CLOSED',
] as const;
export type DispatchState = (typeof DISPATCH_STATES)[number];

export const ASSIGNMENT_STATUSES = [
  'OFFERED',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'REASSIGNED',
  'COMPLETED',
] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const COLLECTION_OUTCOMES = ['COLLECTED', 'UNABLE_TO_COLLECT'] as const;
export type CollectionOutcome = (typeof COLLECTION_OUTCOMES)[number];

export const SOURCE_CHANNELS = ['VOICE', 'TEXT', 'UI'] as const;
export type SourceChannel = (typeof SOURCE_CHANNELS)[number];

export const NOTIFICATION_CHANNELS = ['IN_APP', 'SMS', 'WHATSAPP', 'PUSH'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_STATUSES = ['QUEUED', 'DEV_LOGGED', 'SENT', 'FAILED', 'READ'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];
