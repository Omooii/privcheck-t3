import { NextRequest, NextResponse } from "next/server";
import { derivePreviewDid, getOrInitT3Session } from "@/lib/t3Service";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { handle?: unknown };
  try {
    body = (await req.json()) as { handle?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const session = await getOrInitT3Session();
  if (session.live && session.did) {
    return NextResponse.json({
      did: session.did,
      mode: session.mode,
      live: true,
      note: session.reason,
    });
  }

  const handle = typeof body.handle === "string" ? body.handle.trim() : "";
  if (handle.length < 2 || handle.length > 120) {
    return NextResponse.json(
      { error: "Enter a handle, email, or wallet address (2–120 characters)." },
      { status: 400 }
    );
  }

  return NextResponse.json({
    did: derivePreviewDid(handle),
    mode: "local-preview",
    live: false,
    note: session.reason,
  });
}
