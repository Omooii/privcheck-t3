import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

process.env.PRIVCHECK_LEDGER_MODE = "memory";
const root = new URL("..", import.meta.url).pathname;
const distDir = join(root, ".test-dist");

rmSync(distDir, { recursive: true, force: true });
// Use the locally installed TypeScript compiler directly — never `npx tsc`,
// which can download a package from the registry at test time.
const localTsc = join(root, "node_modules", "typescript", "bin", "tsc");
execFileSync(process.execPath, [
  localTsc,
  "--outDir",
  distDir,
  "--module",
  "commonjs",
  "--target",
  "ES2022",
  "--moduleResolution",
  "node",
  "--esModuleInterop",
  "--skipLibCheck",
  join(root, "src/lib/piiRedactor.ts"),
  join(root, "src/lib/documentAnalyzer.ts"),
  join(root, "src/lib/t3Service.ts"),
  join(root, "src/lib/rateLimit.ts"),
]);

const { redactPii } = await import(join(distDir, "piiRedactor.js"));
const { analyzeDocument } = await import(join(distDir, "documentAnalyzer.js"));
const {
  createEmptyLedger,
  createIncrementalChainVerifier,
  derivePreviewDid,
  enqueueLedgerAppend,
  fetchCreditSnapshot,
  getLedgerPersistence,
  loadLedger,
  maskDid,
  normalizeT3PrivateKey,
  PreviewSaltNotConfiguredError,
  processAndRecordAnalysis,
  verifyAuditChain,
} = await import(join(distDir, "t3Service.js"));
const { checkRateLimit, resetRateLimitsForTests } = await import(
  join(distDir, "rateLimit.js")
);

test("redactPii masks email, phone, address, ID, and secret keys", () => {
  const sample =
    "Contact alya@example.com or +62 812-3456-7890 at Jl. Braga No. 42. NIK 3273010101010001. Key sk-demo1234567890abcdef123456.";
  const res = redactPii(sample);
  assert.equal(res.totalRedacted, 5);
  assert.match(res.redactedText, /\[REDACTED_EMAIL\]/);
  assert.match(res.redactedText, /\[REDACTED_PHONE\]/);
  assert.match(res.redactedText, /\[REDACTED_ADDRESS\]/);
  assert.match(res.redactedText, /\[REDACTED_ID\]/);
  assert.match(res.redactedText, /\[REDACTED_SECRET\]/);
  assert.equal(res.redactedText.includes("alya@example.com"), false);
});

test("analyzeDocument scores resume and contract deterministically", () => {
  const resume =
    "Experience: Software Engineer at Acme. Built API that reduced latency by 40% for 5000 users. Skills: TypeScript, React, SQL. " +
    "Led deployment automation and improved uptime across production services for multiple engineering teams over three years.";
  const r1 = analyzeDocument(resume, "resume", 1);
  assert.ok(r1.score >= 85);
  assert.equal(r1.grade, "A");

  const contract =
    "Between Client and Vendor. Payment fee of $1,000 USD. Timeline 30 days with 7 days termination notice. Confidentiality and liability apply.";
  const r2 = analyzeDocument(contract, "document", 0);
  assert.ok(r2.score >= 85);
});

test("processAndRecordAnalysis keeps live T3 credits separate from local preview and maintains valid SHA-256 chain", () => {
  const ledger = createEmptyLedger();
  const did1 = derivePreviewDid("alice@example.com");
  const did2 = derivePreviewDid("bob@example.com");

  processAndRecordAnalysis({
    did: did1,
    text: "Experience: Engineer. Built TypeScript service reducing latency by 30% for 1000 users. Skills: TypeScript, Node.",
    docType: "resume",
    t3Session: { live: false, mode: "local-preview", did: null, address: null, reason: "local" },
    ledgerOverride: ledger,
  });

  processAndRecordAnalysis({
    did: did2,
    text: "Between Client and Vendor. Payment $500 USD. Term 14 days termination. Confidentiality clause included for both parties.",
    docType: "document",
    t3Session: { live: true, mode: "t3-live-testnet", did: did2, address: "0x123", reason: "live" },
    ledgerOverride: ledger,
  });

  // Metrics never claim unique user DIDs: one preview pseudonym + the
  // single live service DID are counted separately.
  assert.equal(ledger.totals.previewPseudonymCount, 1);
  assert.equal(ledger.totals.serviceDidCount, 1);
  assert.equal(ledger.identityRecords[did1].kind, "preview-pseudonym");
  assert.equal(ledger.identityRecords[did2].kind, "service-did");
  assert.equal(ledger.totals.localPreviewRuns, 1);
  // A live session alone does not prove a credit was spent: claim 0 until
  // consumption is measured via the SDK usage/balance reads.
  assert.equal(ledger.totals.liveT3CreditsConsumed, 0);
  assert.equal(ledger.totals.documentsAnalyzed, 2);
  assert.equal(verifyAuditChain(ledger.auditEvents), true);

  // Tampering breaks the chain
  ledger.auditEvents[0].score = 99;
  assert.equal(verifyAuditChain(ledger.auditEvents), false);
});

test("redactPii masks grouped card numbers, bearer tokens, JWTs and PEM keys", () => {
  const sample = [
    "Card 4111 1111 1111 1111",
    "Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345",
    "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart123",
    "-----BEGIN PRIVATE KEY-----\nMIIBfakekeymaterial\n-----END PRIVATE KEY-----",
    "password=hunter2secret",
  ].join("\n");
  const res = redactPii(sample);
  for (const leaked of ["4111", "abcdefghijklmnopqrstuvwxyz012345", "eyJhbGciOiJIUzI1NiJ9", "MIIBfakekeymaterial", "hunter2secret"]) {
    assert.equal(res.redactedText.includes(leaked), false, `leaked: ${leaked}`);
  }
  assert.ok(res.totalRedacted >= 5);
});

test("normalizeT3PrivateKey accepts pasted key variants and rejects malformed values", () => {
  const hex = "ab".repeat(32);
  assert.equal(normalizeT3PrivateKey(`0x${hex}`), `0x${hex}`);
  assert.equal(normalizeT3PrivateKey(hex.toUpperCase()), `0x${hex}`);
  assert.equal(normalizeT3PrivateKey(`  "0x${hex}"\n`), `0x${hex}`);
  assert.equal(normalizeT3PrivateKey("not-a-key"), null);
  assert.equal(normalizeT3PrivateKey("0x1234"), null);
  assert.equal(normalizeT3PrivateKey(undefined), null);
});

test("memory ledger mode supports serverless runtimes without claiming persistence", () => {
  const did = derivePreviewDid("serverless@example.com");
  processAndRecordAnalysis({
    did,
    text: "Experience: Engineer. Built TypeScript service reducing latency by 30% for 1000 users. Skills: TypeScript, Node.",
    docType: "resume",
    t3Session: { live: false, mode: "local-preview", did: null, address: null, reason: "local" },
  });
  assert.equal(getLedgerPersistence(), "memory-ephemeral");
  assert.equal(loadLedger().totals.documentsAnalyzed, 1);
  assert.equal(verifyAuditChain(loadLedger().auditEvents), true);
});

test("derivePreviewDid fails closed in production without a server salt", () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevSalt = process.env.PRIVCHECK_PREVIEW_SALT;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.PRIVCHECK_PREVIEW_SALT;
    assert.throws(() => derivePreviewDid("alice@example.com"), PreviewSaltNotConfiguredError);
    process.env.PRIVCHECK_PREVIEW_SALT = "too-short";
    assert.throws(() => derivePreviewDid("alice@example.com"), PreviewSaltNotConfiguredError);
    process.env.PRIVCHECK_PREVIEW_SALT = "a-long-random-server-salt-value";
    assert.match(derivePreviewDid("alice@example.com"), /^did:t3n:preview-[a-f0-9]{32}$/);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevSalt === undefined) delete process.env.PRIVCHECK_PREVIEW_SALT;
    else process.env.PRIVCHECK_PREVIEW_SALT = prevSalt;
  }
});

test("maskDid never returns a full DID or pseudonym", () => {
  const preview = derivePreviewDid("mask@example.com");
  const maskedPreview = maskDid(preview);
  assert.notEqual(maskedPreview, preview);
  assert.equal(maskedPreview.includes(preview.slice(-12)), false);
  const live = "did:t3n:0123456789abcdef0123456789abcdef";
  const maskedLive = maskDid(live);
  assert.notEqual(maskedLive, live);
  assert.equal(maskedLive.includes("0123456789abcdef0123"), false);
  assert.equal(maskDid(null), null);
});

test("rate limiter allows up to the limit then rejects with retry-after", () => {
  resetRateLimitsForTests();
  const t0 = 1_000_000;
  assert.equal(checkRateLimit("analyze:1.2.3.4", 3, 60_000, t0).allowed, true);
  assert.equal(checkRateLimit("analyze:1.2.3.4", 3, 60_000, t0 + 1).allowed, true);
  assert.equal(checkRateLimit("analyze:1.2.3.4", 3, 60_000, t0 + 2).allowed, true);
  const blocked = checkRateLimit("analyze:1.2.3.4", 3, 60_000, t0 + 3);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
  // A different client and a later window are unaffected.
  assert.equal(checkRateLimit("analyze:5.6.7.8", 3, 60_000, t0 + 3).allowed, true);
  assert.equal(checkRateLimit("analyze:1.2.3.4", 3, 60_000, t0 + 60_001).allowed, true);
});

test("fetchCreditSnapshot exposes only safe aggregates from getBalance/getUsage", async () => {
  const fakeClient = {
    getBalance: async () => ({
      available: 12345,
      reserved: 100,
      last_settled_seq_no: 999,
      version: 3,
      credit_exhausted: false,
    }),
    getUsage: async () => ({
      balance: { available: 1, reserved: 0, credit_exhausted: false },
      entries: [
        { kind: "charge", amount: 50, counterparty: "did:t3n:secret", note: "private" },
        { kind: "mint", amount: 1000, counterparty: null, note: null },
        { kind: "charge", amount: 25, counterparty: null, note: null },
      ],
    }),
  };
  const snap = await fetchCreditSnapshot(fakeClient);
  assert.equal(snap.status, "measured");
  assert.equal(snap.availableBaseUnits, 12345);
  assert.equal(snap.reservedBaseUnits, 100);
  assert.equal(snap.creditExhausted, false);
  assert.equal(snap.usageEntriesSampled, 3);
  assert.equal(snap.chargeEntriesSampled, 2);
  const serialized = JSON.stringify(snap);
  assert.equal(serialized.includes("secret"), false);
  assert.equal(serialized.includes("private"), false);
  assert.equal(serialized.includes("999"), false);

  const failing = await fetchCreditSnapshot({
    getBalance: async () => {
      throw new Error("boom");
    },
  });
  assert.equal(failing.status, "unavailable");
  assert.equal(failing.availableBaseUnits, null);

  const unsupported = await fetchCreditSnapshot({});
  assert.equal(unsupported.status, "unavailable");
});

test("ledger append queue serializes concurrent appends without forking the chain", async () => {
  const ledger = createEmptyLedger();
  const did = derivePreviewDid("queue@example.com");
  const session = { live: false, mode: "local-preview", did: null, address: null, reason: "local" };
  await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      enqueueLedgerAppend(() =>
        processAndRecordAnalysis({
          did,
          text: `Experience: Engineer ${i}. Built TypeScript service reducing latency by 30% for 1000 users. Skills: TypeScript, Node.`,
          docType: "resume",
          t3Session: session,
          ledgerOverride: ledger,
        })
      )
    )
  );
  assert.equal(ledger.auditEvents.length, 10);
  assert.equal(ledger.totals.documentsAnalyzed, 10);
  assert.equal(verifyAuditChain(ledger.auditEvents), true);
});

test("incremental chain verifier checks only the appended tail after a full pass", () => {
  const ledger = createEmptyLedger();
  const did = derivePreviewDid("incremental@example.com");
  const session = { live: false, mode: "local-preview", did: null, address: null, reason: "local" };
  const add = (i) =>
    processAndRecordAnalysis({
      did,
      text: `Experience: Engineer ${i}. Built TypeScript service reducing latency by 30% for 1000 users. Skills: TypeScript, Node.`,
      docType: "resume",
      t3Session: session,
      ledgerOverride: ledger,
    });
  add(1);
  add(2);
  const verifier = createIncrementalChainVerifier();
  assert.deepEqual(verifier.verify(ledger.auditEvents), {
    chainValid: true,
    verification: "full",
    verifiedEventCount: 2,
  });
  add(3);
  // Tampering with a not-yet-verified tail event is caught incrementally.
  ledger.auditEvents[2].score = 1;
  const tampered = verifier.verify(ledger.auditEvents);
  assert.equal(tampered.chainValid, false);
  assert.equal(tampered.verification, "incremental");
});
