import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { normalizeShortSlug, sanitizeLinkTargetUrl } from "../../../../lib/links";
import type { GeoLinkRecord } from "../../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  const check = normalizeShortSlug(url.searchParams.get("slug"));
  if (!check.ok || !check.slug) {
    return Response.json(
      { error: "Shortlink not found." },
      { status: 404, headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } },
    );
  }

  const row = await env.DB.prepare(
    `SELECT short_slug, url, title, expires_at
     FROM links
     WHERE LOWER(short_slug) = LOWER(?1)
       AND published = 1
       AND (expires_at IS NULL OR expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
     LIMIT 1`,
  )
    .bind(check.slug)
    .first<Pick<GeoLinkRecord, "short_slug" | "url" | "title" | "expires_at">>();

  const targetUrl = row ? sanitizeLinkTargetUrl(row.url) : "";
  if (!row || !targetUrl) {
    return Response.json(
      { error: "Shortlink not found." },
      { status: 404, headers: { "cache-control": "no-store", "access-control-allow-origin": "*" } },
    );
  }

  return Response.json(
    {
      slug: row.short_slug,
      targetUrl,
      title: row.title,
      expiresAt: row.expires_at,
    },
    {
      headers: {
        "cache-control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
        "access-control-allow-origin": "*",
      },
    },
  );
};
