# BinG — Implementation Plan (Milestones 2–7)

> **Precondition:** Implementation begins only after Milestone 1 documents (`docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/DECISIONS.md`) are approved. Confirmed decisions (`CD-01`–`CD-10`) are locked in; remaining open decisions (`UD-04`–`UD-08`) must be resolved before their target milestones.  
> **Scope Exclusion:** Payments, pricing, UPI integration, cash tracking, and collector payouts are excluded from Milestones 2–7. Live municipal GPS feeds are not assumed.  
> **Prototype Preservation:** Keep root `index.html`, `README.md`, `docs/BUGS.md`, and `tests/parser.test.mjs` untouched as reference material.

---

## Milestone 2 — Foundation (Monorepo, Docker DB, Auth, RBAC & Provider Interfaces)

**Goal:** Establish the TypeScript monorepo, Docker-backed PostgreSQL database and Drizzle migrations, authentication, secure admin bootstrap, collector pending-verification gate, RBAC/ownership enforcement, and replaceable STT/NLU/Notification provider interfaces with mock implementations.

- **Deliverables:**
  1. Monorepo setup: `/apps/web` (Vite + React + TS + Tailwind), `/apps/api` (Fastify + TS + Zod), `/packages/shared` (shared schemas, enums, provider interfaces, localized `STRINGS`).
  2. Local Docker PostgreSQL 16 setup (`docker-compose.yml` + persistent named volume) and README/dev docs detailing Docker prerequisite, startup, shutdown, connection configuration, Drizzle migration workflow, and database reset procedures (never substituting SQLite).
  3. PostgreSQL 16 + Drizzle schema & initial SQL migrations covering `users`, `refresh_tokens`, `password_reset_tokens`, `resident_profiles`, `collector_profiles`, `addresses`, `pickup_drafts`, `bookings`, `booking_status_history`, `collector_assignments`, `collection_records`, `ward_schedules`, `ward_van_observations`, `notifications`, `conversation_turns`, `admin_audit_logs`.
  4. Auth module: Resident & Collector registration (collectors always initialized with `verification_status = 'PENDING'`; no public admin self-registration), Argon2id password hashing, in-memory JWT + rotating `HttpOnly` refresh cookie, password reset token flow (`DevLog` adapter), logout/revocation.
  5. Secure Admin bootstrap & verification ops: documented admin seed/setup CLI command reading credentials securely via environment variables or interactive prompt (zero hardcoded credentials/committed secrets), plus `ADMIN` approve/suspend collector endpoints recording `admin_audit_logs` (no production auto-approval; no dev auto-approval without separate decision).
  6. RBAC & ownership middleware (`RESIDENT`, `COLLECTOR`, `ADMIN`), collector verification check blocking unapproved/suspended collectors from operational routes, `@fastify/rate-limit`, structured logging, `/healthz`.
  7. Replaceable provider interfaces (`SttProvider`, `NluProvider`, `NotificationAdapter`) + initial `MockSttProvider`, `MockNluProvider`, and `DevLogNotificationAdapter` runnable without external API keys or credentials and cleanly separated from domain rules.
- **Dependencies:** Docker & Docker Compose installed locally (`CD-08`), `JWT_SECRET`, and secure runtime/interactive admin setup credentials (`CD-09`). **No** hosted DB and **no** OpenAI or external ML API key required.
- **Acceptance Criteria:**
  1. Docker PostgreSQL starts cleanly with a persistent volume (`docker compose up -d`).
  2. Drizzle database migrations execute cleanly from an empty PostgreSQL database.
  3. Secure admin setup/seed CLI command creates an `ADMIN` account from env/interactive input without committed secrets, and public admin self-registration is rejected.
  4. Collector registration creates a `PENDING` account.
  5. Admin approval is required before a collector can access operational jobs (verified by integration tests blocking `PENDING`/`SUSPENDED` collectors, enforcing RBAC/ownership across roles, and writing `admin_audit_logs`; refresh token reuse revokes the token family).
  6. `MockSttProvider` and `MockNluProvider` execute deterministically in dev/tests with zero external API credentials.
  7. Provider interfaces (`SttProvider`, `NluProvider`, `NotificationAdapter`) are strictly replaceable via DI/config with zero provider-specific logic inside booking or conversation domain modules.
  8. Existing prototype files (`index.html`, `README.md`, `docs/BUGS.md`, `tests/parser.test.mjs`) and the 76/76 prototype test suite remain preserved untouched.

---

## Milestone 3 — Resident, Collector & Admin User Interfaces

**Goal:** Build the responsive multi-screen web application with complete Resident, Collector, and minimal Admin workflows backed by Milestone 2 auth, RBAC, and profile/address/admin APIs before wiring live assistant & dispatch workflows.

- **Deliverables:**
  1. Design system (palette, typography with Devanagari & Kannada font support, `>=44px` touch targets, loading/empty/error/offline states, responsive bottom nav on mobile + sidebar on desktop).
  2. Auth & Onboarding screens (Login, Resident Registration, Collector Registration with explicit `PENDING` approval notice, Password Reset).
  3. Resident screens: Dashboard (saved address, quick-book draft/confirm form, integrated Voice/Text Assistant panel shell with `Auto / EN / ಹಿಂ / ಕನ್` selector and explicit mock-mode indicator when active, active pickup stepper, booking history, notifications), Booking Detail view, Profile/Addresses/Settings (including conversation history clear).
  4. Collector screens: Dashboard (gated by `APPROVED` status; Online/Offline toggle, optional shift check-in, incoming job queue with masked ward-level preview, active job detail with Map deep link & status progression buttons, completed history).
  5. Minimal Admin screen: approve/suspend `PENDING` collectors (audited), configure `ward_schedules`, post `ward_van_observations`, inspect `admin_audit_logs` & `AWAITING_COLLECTOR` bookings.
- **Dependencies:** Milestone 2 Docker PostgreSQL, Auth, RBAC, Admin collector-approval APIs, Profile/Address APIs.
- **Acceptance Criteria:**
  - Unapproved (`PENDING`) collectors see verification-pending state and cannot access operational collector job views or actions.
  - Responsive verification with zero horizontal overflow at `360px`, `768px`, and `1280px`.
  - All API errors, empty states, and offline banner render cleanly without crashes.

---

## Milestone 4 — ML Recognition & Voice Pipeline

**Goal:** Implement the 8-stage voice/text assistant pipeline using replaceable `SttProvider` and `NluProvider` adapters — starting with deterministic `MockSttProvider` / `MockNluProvider` (`CD-10`) with strict ML safety validation, explicit confirmation gating, and localized deterministic responses — while keeping production-ready interfaces for future real multilingual ML providers (`UD-08`).

- **Deliverables:**
  1. Browser `MediaRecorder` capture (`<= 25s`, `<= 2MB`) + Web Speech synthesis / TTS playback controls.
  2. `/api/v1/assistant/transcribe` with MIME/magic-byte/size validation and ephemeral audio handling (no persistent raw audio).
  3. Pipeline integration of `MockSttProvider` & `MockNluProvider` (from Milestone 2 interfaces) with strict JSON Schema + Zod validation on `NluResult` outputs, clear dev/UI labeling that mock mode is active (never presenting mock outputs as real multilingual ML recognition), and zero provider-specific branches inside conversation or booking rules.
  4. `ConversationService`: persists `conversation_turns` (30-day TTL) + `pickup_drafts` (`DRAFT` and `AWAITING_CONFIRMATION`), resolves multi-turn follow-ups (*"make it 9"*, *"add one more dry bag"*, *"no, cancel that"*), preserves explicit language locks, and asks only for missing fields.
  5. `BookingPolicyService` safety gate: validates structured NLU output, rejects low-confidence/ambiguous/negated requests with localized clarification, never creates `bookings` or dispatches to collectors without explicit resident confirmation.
  6. `vanStatus` integration against `ward_schedules` and `ward_van_observations` with explicit source/freshness labeling (no faked live GPS).
- **Dependencies:** Milestone 2 DB/Auth/RBAC/Provider interfaces + Milestone 3 Assistant panel shell. **No OpenAI or external ML API key required for initial Milestone 4.** (Real provider adapter wiring depends on resolving `UD-08`.)
- **Acceptance Criteria:**
  - Automated NLU pipeline & booking-policy evaluation suite (including adapted cases from `tests/parser.test.mjs`) passes offline in CI using `MockSttProvider` and `MockNluProvider` without external credentials or network access.
  - Assistant responses and dev docs transparently indicate mock mode when running on mock providers.
  - NLU outputs never bypass explicit confirmation, RBAC, or booking validation rules.

---

## Milestone 5 — Persistent Booking, Dispatch & Collection Lifecycle

**Goal:** Complete end-to-end persistent booking creation, ward-based collector dispatch, concurrency-safe acceptance, and status progression.

- **Deliverables:**
  1. Explicit confirmation (`POST /api/v1/pickup-drafts/:id/confirm` with `Idempotency-Key`) creating `CONFIRMED` `bookings` + initial `booking_status_history`.
  2. `DispatchService`: ward matching, optional distance / round-robin ranking, wave offers (`K=3`, 5-min TTL), automatic expiry/reassignment sweep, `AWAITING_COLLECTOR` fallback & re-sweep when collectors go `ONLINE`.
  3. Row-locked collector acceptance (`SELECT ... FOR UPDATE` + partial unique index), rejection, and pre-`ON_THE_WAY` release.
  4. Status progression (`ON_THE_WAY` → `ARRIVED` → `COLLECTED` / `UNABLE_TO_COLLECT`) creating `collection_records`, plus Resident modification/cancellation with version checks and address-masking enforcement.
  5. Authenticated SSE endpoint (`GET /api/v1/events`) updating Resident and Collector dashboards in real time.
- **Dependencies:** Milestone 2 DB + Milestone 3 Dashboards + Milestone 4 Draft/Confirmation flow.
- **Acceptance Criteria:**
  - Concurrent-acceptance integration test proves only 1 collector succeeds (`200`) and the second receives `409 Conflict`.
  - Unconfirmed `DRAFT`/`AWAITING_CONFIRMATION` drafts never appear in collector queues.
  - Masked address verified on `OFFERED` jobs; full address visible only to `ASSIGNED` collector before completion.

---

## Milestone 6 — Notifications Infrastructure

**Goal:** Implement persistent notifications, real-time in-app delivery, and a pluggable external adapter layer.

- **Deliverables:**
  1. `NotificationService` wired to lifecycle events (`booking.confirmed`, `job.offered`, `job.assigned`, `collector.on_the_way`, `collector.arrived`, `collection.completed`, `collection.unable`, `booking.modified`, `booking.cancelled`).
  2. In-app notification inbox + SSE live toast/badge updates + mark-as-read API (`PATCH /api/v1/notifications/:id/read`).
  3. `NotificationAdapter` interface + `DevLogNotificationAdapter` (`status = 'DEV_LOGGED'`, honest non-delivery logging) + adapter stubs/integrations for configured SMS/WhatsApp/Web Push provider if credentials are supplied.
- **Dependencies:** Milestone 5 lifecycle events.
- **Acceptance Criteria:**
  - Every lifecycle event produces localized (`en`/`hi`/`kn`) persistent notifications scoped strictly to the owning Resident or target Collector.
  - No simulated notification is ever marked `SENT` without a real provider response.

---

## Milestone 7 — End-to-End Testing, Security Hardening & Deployment

**Goal:** Validate the full system across automated tests, live microphone hardware tests, security checks, and production deployment.

- **Deliverables:**
  1. Automated test suite running completely offline in CI using Docker/CI PostgreSQL + `MockSttProvider` / `MockNluProvider` / `DevLogNotificationAdapter`: unit tests, PostgreSQL integration tests (auth, RBAC, collector pending-gate, concurrency, dispatch waves, draft expiry, retention purge), Playwright E2E tests (desktop & mobile viewports).
  2. Live ML evaluation run against the real multilingual `SttProvider` / `NluProvider` selected under `UD-08`, covering EN, HI, KN, Romanized HI/KN, mixed speech, follow-ups, negations, and ambiguity.
  3. **Physical-device voice verification checklist** executed on desktop Chrome and Android Chrome against the approved live STT/NLU providers (mic permission grant/deny/recover, EN/HI/KN/mixed audio recording, noisy street environment, collector voice accept/reject). *(Typed-input and mock-provider tests will not substitute for live mic verification.)*
  4. Production deployment (HTTPS frontend CDN + containerized API + managed Postgres + automated migration job + CI/CD checks, with zero auto-approved collectors and zero hardcoded credentials).
- **Dependencies:** Milestones 2–6 complete; real STT/NLU provider selection & credentials (`UD-08`) and target hosting platform (`UD-07`) approved and configured; optional notification credentials configured (`UD-04`).
- **Acceptance Criteria:**
  - All offline unit, integration, and E2E suites pass in CI without external ML credentials.
  - Live multilingual ML evaluation and physical-device microphone checklist signed off on desktop and Android browsers once `UD-08` is approved.
  - Security checklist verified (no exposed keys or hardcoded admin secrets, strict rate limits, RBAC & collector verification verified, audio never stored).
