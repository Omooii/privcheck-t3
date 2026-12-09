import type { Metadata } from "next";
import "./globals.css";

// Dynamic rendering so Next.js stamps the per-request CSP nonce (see
// src/middleware.ts) onto its inline bootstrap scripts; a prerendered
// static page would ship nonce-less inline scripts that the CSP blocks.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "PrivCheck AI × Terminal 3 — Private Document & Resume Checker",
  description:
    "Private document and resume checker with best-effort PII redaction, deterministic rule-based scoring, Terminal 3 DID session support, and a verifiable SHA-256 audit chain. Local-preview runs are labeled and never counted as live credits.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
