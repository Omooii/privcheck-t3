"use client";

import { useCallback, useEffect, useState } from "react";

interface CreditSnapshot {
  status: "measured" | "unavailable" | "not-live";
  availableBaseUnits: number | null;
  reservedBaseUnits: number | null;
  creditExhausted: boolean | null;
  usageEntriesSampled: number | null;
  chargeEntriesSampled: number | null;
  sampledAt: string | null;
  note: string;
}

interface HealthInfo {
  ok: boolean;
  t3Live: boolean;
  t3Mode: string;
  t3Did: string | null;
  credits?: CreditSnapshot;
  note: string;
}

interface AnalyticsData {
  totals: {
    serviceDidCount: number;
    previewPseudonymCount: number;
    liveT3CreditsConsumed: number;
    localPreviewRuns: number;
    documentsAnalyzed: number;
    totalPiiRedacted: number;
  };
  chainValid: boolean;
  identityRecords: Array<{
    did: string;
    kind: string;
    mode: string;
    lastSeen: string;
    liveT3CreditsConsumed: number;
    localPreviewRuns: number;
    documentsAnalyzed: number;
    totalPiiRedacted: number;
  }>;
  recentEvents: Array<{
    docType: string;
    did: string;
    mode: string;
    score: number;
    grade: string;
    piiRedactedCount: number;
    chainHash: string;
    timestamp: string;
  }>;
}

interface AnalyzeResponse {
  redactedText: string;
  redactions: Array<{ type: string; count: number }>;
  totalRedacted: number;
  analysis: {
    docType: "resume" | "document";
    score: number;
    grade: string;
    wordCount: number;
    strengths: string[];
    improvements: string[];
    sectionChecks: Array<{ name: string; status: "pass" | "warn" | "fail"; detail: string }>;
  };
  event: {
    protocol: string;
    did: string;
    mode: string;
    documentSha256: string;
    chainHash: string;
    liveT3CreditsUsed: number;
    timestamp: string;
  };
}

const SAMPLE_RESUME = `Alya Pratama
Email: alya.pratama@example.com | Phone: +62 812-3456-7890
Address: Jl. Braga No. 42, Bandung
Portfolio key (demo): sk-demo1234567890abcdef123456

Experience:
- Software Engineer at Nusantara Cloud (2024-2026): Built a TypeScript billing API that reduced checkout latency by 38% and served 12,500 monthly active users.
- Backend Intern at Garuda Labs (2023): Automated CI test pipelines and improved test coverage by 25%.

Skills:
TypeScript, React, Next.js, Node.js, PostgreSQL, AWS, Docker`;

const SAMPLE_DOCUMENT = `Service Agreement between Client (Budi Santoso, budi@clientcorp.id, +62 811-2233-4455) and Vendor Studio.
Address: Jl. Sudirman No. 88, Jakarta.
Payment Terms: Total fee of $2,500 USD due within 14 days of milestone delivery.
Timeline & Termination: Project runs for 6 weeks; either party may terminate with 14 days written notice.
Confidentiality & Liability: Both parties agree to keep proprietary data confidential and cap liability at total fees paid.`;

export default function HomePage() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [handle, setHandle] = useState("builder@omooii.dev");
  const [did, setDid] = useState("");
  const [didMode, setDidMode] = useState("");
  const [docType, setDocType] = useState<"resume" | "document">("resume");
  const [text, setText] = useState(SAMPLE_RESUME);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [verifyMsg, setVerifyMsg] = useState("");

  const refreshAnalytics = useCallback(async () => {
    try {
      const res = await fetch("/api/analytics", { cache: "no-store" });
      if (res.ok) {
        setAnalytics((await res.json()) as AnalyticsData);
      }
    } catch {
      // ignore transient poll error
    }
  }, []);

  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((r) => r.json())
      .then((h: HealthInfo) => {
        setHealth(h);
        if (h.t3Live && h.t3Did) {
          setDid(h.t3Did);
          setDidMode(h.t3Mode);
        }
      })
      .catch(() => {});
    refreshAnalytics();
  }, [refreshAnalytics]);

  async function handleConnectDid(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/t3/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to connect DID");
      setDid(data.did);
      setDidMode(data.mode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect DID");
    } finally {
      setBusy(false);
    }
  }

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ did, text, docType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Analysis failed");
      setResult(data as AnalyzeResponse);
      await refreshAnalytics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 100_000) {
      setError("File too large (max 100 KB of plain text).");
      return;
    }
    const content = await file.text();
    setText(content.slice(0, 25000));
  }

  async function handleVerifyChain() {
    setVerifyMsg("Verifying SHA-256 audit chain...");
    const res = await fetch("/api/audit/verify", { cache: "no-store" });
    const data = await res.json();
    setVerifyMsg(
      data.chainValid
        ? `Audit chain VALID across ${data.eventCount} event(s).`
        : "Audit chain verification FAILED!"
    );
  }

  return (
    <main>
      <header className="card">
        <h1>PrivCheck AI × Terminal 3</h1>
        <p>
          Private Resume &amp; Document Checker with deterministic, rule-based scoring (no external AI model is called). Known PII patterns (emails, phones, IDs, secrets, addresses) are masked best-effort before analysis; raw text is not stored. Checks bind to a Terminal 3 DID when a live session is configured, otherwise to a clearly labeled local-preview ID, and are logged to a tamper-evident SHA-256 audit chain.
        </p>
        <div className="tags">
          <span className={`tag ${health?.t3Live ? "live" : "preview"}`}>
            {health?.t3Live ? `T3 SDK: LIVE (${health.t3Mode})` : "T3 SDK: Local Preview Mode (set T3N_API_KEY for live credits)"}
          </span>
          {health?.credits?.status === "measured" && (
            <span className="tag">
              Service credit balance snapshot: {health.credits.availableBaseUnits} base units available
              {health.credits.creditExhausted ? " (exhausted)" : ""} — account snapshot, not PrivCheck consumption
            </span>
          )}
          <span className="tag">Terminal 3 Build+Scale Micro Grant</span>
          <span className="tag">Raw Text Not Stored · Redaction Best-Effort</span>
        </div>
      </header>

      <section className="card">
        <h2>1. DID Session</h2>
        <p>Connect before checking documents. With a live Terminal 3 session the proof binds to this server's single service DID (shown masked; it is not a per-visitor DID); without one you get a local-preview pseudonym, which is not a Terminal 3 identity and earns no live credits.</p>
        <form onSubmit={handleConnectDid} className="grid2">
          <div>
            <label htmlFor="handle-input">Email, Handle, or Wallet Address</label>
            <input
              id="handle-input"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="you@example.com or 0x..."
            />
          </div>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <button type="submit" disabled={busy}>
              {did ? "Refresh Session" : "Connect Session"}
            </button>
          </div>
        </form>
        {did && (
          <p className="ok-text mono">
            Active ID: {did} ({didMode})
          </p>
        )}
      </section>

      <section className="card">
        <h2>2. Private Document &amp; Resume Checker</h2>
        <div className="row" style={{ marginBottom: 10 }}>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setDocType("resume");
              setText(SAMPLE_RESUME);
            }}
          >
            Load Sample Resume
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setDocType("document");
              setText(SAMPLE_DOCUMENT);
            }}
          >
            Load Sample Contract
          </button>
          <label className="tag" style={{ cursor: "pointer" }}>
            Upload .txt / .md
            <input type="file" accept=".txt,.md,.csv" onChange={handleFileUpload} style={{ display: "none" }} />
          </label>
        </div>

        <form onSubmit={handleAnalyze}>
          <div className="grid2" style={{ marginBottom: 10 }}>
            <div>
              <label htmlFor="doc-type">Document Mode</label>
              <select
                id="doc-type"
                value={docType}
                onChange={(e) => setDocType(e.target.value as "resume" | "document")}
              >
                <option value="resume">Resume / CV Checker</option>
                <option value="document">Contract / Policy Risk Checker</option>
              </select>
            </div>
          </div>
          <label htmlFor="doc-text">Paste Resume or Document Text</label>
          <textarea
            id="doc-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Paste your resume or contract text here..."
          />
          <div className="row" style={{ marginTop: 12 }}>
            <button type="submit" disabled={busy || !did}>
              {busy ? "Analyzing..." : "Redact PII & Analyze"}
            </button>
            {!did && <span className="tag preview">Connect DID in Step 1 first</span>}
          </div>
        </form>

        {error && <p className="error-text">{error}</p>}

        {result && (
          <div style={{ marginTop: 18 }}>
            <div className="kpis">
              <div className="kpi">
                <div className="label">Quality Score</div>
                <div className="val">{result.analysis.score}/100 ({result.analysis.grade})</div>
              </div>
              <div className="kpi">
                <div className="label">PII Items Redacted</div>
                <div className="val">{result.totalRedacted}</div>
              </div>
              <div className="kpi">
                <div className="label">Word Count</div>
                <div className="val">{result.analysis.wordCount}</div>
              </div>
              <div className="kpi">
                <div className="label">Verified Live T3 Credits Used</div>
                <div className="val">{result.event.liveT3CreditsUsed}</div>
              </div>
            </div>

            <div className="grid2" style={{ marginTop: 14 }}>
              <div>
                <h3>Redacted Safe Text (Stored/Hashed)</h3>
                <pre>{result.redactedText}</pre>
              </div>
              <div>
                <h3>Section Audit</h3>
                <ul className="check-list">
                  {result.analysis.sectionChecks.map((chk) => (
                    <li key={chk.name} className="check-item">
                      <div>
                        <strong>{chk.name}</strong>
                        <p style={{ margin: "2px 0 0", fontSize: "0.84rem" }}>{chk.detail}</p>
                      </div>
                      <span className={`pill ${chk.status}`}>{chk.status}</span>
                    </li>
                  ))}
                </ul>
                {result.analysis.improvements.length > 0 && (
                  <div style={{ marginTop: 12 }}>
                    <h3>Recommended Fixes</h3>
                    <ul>
                      {result.analysis.improvements.map((imp) => (
                        <li key={imp} style={{ color: "var(--muted)", fontSize: "0.88rem" }}>{imp}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <h3>Tamper-Evident Proof Envelope</h3>
              <pre className="mono">{JSON.stringify(result.event, null, 2)}</pre>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2>3. Judge Traction &amp; Credit Telemetry</h2>
          <button type="button" className="secondary" onClick={handleVerifyChain}>
            Verify SHA-256 Chain
          </button>
        </div>
        {verifyMsg && <p className="ok-text">{verifyMsg}</p>}

        {analytics && (
          <>
            <div className="kpis">
              <div className="kpi">
                <div className="label">Live Service DID (server)</div>
                <div className="val">{analytics.totals.serviceDidCount}</div>
              </div>
              <div className="kpi">
                <div className="label">Preview Pseudonyms (not T3 IDs)</div>
                <div className="val">{analytics.totals.previewPseudonymCount}</div>
              </div>
              <div className="kpi">
                <div className="label">Verified Live T3 Credits Used</div>
                <div className="val">{analytics.totals.liveT3CreditsConsumed}</div>
              </div>
              <div className="kpi">
                <div className="label">Local Preview Runs</div>
                <div className="val">{analytics.totals.localPreviewRuns}</div>
              </div>
              <div className="kpi">
                <div className="label">PII Items Redacted</div>
                <div className="val">{analytics.totals.totalPiiRedacted}</div>
              </div>
              <div className="kpi">
                <div className="label">Audit Chain Integrity</div>
                <div className="val" style={{ color: analytics.chainValid ? "var(--green)" : "var(--red)" }}>
                  {analytics.chainValid ? "VALID" : "INVALID"}
                </div>
              </div>
            </div>

            {analytics.recentEvents.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>ID (masked)</th>
                    <th>Type</th>
                    <th>Score</th>
                    <th>PII Masked</th>
                    <th>Mode</th>
                    <th>Chain Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.recentEvents.map((ev) => (
                    <tr key={ev.chainHash}>
                      <td>{new Date(ev.timestamp).toLocaleTimeString()}</td>
                      <td className="mono">{ev.did.slice(0, 20)}…</td>
                      <td>{ev.docType}</td>
                      <td>{ev.score} ({ev.grade})</td>
                      <td>{ev.piiRedactedCount}</td>
                      <td>{ev.mode}</td>
                      <td className="mono">{ev.chainHash.slice(0, 12)}…</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </section>
    </main>
  );
}
