export interface RedactionSummary {
  type: "email" | "phone" | "id_number" | "secret_key" | "address";
  count: number;
}

export interface RedactionResult {
  redactedText: string;
  redactions: RedactionSummary[];
  totalRedacted: number;
}

const RULES: Array<{
  type: RedactionSummary["type"];
  pattern: RegExp;
  replacement: string;
}> = [
  {
    type: "secret_key",
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
    replacement: "[REDACTED_SECRET]",
  },
  {
    type: "secret_key",
    pattern: /\b(?:sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|0x[a-fA-F0-9]{64})\b/g,
    replacement: "[REDACTED_SECRET]",
  },
  {
    type: "secret_key",
    pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi,
    replacement: "Bearer [REDACTED_SECRET]",
  },
  {
    type: "secret_key",
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replacement: "[REDACTED_SECRET]",
  },
  {
    type: "secret_key",
    pattern: /\b(?:password|passwd|api[_-]?key|secret|token)\s*[:=]\s*\S+/gi,
    replacement: "[REDACTED_SECRET]",
  },
  {
    type: "id_number",
    // Grouped payment-card style numbers (13-19 digits with spaces/dashes)
    pattern: /\b(?:\d{4}[ -]){3}\d{4}\b|\b\d{4}[ -]\d{6}[ -]\d{5}\b/g,
    replacement: "[REDACTED_ID]",
  },
  {
    type: "email",
    pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    replacement: "[REDACTED_EMAIL]",
  },
  {
    type: "id_number",
    pattern: /\b(?:\d{16}|\d{3}-\d{2}-\d{4})\b/g,
    replacement: "[REDACTED_ID]",
  },
  {
    type: "phone",
    pattern: /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,5}\b/g,
    replacement: "[REDACTED_PHONE]",
  },
  {
    type: "address",
    pattern: /\b(?:Jl\.|Jalan|Street|St\.|Ave\.|Avenue|Blvd\.|Road|Rd\.)\s+(?:No\.\s*\d+|[A-Za-z0-9,\s#-]{4,40})(?=[.\n]|$)/gi,
    replacement: "[REDACTED_ADDRESS]",
  },
];

export function redactPii(input: string): RedactionResult {
  let redactedText = input;
  const redactions: RedactionSummary[] = [];
  let totalRedacted = 0;

  for (const rule of RULES) {
    let count = 0;
    redactedText = redactedText.replace(rule.pattern, (match) => {
      // Avoid matching short 4-digit years like "2024" as phone numbers
      if (rule.type === "phone" && match.replace(/\D/g, "").length < 8) {
        return match;
      }
      count += 1;
      return rule.replacement;
    });
    if (count > 0) {
      redactions.push({ type: rule.type, count });
      totalRedacted += count;
    }
  }

  return { redactedText, redactions, totalRedacted };
}
