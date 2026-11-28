# Avenza

Avenza is a rewards platform that connects users in Kenya and East Africa with paid survey and offer opportunities. Users earn virtual currency by completing surveys from research providers and offers from the integrated offerwall, then withdraw earnings via M-Pesa.

> **Status:** Active development. Not yet open for public registration.

## What it does

- Passwordless account creation and sign-in using passkeys (WebAuthn)
- Survey opportunities via MyPinio research panel
- Offer opportunities via Offerwall.GG
- Wallet with full transaction history
- M-Pesa withdrawal requests
- Country-aware opportunity display — all opportunities shown, region availability indicated per card
- Account recovery via one-time recovery codes

## Architecture

npm workspaces monorepo:

- `apps/web` — React 19, TypeScript, Vite, React Router
- `apps/api` — Express 5, TypeScript, PostgreSQL
- `apps/api/src/database/migrations` — ordered SQL migrations (001–013)

## Tech stack

**Frontend:** React, TypeScript, Vite, React Router, Motion, Lucide React

**Backend:** Node.js, Express, TypeScript, PostgreSQL, Zod, Helmet, CORS, express-rate-limit

**Auth:** WebAuthn passkeys via SimpleWebAuthn. No passwords stored.

**Integrations:** MyPinio (surveys), Offerwall.GG (offers)

**Deployment:** Vercel (frontend), Render (API), Neon/Supabase (PostgreSQL)

## Requirements

- Node.js 20+
- npm
- PostgreSQL 15+

## Local setup

Install dependencies from the repo root:

```bash
npm install
```

Create `apps/api/.env`:

```dotenv
NODE_ENV=development
PORT=5000
CLIENT_URL=http://localhost:5173

PGHOST=127.0.0.1
PGPORT=5432
PGDATABASE=avenza_db
PGUSER=your_db_user
PGPASSWORD=your_db_password

WEBAUTHN_RP_NAME=Avenza
WEBAUTHN_RP_ID=localhost
WEBAUTHN_ORIGIN=http://localhost:5173

MYPINIO_API_KEY=your_key
MYPINIO_APP_ID=your_app_id

OFFERWALL_APP_ID=your_app_id
OFFERWALL_SECRET_KEY=your_secret
```

Apply migrations:

```bash
npm run db:migrate --workspace=apps/api
```

## Running locally

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- API: `http://localhost:5000`

> Passkeys require HTTPS. They work on `localhost` for development but not over LAN IP. Use the production deployment for full passkey testing.

## Available scripts

| Command | Description |
|---|---|
| `npm run dev` | Start API and frontend together |
| `npm run dev:web` | Frontend only |
| `npm run dev:api` | API only |
| `npm run build:web` | Type-check and build frontend |
| `npm run db:migrate --workspace=apps/api` | Apply pending migrations |

## Auth flow

1. User enters username + display name
2. Browser creates a passkey (biometric/PIN)
3. Account created, session cookie set, recovery codes shown once
4. Login: enter username → browser prompts passkey → session created

**Lost passkey recovery:** Use one of the 8 recovery codes shown at registration to add a new passkey on a new device. Each code is single-use.

**New device login:** If your passkey is synced (iCloud Keychain, Google Password Manager), it works on any device automatically. If it's device-only, use a recovery code.

## API endpoints

```
POST /api/auth/register/options
POST /api/auth/register/verify
POST /api/auth/login/options
POST /api/auth/login/verify
POST /api/auth/recover/options
POST /api/auth/recover/verify
GET  /api/auth/me

GET  /api/mypinio/offers
POST /api/mypinio/offers/:id/start
POST /api/integrations/mypinio/postback

GET  /api/offerwall/offers
GET  /api/integrations/offerwall/postback
POST /api/integrations/offerwall/postback

GET  /api/wallet/summary
GET  /api/wallet/transactions
POST /api/wallet/withdraw

GET  /api/survey-profile
PUT  /api/survey-profile
DELETE /api/survey-profile
```

## Security notes

- Session tokens stored as SHA-256 hashes only — raw tokens never persisted
- Recovery codes stored as SHA-256 hashes — shown to user once at registration
- All postback signatures verified (HMAC-SHA256 preferred, MD5 fallback for Offerwall)
- Rate limiting on all auth endpoints (20 req / 15 min)
- Country verification uses HMAC-signed headers from Vercel edge
- Wallet credits require DB-level trigger validation before insertion
- Never commit `.env` files

## License

All rights reserved.
