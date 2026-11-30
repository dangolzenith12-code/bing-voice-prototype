# BinG — Architectural Decisions Log (Milestone 1)

This log separates **Confirmed Decisions**, **Recommended Architectural Defaults (Pending Approval)**, and **Unresolved Decisions** requiring approval before or during implementation.

---

## A. Confirmed Decisions (Fixed Requirements)

| ID | Decision | Source / Rationale |
| --- | --- | --- |
| **CD-01** | **Two primary user roles (`RESIDENT`, `COLLECTOR`) plus minimal `ADMIN` operational role**, enforced server-side. | Prompt §1 & §6; prevents client-side privilege bypass and supports collector verification. |
| **CD-02** | **No payments, pricing, UPI, cash tracking, or collector payouts in initial M2–M7 implementation.** | Revision §2; pricing/payout policy is unfinalized. Future extension point only. |
| **CD-03** | **Explicit resident confirmation required before booking persistence (`CONFIRMED`) and collector dispatch.** | Revision §1; `DRAFT` and `AWAITING_CONFIRMATION` must never reach collectors. |
| **CD-04** | **No assumed access to municipal systems or live vehicle GPS.** | Revision §3 & §4; van status distinguishes configured schedules and timestamped reported passes from live telemetry. |
| **CD-05** | **ML NLU never executes state mutations directly.** | Architecture §3 ML Safety; backend validates structured JSON, checks permissions, and enforces state rules. |
| **CD-06** | **Replaceable external providers** (STT, NLU, Notifications, Hosting). | Revision §5 & §6; zero hardwired vendor lock-in; `DevLog` notification adapter never simulates real external delivery. |
| **CD-07** | **Preserve existing prototype (`index.html`, `README.md`, `docs/BUGS.md`, `tests/parser.test.mjs`) intact as reference material.** | Revision §7; production app lives in separate monorepo directories without breaking prototype reference. |
| **CD-08** *(formerly UD-01)* | **Development Database: Docker-based PostgreSQL.** Use PostgreSQL in a Docker container for local dev (with `docker-compose.yml` added after Milestone 2 approval), persistent Docker volume storage, documented startup/shutdown/connection/reset procedures, and Drizzle migrations. Docker is a documented local prerequisite; hosted DB is not mandatory locally, and SQLite must never be silently substituted. | Decision review §1 (`UD-01`). |
| **CD-09** *(formerly UD-03)* | **Admin Account & Collector Onboarding: Secure admin seed/setup command with manual collector approval.** Admin credentials supplied securely via environment variables or interactive prompt (no hardcoded production credentials or committed secrets; no public admin self-registration). New collectors always start at `verification_status = 'PENDING'`; only an authorized `ADMIN` can approve or suspend them (recorded in `admin_audit_logs`). No auto-approval in production, and no development auto-approval unless separately approved. | Decision review §1 (`UD-03`). |
| **CD-10** *(formerly UD-02)* | **Initial ML Providers: Deterministic mock STT and NLU providers (`MockSttProvider`, `MockNluProvider`) behind replaceable interfaces.** Used for development and automated tests with zero OpenAI/external API key required in M2 or initial M4, zero provider-specific logic inside booking or conversation business rules, and explicit UI/doc labeling so mocks are never misrepresented as real multilingual recognition. Production requirement for real multilingual ML NLU remains unchanged; selecting and wiring real providers remains a future approval decision (`UD-08`). | Decision review §1 (`UD-02`). |

---

## B. Recommended Architectural Defaults (Pending Approval — Not Yet Confirmed)

> These are architectural recommendations carried in [ARCHITECTURE.md](file:///c:/Projects/Wispr/bing-voice-prototype/docs/ARCHITECTURE.md). Having a recommended default does **not** treat a decision as approved until explicitly signed off.

| ID | Recommendation | Trade-Off & Reversibility |
| --- | --- | --- |
| **RD-01** | **Stack:** React + TS + Vite + Tailwind (`/apps/web`), Node 26 + TS + Fastify + Zod (`/apps/api`), PostgreSQL 16 + Drizzle ORM, modular monolith. | Low ops complexity, single-language types, strong SQL locking. Reversible per module later. |
| **RD-02** | **Separate `pickup_drafts` table from `bookings` table** (`DRAFT` / `AWAITING_CONFIRMATION` in `pickup_drafts`; `CONFIRMED`+ in `bookings`). | Guarantees unconfirmed drafts never pollute active bookings or get dispatched. Clean schema boundary. |
| **RD-03** | **Abandoned draft TTL = 2 hours** (`pickup_drafts.expires_at`), purged after 24 hours. | Keeps draft storage bounded while giving residents ample time to finish an interrupted request. Configurable via env/constant. |
| **RD-04** | **Dispatch Wave Policy:** Offer to up to `WAVE_SIZE = 3` eligible `ONLINE` collectors in the same ward simultaneously, `OFFER_TTL = 5 minutes`, `MAX_ACTIVE_JOBS = 3`. | Balances fast pickup acceptance in small Bengaluru wards against multi-collector notification noise. Tunable configuration constants (`UD-05`). |
| **RD-05** | **Voice Capture & Adapter Contract:** Browser `MediaRecorder` upload → backend replaceable `SttProvider` & `NluProvider` structured JSON contract (validated by Zod); starts with `MockSttProvider` / `MockNluProvider` (`CD-10`), ready for real multilingual ML providers once approved (`UD-08`). | Avoids Web Speech single-locale lock on Hinglish/Kanglish audio while allowing offline testability first and zero provider lock-in. |
| **RD-06** | **Auth & Token Security:** `Argon2id` passwords, 15m JWT access token in memory, 14d rotating `HttpOnly; SameSite=Lax` refresh cookie with reuse revocation. | Protects against XSS token theft and CSRF; no `localStorage` secrets. |
| **RD-07** | **Privacy Defaults:** Resident flat/street/contact masked on `OFFERED` jobs until `ACCEPTED`; transient shift-start collector coords only (no GPS history); raw audio never stored; 30-day `conversation_turns` TTL + on-demand delete. | Minimizes PII exposure while supporting distance ranking and conversational follow-ups. |
| **RD-08** | **Real-Time Updates:** Authenticated Server-Sent Events (`GET /api/v1/events`) instead of WebSockets. | Simpler firewall/proxy compatibility and auto-reconnect for status updates without stateful WS cluster infrastructure. |

---

## C. Unresolved Decisions Requiring User Approval Before / During Implementation

| ID | Decision Needed | Options | Needed By |
| --- | --- | --- | --- |
| **UD-04** | **Password Reset & External Notification Channel:** Which delivery channel should be wired first beyond in-app SSE + `DevLog`? | **A:** Stay `IN_APP` + `DevLog` for M2–M6 until provider chosen, **B:** Email (SMTP/Resend) for password reset + notifications, or **C:** SMS/WhatsApp (Twilio/MSG91/Meta Cloud). | **Before Milestone 6 (M2 for reset channel)** |
| **UD-05** | **Dispatch Parameters:** Confirm or adjust defaults (`WAVE_SIZE = 3`, `OFFER_TTL = 5 min`, `MAX_ACTIVE_JOBS = 3`) and whether collectors can view an open ward pool vs. wave-only offers. | Approve defaults or specify alternate limits. | **Before Milestone 5** |
| **UD-06** | **Van-Status Seed Data:** Confirm whether initial `ward_schedules` should be seeded for sample Bengaluru wards (e.g., Indiranagar, Koramangala, Jayanagar) strictly marked as *configured schedules* (not live data). | **A:** Seed clearly labeled sample Bengaluru ward schedules + empty observations, or **B:** Start empty and require Admin entry. | **Before Milestone 5** |
| **UD-07** | **Target Deployment Platform:** Preferred hosting provider for Milestone 7? | E.g., Cloudflare Pages / Vercel (web) + Render / Fly.io / Cloud Run (API) + Neon / Supabase / managed Postgres. | **Before Milestone 7** |
| **UD-08** | **Real Multilingual STT & ML NLU Provider Selection:** Which live provider(s) and budget guardrails should replace mock providers after initial mock-based development? | **A:** OpenAI (`gpt-4o-mini-transcribe` / `whisper-1` + `gpt-4o-mini` Structured Outputs), **B:** Sarvam AI / Google Cloud Speech + Gemini/OpenAI NLU, or **C:** Self-hosted Whisper + hosted LLM. | **Before live ML integration (late M4 / M7)** |
