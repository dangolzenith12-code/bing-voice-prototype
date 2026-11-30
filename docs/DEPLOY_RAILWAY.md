# Deploying BinG Public Demo Prototype to Railway

## Services Overview
This repository deploys cleanly as three Railway services from `main` on GitHub (`https://github.com/dangolzenith12-code/bing-voice-prototype`), ideally in the **Singapore (`asia-southeast1`)** region:

1. **PostgreSQL** (`Postgres` managed Railway database)
2. **`bing-api`** (built via `Dockerfile.api`)
3. **`bing-web`** (built via `Dockerfile.web`)

## 1. Environment Variables

### `bing-api`
- `NODE_ENV=production`
- `DATABASE_URL=${{Postgres.DATABASE_URL}}`
- `JWT_SECRET=<generate-64-char-random-hex>`
- `CORS_ORIGIN=https://<your-bing-web-domain>.up.railway.app`
- `PUBLIC_REGISTRATION_ENABLED=false` *(controlled demo mode)*
- `STT_PROVIDER=mock`
- `NLU_PROVIDER=local-rule`
- `NOTIFICATION_ADAPTER=devlog`
- `RAILWAY_DOCKERFILE_PATH=Dockerfile.api`

Health check path: `/healthz`

### `bing-web`
- `VITE_API_BASE_URL=https://<your-bing-api-domain>.up.railway.app/api/v1`
- `RAILWAY_DOCKERFILE_PATH=Dockerfile.web`

Health check path: `/healthz`

## 2. Database Migration & Demo Seed
`Dockerfile.api` runs `npm --workspace @bing/api run db:migrate:prod` automatically before starting the API server.

To populate the demonstration accounts once (without duplicates):
```bash
ALLOW_DEMO_SEED=true npm --workspace @bing/api run seed:mvp:prod
```
*(Optional: supply custom `BING_DEMO_RESIDENT_PASSWORD` / `BING_DEMO_COLLECTOR_PASSWORD` env vars when seeding.)*
