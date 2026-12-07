import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PrivCheck AI × Terminal 3 — Private Document & Resume Checker",
  description:
    "DID-authenticated private AI document and resume checker with automatic PII redaction, deterministic scoring, and verifiable SHA-256 credit telemetry.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
