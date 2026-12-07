# PrivCheck AI × Terminal 3

**PrivCheck AI** is a Next.js + TypeScript web application built for the [Terminal 3 Build+Scale Agent Micro Grant](https://dorahacks.io/hackathon/t3-build-scale-grant).

It gives everyday users a **Private AI Document & Resume Checker** that automatically masks sensitive PII (emails, phone numbers, ID numbers, street addresses, and API/private keys) before scoring, while binding every check to a **Terminal 3 DID (`did:t3n`)** and a tamper-evident **SHA-256 audit chain**.

## Features

- **Terminal 3 DID Login (`/api/t3/session`)**: Uses `@terminal3/t3n-sdk` (`T3nClient`, WASM component, trusted manifest verification) when `T3N_API_KEY` is configured, and falls back to an explicitly labeled `local-preview` mode when no key is set.
- **Zero-Leak PII Redaction (`src/lib/piiRedactor.ts`)**: Masks emails, phone numbers, 16-digit IDs, street addresses, and secret tokens before analysis or audit hashing.
- **Resume & Contract Scoring (`src/lib/documentAnalyzer.ts`)**: Evaluates structure, quantified metrics, action verbs, skills, or contract clauses (0–100 score + grade + actionable fixes).
- **Judge Traction & Credit Telemetry (`/api/analytics`, `/api/audit/verify`)**: Tracks unique `did:t3n` users, live T3 credits consumed (counted strictly when live T3 SDK is active), local preview runs, PII items redacted, and full SHA-256 chain verification.

## Quick Start

```bash
npm install
cp .env.example .env
npm run typecheck
npm test
npm run build
npm start
```

Open `http://localhost:3000`.

## Deployment

Deploy with the included `Dockerfile` on Render, Railway, or Fly.io with a persistent volume mounted at `/app/data` and `T3N_API_KEY` set from `https://www.terminal3.io/claim-page`.

## License

MIT — see [LICENSE](./LICENSE).
