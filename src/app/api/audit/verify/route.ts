import { NextResponse } from "next/server";
import { loadLedger, verifyAuditChain } from "@/lib/t3Service";

export const dynamic = "force-dynamic";

export async function GET() {
  const ledger = loadLedger();
  return NextResponse.json({
    eventCount: ledger.auditEvents.length,
    chainValid: verifyAuditChain(ledger.auditEvents),
  });
}
