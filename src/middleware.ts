import { defineMiddleware } from "astro:middleware";
import { getRuntimeEnv } from "./lib/cf-env";
import {
  geolinksPurgeUrls,
  igymwebChapterPurgeUrls,
  igymwebDirectoryPurgeUrls,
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

/** Cheap pre-check so non-purge mutations (auth, hit pings, registrations)
 * pay zero purge overhead — no body clone, no env lookup, no prefetch. */
function isPurgeCandidatePath(path: string): boolean {
  return (
    path === "/api/chapters" ||
    path === "/api/configs" ||
    path === "/api/events" ||
    path.startsWith("/api/links") ||
    path.startsWith("/api/cms/pages") ||
    path.startsWith("/api/cms/content") ||
    /^\/api\/chapters\/[a-zA-Z]{2}\/members\/?$/.test(path) ||
    /^\/api\/events\/[^/]+\/manage\/?$/.test(path)
  );
}

function strField(obj: unknown, key: string): string {
  if (!obj || typeof obj !== "object") return "";
  const v = (obj as Record<string, unknown>)[key];
  return typeof v === "string" ? v : "";
}

interface PurgePrefetch {
  linkRow: { profile_handle?: string; short_slug?: string; slug?: string } | null;
  eventChapter: string;
  memberSlug: string;
  contentSlug: string;
  contentChapter: string;
}

const EMPTY_PREFETCH: PurgePrefetch = {
  linkRow: null,
  eventChapter: "",
  memberSlug: "",
  contentSlug: "",
  contentChapter: "",
};

/**
 * Capture old-identity values (slugs/handles/chapters) BEFORE a mutation so
 * renames/deletes can purge both old and new URLs. Only runs when purge is
 * configured. All best-effort: failures yield an empty prefetch.
 */
async function prefetchPurgeHints(
  url: URL,
  method: string,
  requestHint: Record<string, unknown> | null,
): Promise<PurgePrefetch> {
  const out: PurgePrefetch = { ...EMPTY_PREFETCH };
  try {
    const env = await getRuntimeEnv();
    if (!env?.CF_PURGE_API_TOKEN?.trim() || !env.DB) return out;
    const path = url.pathname;

    const linkPrefetch = async (id: string) => {
      if (!id) return;
      out.linkRow = await env.DB.prepare(
        "SELECT profile_handle, short_slug, slug FROM links WHERE id = ?1",
      )
        .bind(id)
        .first<PurgePrefetch["linkRow"]>();
    };
    if (path === "/api/links" && method === "DELETE") {
      await linkPrefetch(url.searchParams.get("id") || "");
    } else if (path === "/api/links" && method === "PATCH") {
      await linkPrefetch(strField(requestHint, "id") || url.searchParams.get("id") || "");
    }

    const manageMatch = path.match(/^\/api\/events\/([^/]+)\/manage\/?$/);
    if (manageMatch && (method === "PATCH" || method === "DELETE")) {
      const row = await env.DB.prepare("SELECT chapter_code FROM events WHERE slug = ?1")
        .bind(decodeURIComponent(manageMatch[1]))
        .first<{ chapter_code?: string }>();
      out.eventChapter = row?.chapter_code ?? "";
    }

    const memberMatch = path.match(/^\/api\/chapters\/([a-zA-Z]{2})\/members\/?$/);
    if (memberMatch && method === "DELETE") {
      const memberId = url.searchParams.get("id") || "";
      if (memberId) {
        const row = await env.DB.prepare(
          "SELECT slug FROM chapter_members WHERE id = ?1 AND chapter_code = ?2",
        )
          .bind(memberId, memberMatch[1].toLowerCase())
          .first<{ slug?: string }>();
        out.memberSlug = row?.slug ?? "";
      }
    }

    if (method === "DELETE" && path.startsWith("/api/cms/content")) {
      const id = url.searchParams.get("id")?.trim() || "";
      if (id) {
        const table = url.searchParams.get("kind") === "past_event" ? "past_events" : "outreach_items";
        try {
          const row = await env.DB.prepare(`SELECT slug, chapter_code FROM ${table} WHERE id = ?1`)
            .bind(id)
            .first<{ slug?: string; chapter_code?: string }>();
          out.contentSlug = row?.slug ?? "";
          out.contentChapter = row?.chapter_code ?? "";
        } catch {
          const row = await env.DB.prepare(`SELECT slug FROM ${table} WHERE id = ?1`)
            .bind(id)
            .first<{ slug?: string }>();
          out.contentSlug = row?.slug ?? "";
        }
      }
    }
  } catch {
    // Prefetch is best-effort; empty hints degrade to new-value-only purges.
  }
  return out;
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
  prefetch: PurgePrefetch,
  responseBody: unknown,
): Promise<void> {
  const env = await getRuntimeEnv();
  const waitUntil = purgeWaitUntil(context.locals);
  const path = context.url.pathname;
  const body = (responseBody ?? {}) as Record<string, unknown>;

  if (path === "/api/chapters" && context.url.searchParams.get("action") === "import_firestore") {
    queueCachePurge(env, "igymweb", igymwebDirectoryPurgeUrls(), waitUntil);
    return;
  }
  if (path === "/api/chapters") {
    const code = strField(body.chapter, "code");
    if (code) queueCachePurge(env, "igymweb", igymwebChapterPurgeUrls(code), waitUntil);
    return;
  }
  const memberMatch = path.match(/^\/api\/chapters\/([a-zA-Z]{2})\/members\/?$/);
  if (memberMatch) {
    const urls = igymwebChapterPurgeUrls(memberMatch[1]);
    const memberSlug = strField(body.member, "slug") || prefetch.memberSlug;
    if (memberSlug) urls.push(`https://i-gymyouth.org/members/${memberSlug}`);
    queueCachePurge(env, "igymweb", urls, waitUntil);
    return;
  }
  if (path.startsWith("/api/cms/pages")) {
    const slug = strField(body.page, "slug") || context.url.searchParams.get("slug") || "";
    if (slug) queueCachePurge(env, "igymweb", igymwebPagePurgeUrls(slug), waitUntil);
    return;
  }
  if (path.startsWith("/api/cms/content")) {
    const slug =
      strField(requestHint, "slug") ||
      strField(body.pastEvent, "slug") ||
      strField(body.outreachItem, "slug") ||
      strField(body, "slug") ||
      prefetch.contentSlug ||
      context.url.searchParams.get("slug") ||
      "";
    const chapter =
      strField(requestHint, "chapterCode") ||
      strField(body.pastEvent, "chapter_code") ||
      strField(body.outreachItem, "chapter_code") ||
      prefetch.contentChapter ||
      undefined;
    queueCachePurge(env, "igymweb", igymwebEventsPurgeUrls(slug || undefined, chapter || undefined), waitUntil);
    if (slug) queueCachePurge(env, "igymweb", igymwebPagePurgeUrls(slug), waitUntil);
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
    const slug = decodeURIComponent(manageMatch[1]);
    const newChapter = strField(body.event, "chapter_code");
    queueCachePurge(env, "igymweb", igymwebEventsPurgeUrls(slug, newChapter || undefined), waitUntil);
    if (prefetch.eventChapter && prefetch.eventChapter !== newChapter) {
      queueCachePurge(env, "igymweb", igymwebChapterPurgeUrls(prefetch.eventChapter), waitUntil);
    }
    return;
  }
  if (path === "/api/configs") {
    // Config edits can change the igymweb banner/redirects on every SSR
    // Layout page, so enumerate the public detail surfaces from D1 (only
    // when purge is configured; bounded by published-row limits).
    const urls = [
      ...igymwebDirectoryPurgeUrls(),
      ...igymwebPagePurgeUrls("about"),
      ...igymwebPagePurgeUrls("i-gym-committee"),
      ...igymwebEventsPurgeUrls(),
    ];
    if (env.CF_PURGE_API_TOKEN?.trim()) {
      try {
        const codes = await env.DB.prepare(
          "SELECT code FROM chapters WHERE published = 1 LIMIT 200",
        ).all<{ code: string }>();
        for (const row of codes.results ?? []) urls.push(...igymwebChapterPurgeUrls(row.code));
        const members = await env.DB.prepare(
          "SELECT slug FROM chapter_members WHERE published = 1 AND slug IS NOT NULL LIMIT 500",
        ).all<{ slug: string }>();
        for (const row of members.results ?? []) {
          if (row.slug) urls.push(`https://i-gymyouth.org/members/${row.slug}`);
        }
        const pasts = await env.DB.prepare(
          "SELECT slug FROM past_events WHERE published = 1 LIMIT 200",
        ).all<{ slug: string }>();
        for (const row of pasts.results ?? []) urls.push(...igymwebEventsPurgeUrls(row.slug));
        const pages = await env.DB.prepare(
          "SELECT slug FROM cms_pages WHERE published = 1 LIMIT 100",
        ).all<{ slug: string }>();
        for (const row of pages.results ?? []) urls.push(...igymwebPagePurgeUrls(row.slug));
      } catch {
        // Enumeration is best-effort; base URLs above still purge.
      }
    }
    queueCachePurge(env, "igymweb", urls, waitUntil);
    return;
  }
  if (path.startsWith("/api/links")) {
    const urls = new Set<string>();
    if (prefetch.linkRow) {
      for (const u of geolinksPurgeUrls({
        handle: prefetch.linkRow.profile_handle || null,
        shortSlug: prefetch.linkRow.short_slug || null,
        blogSlug: prefetch.linkRow.slug || null,
      })) urls.add(u);
    }
    const link = (body.link ?? {}) as Record<string, unknown>;
    const profile = (body.profile ?? {}) as Record<string, unknown>;
    for (const u of geolinksPurgeUrls({
      handle: strField(link, "profile_handle") || strField(profile, "handle") || null,
      shortSlug: strField(link, "short_slug") || null,
      blogSlug: strField(link, "slug") || null,
    })) urls.add(u);
    queueCachePurge(env, "geolinks", [...urls], waitUntil);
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
  // request (CMS content slug/type, links PATCH id) or deletes/renames
  // the row (links, events, members, CMS content identities).
  const isMutation = !["GET", "HEAD", "OPTIONS"].includes(method);
  let requestHint: Record<string, unknown> | null = null;
  if (
    isMutation &&
    (url.pathname.startsWith("/api/cms/content") ||
      (url.pathname === "/api/links" && (method === "PATCH" || method === "POST")))
  ) {
    try {
      requestHint = (await request.clone().json()) as Record<string, unknown>;
    } catch {
      requestHint = null;
    }
  }
  const purgeCandidate = isMutation && isPurgeCandidatePath(url.pathname);
  const prefetch = purgeCandidate
    ? await prefetchPurgeHints(url, method, requestHint)
    : EMPTY_PREFETCH;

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

  if (purgeCandidate && response.status >= 200 && response.status < 300) {
    try {
      const responseBody: unknown = await response
        .clone()
        .json()
        .catch(() => null);
      await queueMutationPurges(context, requestHint, prefetch, responseBody);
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
