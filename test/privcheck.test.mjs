import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const distDir = join(root, ".test-dist");

rmSync(distDir, { recursive: true, force: true });
execFileSync("npx", [
  "tsc",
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
]);

const { redactPii } = await import(join(distDir, "piiRedactor.js"));
const { analyzeDocument } = await import(join(distDir, "documentAnalyzer.js"));
const {
  createEmptyLedger,
  derivePreviewDid,
  processAndRecordAnalysis,
  verifyAuditChain,
} = await import(join(distDir, "t3Service.js"));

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
    t3Session: { live: true, mode: "t3-live-sandbox", did: did2, address: "0x123", reason: "live" },
    ledgerOverride: ledger,
  });

  assert.equal(ledger.totals.uniqueDidCount, 2);
  assert.equal(ledger.totals.localPreviewRuns, 1);
  assert.equal(ledger.totals.liveT3CreditsConsumed, 1);
  assert.equal(ledger.totals.documentsAnalyzed, 2);
  assert.equal(verifyAuditChain(ledger.auditEvents), true);

  // Tampering breaks the chain
  ledger.auditEvents[0].score = 99;
  assert.equal(verifyAuditChain(ledger.auditEvents), false);
});
