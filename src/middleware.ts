import { defineMiddleware } from "astro:middleware";
import { getRuntimeEnv } from "./lib/cf-env";
import {
  geolinksPurgeUrls,
  igymwebChapterPurgeUrls,
  igymwebEventsPurgeUrls,
  igymwebPagePurgeUrls,
  purgeWaitUntil,
  queueCachePurge,
} from "./lib/cf-purge";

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

function strField(obj: unknown, key: string): string {
  if (!obj || typeof obj !== "object") return "";
  const v = (obj as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

/**
 * Queue debounced Zone cache purges for successful public-site mutations.
 * Centralized here so every CMS/events/links/chapters write path is covered
 * without per-route hooks. Best-effort: any failure is swallowed and the
 * mutation response is never affected.
 */
async function queueMutationPurges(
  context: { url: URL; locals: unknown },
  requestHint: Record<string, unknown> | null,
  deletedLink: { profile_handle?: string; short_slug?: string; slug?: string } | null,
  responseBody: unknown,
): Promise<void> {
  const env = await getRuntimeEnv();
  const waitUntil = purgeWaitUntil(context.locals);
  const path = context.url.pathname;
  const body = (responseBody ?? {}) as Record<string, unknown>;

  const memberMatch = path.match(/^\/api\/chapters\/([a-zA-Z]{2})\/members\/?$/);
  if (path === "/api/chapters") {
    const code = strField(body.chapter, "code");
    if (code) queueCachePurge(env, "igymweb", igymwebChapterPurgeUrls(code), waitUntil);
    return;
  }
  if (memberMatch) {
    queueCachePurge(env, "igymweb", igymwebChapterPurgeUrls(memberMatch[1]), waitUntil);
    return;
  }
  if (path.startsWith("/api/cms/pages")) {
    const slug = strField(body.page, "slug") || context.url.searchParams.get("slug") || "";
    if (slug) queueCachePurge(env, "igymweb", igymwebPagePurgeUrls(slug), waitUntil);
    return;
  }
  if (path.startsWith("/api/cms/content")) {
    const slug = strField(requestHint, "slug") || strField(body, "slug") || context.url.searchParams.get("slug") || "";
    if (slug) {
      queueCachePurge(env, "igymweb", igymwebEventsPurgeUrls(slug), waitUntil);
      queueCachePurge(env, "igymweb", igymwebPagePurgeUrls(slug), waitUntil);
    }
    return;
  }
  if (path === "/api/events") {
    queueCachePurge(
      env,
      "igymweb",
      igymwebEventsPurgeUrls(strField(body.event, "slug") || undefined, strField(body.event, "chapter_code") || undefined),
      waitUntil,
    );
    return;
  }
  const manageMatch = path.match(/^\/api\/events\/([^/]+)\/manage\/?$/);
  if (manageMatch) {
    queueCachePurge(
      env,
      "igymweb",
      igymwebEventsPurgeUrls(decodeURIComponent(manageMatch[1]), strField(body.event, "chapter_code") || undefined),
      waitUntil,
    );
    return;
  }
  if (path.startsWith("/api/links")) {
    if (deletedLink) {
      queueCachePurge(
        env,
        "geolinks",
        geolinksPurgeUrls({
          handle: deletedLink.profile_handle || null,
          shortSlug: deletedLink.short_slug || null,
          blogSlug: deletedLink.slug || null,
        }),
        waitUntil,
      );
      return;
    }
    const link = (body.link ?? {}) as Record<string, unknown>;
    const profile = (body.profile ?? {}) as Record<string, unknown>;
    queueCachePurge(
      env,
      "geolinks",
      geolinksPurgeUrls({
        handle: strField(link, "profile_handle") || strField(profile, "handle") || null,
        shortSlug: strField(link, "short_slug") || null,
        blogSlug: strField(link, "slug") || null,
      }),
      waitUntil,
    );
  }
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

  // Cache-purge hints must be captured before the handler consumes the
  // request (CMS content slug/type) or deletes the row (links DELETE).
  const isMutation = !["GET", "HEAD", "OPTIONS"].includes(method);
  let requestHint: Record<string, unknown> | null = null;
  let deletedLink: { profile_handle?: string; short_slug?: string; slug?: string } | null = null;
  if (isMutation && url.pathname.startsWith("/api/cms/content")) {
    try {
      requestHint = (await request.clone().json()) as Record<string, unknown>;
    } catch {
      requestHint = null;
    }
  }
  if (isMutation && method === "DELETE" && url.pathname === "/api/links") {
    try {
      const linkId = url.searchParams.get("id") || "";
      const env = await getRuntimeEnv();
      if (linkId && env?.DB) {
        deletedLink = await env.DB.prepare(
          "SELECT profile_handle, short_slug, slug FROM links WHERE id = ?1",
        )
          .bind(linkId)
          .first<{ profile_handle?: string; short_slug?: string; slug?: string }>();
      }
    } catch {
      deletedLink = null;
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

  if (isMutation && url.pathname.startsWith("/api/") && response.status >= 200 && response.status < 300) {
    try {
      const responseBody: unknown = await response
        .clone()
        .json()
        .catch(() => null);
      await queueMutationPurges(context, requestHint, deletedLink, responseBody);
    } catch {
      // Purge queueing is best-effort and must never affect the response.
    }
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
