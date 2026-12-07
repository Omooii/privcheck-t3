import { NextRequest, NextResponse } from "next/server";
import { getOrInitT3Session, processAndRecordAnalysis } from "@/lib/t3Service";
import type { DocumentType } from "@/lib/documentAnalyzer";

export const dynamic = "force-dynamic";

const MAX_TEXT_CHARS = 25000;

export async function POST(req: NextRequest) {
  let body: { did?: unknown; text?: unknown; docType?: unknown };
  try {
    body = (await req.json()) as { did?: unknown; text?: unknown; docType?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const session = await getOrInitT3Session();
  const clientDid = typeof body.did === "string" ? body.did.trim() : "";
  const did = session.live && session.did ? session.did : clientDid;

  if (!did || !did.startsWith("did:t3n:")) {
    return NextResponse.json(
      { error: "Connect a valid Terminal 3 DID (did:t3n:...) first." },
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
