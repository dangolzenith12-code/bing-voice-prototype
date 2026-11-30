# BinG Local Development & Handover Guide

> The original single-file prototype remains preserved intact at the repository root (`index.html`, `README.md`, `docs/BUGS.md`, `tests/parser.test.mjs`).

## Quickest Option: One-Command Full-Stack Docker

To spin up PostgreSQL, Fastify API, React Web UI, Drizzle migrations, and demo seeding with one command:

```bash
docker-compose up --build -d
# or: docker compose up --build -d
```
Then visit [http://localhost:3000](http://localhost:3000).

---

## Prerequisites (for Host Bare-Metal Development)

- **Node.js** `24+` (tested on `v26.13.1`; built-in `crypto.argon2` is used for password hashing) & **npm** (`11+`)
- **Docker Engine** & **`docker-compose`** (or `docker compose` plugin)
- **Browser for Voice:** Desktop or Android **Chrome / Edge** for browser Web Speech API (`SpeechRecognition` + `speechSynthesis`); quick voice chips and text fallback work in any browser.

> **Windows PowerShell note:** If PowerShell blocks `.ps1` shims (`npm.ps1`), use `npm.cmd` instead of `npm` (e.g., `npm.cmd install`, `npm.cmd run dev:api`). Use `docker-compose` if the `docker compose` plugin is unavailable.

## 1. Environment Setup

Copy `.env.example` to `.env` (never commit `.env`):

```bash
cp .env.example .env
```

Edit `.env` and replace `JWT_SECRET` with a random string of at least 32 characters, for example:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Install workspace dependencies from the repository root:

```bash
npm install
```

## 2. Start Docker PostgreSQL & Run Migrations

Start PostgreSQL 16 in Docker (data is persisted in the `bing_pgdata` Docker volume):

```bash
docker-compose up -d
docker-compose ps
```

Apply Drizzle database migrations from an empty database:

```bash
npm run db:migrate
```

Useful Docker commands:

```bash
# Stop PostgreSQL cleanly (keeps data in bing_pgdata)
docker-compose down

# Reset local database completely (deletes volume data)
docker-compose down -v && docker-compose up -d && npm run db:migrate
```

## 3. Seed Demo Accounts

Seed the local Resident and Approved Collector demo accounts (blocked in `NODE_ENV=production`):

```bash
npm run seed:mvp
```

**Seeded Local Demo Credentials:**
- **Resident:** `resident@bing.local` / `ResidentDemo123!` *(includes a saved Indiranagar, Bengaluru pickup address)*
- **Collector:** `collector@bing.local` / `CollectorDemo123!` *(seeded with `verification_status = APPROVED` and `availability_status = ONLINE`)*

## 4. Start Backend & Frontend

Run the Fastify API (`http://127.0.0.1:4000`) and Vite React app (`http://127.0.0.1:5173`, proxying `/api` to `:4000`) in separate terminals:

```bash
# Terminal 1 — Backend API
npm run dev:api

# Terminal 2 — Frontend Web App
npm run dev:web
```

Open **`http://127.0.0.1:5173`** (or the Vite port printed in Terminal 2 if `5173` is already bound) in Chrome or Edge.

## 5. Using the MVP

- **Resident (`resident@bing.local`):** Switch language (`EN` / `हिं` / `ಕನ್`), tap the mic (or quick phrases / text box) to create a pickup draft in PostgreSQL (`pickup_drafts`), revise bags/time via follow-up turns, and click **Confirm Pickup** (or say `"confirm"` / `"ठीक है"` / `"ಆಯ್ತು"`) to create a `CONFIRMED` booking in `bookings`.
- **Collector (`collector@bing.local`):** Use **Collector Voice Controls** (`EN` / `हिं` / `ಕನ್`) or action buttons to read available requests, **Accept** a request (row-locked via PostgreSQL `SELECT ... FOR UPDATE`), **Read aloud** stop details, and progress stops through `ACCEPTED` → `ON_THE_WAY` → `ARRIVED` → `COLLECTED`.

## 6. Build & Test Commands

```bash
npm run build           # Compile shared, api, and web workspaces
npm run typecheck       # TypeScript checks across all workspaces
npm run test            # Run @bing/shared unit tests + @bing/api PostgreSQL integration tests
npm run test:prototype  # Run preserved standalone prototype suite (76 tests)
```

## 7. Development Voice/NLU vs. Production ML

- Browser voice recognition/playback uses Web Speech API (`en-IN` / `hi-IN` / `kn-IN`) with text fallback.
- Natural-language parsing runs on the backend behind the replaceable `NluProvider` interface (`LocalRuleNluProvider`, `NLU_PROVIDER=local-rule`), requiring no paid external API keys right now. Adding a production cloud STT/NLU provider (`OpenAI` / `Sarvam` / `Gemini`) requires wiring a new adapter in `apps/api/src/providers/` without modifying booking/dispatch business logic.
