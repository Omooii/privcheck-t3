import { NextRequest, NextResponse } from "next/server";
import {
  getLedgerPersistence,
  loadLedger,
  maskDid,
  verifyAuditChainIncremental,
} from "@/lib/t3Service";

export const dynamic = "force-dynamic";

function pageParams(req: NextRequest, prefix: string, defaultLimit: number) {
  const rawLimit = Number(req.nextUrl.searchParams.get(`${prefix}Limit`) ?? defaultLimit);
  const rawOffset = Number(req.nextUrl.searchParams.get(`${prefix}Offset`) ?? 0);
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : defaultLimit;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;
  return { limit, offset };
}

export async function GET(req: NextRequest) {
  const ledger = loadLedger();
  const { chainValid, verification } = verifyAuditChainIncremental(ledger.auditEvents);

  const recordsPage = pageParams(req, "records", 20);
  const eventsPage = pageParams(req, "events", 20);

  const allRecords = Object.values(ledger.identityRecords).sort((a, b) =>
    b.lastSeen.localeCompare(a.lastSeen)
  );
  // Public output: DIDs/pseudonyms are masked; kinds keep the single live
  // service DID distinct from local-preview pseudonyms.
  const identityRecords = allRecords
    .slice(recordsPage.offset, recordsPage.offset + recordsPage.limit)
    .map((record) => ({ ...record, did: maskDid(record.did) }));

  const recentEvents = [...ledger.auditEvents]
    .reverse()
    .slice(eventsPage.offset, eventsPage.offset + eventsPage.limit)
    .map((event) => ({ ...event, did: maskDid(event.did) }));

  return NextResponse.json({
    totals: ledger.totals,
    metricsNote:
      "serviceDidCount is the distinct live Terminal 3 service DID(s) authenticated by this server (normally 1), not unique visitors. previewPseudonymCount counts local-preview pseudonyms, which are not Terminal 3 identities. liveT3CreditsConsumed counts only credits proven consumed by PrivCheck analyses (currently 0; no credit-spending call is made per analysis).",
    ledgerPersistence: getLedgerPersistence(),
    chainValid,
    chainVerification: verification,
    identityRecords,
    recentEvents,
    pagination: {
      records: { ...recordsPage, total: allRecords.length },
      events: { ...eventsPage, total: ledger.auditEvents.length },
    },
  });
}
