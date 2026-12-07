import { NextResponse } from "next/server";
import { getLedgerPersistence, loadLedger, verifyAuditChain } from "@/lib/t3Service";

export const dynamic = "force-dynamic";

export async function GET() {
  const ledger = loadLedger();
  const chainValid = verifyAuditChain(ledger.auditEvents);
  const uniqueDids = Object.values(ledger.uniqueDids).sort((a, b) =>
    b.lastSeen.localeCompare(a.lastSeen)
  );
  const recentEvents = ledger.auditEvents.slice(-20).reverse();

  return NextResponse.json({
    totals: ledger.totals,
    ledgerPersistence: getLedgerPersistence(),
    chainValid,
    uniqueDids,
    recentEvents,
  });
}
