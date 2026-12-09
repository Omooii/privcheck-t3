import { NextRequest, NextResponse } from "next/server";
import {
  getOrInitT3Session,
  isPreviewDid,
  maskDid,
  processAndRecordAnalysisQueued,
} from "@/lib/t3Service";
import { checkRateLimit, clientKeyFromHeaders, rateLimitHeaders } from "@/lib/rateLimit";
import type { DocumentType } from "@/lib/documentAnalyzer";

export const dynamic = "force-dynamic";

const MAX_TEXT_CHARS = 25000;
// Per-instance fixed window (see rateLimit.ts): blunts ledger spam/abuse.
const ANALYZE_LIMIT = 30;
const ANALYZE_WINDOW_MS = 60_000;

export async function POST(req: NextRequest) {
  const rate = checkRateLimit(
    `analyze:${clientKeyFromHeaders(req.headers)}`,
    ANALYZE_LIMIT,
    ANALYZE_WINDOW_MS
  );
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many analysis requests. Please retry shortly." },
      { status: 429, headers: rateLimitHeaders(rate) }
    );
  }
  const contentLength = Number(req.headers.get("content-length") || 0);
  if (contentLength > 65_536) {
    return NextResponse.json({ error: "Request body too large." }, { status: 413 });
  }
  let body: { did?: unknown; text?: unknown; docType?: unknown };
  try {
    body = (await req.json()) as { did?: unknown; text?: unknown; docType?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const session = await getOrInitT3Session();
  const clientDid = typeof body.did === "string" ? body.did.trim() : "";
  const did = session.live && session.did ? session.did : clientDid;

  // Anti-spoofing: in local-preview only server-derived preview pseudonyms
  // are accepted. A client-supplied real did:t3n:... is never trusted, so
  // nobody can inflate traction or impersonate another DID without a live
  // session. In live mode the DID is always the server's service DID.
  if (!did || (!session.live && !isPreviewDid(did))) {
    return NextResponse.json(
      { error: "Connect a session first (live Terminal 3 service DID, or a local-preview pseudonym)." },
      { status: 400 }
    );
  }

  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (text.length < 20 || text.length > MAX_TEXT_CHARS) {
    return NextResponse.json(
      { error: `Document text must be between 20 and ${MAX_TEXT_CHARS} characters.` },
      { status: 400 }
    );
  }

  const docType: DocumentType = body.docType === "document" ? "document" : "resume";

  const result = await processAndRecordAnalysisQueued({
    did,
    text,
    docType,
    t3Session: session,
  });

  // Public response masks the DID; the full value stays in the server ledger.
  return NextResponse.json(
    { ...result, event: { ...result.event, did: maskDid(result.event.did) } },
    { status: 200, headers: rateLimitHeaders(rate) }
  );
}
