import { NextResponse } from "next/server";
import { getLedgerPersistence, getOrInitT3Session } from "@/lib/t3Service";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getOrInitT3Session();
  return NextResponse.json({
    ok: true,
    service: "PrivCheck AI × Terminal 3",
    t3Live: session.live,
    t3Mode: session.mode,
    t3Did: session.did,
    ledgerPersistence: getLedgerPersistence(),
    note: session.reason,
  });
}
