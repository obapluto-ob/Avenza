# Avenza

Avenza is a web application currently under active development. The repository contains a React frontend and an Express API, with PostgreSQL-backed authentication infrastructure and WebAuthn passkey registration and login.

> **Project status:** Development / pre-release. Authentication and deployment are still being completed. Do not treat this repository as a production-ready service.

## Architecture

The project is organized as an npm workspaces monorepo:

- `apps/web` — React 19, TypeScript, Vite, React Router, and the WebAuthn browser client.
- `apps/api` — Express 5, TypeScript, PostgreSQL, and the WebAuthn server implementation.
- `apps/api/src/database/migrations` — ordered SQL database migrations.

## Technology

**Frontend:** React, TypeScript, Vite, React Router, GSAP, Motion, Rive, Lucide React.

**Backend:** Node.js, Express, TypeScript, PostgreSQL, `pg`, Zod, Helmet, CORS, cookie-parser, express-rate-limit.

**Authentication:** WebAuthn / passkeys using SimpleWebAuthn.

## Requirements

- Node.js compatible with the versions specified by the project dependencies.
- npm.
- PostgreSQL.

## Getting started

Clone the repository and install dependencies from the repository root:

```bash
git clone https://github.com/obapluto-ob/Avenza.git
cd Avenza
npm install
```

Create `apps/api/.env` with the required backend configuration:

```dotenv
NODE_ENV=development
PORT=5000
CLIENT_URL=http://localhost:5173

PGHOST=127.0.0.1
PGPORT=5432
PGDATABASE=avenza_db
PGUSER=your_database_user
PGPASSWORD=your_database_password

WEBAUTHN_RP_NAME=Avenza
WEBAUTHN_RP_ID=localhost
WEBAUTHN_ORIGIN=http://localhost:5173
```

Use your own local PostgreSQL credentials. Never commit `.env` files or place real credentials in documentation.

Create the database and ensure the configured PostgreSQL role has the necessary permissions. Apply the database migrations:

```bash
npm run db:migrate --workspace=apps/api
```

## Run locally

From the repository root, start both development servers:

```bash
npm run dev
```

Or start them separately:

```bash
npm run dev:api
npm run dev:web
```

The default local development addresses are:

- Frontend: `http://localhost:5173`
- API: `http://localhost:5000`

The API provides health checks at:

- `GET /api/health`
- `GET /api/health/database`

The frontend's API base URL must match the address where the API is running.

## Authentication API

The current API includes WebAuthn passkey registration and login ceremony endpoints:

- `POST /api/auth/register/options`
- `POST /api/auth/register/verify`
- `POST /api/auth/login/options`
- `POST /api/auth/login/verify`

Passkeys require a secure browser context. For production, configure HTTPS and set `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN`, and `CLIENT_URL` to the exact production hostname and frontend origin. Localhost is supported for local development; ordinary LAN IP addresses over HTTP are not a production passkey environment.

Phone verification, complete account-session lifecycle endpoints, and production deployment are not documented as completed features at this stage.

## Available scripts

Run these from the repository root:

| Command | Description |
| --- | --- |
| `npm run dev` | Start the API and frontend development servers together |
| `npm run dev:web` | Start the frontend development server |
| `npm run dev:api` | Start the API development server |
| `npm run build:web` | Type-check and build the frontend |
| `npm run db:migrate --workspace=apps/api` | Apply pending database migrations |

## Security notes

- Keep `.env` files and credentials out of version control.
- Use HTTPS in deployed environments.
- Use a production-specific WebAuthn relying-party ID and origin.
- Review authentication, session management, rate limits, logging, and recovery flows before public launch.

## License

No open-source license has been specified yet. All rights reserved unless a license is added to this repository.
