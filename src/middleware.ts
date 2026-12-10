import { defineMiddleware } from "astro:middleware";

const CSP_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com https://apis.google.com https://www.gstatic.com https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://www.gstatic.com https://cdn.jsdelivr.net",
  "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://challenges.cloudflare.com https://cloudflareinsights.com https://*.backblazeb2.com",
  "frame-src 'self' https://challenges.cloudflare.com https://igym-geohive.firebaseapp.com https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const HSTS_VALUE = "max-age=31536000; includeSubDomains";

function applySecurityHeaders(headers: Headers): Headers {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "SAMEORIGIN");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Strict-Transport-Security", HSTS_VALUE);
  return headers;
}

function isLocalhostHost(host: string): boolean {
  const hostname = host
    .trim()
    .toLowerCase()
    .replace(/^\[/, "")
    .split("]")[0]
    .split(":")[0];
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

export const onRequest = defineMiddleware(async (context, next) => {
  const request = context.request;
  const url = context.url;
  const method = request.method.toUpperCase();

  // CSRF/Origin guard: state-changing requests carrying a cross-origin
  // Origin header are rejected. Requests without an Origin header
  // (curl, runners, server-to-server calls) pass through.
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const origin = request.headers.get("origin")?.trim();
    if (origin) {
      let originHost = "";
      try {
        originHost = new URL(origin).host;
      } catch {
        originHost = "";
      }
      if (!originHost || (originHost !== url.host && !(isLocalhostHost(originHost) && isLocalhostHost(url.host)))) {
        const headers = applySecurityHeaders(new Headers({ "cache-control": "no-store" }));
        const isApi = url.pathname.startsWith("/api/");
        return isApi
          ? Response.json({ error: "Forbidden" }, { status: 403, headers })
          : new Response("Forbidden", { status: 403, headers });
      }
    }
  }

  let response: Response;
  try {
    response = await next();
  } catch {
    if (url.pathname.startsWith("/api/")) {
      const headers = applySecurityHeaders(new Headers({ "cache-control": "no-store" }));
      return Response.json({ error: "Internal server error" }, { status: 500, headers });
    }
    throw new Error("Internal server error");
  }

  const headers = applySecurityHeaders(new Headers(response.headers));

  const contentType = headers.get("content-type") || "";
  if (contentType.includes("text/html") && !headers.has("Content-Security-Policy")) {
    headers.set("Content-Security-Policy", CSP_POLICY);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
