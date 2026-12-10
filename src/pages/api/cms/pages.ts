import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { isCoreAdmin } from "../../../lib/rbac";
import { normalizeSlug } from "../../../lib/validation";
import { sanitizePublicUrl } from "../../../lib/members";
import { writeAuditLog } from "../../../lib/audit";
import type { CmsPageRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;

  // Drafts are Core-Admin-only (PUT already requires it); other cms holders
  // see published pages only.
  const res = isCoreAdmin(gate.user)
    ? await env.DB.prepare("SELECT * FROM cms_pages ORDER BY slug ASC").all<CmsPageRecord>()
    : await env.DB.prepare("SELECT * FROM cms_pages WHERE published = 1 ORDER BY slug ASC").all<CmsPageRecord>();
  return Response.json({ pages: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const PUT: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  if (!isCoreAdmin(user)) return Response.json({ error: "Forbidden: Core Admin required." }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as {
    slug?: string;
    title?: string;
    eyebrow?: string;
    summary?: string;
    bodyMd?: string;
    heroImageUrl?: string;
    seoTitle?: string;
    seoDescription?: string;
    sectionsJson?: string;
    published?: boolean;
    expectedVersion?: number;
  };

  const slug = normalizeSlug(String(body.slug ?? ""));
  const title = String(body.title ?? "").trim();
  if (!slug || slug.length < 2) {
    return Response.json({ error: "Valid page slug (e.g. home, about) is required." }, { status: 400 });
  }
  if (title.length < 2 || title.length > 160) {
    return Response.json({ error: "Page title must be 2–160 characters." }, { status: 400 });
  }

  let normalizedSections = "[]";
  if (body.sectionsJson !== undefined && String(body.sectionsJson).trim()) {
    try {
      const parsed = JSON.parse(String(body.sectionsJson));
      if (!Array.isArray(parsed)) {
        return Response.json({ error: "sectionsJson must be a JSON array." }, { status: 400 });
      }
      normalizedSections = JSON.stringify(parsed);
    } catch {
      return Response.json({ error: "sectionsJson must be valid JSON." }, { status: 400 });
    }
  }

  const existing = await env.DB.prepare("SELECT * FROM cms_pages WHERE slug = ?1")
    .bind(slug)
    .first<CmsPageRecord>();

  if (!existing) {
    const id = `pg_${slug.slice(0, 48)}`;
    await env.DB.prepare(
      `INSERT INTO cms_pages (
         id, slug, title, eyebrow, summary, body_md, hero_image_url,
         seo_title, seo_description, sections_json, published, version, updated_by
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 1, ?12)`,
    )
      .bind(
        id,
        slug,
        title,
        String(body.eyebrow ?? "").trim().slice(0, 120),
        String(body.summary ?? "").trim().slice(0, 600),
        String(body.bodyMd ?? "").trim().slice(0, 50000),
        sanitizePublicUrl(body.heroImageUrl, true),
        String(body.seoTitle ?? "").trim().slice(0, 160),
        String(body.seoDescription ?? "").trim().slice(0, 320),
        normalizedSections,
        body.published === false ? 0 : 1,
        user.id,
      )
      .run();
  } else {
    const expectedVersion =
      typeof body.expectedVersion === "number" ? body.expectedVersion : existing.version;
    const upd = await env.DB.prepare(
      `UPDATE cms_pages
       SET title = ?1,
           eyebrow = ?2,
           summary = ?3,
           body_md = ?4,
           hero_image_url = ?5,
           seo_title = ?6,
           seo_description = ?7,
           sections_json = ?8,
           published = ?9,
           version = version + 1,
           updated_by = ?10,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE slug = ?11 AND version = ?12`,
    )
      .bind(
        title,
        body.eyebrow !== undefined ? String(body.eyebrow).trim().slice(0, 120) : existing.eyebrow,
        body.summary !== undefined ? String(body.summary).trim().slice(0, 600) : existing.summary,
        body.bodyMd !== undefined ? String(body.bodyMd).trim().slice(0, 50000) : existing.body_md,
        body.heroImageUrl !== undefined
          ? sanitizePublicUrl(body.heroImageUrl, true)
          : existing.hero_image_url,
        body.seoTitle !== undefined ? String(body.seoTitle).trim().slice(0, 160) : existing.seo_title,
        body.seoDescription !== undefined
          ? String(body.seoDescription).trim().slice(0, 320)
          : existing.seo_description,
        body.sectionsJson !== undefined ? normalizedSections : existing.sections_json,
        body.published !== undefined ? (body.published ? 1 : 0) : existing.published,
        user.id,
        slug,
        expectedVersion,
      )
      .run();

    if ((upd.meta?.changes ?? 0) === 0) {
      return Response.json(
        { error: "Page was modified concurrently. Reload and try again." },
        { status: 409 },
      );
    }
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "cms.page_upserted",
    targetType: "cms_page",
    targetId: slug,
    metadata: { title, published: body.published !== false },
  });

  const saved = await env.DB.prepare("SELECT * FROM cms_pages WHERE slug = ?1")
    .bind(slug)
    .first<CmsPageRecord>();
  return Response.json({ page: saved }, { status: existing ? 200 : 201 });
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  if (!isCoreAdmin(user)) return Response.json({ error: "Forbidden: Core Admin required." }, { status: 403 });

  const slug = normalizeSlug(url.searchParams.get("slug") || "");
  if (!slug) return Response.json({ error: "slug query param is required." }, { status: 400 });

  await env.DB.prepare("DELETE FROM cms_pages WHERE slug = ?1").bind(slug).run();
  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "cms.page_deleted",
    targetType: "cms_page",
    targetId: slug,
  });

  return Response.json({ ok: true });
};
