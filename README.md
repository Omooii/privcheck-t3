# PrivCheck × Terminal 3

**AgentPay is the main product; PrivCheck is its supporting demo** for the
[Terminal 3 Build+Scale Agent Micro Grant](https://dorahacks.io/hackathon/t3-build-scale-grant)
(submission deadline **24 Dec 2026, 22:59 WIB**). PrivCheck is a
Next.js + TypeScript web app showing the Terminal 3 identity/privacy
layer inside the AgentPay story — it is not presented as a standalone
traction product.

Deploy steps: [docs/DEPLOY-VERCEL-DOCKER.md](./docs/DEPLOY-VERCEL-DOCKER.md) ·
Evidence checklist: [docs/SUBMISSION-EVIDENCE-CHECKLIST.md](./docs/SUBMISSION-EVIDENCE-CHECKLIST.md) ·
Demo script: [docs/DEMO-SCRIPT.md](./docs/DEMO-SCRIPT.md) ·
Demo video: https://youtube.com/shorts/ZBNpD_WfZ70

It is a **private document & resume checker**: known PII patterns are masked
before scoring, every check is recorded in a tamper-evident SHA-256 audit
chain, and checks bind to a **Terminal 3 DID (`did:t3n`)** when a live
Terminal 3 session is configured.

## Honest status

- **Live Terminal 3 is proven in the AgentPay integration, not in this
  standalone repo.** Verified 9 Dec 2026 (evening WIB):
  `GET https://agent-pay-mainnet.vercel.app/health` →
  `privcheck:"supporting-demo"`, `payments_enabled:false`;
  `GET /api/terminal3/status` → `t3Live:true`,
  `t3Mode:"t3-live-sandbox"`, credit snapshot
  `credits.status:"measured"` (source `getBalance+getUsage`),
  `consumption:"not-claimed"`. A dummy `POST /api/privcheck/analyze`
  returned redacted text, `stored:false`, `sent_to_terminal3:false`.
  So: the Terminal 3 sandbox session and balance snapshot are live
  inside AgentPay; the document analysis itself runs in the AgentPay
  server function, **not** in a Terminal 3 enclave, and the text is
  not sent to Terminal 3. No credit consumption, unique-DID traction,
  or durable ledger is claimed.
- **This standalone repo is still local-preview on Workers**
  (`t3Live:false`, `stage:wasm-load`, memory-ephemeral ledger). Its
  audit chain / analytics features exist only here, not in the live
  AgentPay integration; do not present them as live AgentPay evidence.
- **Local-preview mode** (no key configured) issues deterministic preview
  pseudonyms (`did:t3n:preview-…`). These are **not** Terminal 3 identities,
  earn **no** live credits, and are always labeled `local-preview` in the UI,
  API, and audit events.
- **Credits are never fabricated.** Authenticating a session does not by
  itself prove a credit was spent, and this app makes no credit-spending SDK
  call per analysis, so credits proven consumed by PrivCheck analyses are
  reported as `0`. When a live session exists, the server also reads a
  **service-account balance snapshot** via the SDK `getBalance()` /
  `getUsage()` reads (present on the authenticated client in
  `@terminal3/t3n-sdk` 5.45.0) and exposes only safe aggregates (available /
  reserved base units, exhausted flag, sampled entry counts — never usage
  entries, counterparties, or notes). A balance snapshot does **not**
  attribute consumption to this app.
- **One service DID, not unique user DIDs.** A live session authenticates
  the single server-side service DID from the account owner's key; every
  visitor's check binds to that same DID. Metrics therefore report
  `serviceDidCount` (normally 0 or 1) separately from
  `previewPseudonymCount` (local-preview pseudonyms, not Terminal 3
  identities), and public outputs mask DIDs/pseudonyms.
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
  `GET /api/audit/verify`, `GET /api/health`)** — service-DID count vs
  preview-pseudonym count, credits proven consumed by analyses (separate
  from local-preview runs and from the balance snapshot), PII items
  redacted, masked identity records / recent events with pagination
  (`recordsLimit`/`recordsOffset`, `eventsLimit`/`eventsOffset`, max 100),
  and SHA-256 chain verification (analytics: incremental tail check after
  a full pass; `/api/audit/verify`: always full). Ledger appends are
  serialized through a queue and written atomically via a unique tmp file;
  a corrupt ledger fails loudly instead of silently resetting the chain.
- **Abuse controls** — per-instance fixed-window rate limits on
  `POST /api/analyze` (30/min) and `POST /api/t3/session` (20/min) with
  `429` + `Retry-After`; session initialization is deduplicated with an
  in-flight promise and cached with a TTL (live 5 min, failed 60 s).
  Preview pseudonyms **fail closed in production** without a server-only
  `PRIVCHECK_PREVIEW_SALT` (≥16 chars) — there is no static fallback.
- **Content-Security-Policy** — per-request nonce CSP (`script-src 'self'
  'nonce-…' 'strict-dynamic'`, no `unsafe-inline`/`unsafe-eval` scripts in
  production; `style-src 'unsafe-inline'` for inline style attributes),
  verified against the production build's nonce-stamped HTML.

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

Known limitation (verified 8 Dec 2026, re-checked 9 Dec 2026): the Terminal 3 SDK loads its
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

### Docker / persistent Node host (live-session path)

The live Terminal 3 session needs a Node.js host (Workers blocks the SDK's
dynamic WASM compilation). Deploy with the included `Dockerfile` with a
persistent volume mounted at `/app/data` when durable ledger storage is
required. Set `T3N_API_KEY` only in the host's secret environment, set a
long random `PRIVCHECK_PREVIEW_SALT` (required in production), and
`T3N_ENV=sandbox`. `.dockerignore` keeps `.env` files, `node_modules`, and
local data out of the image; the container runs as the non-root `node`
user, respects an injected `PORT`, and has a healthcheck on `/api/health`.
Verify `t3Live: true` on `/api/health` after deploy — do not claim live
credits/traction before that check passes.

### Vercel (free Node serverless, prepared — not yet verified live)

`vercel.json` pins the Next.js framework build. Import this repository in
Vercel, then set environment variables in the Vercel dashboard (never in
code/chat): `T3N_API_KEY` (secret), `PRIVCHECK_PREVIEW_SALT` (secret, long
random), `T3N_ENV=sandbox`, and `PRIVCHECK_LEDGER_MODE=memory` (Vercel has
no durable project filesystem, so the ledger is memory-ephemeral there).
Deploy and check `/api/health`: only claim `t3Live: true` if health
actually reports it — SDK WASM asset tracing in serverless functions is
unverified for this app, and the Docker/Node path is likewise prepared
but this standalone app is **not yet proven live**. Step-by-step manual instructions and the
full `t3Live:true` verification checklist are in
[docs/DEPLOY-VERCEL-DOCKER.md](./docs/DEPLOY-VERCEL-DOCKER.md).

## Remaining manual steps before submission

1. ~~Live sandbox session~~ — proven in the AgentPay integration
   (see Honest status). Standalone live deploy is optional, not a
   submission blocker; if done, verify `t3Live:true` on its own
   `/api/health` before claiming it.
2. Only report credits consumed if a future credit-spending call is
   measured end to end (delta charge entry). No unique-DID traction
   claim (one service DID; preview pseudonyms are not identities).
3. ~~Record/approve the demo video~~ — uploaded (English narration/text):
   https://youtube.com/shorts/ZBNpD_WfZ70
4. Complete [docs/SUBMISSION-EVIDENCE-CHECKLIST.md](./docs/SUBMISSION-EVIDENCE-CHECKLIST.md)
   and submit on DoraHacks before 24 Dec 2026, 22:59 WIB. Note: the CI
   workflow (`.github/workflows/ci.yml`) exists locally but is not yet on
   GitHub (GitHub App workflow permission), so no CI is claimed.

## Suggested GitHub About

> PrivCheck — private document & resume checker: best-effort PII redaction,
> deterministic scoring, Terminal 3 DID sessions, SHA-256 audit chain.
> Local-preview runs never count as live credits.

Topics: `terminal-3`, `did`, `privacy`, `pii-redaction`, `nextjs`,
`typescript`, `hackathon`, `web3`.

## License

MIT — see [LICENSE](./LICENSE).
