import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { redactPii, type RedactionSummary } from "./piiRedactor";
import { analyzeDocument, type AnalysisResult, type DocumentType } from "./documentAnalyzer";

export interface DidRecord {
  did: string;
  mode: "t3-live-testnet" | "t3-live-sandbox" | "t3-live-production" | "local-preview";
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
  mode: "t3-live-testnet" | "t3-live-sandbox" | "t3-live-production" | "local-preview";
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
  mode: "t3-live-testnet" | "t3-live-sandbox" | "t3-live-production" | "local-preview";
  did: string | null;
  address: string | null;
  reason: string;
}

function getLedgerPath(): string {
  return process.env.LEDGER_PATH || join(process.cwd(), "data", "traction-ledger.json");
}

let memoryLedger: TractionLedger | null = null;
let ledgerPersistence: "filesystem" | "memory-ephemeral" =
  process.env.PRIVCHECK_LEDGER_MODE === "memory" ? "memory-ephemeral" : "filesystem";

export function getLedgerPersistence(): "filesystem" | "memory-ephemeral" {
  return ledgerPersistence;
}

function useMemoryLedger(): boolean {
  return ledgerPersistence === "memory-ephemeral";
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

export function loadLedger(ledgerPath?: string): TractionLedger {
  if (!ledgerPath && useMemoryLedger()) {
    memoryLedger ??= createEmptyLedger();
    return memoryLedger;
  }
  const resolvedPath = ledgerPath || getLedgerPath();
  try {
    if (!existsSync(resolvedPath)) {
      return createEmptyLedger();
    }
    const parsed = JSON.parse(readFileSync(resolvedPath, "utf8")) as Partial<TractionLedger>;
    if (!parsed || typeof parsed !== "object" || !parsed.uniqueDids || !Array.isArray(parsed.auditEvents) || !parsed.totals) {
      throw new Error("Traction ledger is corrupt; refusing to silently reset the audit chain.");
    }
    return parsed as TractionLedger;
  } catch (err) {
    // Serverless runtimes (Cloudflare Workers/Vercel) may not provide a
    // writable project filesystem. Only fall back for the default path;
    // an explicitly configured LEDGER_PATH must fail loudly if unusable.
    if (
      !ledgerPath &&
      !process.env.LEDGER_PATH &&
      !(err instanceof SyntaxError) &&
      !(err instanceof Error && err.message.includes("ledger is corrupt"))
    ) {
      ledgerPersistence = "memory-ephemeral";
      memoryLedger ??= createEmptyLedger();
      return memoryLedger;
    }
    throw err;
  }
}

export function saveLedger(ledger: TractionLedger, ledgerPath?: string): void {
  if (!ledgerPath && useMemoryLedger()) {
    memoryLedger = ledger;
    return;
  }
  const resolvedPath = ledgerPath || getLedgerPath();
  try {
    const dir = dirname(resolvedPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${resolvedPath}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(ledger, null, 2), { mode: 0o600 });
    renameSync(tmpPath, resolvedPath);
  } catch (err) {
    if (!ledgerPath && !process.env.LEDGER_PATH) {
      ledgerPersistence = "memory-ephemeral";
      memoryLedger = ledger;
      return;
    }
    throw err;
  }
}

/**
 * The SDK expects an Ethereum private key as 0x-prefixed hex. Accept the
 * same key pasted without the prefix or with surrounding whitespace/quotes
 * (common when copying into a dashboard secret field). Returns null for
 * anything that is not exactly 32 bytes of hex; never logs the value.
 */
export function normalizeT3PrivateKey(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, "").trim();
  const hex = cleaned.startsWith("0x") || cleaned.startsWith("0X") ? cleaned.slice(2) : cleaned;
  return /^[0-9a-fA-F]{64}$/.test(hex) ? `0x${hex.toLowerCase()}` : null;
}

let cachedSession: T3SessionInfo | null = null;
let cachedSessionAt = 0;
const FAILED_SESSION_TTL_MS = 60_000;

export async function getOrInitT3Session(): Promise<T3SessionInfo> {
  if (cachedSession && (cachedSession.live || Date.now() - cachedSessionAt < FAILED_SESSION_TTL_MS)) {
    return cachedSession;
  }

  const rawKey = process.env.T3N_API_KEY || process.env.T3N_DEMO_KEY;
  const privateKey = normalizeT3PrivateKey(rawKey);
  // SDK README: "sandbox" is the public test network (same node URL as the
  // legacy "testnet" alias). Default to sandbox; only production opts out.
  const envName = process.env.T3N_ENV === "production" ? "production" : "sandbox";
  const mode =
    envName === "production" ? "t3-live-production" : envName === "sandbox" ? "t3-live-sandbox" : "t3-live-testnet";

  if (!privateKey) {
    cachedSession = {
      live: false,
      mode: "local-preview",
      did: null,
      address: null,
      reason: rawKey
        ? "Terminal 3 live session unavailable (stage:key-format); running local-preview mode."
        : "T3N_API_KEY not configured; running local DID preview & deterministic PII audit mode.",
    };
    cachedSessionAt = Date.now();
    return cachedSession;
  }

  // Safe diagnostic: only the failing stage name is ever surfaced, never
  // SDK error text, URLs, or key material.
  let stage = "sdk-import";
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
    stage = "wasm-load";
    const wasmComponent = await loadWasmComponent();
    stage = "manifest-fetch";
    const trustAnchor = await fetchTrustedManifest(envName);
    stage = "key-address";
    const address = eth_get_address(privateKey);

    const client = new T3nClient({
      trustAnchor,
      wasmComponent,
      handlers: {
        EthSign: metamask_sign(address, undefined, privateKey),
      },
    });

    stage = "handshake";
    await client.handshake();
    stage = "authenticate";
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
    cachedSessionAt = Date.now();
    return cachedSession;
  } catch (err) {
    cachedSession = {
      live: false,
      mode: "local-preview",
      did: null,
      address: null,
      // Never leak SDK/internal error detail (or key material) to clients.
      reason: `Terminal 3 live session unavailable (stage:${stage}); running local-preview mode.`,
    };
    console.error(
      "Terminal 3 session init failed at stage:",
      stage,
      err instanceof Error ? err.name : "unknown error",
    );
    cachedSessionAt = Date.now();
    return cachedSession;
  }
}

export function derivePreviewDid(handle: string): string {
  // Preview IDs are deterministic pseudonyms, NOT Terminal 3 identities.
  // Set PRIVCHECK_PREVIEW_SALT on the server so handles cannot be
  // dictionary-checked against a public hash.
  const salt = process.env.PRIVCHECK_PREVIEW_SALT || "privcheck-preview-v1";
  return `did:t3n:preview-${sha256Hex(`${salt}:${handle.trim().toLowerCase()}`).slice(0, 32)}`;
}

export function isPreviewDid(did: string): boolean {
  return /^did:t3n:preview-[a-f0-9]{32}$/.test(did);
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
  // Honest telemetry: authenticating a live session does not by itself prove
  // a credit was consumed for this analysis, and no credit-spending SDK call
  // is made here. Claim 0 until consumption is measured via getUsage/getBalance.
  const liveT3CreditsUsed = 0;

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
    record.liveT3CreditsConsumed += liveT3CreditsUsed;
    ledger.totals.liveT3CreditsConsumed += liveT3CreditsUsed;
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
