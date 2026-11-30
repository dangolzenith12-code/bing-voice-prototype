# BinG — Household Waste Pickup Platform & Voice Prototype

> **Full-Stack Application & Voice Prototype:** This repository contains the complete full-stack voice-first **BinG MVP** (`apps/web`, `apps/api`, `packages/shared`, PostgreSQL 16 via Docker) **and** preserves the original zero-dependency single-file prototype (`index.html`, `tests/parser.test.mjs`).
>
> - **Local Development Guide:** [`docs/LOCAL_DEV.md`](docs/LOCAL_DEV.md)
> - **Railway Cloud Deployment:** [`docs/DEPLOY_RAILWAY.md`](docs/DEPLOY_RAILWAY.md)
> - **Technical Architecture:** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) · [`docs/DECISIONS.md`](docs/DECISIONS.md)

## 🌐 Public Live Demo

**[Open BinG Live Prototype](https://bing-web-production.up.railway.app)**

> BinG is currently available as a public demonstration prototype. It does not dispatch real waste collection services.

---

## ⚡ One-Command Docker Quick Start (Recommended)

Start the entire application (PostgreSQL 16, Fastify API, React/Vite Web UI, automatic migrations, and demo seed) with a single command:

### 1. Prerequisites
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) or Docker Engine with Compose (`docker compose` or standalone `docker-compose`).

### 2. Configure Environment
```bash
cp .env.example .env
```
*(Default configuration runs out of the box with development defaults and automatic demo account seeding.)*

### 3. Start All Services
```bash
docker compose up --build -d
# or on systems using standalone compose:
docker-compose up --build -d
```

Compose starts the complete service dependency chain:
1. `postgres` (health check on `5432`)
2. `api` (applies Drizzle migrations, seeds demo accounts, starts Fastify on `4000`)
3. `web` (starts production web server on `3000` with reverse proxy to API)

### 4. Open in Browser
- **Web Application:** [http://localhost:3000](http://localhost:3000)
- **API Health Check:** [http://localhost:4000/healthz](http://localhost:4000/healthz)

### Demo Accounts
- **Resident:** `resident@bing.local` / `ResidentDemo123!`
- **Collector:** `collector@bing.local` / `CollectorDemo123!`

### Stopping Services
```bash
docker compose down
# or:
docker-compose down
```
*(Database data persists in the `bing_pgdata` Docker volume. To wipe database volume as well, run `docker compose down -v`.)*

---

## 💻 Alternative: Host Development Setup (Bare Metal)

If you prefer developing directly on your host machine without containerizing the web and API servers:

```bash
cp .env.example .env
npm install
docker-compose up -d postgres   # starts only PostgreSQL
npm run db:migrate              # run Drizzle migrations
npm run seed:mvp                # seed demo accounts
npm run dev:api                 # Terminal 1 (API on http://127.0.0.1:4000)
npm run dev:web                 # Terminal 2 (Vite on http://127.0.0.1:5173)
```
See [`docs/LOCAL_DEV.md`](docs/LOCAL_DEV.md) for detailed development workflows, testing, and debugging.

---

# BinG Voice Prototype (Original Standalone Reference)

BinG is a voice-first household waste-pickup coordinator for Bengaluru. Residents book an evening pickup by speaking in English, Hindi, Kannada or mixed speech. Collectors accept stops by voice. Nobody fills a form.

Built for Scaler Build for Bharat, Round 2 (voice-first prototype for India).

## What it does

- **Book:** say what you need, e.g. "Book an 8 PM pickup for one wet and one dry bag". BinG reads it back and asks you to confirm.
- **Confirm, change or cancel** by voice. A correction changes only the field you name.
- **Van status:** ask "Did the garbage van already pass my street?" and BinG offers an evening pickup. The mic reopens for your answer.
- **Language:** detected from each sentence (EN / हिं / ಕನ್). Replies come back in the same language. There is no language selector.
- **Collector mode:** hears a new stop read aloud in Kannada and says "Thagothini" to accept.
- **Resilience:** a street-noise simulator, a noise reply, and a one-tap rescue bar (7 PM / 8 PM / 9 PM / Retry Voice) after two failed attempts.
- **Fallbacks:** every voice path also works through the demo chips and the typed-input box.

## How it works

One file, `index.html`. Vanilla HTML, CSS and JavaScript. No libraries, no backend, no network calls.

- A rule-based parser (no LLM) extracts time, bag counts and intent.
- `state` is the single source of truth. `renderCard()` draws the status card from it.
- Reply text lives in one `STRINGS` object (en, hi, kn).
- Speech uses the browser's Web Speech API (recognition and synthesis).

## Run locally

```bash
python3 -m http.server 8000
```

Open http://localhost:8000 in Chrome or Edge and allow the microphone.

## Demo script (90 seconds)

1. Tap chip 1. Show the amber "Awaiting confirmation" card. Say "confirm". The card turns green with Ramesh and 8 PM.
2. Tap the mic and say "Did the garbage van already pass my street?" Answer "yes" when the mic reopens.
3. Turn on "Simulate Street Noise". Say anything and show the calm repeat request. Say anything again to show the rescue bar. Tap "8 PM".
4. Turn noise off. Tap chip 2 (Hinglish) to show the Hindi reply and the language pill change.
5. Switch to Collector. Listen to the stop read aloud. Say "Thagothini". Show the green "Accepted" card.

## Known limits

- Chrome and Edge only. Firefox has no speech recognition.
- A Kannada voice may be missing on some devices. The reply text is always shown, and BinG falls back to a Hindi or English voice.
- All data is mocked. There is no real UPI payment, no real batching and no real collectors.
- Romanized Kannada keyword coverage is limited.

## License

MIT
