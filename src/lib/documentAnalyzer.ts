export type DocumentType = "resume" | "document";

export interface SectionCheck {
  name: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface AnalysisResult {
  docType: DocumentType;
  score: number;
  grade: "A" | "B" | "C" | "D";
  wordCount: number;
  strengths: string[];
  improvements: string[];
  sectionChecks: SectionCheck[];
}

const ACTION_VERBS = [
  "built", "designed", "launched", "led", "reduced", "increased", "improved",
  "deployed", "automated", "architected", "shipped", "managed", "created",
  "mengembangkan", "membangun", "merancang", "meningkatkan", "mengurangi", "memimpin",
];

export function analyzeDocument(
  redactedText: string,
  docType: DocumentType,
  totalRedacted: number
): AnalysisResult {
  const words = redactedText.trim().split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  const lower = redactedText.toLowerCase();

  const sectionChecks: SectionCheck[] = [];
  const strengths: string[] = [];
  const improvements: string[] = [];
  let score = 0;

  if (docType === "resume") {
    const hasMetrics = /\b\d+(?:\.\d+)?%|\$\d+|\b\d+\s*(?:users|ms|x|hours|days|projects|k|m)\b/i.test(redactedText);
    const verbHits = ACTION_VERBS.filter((v) => lower.includes(v)).length;
    const hasSkills = /\b(skills|keahlian|technologies|stack|typescript|python|react|solidity|sql|aws)\b/i.test(redactedText);
    const hasExperience = /\b(experience|pengalaman|work|engineer|developer|manager|intern|project)\b/i.test(redactedText);
    const goodLength = wordCount >= 80 && wordCount <= 900;

    sectionChecks.push({
      name: "Experience & Role Clarity",
      status: hasExperience ? "pass" : "fail",
      detail: hasExperience ? "Clear work/project experience section detected." : "Add a dedicated Experience or Projects section.",
    });
    if (hasExperience) { score += 25; strengths.push("Clear work or project experience structure."); }
    else improvements.push("Add an Experience or Projects heading with role titles and dates.");

    sectionChecks.push({
      name: "Quantified Impact",
      status: hasMetrics ? "pass" : "warn",
      detail: hasMetrics ? "Measurable outcomes (%, latency, users, or revenue) found." : "No numbers or percentage outcomes found.",
    });
    if (hasMetrics) { score += 25; strengths.push("Includes measurable numbers/metrics to prove impact."); }
    else improvements.push("Add concrete metrics (e.g., 'Reduced latency by 35%' or 'Served 1,200 users').");

    sectionChecks.push({
      name: "Action-Oriented Language",
      status: verbHits >= 3 ? "pass" : verbHits >= 1 ? "warn" : "fail",
      detail: `${verbHits} strong action verb(s) detected.`,
    });
    if (verbHits >= 3) { score += 20; strengths.push("Uses strong action verbs across bullet points."); }
    else { score += verbHits >= 1 ? 10 : 0; improvements.push("Start bullet points with strong verbs like Built, Designed, or Reduced."); }

    sectionChecks.push({
      name: "Skills & Stack Discoverability",
      status: hasSkills ? "pass" : "warn",
      detail: hasSkills ? "Technical or domain skills are scannable." : "Skills list is missing or hard for ATS to parse.",
    });
    if (hasSkills) { score += 15; strengths.push("Skills are clearly listed for ATS scanning."); }
    else improvements.push("Add a concise Skills section listing core tools and languages.");

    sectionChecks.push({
      name: "Length & Readability",
      status: goodLength ? "pass" : "warn",
      detail: `${wordCount} words (recommended 80–900 words).`,
    });
    if (goodLength) score += 15;
    else {
      score += 5;
      improvements.push(wordCount < 80 ? "Expand with 2–3 concrete project achievements." : "Trim older details to keep the resume concise.");
    }
  } else {
    const hasParties = /\b(between|party|parties|client|vendor|provider|pihak)\b/i.test(redactedText);
    const hasPayment = /\b(payment|fee|price|invoice|usd|idr|rp|\$|pembayaran|biaya)\b/i.test(redactedText);
    const hasTimeline = /\b(deadline|term|terminate|termination|notice|days|weeks|months|tanggal|jangka)\b/i.test(redactedText);
    const hasLiability = /\b(liability|indemnity|confidential|privacy|warranty|ip|intellectual property|kerahasiaan)\b/i.test(redactedText);
    const goodLength = wordCount >= 40;

    sectionChecks.push({
      name: "Parties & Scope",
      status: hasParties ? "pass" : "warn",
      detail: hasParties ? "Parties and obligations are referenced." : "Explicit party names/roles are missing.",
    });
    if (hasParties) { score += 25; strengths.push("Identifies the parties or roles involved."); }
    else improvements.push("Explicitly state who the agreement or document applies to.");

    sectionChecks.push({
      name: "Financial / Payment Terms",
      status: hasPayment ? "pass" : "warn",
      detail: hasPayment ? "Payment, pricing, or fee terms found." : "No payment or fee terms detected.",
    });
    if (hasPayment) { score += 25; strengths.push("Contains explicit fee or payment terms."); }
    else improvements.push("Specify payment amounts, currency, and due schedule if applicable.");

    sectionChecks.push({
      name: "Timeline & Termination",
      status: hasTimeline ? "pass" : "fail",
      detail: hasTimeline ? "Timeframes or termination conditions present." : "Missing duration, deadline, or termination clause.",
    });
    if (hasTimeline) { score += 25; strengths.push("Includes timeline or termination conditions."); }
    else improvements.push("Add clear start/end dates and notice period for cancellation.");

    sectionChecks.push({
      name: "Confidentiality & Liability",
      status: hasLiability ? "pass" : "warn",
      detail: hasLiability ? "Confidentiality, IP, or liability language detected." : "No confidentiality or liability clause found.",
    });
    if (hasLiability) { score += 15; strengths.push("Addresses confidentiality, IP, or liability."); }
    else improvements.push("Include a confidentiality and liability limitation clause.");

    sectionChecks.push({
      name: "Document Completeness",
      status: goodLength ? "pass" : "warn",
      detail: `${wordCount} words analyzed.`,
    });
    if (goodLength) score += 10;
    else improvements.push("Document is very short; verify no sections were omitted.");
  }

  sectionChecks.push({
    name: "PII Redaction (best-effort)",
    status: "pass",
    detail:
      totalRedacted > 0
        ? `${totalRedacted} sensitive item(s) masked before hashing; raw text is not stored.`
        : "No known PII pattern detected; redaction is best-effort, not a guarantee.",
  });

  const clamped = Math.max(0, Math.min(100, score));
  const grade = clamped >= 85 ? "A" : clamped >= 70 ? "B" : clamped >= 50 ? "C" : "D";

  return {
    docType,
    score: clamped,
    grade,
    wordCount,
    strengths,
    improvements,
    sectionChecks,
  };
}
