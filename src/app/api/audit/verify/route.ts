import { NextResponse } from "next/server";
import { loadLedger, verifyAuditChain } from "@/lib/t3Service";

export const dynamic = "force-dynamic";

export async function GET() {
  const ledger = loadLedger();
  // Explicit audit endpoint always runs the FULL chain verification
  // (analytics uses the incremental verifier for speed).
  return NextResponse.json({
    eventCount: ledger.auditEvents.length,
    chainValid: verifyAuditChain(ledger.auditEvents),
    chainVerification: "full",
  });
}
