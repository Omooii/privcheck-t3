# PrivCheck — submission evidence checklist (Terminal 3)

Deadline: **24 Dec 2026, 22:59 WIB** (DoraHacks, Terminal 3 Build+Scale
Agent Micro Grant).

Framing that must stay consistent everywhere (README, video, DoraHacks
text): **AgentPay is the main product. PrivCheck is a supporting demo**
showing the Terminal 3 identity/privacy layer inside that story. PrivCheck
is not presented as a standalone traction product.

## Verified state (9 Dec 2026)

- [x] Repo `Omooii/privcheck-t3`, branch `main`, fixes commit `c16d5639`
      (credit snapshot, honest metrics, rate limits, CSP nonce, salt
      fail-closed, ledger queue/masking/pagination).
- [x] Tests 12/12, typecheck, production build, OpenNext build pass
      locally.
- [x] Workers demo https://privcheck-t3.art33759.workers.dev is honest
      local-preview: `/api/health` = `t3Live:false`,
      `t3Mode:"local-preview"`, `stage:wasm-load`,
      `credits.status:"not-live"`,
      `ledgerPersistence:"memory-ephemeral"` (checked 9 Dec 2026).
- [x] `vercel.json` + `Dockerfile` prepared for the free Node path
      (see [DEPLOY-VERCEL-DOCKER.md](./DEPLOY-VERCEL-DOCKER.md)).
- [x] Live Terminal 3 session proven **in the AgentPay integration**
      (9 Dec 2026 evening WIB): `/health` privcheck supporting-demo,
      `/api/terminal3/status` `t3Live:true` sandbox, credit snapshot
      measured / consumption not-claimed, dummy analyze redacted with
      `stored:false`, `sent_to_terminal3:false`, Pi payments inactive.
- [ ] Live session in this standalone repo — **not proven**
      (Workers local-preview). Optional; never claim it from the
      AgentPay evidence.
- [ ] CI workflow on GitHub. `.github/workflows/ci.yml` exists locally
      but could not be pushed (GitHub App workflow permission). Do not
      claim CI until it is visible and green on GitHub.

## Evidence to collect before submitting

- [ ] Public production URL (Vercel or Docker/Node) + screenshot of
      `/api/health` showing the full verification checklist in
      DEPLOY-VERCEL-DOCKER.md (masked DID only; never an env-var screen).
- [ ] If live: homepage screenshot after connect (live tag, masked
      service DID), one dummy-document analysis result (masked PII,
      score, `liveT3CreditsUsed:0`).
- [ ] `/api/analytics` capture: `serviceDidCount`,
      `previewPseudonymCount`, `liveT3CreditsConsumed`, `chainValid`,
      `ledgerPersistence` — reported exactly as shown.
- [ ] `/api/audit/verify` capture: `chainValid:true`,
      `chainVerification:"full"`, event count as shown.
- [ ] Demo video recorded from the real deployment (script:
      [DEMO-SCRIPT.md](./DEMO-SCRIPT.md)); state on camera whether the
      session shown is live sandbox or local-preview.
- [ ] Repo README/About match the deployed state at submit time
      (update the honest-status section if `t3Live:true` is proven;
      leave it as-is if not).
- [ ] DoraHacks text: AgentPay first, PrivCheck as supporting demo,
      links to repo + public URL + video, deadline re-checked.
- [ ] Final read-through for forbidden claims (below) in README, video
      captions, and DoraHacks fields.

## Claims that must never be made

- No fake traction: no invented users, checks, or growth numbers.
  Memory-ephemeral ledger counts are never durable traction.
- No credits consumed by PrivCheck: `liveT3CreditsConsumed` is `0`;
  a `getBalance`/`getUsage` snapshot is an account balance read, not
  consumption by this app.
- No unique user DIDs: a live session authenticates one server-side
  service DID for every visitor (`serviceDidCount` is normally 0 or 1).
  Preview pseudonyms are not Terminal 3 identities.
- No "live" claim from local-preview, Workers `stage:wasm-load`, or a
  configured-but-unverified key. Only `/api/health` `t3Live:true` on the
  production URL counts.
- No AI/LLM scoring claim: scoring is deterministic and rule-based.
- No guaranteed PII removal: redaction is best-effort pattern matching.
- No CI claim while the workflow is not on GitHub.

## Blockers / open items

1. Standalone Vercel deploy failed at repo clone (GitHub App binding);
   workaround = PrivCheck integrated into AgentPay (live). Standalone
   deploy is no longer a blocker.
2. No measured credit consumption, no unique-DID traction, no durable
   ledger — submit honestly without those claims.
3. CI workflow push blocked by GitHub App workflow permission; optional
   manual add via GitHub web UI by Tatang, otherwise submit without CI
   claims.
4. Demo video + DoraHacks submit remain manual, after the health check
   result is known so the narration matches reality.
