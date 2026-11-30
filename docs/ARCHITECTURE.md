# BinG — Technical Architecture (Milestone 1 Revision)

> **Status:** Revised Milestone 1 Architecture Proposal (supersedes the initial Milestone 1 chat proposal).  
> **Scope Boundary:** Covers the complete production-oriented waste-pickup coordination platform for Bengaluru (Milestones 2–7). **Payments, pricing, UPI, cash collection, and collector payouts are explicitly excluded from the initial implementation** and documented only as a future extension seam.  
> **Prototype Preservation:** The existing prototype (`index.html`, `README.md`, `docs/BUGS.md`, `tests/parser.test.mjs`) remains untouched as reference material and baseline test/string heritage; it is not the target production architecture.

---

## 1. System Overview & Architectural Style

BinG connects **Residents** (who request household waste pickups via voice, text, or UI in English, Hindi, Kannada, and mixed speech) with **Collectors** (who review, accept, navigate to, and complete assigned stops), overseen by minimal **Admin** operational controls (collector approval, ward schedule setup, audit inspection).

### Architectural Pattern: Modular Monolith
For the initial production release, BinG uses a **modular monolith** in a TypeScript monorepo rather than microservices:

```
bing-platform/                     # Created only when Milestone 2 is approved
├── docker-compose.yml             # Local PostgreSQL 16 service + persistent named volume
├── apps/
│   ├── web/                       # React + TypeScript + Vite responsive PWA
│   └── api/                       # Node.js + TypeScript + Fastify modular monolith
│       └── src/modules/
│           ├── auth/              # Registration, login, Argon2id, JWT + refresh cookies, password reset
│           ├── residents/         # Household profiles & saved Bengaluru addresses
│           ├── collectors/        # Collector onboarding, availability, job queue, status progression
│           ├── assistant/         # Audio upload validation, replaceable STT/NLU provider adapters, context
│           ├── bookings/          # Draft/preview/confirm policy engine, bookings CRUD, audit history
│           ├── dispatch/          # Ward matching, wave offers, TTL sweep, row-locked acceptance
│           ├── vanStatus/         # Ward schedule & reported pass observations (never faked live GPS)
│           ├── notifications/     # Persistent inbox, SSE push, pluggable delivery adapters
│           └── admin/             # Collector verification, ward schedules, audit log inspection
├── packages/
│   └── shared/                    # Zod schemas, domain enums, provider contracts, localized STRINGS templates
└── prototype-ref/ (existing files kept intact at root: index.html, tests/parser.test.mjs, docs/BUGS.md, README.md)
```

**Why a modular monolith:**
- Single deployable API + single PostgreSQL database eliminates distributed transaction complexity, network hops, and microservice DevOps overhead.
- Strong internal module boundaries (with replaceable provider interfaces for STT, NLU, and Notifications) allow extracting an ML or notification worker later without rewriting domain logic.

---

## 2. Prototype Reuse vs. Replacement

| Existing Prototype Asset | Disposition | Usage in Production System |
| --- | --- | --- |
| `STRINGS` (`en`, `hi`, `kn`), `formatTime()`, `formatBags()` in `index.html` | **Reuse & Expand** | Move into `packages/shared` as deterministic localized response templates (removing hardcoded `₹15` / `"Ramesh"` demo strings and adding collector-progress & error templates). |
| Partial-slot logic (`askSlot`, `askTime`, `askBags`) & explicit confirmation rule | **Reuse as Domain Policy** | Enforce server-side inside `bookings` module so neither UI nor ML can skip review/confirmation. |
| `tests/parser.test.mjs` (76 multilingual & state cases) | **Reuse & Adapt** | Preserve untouched for the prototype; adapt its multilingual fixtures as the NLU evaluation benchmark and booking-policy regression suite. |
| Rule-based `extractIntent`, `WASTE_MAP`, `COLL_ACT` in `index.html` | **Replace** | Replace as primary NLU with server-side ML structured extraction (`NluProvider`); rule/keyword checks remain only as deterministic schema/policy validation and optional offline emergency guard. |
| Browser-only `SpeechRecognition` as primary voice input | **Replace Primary** | Replace with `MediaRecorder` audio capture → server-side multilingual `SttProvider` so EN/HI/KN/mixed speech works across browsers without upfront locale lock; Web Speech synthesis remains optional for playback. |
| 420px single-file UI & in-memory `state` | **Replace** | Replace with responsive multi-screen React + Vite frontend and PostgreSQL persistence. |

---

## 3. Validated Technology Stack & Operational Considerations

| Layer | Technology | Rationale & Trade-Offs |
| --- | --- | --- |
| **Frontend** | React 19 + TypeScript + Vite + Tailwind CSS | Responsive mobile/tablet/desktop dashboards, strict TS contracts shared with backend, fast static CDN hosting. Preferred over Next.js because authenticated dashboards + API calls do not need SSR runtime complexity. |
| **Backend** | Node.js (v26) + TypeScript + Fastify + Zod | Single language across stack; compatible with `node:test`; low-overhead Fastify schema validation and SSE streaming; strict Zod validation of API inputs and ML JSON outputs. |
| **Database** | PostgreSQL 16 (Docker in local dev) + Drizzle ORM | ACID transactions, `SELECT ... FOR UPDATE` row locking (preventing concurrent collector double-accept), partial unique indexes, explicit Drizzle SQL migrations. Local development runs PostgreSQL in a Docker container with a persistent volume (`docker-compose.yml` added in M2; hosted DB is never mandatory locally, and SQLite is never silently substituted). |
| **Voice & ML** | Replaceable `SttProvider` & `NluProvider` interfaces (initially `MockSttProvider` & `MockNluProvider`; real ML providers selected later) | Production requirement remains true ML-powered multilingual natural-language understanding across EN, HI, KN, and code-switched speech. During M2 and initial M4 development/CI, deterministic mock providers run without external API keys behind strict provider interfaces so booking/conversation business logic contains zero provider-specific code. Mock results are explicitly labeled as mock and never treated as real multilingual recognition. |
| **Background Tasks** | In-process Fastify interval sweeps + PostgreSQL timestamps | Handles offer expiration (`5 min`), draft expiry (`2 hr`), and conversation TTL (`30 d`) without requiring Redis or separate job-queue infrastructure initially. |

### Local Development Database & Operational Considerations
- **Docker Prerequisite (`CD-08`):** Local development requires Docker Engine / Docker Compose to run PostgreSQL 16 locally (`docker-compose.yml` with a persistent named volume, delivered after Milestone 2 approval). Documentation created in Milestone 2 will cover exact startup, shutdown, `DATABASE_URL` configuration, Drizzle migration execution, and safe DB reset commands.
- **HTTPS Requirement:** Browser `MediaRecorder` microphone capture requires a secure context (`https://` in production, `http://localhost` in dev).
- **Hosting Footprint (Milestone 7 Estimate):**
  - Frontend static assets: Cloudflare Pages / Vercel / static CDN (typically \$0/month on starter tiers).
  - Backend API container: 1 always-on small container (512MB–1GB RAM, e.g., Fly.io / Render / Railway / Cloud Run min-1) to keep SSE connections alive and avoid cold starts (~USD \$5–\$15/month).
  - Managed PostgreSQL 16: Neon / Supabase / RDS starter (~USD \$0–\$20/month depending on storage/backups).
- **Variable ML Operating Costs (Post-Mock Integration):**
  - Once real STT/NLU providers are approved (`UD-08`), usage-based ML calls will be bounded by per-user rate limits, 25-second / 2MB audio caps, and direct UI quick-booking that incurs zero ML cost.

---

## 4. Database Schema (PostgreSQL 16 + Drizzle)

### Identity, Profiles & Security
1. **`users`**
   - `id (uuid PK)`, `email (text unique nullable)`, `phone (text unique nullable)`, `password_hash (text not null)`, `role ('RESIDENT' | 'COLLECTOR' | 'ADMIN')`, `preferred_lang ('en' | 'hi' | 'kn')`, `status ('ACTIVE' | 'SUSPENDED')`, `created_at`, `updated_at`.
   - Constraint: `email IS NOT NULL OR phone IS NOT NULL`.
2. **`refresh_tokens`**
   - `id (uuid PK)`, `user_id (FK -> users.id)`, `token_hash (text unique)`, `family_id (uuid)`, `expires_at (timestamptz)`, `revoked_at (timestamptz nullable)`, `user_agent (text)`, `created_at`.
3. **`password_reset_tokens`**
   - `id (uuid PK)`, `user_id (FK -> users.id)`, `token_hash (text unique)`, `expires_at (timestamptz)`, `used_at (timestamptz nullable)`, `created_at`.
4. **`resident_profiles`**
   - `user_id (PK, FK -> users.id)`, `full_name (text)`, `household_size (int nullable)`, `default_address_id (uuid nullable)`, `updated_at`.
5. **`collector_profiles`**
   - `user_id (PK, FK -> users.id)`, `full_name (text)`, `vehicle_type (text)`, `vehicle_number (text)`, `identity_doc_type (text)`, `identity_doc_last4 (text)`, `verification_status ('PENDING' | 'APPROVED' | 'SUSPENDED')`, `verified_by_admin_id (FK -> users.id nullable)`, `verified_at (timestamptz nullable)`, `availability_status ('ONLINE' | 'BUSY' | 'OFFLINE')`, `service_wards (text[])`, `shift_lat (double precision nullable)`, `shift_lng (double precision nullable)`, `last_assigned_at (timestamptz nullable)`, `completed_count (int default 0)`, `updated_at`.
6. **`addresses`**
   - `id (uuid PK)`, `resident_id (FK -> users.id)`, `label (text)`, `flat_or_house (text)`, `street_line (text)`, `ward_or_area (text not null)`, `landmark (text nullable)`, `city (text default 'Bengaluru')`, `pincode (text)`, `lat (double precision nullable)`, `lng (double precision nullable)`, `is_default (boolean default false)`, `created_at`, `deleted_at (timestamptz nullable)`.

### Pre-Confirmation Drafts & Active Bookings (Strict Separation)
7. **`pickup_drafts`** *(Temporary `DRAFT` and `AWAITING_CONFIRMATION` records — never eligible for collector dispatch)*
   - `id (uuid PK)`, `resident_id (FK -> users.id)`, `target_booking_id (FK -> bookings.id nullable)` *(null for new booking draft; populated when drafting a modification to an existing booking)*, `status ('DRAFT' | 'AWAITING_CONFIRMATION' | 'CONFIRMED_CONSUMED' | 'ABANDONED' | 'EXPIRED')`, `address_id (FK -> addresses.id nullable)`, `wet_bags (int default 0)`, `dry_bags (int default 0)`, `other_bags (int default 0)`, `scheduled_date (date nullable)`, `slot_start_at (timestamptz nullable)`, `slot_end_at (timestamptz nullable)`, `slot_label (text nullable)`, `notes (text nullable)`, `source_channel ('VOICE' | 'TEXT' | 'UI')`, `source_lang ('en' | 'hi' | 'kn')`, `expires_at (timestamptz not null)`, `created_at`, `updated_at`.
8. **`bookings`** *(Persisted active & historical bookings — created ONLY upon explicit resident confirmation)*
   - `id (uuid PK)`, `resident_id (FK -> users.id)`, `address_id (FK -> addresses.id)`, `source_draft_id (FK -> pickup_drafts.id unique nullable)`, `assigned_collector_id (FK -> users.id nullable)`, `idempotency_key (text nullable)`, `status ('CONFIRMED' | 'ASSIGNED' | 'ON_THE_WAY' | 'ARRIVED' | 'COLLECTED' | 'UNABLE_TO_COLLECT' | 'CANCELLED')`, `dispatch_state ('PENDING_DISPATCH' | 'OFFERED' | 'AWAITING_COLLECTOR' | 'ASSIGNED' | 'CLOSED')`, `wet_bags (int not null)`, `dry_bags (int not null)`, `other_bags (int not null)`, `scheduled_date (date not null)`, `slot_start_at (timestamptz not null)`, `slot_end_at (timestamptz not null)`, `slot_label (text not null)`, `notes (text nullable)`, `source_channel ('VOICE' | 'TEXT' | 'UI')`, `source_lang ('en' | 'hi' | 'kn')`, `confirmed_at (timestamptz not null)`, `cancelled_at (timestamptz nullable)`, `cancel_reason (text nullable)`, `version (int not null default 1)`, `created_at`, `updated_at`.
   - Constraints: `UNIQUE (resident_id, idempotency_key) WHERE idempotency_key IS NOT NULL`; `CHECK (wet_bags + dry_bags + other_bags > 0)`.
9. **`booking_status_history`** *(Append-only audit trail)*
   - `id (uuid PK)`, `booking_id (FK -> bookings.id)`, `from_status (text nullable)`, `to_status (text not null)`, `actor_user_id (FK -> users.id nullable)`, `actor_role (text not null)`, `note (text nullable)`, `metadata (jsonb nullable)`, `created_at`.
10. **`collector_assignments`**
    - `id (uuid PK)`, `booking_id (FK -> bookings.id)`, `collector_id (FK -> users.id)`, `wave_number (int not null default 1)`, `status ('OFFERED' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'REASSIGNED' | 'COMPLETED')`, `distance_km (double precision nullable)`, `offered_at (timestamptz not null)`, `expires_at (timestamptz not null)`, `responded_at (timestamptz nullable)`, `rejection_reason (text nullable)`.
    - Partial unique index: `UNIQUE (booking_id) WHERE status = 'ACCEPTED'`.
11. **`collection_records`**
    - `id (uuid PK)`, `booking_id (unique FK -> bookings.id)`, `collector_id (FK -> users.id)`, `actual_wet_bags (int not null)`, `actual_dry_bags (int not null)`, `actual_other_bags (int not null)`, `outcome ('COLLECTED' | 'UNABLE_TO_COLLECT')`, `unable_reason (text nullable)`, `collector_notes (text nullable)`, `recorded_at (timestamptz not null)`.

### Van Status, Assistant Context, Notifications & Admin Audit
12. **`ward_schedules`** *(Configured schedule metadata — NOT live GPS)*
    - `id (uuid PK)`, `ward_or_area (text unique not null)`, `schedule_summary_en (text)`, `schedule_summary_hi (text)`, `schedule_summary_kn (text)`, `typical_window_start (text)`, `typical_window_end (text)`, `is_active (boolean)`, `updated_by_admin_id (FK -> users.id nullable)`, `updated_at`.
13. **`ward_van_observations`** *(Last-reported pass observations — explicitly timestamped)*
    - `id (uuid PK)`, `ward_or_area (text not null)`, `street_or_landmark (text nullable)`, `reported_by_user_id (FK -> users.id nullable)`, `reporter_role ('RESIDENT' | 'COLLECTOR' | 'ADMIN')`, `observed_at (timestamptz not null)`, `notes (text nullable)`, `created_at`.
14. **`notifications`**
    - `id (uuid PK)`, `user_id (FK -> users.id)`, `booking_id (FK -> bookings.id nullable)`, `event_type (text)`, `channel ('IN_APP' | 'SMS' | 'WHATSAPP' | 'PUSH')`, `locale ('en' | 'hi' | 'kn')`, `title (text)`, `body (text)`, `status ('QUEUED' | 'DEV_LOGGED' | 'SENT' | 'FAILED' | 'READ')`, `provider_ref (text nullable)`, `created_at`, `read_at (timestamptz nullable)`.
15. **`conversation_turns`**
    - `id (uuid PK)`, `session_id (uuid not null)`, `user_id (FK -> users.id)`, `role_context ('RESIDENT' | 'COLLECTOR')`, `draft_id (FK -> pickup_drafts.id nullable)`, `input_mode ('VOICE' | 'TEXT')`, `raw_transcript (text)`, `detected_lang (text)`, `ml_structured_json (jsonb)`, `assistant_reply (text)`, `expires_at (timestamptz not null)`, `created_at`.
16. **`admin_audit_logs`**
    - `id (uuid PK)`, `admin_user_id (FK -> users.id)`, `action (text)`, `target_type (text)`, `target_id (text)`, `reason (text nullable)`, `metadata (jsonb nullable)`, `created_at`.

> **Future Payment Seam (Not Built in M2–M7):** If pricing/UPI is approved later, a separate `booking_charges` / `payment_records` table can reference `bookings.id` and subscribe to `booking.collected` events without altering the core schema above.

---

## 5. Booking Confirmation, Persistence & State Model

### Exact Stage Distinction
1. **`DRAFT` (in `pickup_drafts` only):**
   - Temporary, incomplete pickup parameters are being gathered (e.g., Resident said *"Take my trash"* or *"2 wet bags"* without a time/address).
   - **No row exists in `bookings`.** Not visible to collectors; never eligible for dispatch.
2. **`AWAITING_CONFIRMATION` (in `pickup_drafts` only):**
   - All required fields are present and validated (`address_id`, `wet + dry + other > 0`, valid future `slot_start_at`/`slot_end_at`).
   - Resident sees a structured confirmation preview card and must explicitly confirm (via Confirm button or confirmed voice turn).
   - **Still no row in `bookings`** and **never dispatched to collectors**.
3. **`CONFIRMED` (persisted in `bookings`):**
   - Created **atomically** when the resident explicitly calls confirm (`POST /api/pickup-drafts/:id/confirm`).
   - Marks `pickup_drafts.status = 'CONFIRMED_CONSUMED'`, inserts `bookings` (`status = 'CONFIRMED'`), inserts `booking_status_history` (`NULL -> CONFIRMED`), triggers `NotificationService`, and **enqueues collector dispatch**.

### Abandoned Draft Handling
- Every `pickup_drafts` row has `expires_at = NOW() + INTERVAL '2 hours'` (extended on each edit turn).
- When a resident starts a brand-new booking intent or explicitly discards a draft (`DELETE /api/pickup-drafts/:id`), open `DRAFT`/`AWAITING_CONFIRMATION` drafts for that session are marked `ABANDONED`.
- A periodic cleanup sweep deletes or archives `EXPIRED`/`ABANDONED` drafts older than 24 hours.

### Active Booking State Transitions (`bookings.status`)
```
[pickup_drafts: DRAFT ──(all fields valid)──► AWAITING_CONFIRMATION]
                                                      │
                                    (explicit resident confirmation)
                                                      ▼
                                                  CONFIRMED ◄──────────────────────┐
                                                 /         \                       │
                        (resident cancel) ◄─────/           \──► ASSIGNED ─────────┤ (collector rejects/releases
                                               ▼                    │               │  before ON_THE_WAY)
                                           CANCELLED                ▼               │
                                               ▲                ON_THE_WAY          │
                                               │ (resident          │               │
                                               │  cancel            ▼               │
                                               │  before ARRIVED) ARRIVED           │
                                                                 /       \          │
                                                                ▼         ▼         │
                                                          COLLECTED   UNABLE_TO_COLLECT
```
- **Modification after `CONFIRMED`:** Allowed while `status IN ('CONFIRMED', 'ASSIGNED', 'ON_THE_WAY')` (forbidden once `ARRIVED` or terminal). Modifications create a draft linked via `target_booking_id`, transition to `AWAITING_CONFIRMATION` preview, and update `bookings` (incrementing `version`) **only** after explicit confirmation. If `address_id` or `slot` changes significantly while `ASSIGNED`, the current collector assignment is cancelled/notified and re-dispatched if needed.

---

## 6. Collector Dispatch & Assignment Design

Designed realistically for an initial Bengaluru rollout without municipal telemetry:

1. **Eligibility Criteria:**
   - `users.role = 'COLLECTOR'`, `users.status = 'ACTIVE'`, `collector_profiles.verification_status = 'APPROVED'`, `collector_profiles.availability_status = 'ONLINE'`.
   - `booking`'s `addresses.ward_or_area` is contained in `collector_profiles.service_wards`.
   - Active workload below cap (`COUNT(active ASSIGNED/ON_THE_WAY/ARRIVED) < MAX_ACTIVE_JOBS`, default `3`), and collector has not previously `REJECTED`/`EXPIRED` on this `booking_id`.
2. **Ranking & Distance:**
   - Primary filter: exact `ward_or_area` match.
   - Ranking among eligible collectors: if both `addresses.(lat, lng)` and `collector_profiles.(shift_lat, shift_lng)` are present, sort by Haversine distance ascending (`distance_km` shown as approximate estimate on job card); otherwise sort by `last_assigned_at ASC NULLS FIRST` (fair round-robin). Continuous background GPS tracking is **not** required.
3. **Offer Fan-Out & Validity:**
   - **Wave Broadcast (`WAVE_SIZE = 3`, configurable):** Offer simultaneously to top `3` eligible collectors in the ward by inserting `collector_assignments` rows with `status = 'OFFERED'` and `expires_at = NOW() + INTERVAL '5 minutes'`.
   - Wave notifications push to those collectors via SSE (+ configured push/SMS adapter).
4. **Simultaneous Acceptance Prevention:**
   - `POST /api/collector/jobs/:id/accept` runs inside a PostgreSQL transaction:
     1. `SELECT * FROM bookings WHERE id = $1 FOR UPDATE` (acquires row lock).
     2. Verify `bookings.status = 'CONFIRMED'` and caller holds an unexpired `OFFERED` assignment.
     3. Update caller's `collector_assignments` to `ACCEPTED` (`responded_at = NOW()`); partial unique index `UNIQUE (booking_id) WHERE status = 'ACCEPTED'` enforces single-winner at DB level.
     4. Mark sibling `OFFERED` rows for that `booking_id` as `EXPIRED`.
     5. Update `bookings` (`status = 'ASSIGNED'`, `dispatch_state = 'ASSIGNED'`, `assigned_collector_id = collectorId`, `version + 1`), append `booking_status_history`, update `collector_profiles.last_assigned_at`.
     6. Any concurrent second collector receives `409 Conflict (JOB_ALREADY_CLAIMED)`.
5. **Rejection, Timeout & Reassignment:**
   - On `reject`, caller's assignment becomes `REJECTED`; if any sibling `OFFERED` rows remain unexpired, wait for them; once all wave offers are `REJECTED` or `EXPIRED`, the dispatch sweep launches `wave_number + 1` to the next up to 3 un-offered eligible collectors in the ward.
   - If a collector must release an `ASSIGNED` job before `ON_THE_WAY`, `bookings.status` reverts `ASSIGNED -> CONFIRMED`, `dispatch_state` resets to `PENDING_DISPATCH`, and the next dispatch wave runs.
6. **No Eligible Collector Available:**
   - Booking remains safely persisted in `bookings` (`status = 'CONFIRMED'`, `dispatch_state = 'AWAITING_COLLECTOR'`).
   - Resident dashboard displays honest status (*"Confirmed — waiting for an available collector in your ward"*).
   - Whenever any approved collector in that ward switches `availability_status` to `'ONLINE'` or completes a job, `DispatchService` immediately sweeps `AWAITING_COLLECTOR` bookings for their wards.
   - If a booking remains `AWAITING_COLLECTOR` within 30 minutes of `slot_start_at`, an `ADMIN` alert/notification is logged and the resident is prompted to keep waiting, reschedule, or cancel.

---

## 7. Van-Status Information Model (No Faked Live Tracking)

BinG strictly separates three levels of municipal van information:

| Tier | Source | Initial Release? | How Presented to Resident |
| --- | --- | --- | --- |
| **1. Configured Ward Schedule** (`ward_schedules`) | Admin-configured / published ward collection window metadata | **Yes (Seeded/Admin-managed)** | Explicitly labeled *"Configured ward schedule"* with last-updated date. |
| **2. Last-Reported Collection Observation** (`ward_van_observations`) | Timestamped reports from coordinators, collectors, or residents | **Yes (Optional timestamped reports)** | Explicitly labeled *"Last reported pass at [time] on [date]"*; marked stale if older than today. |
| **3. Verified Live Vehicle Telemetry** | Authorized municipal/partner AVL GPS feed | **No (Future Integration Only)** | Never simulated. Only displayed if a verified feed is integrated in the future. |

- **When data is missing or stale:** `GET /api/van-status?ward=...` returns `{ schedule: null | {...}, latest_observation: null | {...}, is_observation_today: boolean, live_tracking_available: false }`. Both the UI and assistant tell the resident transparently: *"No municipal van pass has been reported for [ward] today"* (plus the configured schedule window if present) and offer to start a pickup draft (`DRAFT`).

---

## 8. ML & Speech-Recognition Architecture (8 Stages)

> **Initial Development Strategy (`CD-10`):** Stages 2 (`SttProvider`) and 4 (`NluProvider`) are abstracted behind clean, replaceable interfaces. During Milestone 2 and initial Milestone 4 development/CI, deterministic `MockSttProvider` and `MockNluProvider` run with zero external API keys, clearly labeled as mock mode in developer documentation and the UI. Neither `bookings` nor `conversation` business logic may contain provider-specific code, and mocks must never be presented as real multilingual recognition or replace the target ML requirement with a fixed phrase parser.

1. **Input Capture:** Text input OR `MediaRecorder` audio clip (`<= 2 MB`, `<= 25s`) uploaded to `POST /api/assistant/transcribe`.
2. **STT Transcription (`SttProvider`):** Server-side `SttProvider` interface (`MockSttProvider` initially; replaceable with approved multilingual ML STT adapters such as Whisper/OpenAI/Sarvam/Google under `UD-08`). Accepts optional user-selected `language_hint` (`hi`/`kn`/`en`) or omits hint in `Auto` mode to support code-switching.
3. **Language Identification:** Jointly identifies `detected_language` (`en`, `hi`, `kn`, `mixed`) and `reply_language` (`en`, `hi`, `kn`), **preserving any explicit user language lock** (`preferred_lang` / active session lock) so Hindi/Kannada users are never silently flipped back to English.
4. **Structured ML NLU (`NluProvider`):** Server-side `NluProvider` interface (`MockNluProvider` initially for deterministic tests/dev; replaceable with strict JSON Schema ML Structured Outputs under `UD-08`), always validated by **Zod**:
   - **Intents:** `create_pickup`, `confirm_booking`, `modify_booking`, `cancel_booking`, `booking_status`, `van_status`, `collector_accept`, `collector_reject`, `update_collection_status`, `general_question`, `unknown`.
   - **Entities:** `wet_bags`, `dry_bags`, `other_bags`, `clear_categories`, `pickup_date`, `pickup_time_24h`, `time_window`, `address_ref`, `booking_ref`, `target_status`, `negated`, `missing_fields`, `ambiguity_reason`, `confidence`.
5. **Context Resolution:** Passes recent `conversation_turns` (up to 6 turns), active `pickup_drafts` state, active confirmed `bookings` summary, saved `addresses` labels, and current `Asia/Kolkata` date/time to resolve follow-ups (*"actually make it 9"*, *"add one more dry bag"*, *"no, cancel that"*).
6. **Deterministic Validation & Safety Gate:**
   - **NLU outputs proposals only; it never executes DB mutations directly.**
   - `AssistantOrchestrator` enforces `req.user.role` permissions, blocks negated actions, requests clarification when `confidence < 0.65` or `ambiguity_reason` is set, merges validated entities into `pickup_drafts`, and returns an `AWAITING_CONFIRMATION` preview requiring explicit confirmation.
7. **Localized Response Generation:** Renders deterministic `STRINGS[reply_language]` templates populated solely from server-validated draft/booking records.
8. **Voice & Text Response:** Returns `{ reply_text, reply_language, draft, active_booking, ui_action, provider_mode }`; client displays the updated card (showing an explicit *Mock Assistant Mode* badge whenever mock providers are active) and speaks via browser `speechSynthesis` (or optional replaceable `TtsProvider`).

---

## 9. API Surface

All endpoints under `/api/v1`, JSON validated with Zod, authenticated via `Authorization: Bearer <accessToken>` (except `/auth/*` public routes and `/healthz`).

- **Auth:** `POST /auth/register/resident`, `POST /auth/register/collector`, `POST /auth/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/password-reset/request`, `POST /auth/password-reset/confirm`, `GET /auth/me`
- **Resident Profile & Addresses:** `GET/PATCH /resident/profile`, `GET/POST/PATCH/DELETE /resident/addresses`
- **Assistant & Drafts:** `POST /assistant/transcribe`, `POST /assistant/message`, `GET /assistant/session`, `DELETE /assistant/session`, `GET/PATCH/DELETE /pickup-drafts/:id`, `POST /pickup-drafts/:id/confirm` *(requires `Idempotency-Key`, creates `CONFIRMED` booking)*
- **Bookings (Resident):** `GET /bookings`, `GET /bookings/:id`, `POST /bookings/:id/modify-draft`, `POST /bookings/:id/cancel`
- **Van Status:** `GET /van-status`
- **Collector Ops:** `PATCH /collector/availability`, `GET /collector/jobs`, `POST /collector/jobs/:id/accept`, `POST /collector/jobs/:id/reject`, `PATCH /collector/jobs/:id/status`, `GET /collector/history`
- **Notifications & Real-Time:** `GET /notifications`, `PATCH /notifications/:id/read`, `GET /events` *(SSE stream)*
- **Admin Ops (`ADMIN` role):** `GET /admin/collectors`, `PATCH /admin/collectors/:id/verification`, `PUT /admin/ward-schedules/:ward`, `POST /admin/ward-observations`, `GET /admin/audit-logs`, `GET /admin/unassigned-bookings`

---

## 10. Resident & Collector Journeys + UI Direction

- **Responsive Design System:** Mobile-first bottom navigation (`<768px`), persistent sidebar + multi-column cards on tablet/desktop (`>=768px`), civic emerald (`#0F766E`) + cobalt AI state (`#1D4ED8`) + slate neutrals, `Plus Jakarta Sans` + `Noto Sans Devanagari` + `Noto Sans Kannada`, `>=44px` touch targets, explicit loading skeletons, empty states, error banners, and offline notice.
- **Resident Screens:** Login/Register, Resident Dashboard (Saved Address, Integrated Voice/Text Assistant drawer/panel with explicit `Auto / EN / ಹಿಂ / ಕನ್` selector and a visible mock-mode banner when mock STT/NLU providers are active, Quick Book form, Active Booking Tracker, Recent History, Notifications), Booking Detail & Timeline, Addresses/Profile/Settings.
- **Collector Screens:** Collector Registration (explicit `PENDING` verification notice until admin approval) & Login, Collector Dashboard (accessible operationally only when `APPROVED`; Online/Offline toggle + optional ward shift check-in, Incoming Job Offers with masked area/distance/waste/slot + Accept/Reject, Active Job Stepper `ON_THE_WAY` → `ARRIVED` → `COLLECTED`/`UNABLE_TO_COLLECT` + Map deep link, Completed Jobs History).
- **Admin View (Minimal Operational Console):** Approve/suspend collectors, configure ward schedules, view unassigned alerts & audit logs.

---

## 11. Security, Privacy & Governance Design

1. **Collector Identity Verification & Admin Bootstrap (`CD-09`):**
   - Collector registration always starts at `verification_status = 'PENDING'`. Only an authorized `ADMIN` can transition a collector to `'APPROVED'` or `'SUSPENDED'`, with every decision written to `admin_audit_logs`. Unapproved or suspended collectors cannot go `ONLINE`, view operational jobs, or accept pickups.
   - Public registration cannot create `ADMIN` accounts. Initial `ADMIN` creation uses a secure, documented CLI setup/seed command accepting credentials via environment variables or interactive CLI input—never hardcoded credentials or committed secrets. Auto-approval is forbidden in production and disabled in development unless approved as a separate decision.
2. **Account Recovery & Password Reset:** Single-use 32-byte random reset tokens stored SHA-256 hashed in `password_reset_tokens` (15-minute TTL). Resetting a password revokes all `refresh_tokens` for that user. Delivery uses the `NotificationAdapter` (`DevLog` in dev; email/SMS once configured).
3. **Token Storage & Session Security:** Passwords hashed with `Argon2id`. Short-lived JWT access tokens (`15m`) kept **in memory** only (never `localStorage`). Refresh tokens (`14d`) stored in `HttpOnly; Secure; SameSite=Lax` cookies scoped to `/api/v1/auth` with token rotation and `family_id` reuse detection; `Origin` header verified on cookie-authenticated endpoints.
4. **Resident Address & Contact Protection:** Unaccepted `OFFERED` job views expose only `ward_or_area`, approximate distance, waste counts, and slot — **no** flat/house number, street line, or resident phone/email. Exact pickup address is exposed only to the `ASSIGNED` collector for the duration of the active stop (`ASSIGNED` → `ARRIVED`), and masked once `COLLECTED`/`CANCELLED`.
5. **Collector Location Retention:** No continuous GPS breadcrumb history. Only optional shift-start coordinates (`shift_lat`, `shift_lng`) are stored on `collector_profiles`, overwritten on update, and nulled when switching `OFFLINE`.
6. **Conversation Retention & Deletion:** Audio uploads are processed transiently in memory (never written to persistent storage). `conversation_turns` text/JSON rows expire after 30 days (`expires_at` purge sweep) and can be cleared immediately by the resident via `DELETE /api/v1/assistant/session`.
7. **RBAC & Admin Audit Logging:** Explicit `RESIDENT`, `COLLECTOR`, `ADMIN` role checks + object-ownership checks on every endpoint. `ADMIN` accounts cannot self-register. Every admin approval, suspension, schedule update, or manual intervention writes an immutable `admin_audit_logs` record.
8. **Rate Limits & Audio Hardening:** Per-IP + per-user rate limiting via `@fastify/rate-limit` (strict buckets on auth, password reset, and `/assistant/transcribe`); audio validation checks `<= 2 MB`, allowed audio MIME types, and magic-byte headers; outbound ML calls enforce 10–12s timeouts.
9. **Regulatory Posture:** No formal DPDP Act / GDPR compliance certification is claimed here; the controls above implement privacy-by-design data minimization and retention limits that should undergo legal review before public launch.

---

## 12. Notification Architecture

- `NotificationService` writes persistent `notifications` rows and pushes real-time UI updates over authenticated SSE (`GET /api/v1/events`) for: booking confirmed, collector assigned/accepted, collector on the way, collector arrived, collection completed/unable to collect, booking modified/cancelled, and collector new-job offer.
- External channels (`SMS`, `WHATSAPP`, `PUSH`) sit behind a replaceable `NotificationAdapter` interface.
- Default `DevLogNotificationAdapter` logs payloads and sets `status = 'DEV_LOGGED'` — **never** pretending real external delivery occurred.
