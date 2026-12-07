import { NextRequest, NextResponse } from "next/server";
import { getOrInitT3Session, isPreviewDid, processAndRecordAnalysis } from "@/lib/t3Service";
import type { DocumentType } from "@/lib/documentAnalyzer";

export const dynamic = "force-dynamic";

const MAX_TEXT_CHARS = 25000;

export async function POST(req: NextRequest) {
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

  // Anti-spoofing: in local-preview only server-derived preview IDs are
  // accepted. A client-supplied real did:t3n:... is never trusted, so nobody
  // can inflate traction or impersonate another DID without a live session.
  if (!did || (!session.live && !isPreviewDid(did))) {
    return NextResponse.json(
      { error: "Connect a DID session first (live Terminal 3 DID, or a local-preview ID)." },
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

  const result = processAndRecordAnalysis({
    did,
    text,
    docType,
    t3Session: session,
  });

  return NextResponse.json(result, { status: 200 });
}
