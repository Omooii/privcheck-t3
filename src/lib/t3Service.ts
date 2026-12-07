import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { redactPii, type RedactionSummary } from "./piiRedactor";
import { analyzeDocument, type AnalysisResult, type DocumentType } from "./documentAnalyzer";

export interface DidRecord {
  did: string;
  mode: "t3-live-sandbox" | "t3-live-production" | "local-preview";
  firstSeen: string;
  lastSeen: string;
  liveT3CreditsConsumed: number;
  localPreviewRuns: number;
  documentsAnalyzed: number;
  totalPiiRedacted: number;
}

export interface AuditEvent {
  protocol: "PrivCheck-T3-v1";
  did: string;
  mode: "t3-live-sandbox" | "t3-live-production" | "local-preview";
  docType: DocumentType;
  documentSha256: string;
  score: number;
  grade: string;
  piiRedactedCount: number;
  redactions: RedactionSummary[];
  nonce: string;
  timestamp: string;
  liveT3CreditsUsed: number;
  payloadHash: string;
  prevHash: string;
  chainHash: string;
}

export interface TractionLedger {
  uniqueDids: Record<string, DidRecord>;
  auditEvents: AuditEvent[];
  totals: {
    uniqueDidCount: number;
    liveT3CreditsConsumed: number;
    localPreviewRuns: number;
    documentsAnalyzed: number;
    totalPiiRedacted: number;
  };
}

export interface T3SessionInfo {
  live: boolean;
  mode: "t3-live-sandbox" | "t3-live-production" | "local-preview";
  did: string | null;
  address: string | null;
  reason: string;
}

function getLedgerPath(): string {
  return process.env.LEDGER_PATH || join(process.cwd(), "data", "traction-ledger.json");
}

export function sha256Hex(input: unknown): string {
  const serialized = typeof input === "string" ? input : JSON.stringify(input);
  return createHash("sha256").update(serialized).digest("hex");
}

export function createEmptyLedger(): TractionLedger {
  return {
    uniqueDids: {},
    auditEvents: [],
    totals: {
      uniqueDidCount: 0,
      liveT3CreditsConsumed: 0,
      localPreviewRuns: 0,
      documentsAnalyzed: 0,
      totalPiiRedacted: 0,
    },
  };
}

export function loadLedger(ledgerPath = getLedgerPath()): TractionLedger {
  if (!existsSync(ledgerPath)) {
    return createEmptyLedger();
  }
  return JSON.parse(readFileSync(ledgerPath, "utf8")) as TractionLedger;
}

export function saveLedger(ledger: TractionLedger, ledgerPath = getLedgerPath()): void {
  const dir = dirname(ledgerPath);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2));
}

let cachedSession: T3SessionInfo | null = null;

export async function getOrInitT3Session(): Promise<T3SessionInfo> {
  if (cachedSession) return cachedSession;

  const privateKey = process.env.T3N_API_KEY || process.env.T3N_DEMO_KEY;
  const envName = process.env.T3N_ENV === "production" ? "production" : "sandbox";
  const mode = envName === "production" ? "t3-live-production" : "t3-live-sandbox";

  if (!privateKey) {
    cachedSession = {
      live: false,
      mode: "local-preview",
      did: null,
      address: null,
      reason: "T3N_API_KEY not configured; running local DID preview & deterministic PII audit mode.",
    };
    return cachedSession;
  }

  try {
    const {
      T3nClient,
      loadWasmComponent,
      createEthAuthInput,
      eth_get_address,
      metamask_sign,
      fetchTrustedManifest,
      setEnvironment,
    } = await import("@terminal3/t3n-sdk");
    setEnvironment(envName);
    const wasmComponent = await loadWasmComponent();
    const trustAnchor = await fetchTrustedManifest(envName);
    const address = eth_get_address(privateKey);

    const client = new T3nClient({
      trustAnchor,
      wasmComponent,
      handlers: {
        EthSign: metamask_sign(address, undefined, privateKey),
      },
    });

    await client.handshake();
    const authResult = await client.authenticate(createEthAuthInput(address));
    const didStr =
      typeof authResult === "string"
        ? authResult
        : (authResult as { did?: string })?.did || String(authResult);

    cachedSession = {
      live: true,
      mode,
      did: didStr,
      address,
      reason: `Connected to Terminal 3 (${envName})`,
    };
    return cachedSession;
  } catch (err) {
    cachedSession = {
      live: false,
      mode: "local-preview",
      did: null,
      address: null,
      reason: err instanceof Error ? err.message : "Failed to initialize Terminal 3 SDK",
    };
    return cachedSession;
  }
}

export function derivePreviewDid(handle: string): string {
  return `did:t3n:preview-${sha256Hex(handle.trim().toLowerCase()).slice(0, 32)}`;
}

export function processAndRecordAnalysis(params: {
  did: string;
  text: string;
  docType: DocumentType;
  t3Session: T3SessionInfo;
  ledgerOverride?: TractionLedger;
}): {
  redactedText: string;
  redactions: RedactionSummary[];
  totalRedacted: number;
  analysis: AnalysisResult;
  event: AuditEvent;
} {
  const { did, text, docType, t3Session, ledgerOverride } = params;
  const redaction = redactPii(text);
  const analysis = analyzeDocument(redaction.redactedText, docType, redaction.totalRedacted);

  const ledger = ledgerOverride || loadLedger();
  const prevHash =
    ledger.auditEvents.length > 0
      ? ledger.auditEvents[ledger.auditEvents.length - 1].chainHash
      : "0".repeat(64);

  const nonce = randomBytes(16).toString("hex");
  const timestamp = new Date().toISOString();
  const documentSha256 = sha256Hex(redaction.redactedText);
  const liveT3CreditsUsed = t3Session.live ? 1 : 0;

  const corePayload = {
    protocol: "PrivCheck-T3-v1" as const,
    did,
    mode: t3Session.mode,
    docType,
    documentSha256,
    score: analysis.score,
    grade: analysis.grade,
    piiRedactedCount: redaction.totalRedacted,
    redactions: redaction.redactions,
    nonce,
    timestamp,
    liveT3CreditsUsed,
  };

  const payloadHash = sha256Hex(corePayload);
  const chainHash = sha256Hex(`${prevHash}:${payloadHash}`);

  const event: AuditEvent = {
    ...corePayload,
    payloadHash,
    prevHash,
    chainHash,
  };

  if (!ledger.uniqueDids[did]) {
    ledger.uniqueDids[did] = {
      did,
      mode: t3Session.mode,
      firstSeen: timestamp,
      lastSeen: timestamp,
      liveT3CreditsConsumed: 0,
      localPreviewRuns: 0,
      documentsAnalyzed: 0,
      totalPiiRedacted: 0,
    };
  }

  const record = ledger.uniqueDids[did];
  record.lastSeen = timestamp;
  record.documentsAnalyzed += 1;
  record.totalPiiRedacted += redaction.totalRedacted;
  if (t3Session.live) {
    record.liveT3CreditsConsumed += 1;
    ledger.totals.liveT3CreditsConsumed += 1;
  } else {
    record.localPreviewRuns += 1;
    ledger.totals.localPreviewRuns += 1;
  }

  ledger.totals.documentsAnalyzed += 1;
  ledger.totals.totalPiiRedacted += redaction.totalRedacted;
  ledger.totals.uniqueDidCount = Object.keys(ledger.uniqueDids).length;
  ledger.auditEvents.push(event);

  if (!ledgerOverride) {
    saveLedger(ledger);
  }

  return {
    redactedText: redaction.redactedText,
    redactions: redaction.redactions,
    totalRedacted: redaction.totalRedacted,
    analysis,
    event,
  };
}

export function verifyAuditChain(auditEvents: AuditEvent[]): boolean {
  let expectedPrev = "0".repeat(64);
  for (const ev of auditEvents) {
    if (ev.prevHash !== expectedPrev) return false;
    const { payloadHash, prevHash, chainHash, ...core } = ev;
    if (sha256Hex(core) !== payloadHash) return false;
    if (sha256Hex(`${prevHash}:${payloadHash}`) !== chainHash) return false;
    expectedPrev = chainHash;
  }
  return true;
}
