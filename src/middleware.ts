import { NextRequest, NextResponse } from "next/server";

/**
 * Content-Security-Policy with a per-request nonce.
 *
 * Next.js App Router injects inline bootstrap scripts; the nonce (passed via
 * the x-nonce request header) lets Next stamp its own scripts so
 * script-src can stay free of 'unsafe-inline' in production. Inline style
 * attributes used by the page still require style-src 'unsafe-inline'.
 * 'unsafe-eval' + ws: are development-only (HMR); production stays strict.
 * Compatibility is verified against the production build (page HTML carries
 * nonce-stamped scripts matching this header) — see README.
 */
export function middleware(req: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";

  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only on HTTPS deployments; on a plain-HTTP Node host this directive
    // would break subresource loading.
    ...(req.nextUrl.protocol === "https:" ||
    req.headers.get("x-forwarded-proto") === "https"
      ? ["upgrade-insecure-requests"]
      : []),
  ].join("; ");

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
