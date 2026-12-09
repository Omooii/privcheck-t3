import { NextRequest, NextResponse } from "next/server";
import {
  derivePreviewDid,
  getOrInitT3Session,
  maskDid,
  PreviewSaltNotConfiguredError,
} from "@/lib/t3Service";
import { checkRateLimit, clientKeyFromHeaders, rateLimitHeaders } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

// Per-instance fixed window (see rateLimit.ts).
const SESSION_LIMIT = 20;
const SESSION_WINDOW_MS = 60_000;

export async function POST(req: NextRequest) {
  const rate = checkRateLimit(
    `session:${clientKeyFromHeaders(req.headers)}`,
    SESSION_LIMIT,
    SESSION_WINDOW_MS
  );
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many session requests. Please retry shortly." },
      { status: 429, headers: rateLimitHeaders(rate) }
    );
  }
  let body: { handle?: unknown };
  try {
    body = (await req.json()) as { handle?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const session = await getOrInitT3Session();
  if (session.live && session.did) {
    // Live mode binds every check to the single server-side service DID;
    // only its masked form leaves the server.
    return NextResponse.json(
      {
        did: maskDid(session.did),
        didKind: "service-did",
        mode: session.mode,
        live: true,
        credits: session.credits,
        note: session.reason,
      },
      { headers: rateLimitHeaders(rate) }
    );
  }

  const handle = typeof body.handle === "string" ? body.handle.trim() : "";
  if (handle.length < 2 || handle.length > 120) {
    return NextResponse.json(
      { error: "Enter a handle, email, or wallet address (2–120 characters)." },
      { status: 400 }
    );
  }

  try {
    return NextResponse.json(
      {
        did: derivePreviewDid(handle),
        didKind: "preview-pseudonym",
        mode: "local-preview",
        live: false,
        credits: session.credits,
        note: session.reason,
      },
      { headers: rateLimitHeaders(rate) }
    );
  } catch (err) {
    if (err instanceof PreviewSaltNotConfiguredError) {
      // Fail closed: no pseudonym is issued without a server salt in prod.
      return NextResponse.json(
        { error: "Local-preview pseudonyms are disabled until the server preview salt is configured." },
        { status: 503 }
      );
    }
    throw err;
  }
}
