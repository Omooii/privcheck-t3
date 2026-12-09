import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { redactPii, type RedactionSummary } from "./piiRedactor";
import { analyzeDocument, type AnalysisResult, type DocumentType } from "./documentAnalyzer";

export type IdentityKind = "service-did" | "preview-pseudonym";
export type SessionMode =
  | "t3-live-testnet"
  | "t3-live-sandbox"
  | "t3-live-production"
  | "local-preview";

export interface DidRecord {
  did: string;
  /**
   * A live session authenticates ONE server-side service DID (the account
   * owner's key), not one DID per visitor. Preview records are local
   * pseudonyms, not Terminal 3 identities. Metrics keep the two apart and
   * never claim "unique user DIDs".
   */
  kind: IdentityKind;
  mode: SessionMode;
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
  mode: SessionMode;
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

export interface LedgerTotals {
  /** Distinct live service DIDs seen (normally 0 or 1: the server key). */
  serviceDidCount: number;
  /** Distinct local-preview pseudonyms seen (not Terminal 3 identities). */
  previewPseudonymCount: number;
  /**
   * Credits proven consumed BY PrivCheck analyses. Always 0 for now: no
   * credit-spending SDK call is made per analysis, and a balance/usage
   * snapshot of the service account does not attribute spend to this app.
   */
  liveT3CreditsConsumed: number;
  localPreviewRuns: number;
  documentsAnalyzed: number;
  totalPiiRedacted: number;
}

export interface TractionLedger {
  identityRecords: Record<string, DidRecord>;
  auditEvents: AuditEvent[];
  totals: LedgerTotals;
}

/**
 * Safe aggregate snapshot from the SDK's getBalance()/getUsage() reads
 * (verified present on the authenticated T3nClient in @terminal3/t3n-sdk
 * 5.45.0). Only account-level aggregates/status are exposed — never usage
 * entries, counterparties, notes, or sequence numbers. A snapshot proves the
 * service account's balance at sample time; it does NOT prove PrivCheck
 * consumed any credit, so it never feeds liveT3CreditsConsumed.
 */
export interface T3CreditSnapshot {
  status: "measured" | "unavailable" | "not-live";
  /** Spendable balance in base units (1 token = BASE_UNITS_PER_TOKEN). */
  availableBaseUnits: number | null;
  reservedBaseUnits: number | null;
  creditExhausted: boolean | null;
  /** Bounded recent-usage sample size actually returned by getUsage. */
  usageEntriesSampled: number | null;
  /** How many sampled entries were charges (count only, no amounts). */
  chargeEntriesSampled: number | null;
  sampledAt: string | null;
  note: string;
}

export interface T3SessionInfo {
  live: boolean;
  mode: SessionMode;
  did: string | null;
  address: string | null;
  reason: string;
  credits: T3CreditSnapshot;
}

const NOT_LIVE_CREDITS: T3CreditSnapshot = {
  status: "not-live",
  availableBaseUnits: null,
  reservedBaseUnits: null,
  creditExhausted: null,
  usageEntriesSampled: null,
  chargeEntriesSampled: null,
  sampledAt: null,
  note: "No live Terminal 3 session; credit balance not measured.",
};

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

/** Mask a DID/pseudonym for public outputs (analytics, health, UI tables). */
export function maskDid(did: string | null | undefined): string | null {
  if (!did) return null;
  if (isPreviewDid(did)) {
    const suffix = did.slice("did:t3n:preview-".length);
    return `did:t3n:preview-${suffix.slice(0, 4)}…${suffix.slice(-4)}`;
  }
  if (did.length <= 16) return `${did.slice(0, 8)}…`;
  return `${did.slice(0, 12)}…${did.slice(-4)}`;
}

export function createEmptyLedger(): TractionLedger {
  return {
    identityRecords: {},
    auditEvents: [],
    totals: {
      serviceDidCount: 0,
      previewPseudonymCount: 0,
      liveT3CreditsConsumed: 0,
      localPreviewRuns: 0,
      documentsAnalyzed: 0,
      totalPiiRedacted: 0,
    },
  };
}

function recountIdentityTotals(ledger: TractionLedger): void {
  let service = 0;
  let preview = 0;
  for (const record of Object.values(ledger.identityRecords)) {
    if (record.kind === "service-did") service += 1;
    else preview += 1;
  }
  ledger.totals.serviceDidCount = service;
  ledger.totals.previewPseudonymCount = preview;
}

/**
 * Normalize a parsed ledger, migrating the pre-rename schema
 * (`uniqueDids` / `totals.uniqueDidCount`, which misleadingly implied unique
 * user DIDs) into identityRecords with an explicit kind per record.
 */
function normalizeLedger(parsed: unknown): TractionLedger {
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Traction ledger is corrupt; refusing to silently reset the audit chain.");
  }
  const raw = parsed as Record<string, unknown>;
  const rawRecords = (raw.identityRecords ?? raw.uniqueDids) as
    | Record<string, Partial<DidRecord>>
    | undefined;
  if (!rawRecords || typeof rawRecords !== "object" || !Array.isArray(raw.auditEvents) || !raw.totals) {
    throw new Error("Traction ledger is corrupt; refusing to silently reset the audit chain.");
  }
  const ledger = createEmptyLedger();
  ledger.auditEvents = raw.auditEvents as AuditEvent[];
  const rawTotals = raw.totals as Partial<LedgerTotals> & { uniqueDidCount?: number };
  ledger.totals.liveT3CreditsConsumed = rawTotals.liveT3CreditsConsumed ?? 0;
  ledger.totals.localPreviewRuns = rawTotals.localPreviewRuns ?? 0;
  ledger.totals.documentsAnalyzed = rawTotals.documentsAnalyzed ?? 0;
  ledger.totals.totalPiiRedacted = rawTotals.totalPiiRedacted ?? 0;
  for (const [did, record] of Object.entries(rawRecords)) {
    const mode = (record.mode ?? "local-preview") as SessionMode;
    ledger.identityRecords[did] = {
      did: record.did ?? did,
      kind: record.kind ?? (isPreviewDid(did) || mode === "local-preview" ? "preview-pseudonym" : "service-did"),
      mode,
      firstSeen: record.firstSeen ?? "",
      lastSeen: record.lastSeen ?? "",
      liveT3CreditsConsumed: record.liveT3CreditsConsumed ?? 0,
      localPreviewRuns: record.localPreviewRuns ?? 0,
      documentsAnalyzed: record.documentsAnalyzed ?? 0,
      totalPiiRedacted: record.totalPiiRedacted ?? 0,
    };
  }
  recountIdentityTotals(ledger);
  return ledger;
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
    return normalizeLedger(JSON.parse(readFileSync(resolvedPath, "utf8")) as unknown);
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
  // Unique tmp name per writer so concurrent saves cannot clobber each
  // other's staging file before the atomic rename.
  const tmpPath = `${resolvedPath}.tmp-${process.pid}-${randomBytes(6).toString("hex")}`;
  try {
    const dir = dirname(resolvedPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(tmpPath, JSON.stringify(ledger, null, 2), { mode: 0o600 });
    renameSync(tmpPath, resolvedPath);
  } catch (err) {
    try {
      rmSync(tmpPath, { force: true });
    } catch {
      // best-effort cleanup only
    }
    if (!ledgerPath && !process.env.LEDGER_PATH) {
      ledgerPersistence = "memory-ephemeral";
      memoryLedger = ledger;
      return;
    }
    throw err;
  }
}

/**
 * Serialize ledger appends through a promise queue so concurrent analyze
 * requests cannot interleave load → append → save and lose events or fork
 * the audit chain (the sync core alone is atomic only within one tick).
 */
let ledgerAppendQueue: Promise<unknown> = Promise.resolve();

export function enqueueLedgerAppend<T>(task: () => T): Promise<T> {
  const run = ledgerAppendQueue.then(task, task);
  // Keep the queue alive after a failed append without swallowing the
  // failure for the caller that caused it.
  ledgerAppendQueue = run.catch(() => undefined);
  return run;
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

interface BalanceRowLike {
  available: number;
  reserved: number;
  credit_exhausted: boolean;
}

interface UsagePageLike {
  balance: BalanceRowLike;
  entries: Array<{ kind: string }>;
}

export interface CreditReaderClient {
  getBalance?: () => Promise<BalanceRowLike>;
  getUsage?: (opts?: { limit?: number }) => Promise<UsagePageLike>;
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * Read a safe aggregate credit snapshot from an authenticated SDK client.
 * Exported for tests with a fake client; never throws and never returns
 * usage entries/counterparties/notes.
 */
export async function fetchCreditSnapshot(client: CreditReaderClient): Promise<T3CreditSnapshot> {
  const sampledAt = new Date().toISOString();
  try {
    let balance: BalanceRowLike | null = null;
    let usageEntriesSampled: number | null = null;
    let chargeEntriesSampled: number | null = null;

    if (typeof client.getUsage === "function") {
      const page = await client.getUsage({ limit: 50 });
      balance = page.balance;
      const entries = Array.isArray(page.entries) ? page.entries : [];
      usageEntriesSampled = entries.length;
      chargeEntriesSampled = entries.filter((e) => e?.kind === "charge").length;
    }
    if (typeof client.getBalance === "function") {
      // Prefer the dedicated balance read for the credit row itself.
      balance = await client.getBalance();
    }
    if (!balance) {
      return {
        ...NOT_LIVE_CREDITS,
        status: "unavailable",
        sampledAt,
        note: "SDK client exposes no getBalance/getUsage read; credit balance not measured.",
      };
    }
    const available = finiteOrNull(balance.available);
    const reserved = finiteOrNull(balance.reserved);
    if (available === null || reserved === null) {
      return {
        ...NOT_LIVE_CREDITS,
        status: "unavailable",
        sampledAt,
        note: "Credit balance read returned an unexpected shape; not reported.",
      };
    }
    return {
      status: "measured",
      availableBaseUnits: available,
      reservedBaseUnits: reserved,
      creditExhausted: balance.credit_exhausted === true,
      usageEntriesSampled,
      chargeEntriesSampled,
      sampledAt,
      note: "Service-account balance snapshot via SDK getBalance/getUsage. This does not attribute credit consumption to PrivCheck analyses.",
    };
  } catch {
    return {
      ...NOT_LIVE_CREDITS,
      status: "unavailable",
      sampledAt,
      note: "Credit balance read failed; live session unaffected, balance not reported.",
    };
  }
}

let cachedSession: T3SessionInfo | null = null;
let cachedSessionAt = 0;
let cachedSessionKey = "";
let inFlightSession: Promise<T3SessionInfo> | null = null;
let inFlightSessionKey = "";
const LIVE_SESSION_TTL_MS = 5 * 60_000;
const FAILED_SESSION_TTL_MS = 60_000;

export function resetT3SessionCacheForTests(): void {
  cachedSession = null;
  cachedSessionAt = 0;
  cachedSessionKey = "";
  inFlightSession = null;
  inFlightSessionKey = "";
}

async function initT3Session(privateKey: string | null, rawKeyPresent: boolean, envName: "sandbox" | "production"): Promise<T3SessionInfo> {
  const mode: SessionMode = envName === "production" ? "t3-live-production" : "t3-live-sandbox";

  if (!privateKey) {
    return {
      live: false,
      mode: "local-preview",
      did: null,
      address: null,
      reason: rawKeyPresent
        ? "Terminal 3 live session unavailable (stage:key-format); running local-preview mode."
        : "T3N_API_KEY not configured; running local-preview pseudonym & deterministic PII audit mode.",
      credits: NOT_LIVE_CREDITS,
    };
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

    // Aggregate-only snapshot; a failed read must not kill a live session.
    const credits = await fetchCreditSnapshot(client as CreditReaderClient);

    return {
      live: true,
      mode,
      did: didStr,
      address,
      reason: `Connected to Terminal 3 (${envName})`,
      credits,
    };
  } catch (err) {
    console.error(
      "Terminal 3 session init failed at stage:",
      stage,
      err instanceof Error ? err.name : "unknown error",
    );
    return {
      live: false,
      mode: "local-preview",
      did: null,
      address: null,
      // Never leak SDK/internal error detail (or key material) to clients.
      reason: `Terminal 3 live session unavailable (stage:${stage}); running local-preview mode.`,
      credits: NOT_LIVE_CREDITS,
    };
  }
}

export async function getOrInitT3Session(): Promise<T3SessionInfo> {
  const rawKey = process.env.T3N_API_KEY || process.env.T3N_DEMO_KEY;
  const privateKey = normalizeT3PrivateKey(rawKey);
  // SDK README: "sandbox" is the public test network (same node URL as the
  // legacy "testnet" alias). Default to sandbox; only production opts out.
  const envName = process.env.T3N_ENV === "production" ? "production" : "sandbox";
  // Cache is keyed by a hash of the configured key + env so rotating the
  // secret (or switching env) never serves a stale session. The hash is
  // process-local and never exposed.
  const sessionKey = sha256Hex(`${envName}:${privateKey ?? "none"}`).slice(0, 16);

  if (cachedSession && cachedSessionKey === sessionKey) {
    const ttl = cachedSession.live ? LIVE_SESSION_TTL_MS : FAILED_SESSION_TTL_MS;
    if (Date.now() - cachedSessionAt < ttl) {
      return cachedSession;
    }
  }

  // Dedupe concurrent initializations (handshake + WASM load is expensive
  // and must not stampede under parallel health/analyze requests).
  if (inFlightSession && inFlightSessionKey === sessionKey) {
    return inFlightSession;
  }

  const pending = initT3Session(privateKey, Boolean(rawKey), envName).then((session) => {
    cachedSession = session;
    cachedSessionAt = Date.now();
    cachedSessionKey = sessionKey;
    return session;
  });
  inFlightSession = pending;
  inFlightSessionKey = sessionKey;
  try {
    return await pending;
  } finally {
    if (inFlightSession === pending) {
      inFlightSession = null;
      inFlightSessionKey = "";
    }
  }
}

let ephemeralPreviewSalt: string | null = null;

export class PreviewSaltNotConfiguredError extends Error {
  constructor() {
    super("PRIVCHECK_PREVIEW_SALT must be set to a long random value in production.");
    this.name = "PreviewSaltNotConfiguredError";
  }
}

export function derivePreviewDid(handle: string): string {
  // Preview IDs are deterministic pseudonyms, NOT Terminal 3 identities.
  // Fail closed in production: without a server-only salt, handles could be
  // dictionary-checked against a public/static hash, so no pseudonym is
  // issued at all. Outside production an ephemeral per-process salt is used
  // (IDs rotate on restart) — there is no static fallback anywhere.
  const configured = process.env.PRIVCHECK_PREVIEW_SALT?.trim();
  let salt: string;
  if (configured && configured.length >= 16) {
    salt = configured;
  } else if (process.env.NODE_ENV === "production") {
    throw new PreviewSaltNotConfiguredError();
  } else {
    ephemeralPreviewSalt ??= randomBytes(32).toString("hex");
    salt = ephemeralPreviewSalt;
  }
  return `did:t3n:preview-${sha256Hex(`${salt}:${handle.trim().toLowerCase()}`).slice(0, 32)}`;
}

export function isPreviewDid(did: string): boolean {
  return /^did:t3n:preview-[a-f0-9]{32}$/.test(did);
}

export interface AnalysisRecordResult {
  redactedText: string;
  redactions: RedactionSummary[];
  totalRedacted: number;
  analysis: AnalysisResult;
  event: AuditEvent;
}

export function processAndRecordAnalysis(params: {
  did: string;
  text: string;
  docType: DocumentType;
  t3Session: T3SessionInfo;
  ledgerOverride?: TractionLedger;
}): AnalysisRecordResult {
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
  // Honest telemetry: authenticating a live session (or reading the service
  // account's balance snapshot) does not prove a credit was consumed for
  // this analysis, and no credit-spending SDK call is made here. Claim 0.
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

  const kind: IdentityKind = t3Session.live ? "service-did" : "preview-pseudonym";
  if (!ledger.identityRecords[did]) {
    ledger.identityRecords[did] = {
      did,
      kind,
      mode: t3Session.mode,
      firstSeen: timestamp,
      lastSeen: timestamp,
      liveT3CreditsConsumed: 0,
      localPreviewRuns: 0,
      documentsAnalyzed: 0,
      totalPiiRedacted: 0,
    };
  }

  const record = ledger.identityRecords[did];
  record.kind = kind;
  record.mode = t3Session.mode;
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
  recountIdentityTotals(ledger);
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

/** Queued variant used by the API route so appends never interleave. */
export function processAndRecordAnalysisQueued(params: {
  did: string;
  text: string;
  docType: DocumentType;
  t3Session: T3SessionInfo;
}): Promise<AnalysisRecordResult> {
  return enqueueLedgerAppend(() => processAndRecordAnalysis(params));
}

export function verifyAuditChain(
  auditEvents: AuditEvent[],
  options?: { fromIndex?: number; expectedPrevHash?: string }
): boolean {
  const fromIndex = options?.fromIndex ?? 0;
  let expectedPrev = options?.expectedPrevHash ?? "0".repeat(64);
  for (let i = fromIndex; i < auditEvents.length; i += 1) {
    const ev = auditEvents[i];
    if (ev.prevHash !== expectedPrev) return false;
    const { payloadHash, prevHash, chainHash, ...core } = ev;
    if (sha256Hex(core) !== payloadHash) return false;
    if (sha256Hex(`${prevHash}:${payloadHash}`) !== chainHash) return false;
    expectedPrev = chainHash;
  }
  return true;
}

/**
 * Incremental verifier for hot paths (analytics): once a prefix has been
 * verified, only the appended tail is re-hashed. The prefix is anchored by
 * its length + last chain hash; if the anchor no longer matches (ledger
 * replaced/truncated), it falls back to a full verification. It cannot
 * detect tampering inside an already-verified prefix (anchor hash is
 * unchanged); the explicit /api/audit/verify endpoint always runs the
 * full check and is the authoritative audit path.
 */
export function createIncrementalChainVerifier(): {
  verify: (auditEvents: AuditEvent[]) => { chainValid: boolean; verification: "full" | "incremental"; verifiedEventCount: number };
} {
  let verifiedCount = 0;
  let verifiedTipHash = "0".repeat(64);
  return {
    verify(auditEvents) {
      const anchorIntact =
        verifiedCount > 0 &&
        auditEvents.length >= verifiedCount &&
        auditEvents[verifiedCount - 1]?.chainHash === verifiedTipHash;
      if (anchorIntact) {
        const chainValid = verifyAuditChain(auditEvents, {
          fromIndex: verifiedCount,
          expectedPrevHash: verifiedTipHash,
        });
        if (chainValid && auditEvents.length > 0) {
          verifiedCount = auditEvents.length;
          verifiedTipHash = auditEvents[auditEvents.length - 1].chainHash;
        }
        return { chainValid, verification: "incremental", verifiedEventCount: auditEvents.length };
      }
      const chainValid = verifyAuditChain(auditEvents);
      if (chainValid) {
        verifiedCount = auditEvents.length;
        verifiedTipHash =
          auditEvents.length > 0 ? auditEvents[auditEvents.length - 1].chainHash : "0".repeat(64);
      } else {
        verifiedCount = 0;
        verifiedTipHash = "0".repeat(64);
      }
      return { chainValid, verification: "full", verifiedEventCount: auditEvents.length };
    },
  };
}

const analyticsChainVerifier = createIncrementalChainVerifier();

export function verifyAuditChainIncremental(auditEvents: AuditEvent[]): {
  chainValid: boolean;
  verification: "full" | "incremental";
  verifiedEventCount: number;
} {
  return analyticsChainVerifier.verify(auditEvents);
}
