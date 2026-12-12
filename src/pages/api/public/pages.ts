import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { normalizeSlug } from "../../../lib/validation";
import { sanitizePublicUrl } from "../../../lib/members";
import { verifyPreviewToken } from "../../../lib/preview";
import type { CmsPageRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const slug = url.searchParams.get("slug")?.trim();

  const headers = {
    "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
    "access-control-allow-origin": "*",
  };

  if (slug) {
    const clean = normalizeSlug(slug);
    // Draft preview: a valid HMAC preview token for this slug (forwarded by
    // igymweb's middleware-verified preview mode) unlocks the unpublished
    // row; the response is private and never edge-cacheable.
    const previewToken =
      request.headers.get("x-geohive-preview")?.trim() || url.searchParams.get("preview")?.trim() || "";
    const previewClaims = previewToken ? await verifyPreviewToken(env, previewToken, clean) : null;
    const page = await env.DB.prepare(
      `SELECT slug, title, eyebrow, summary, body_md, hero_image_url, seo_title, seo_description, sections_json, updated_at
       FROM cms_pages WHERE slug = ?1${previewClaims ? "" : " AND published = 1"}`,
    )
      .bind(clean)
      .first<CmsPageRecord>();
    if (!page) return Response.json({ error: "Page not found." }, { status: 404, headers: { "cache-control": "no-store" } });
    if (previewClaims) {
      return Response.json(
        {
          page: { ...page, hero_image_url: sanitizePublicUrl(page.hero_image_url, true) },
          draft: true,
        },
        { headers: { "cache-control": "private, no-store" } },
      );
    }
    return Response.json(
      { page: { ...page, hero_image_url: sanitizePublicUrl(page.hero_image_url, true) } },
      { headers },
    );
  }

  const res = await env.DB.prepare(
    `SELECT slug, title, eyebrow, summary, body_md, hero_image_url, seo_title, seo_description, sections_json, updated_at
     FROM cms_pages WHERE published = 1 ORDER BY slug ASC`,
  ).all<CmsPageRecord>();

  return Response.json(
    {
      pages: (res.results ?? []).map((p) => ({
        ...p,
        hero_image_url: sanitizePublicUrl(p.hero_image_url, true),
      })),
      generatedAt: new Date().toISOString(),
    },
    { headers },
  );
};
