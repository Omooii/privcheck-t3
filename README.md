# PrivCheck × Terminal 3

**PrivCheck** is a Next.js + TypeScript web app built for the
[Terminal 3 Build+Scale Agent Micro Grant](https://dorahacks.io/hackathon/t3-build-scale-grant)
(submission deadline **24 Dec 2026, 22:59 WIB**).

It is a **private document & resume checker**: known PII patterns are masked
before scoring, every check is recorded in a tamper-evident SHA-256 audit
chain, and checks bind to a **Terminal 3 DID (`did:t3n`)** when a live
Terminal 3 session is configured.

## Honest status

- **Live Terminal 3 is not yet proven in this repo.** The server can
  authenticate with `@terminal3/t3n-sdk` when the account owner sets
  `T3N_API_KEY` in the deployment environment, but no live run, credit
  consumption, or dashboard traction has been verified yet.
- **Local-preview mode** (no key configured) issues deterministic preview
  pseudonyms (`did:t3n:preview-…`). These are **not** Terminal 3 identities,
  earn **no** live credits, and are always labeled `local-preview` in the UI,
  API, and audit events.
- **Credits are never fabricated.** Authenticating a session does not by
  itself prove a credit was spent, and this app makes no credit-spending SDK
  call per analysis, so verified live credits are reported as `0` until
  consumption is measured through the SDK usage/balance reads.
- **Scoring is deterministic and rule-based.** No external AI/LLM model is
  called; document text never leaves this server.
- **PII redaction is best-effort pattern matching**, not a guarantee. Raw
  document text is not stored — only the hash of the redacted text, score,
  redaction counts, DID/preview ID, mode, and timestamp enter the ledger.
  Names and unusual identifier formats may not be masked, so do not paste
  documents you would not trust to a pattern filter.

## Features

- **Terminal 3 session (`POST /api/t3/session`)** — server-side SDK
  handshake/authenticate with trust-anchor verification when `T3N_API_KEY`
  is set (default environment `sandbox`, the public test network); otherwise an explicitly labeled
  local-preview pseudonym. The key never reaches the browser.
- **Anti-spoofing** — in local-preview, `/api/analyze` only accepts
  server-derived preview IDs. A client-supplied real `did:t3n:…` is never
  trusted, so traction cannot be inflated and another DID cannot be
  impersonated without a live session.
- **PII redaction (`src/lib/piiRedactor.ts`)** — emails, phone numbers,
  16-digit IDs, grouped payment-card numbers, street addresses, PEM private
  keys, bearer tokens, JWTs, `password=`/`api_key=` assignments, and common
  secret-key formats.
- **Resume & contract scoring (`src/lib/documentAnalyzer.ts`)** — structure,
  quantified metrics, action verbs, skills, or contract clauses
  (0–100 score + grade + actionable fixes), in English and Indonesian cues.
- **Traction & audit telemetry (`GET /api/analytics`,
  `GET /api/audit/verify`, `GET /api/health`)** — unique DID/preview users,
  verified live credits (separate from local-preview runs), PII items
  redacted, and full SHA-256 chain verification. The ledger is written
  atomically; a corrupt ledger fails loudly instead of silently resetting
  the chain.

## Quick start

```bash
npm install
cp .env.example .env   # leave T3N_API_KEY empty for local-preview
npm run typecheck
npm test
npm run build
npm start
```

Open `http://localhost:3000`.

## Deployment

### Cloudflare Workers (free path prepared)

This repo includes `wrangler.jsonc` and `open-next.config.ts` for the
OpenNext Cloudflare adapter. After the account owner logs in to Cloudflare
and connects this GitHub repository to Workers Builds (or runs Wrangler
locally), use:

```bash
npm run cf:build
npm run cf:deploy
```

`wrangler.jsonc` sets only non-secret vars (`T3N_ENV=sandbox` and
`PRIVCHECK_LEDGER_MODE=memory`). The account owner must add
`T3N_API_KEY` and a long random `PRIVCHECK_PREVIEW_SALT` as Cloudflare
secrets in the dashboard/Wrangler secret flow — never in code, chat, or
the browser.

Known limitation (verified 8 Dec 2026): the Terminal 3 SDK loads its
WASM component via dynamic `WebAssembly.compile`, which Cloudflare Workers
disallows ("Wasm code generation disallowed by embedder"), so on Workers
health reports `stage:wasm-load` and the app stays in honest local-preview
mode even with the secret set. Run the live session on a Node.js host
(e.g. the Docker image below or a Node serverless deployment) until the
SDK supports precompiled WASM modules.

Workers has no durable project filesystem for this app, so the traction
ledger is explicitly **memory-ephemeral** there: analytics/audit data can
reset when the isolate restarts and must not be presented as durable
traction. Health/analytics expose `ledgerPersistence` so this is visible.

### Docker / persistent host

Deploy with the included `Dockerfile` with a persistent volume mounted at
`/app/data` when durable ledger storage is required. Set `T3N_API_KEY`
only in the host's secret environment and set a long random
`PRIVCHECK_PREVIEW_SALT`. `.dockerignore` keeps `.env` files,
`node_modules`, and local data out of the image; the container runs as the
non-root `node` user.

## Remaining manual steps before submission

1. Account owner sets `T3N_API_KEY` in the deployment secret store and
   verifies one live sandbox session end to end (health shows
   `t3Live: true` with the expected DID).
2. Measure real credit consumption via the SDK usage/balance reads and only
   then report live credits; collect genuine unique-DID traction.
3. Record the demo video (live session, redaction, scoring, audit-chain
   verification) and deploy a public URL for judges.
4. Submit on DoraHacks before 24 Dec 2026, 22:59 WIB.

## Suggested GitHub About

> PrivCheck — private document & resume checker: best-effort PII redaction,
> deterministic scoring, Terminal 3 DID sessions, SHA-256 audit chain.
> Local-preview runs never count as live credits.

Topics: `terminal-3`, `did`, `privacy`, `pii-redaction`, `nextjs`,
`typescript`, `hackathon`, `web3`.

## License

MIT — see [LICENSE](./LICENSE).
