import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { writeAuditLog } from "../../../lib/audit";
import { hasAllChapterScope, isCoreAdmin } from "../../../lib/rbac";
import { normalizeChapterCode } from "../../../lib/validation";
import {
  canManageLinkRow,
  generateRandomShortSlug,
  normalizeBlogSlug,
  normalizeLinkKind,
  normalizeProfileHandle,
  normalizeShortSlug,
  parseLinkTags,
  sanitizeLinkTargetUrl,
} from "../../../lib/links";
import type { GeoLinkRecord, LinkProfileRecord, ShortlinkDailyStatRecord } from "../../../lib/types";

export const prerender = false;

interface LinkPayload {
  id?: string;
  profileHandle?: string;
  kind?: string;
  slug?: string | null;
  shortSlug?: string | null;
  autoShortSlug?: boolean;
  title?: string;
  url?: string;
  summary?: string;
  bodyMd?: string;
  category?: string;
  tags?: unknown;
  badge?: string;
  authorName?: string;
  chapterCode?: string | null;
  isPinned?: boolean;
  published?: boolean;
  publishedAt?: string;
  expiresAt?: string | null;
  sortOrder?: number;
}

function isUniqueError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.toLowerCase().includes("unique");
}

function parseIsoOptional(raw: unknown): string | null {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "links");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  // All chapters for Core Admins and the I-GYM-wide coordinator.
  const admin = hasAllChapterScope(user);

  const [profilesRes, linksRes, statsRes] = await Promise.all([
    env.DB.prepare("SELECT * FROM link_profiles ORDER BY handle ASC LIMIT 100").all<LinkProfileRecord>(),
    admin
      ? env.DB.prepare(
          "SELECT * FROM links ORDER BY is_pinned DESC, sort_order ASC, published_at DESC LIMIT 300",
        ).all<GeoLinkRecord>()
      : env.DB.prepare(
          "SELECT * FROM links WHERE LOWER(COALESCE(chapter_code, '')) = LOWER(?1) ORDER BY is_pinned DESC, sort_order ASC, published_at DESC LIMIT 200",
        )
          .bind(user.chapterCode || "")
          .all<GeoLinkRecord>(),
    admin
      ? env.DB.prepare(
          "SELECT short_slug, day_utc, clicks FROM shortlink_daily_stats ORDER BY day_utc DESC LIMIT 200",
        ).all<ShortlinkDailyStatRecord>()
      : user.chapterCode
        ? env.DB.prepare(
            `SELECT s.short_slug, s.day_utc, s.clicks
             FROM shortlink_daily_stats s
             JOIN links l ON LOWER(l.short_slug) = LOWER(s.short_slug)
             WHERE LOWER(COALESCE(l.chapter_code, '')) = LOWER(?1)
             ORDER BY s.day_utc DESC LIMIT 200`,
          )
            .bind(user.chapterCode)
            .all<ShortlinkDailyStatRecord>()
        : Promise.resolve({ results: [] as ShortlinkDailyStatRecord[] }),
  ]);

  return Response.json(
    {
      profiles: profilesRes.results ?? [],
      links: linksRes.results ?? [],
      dailyStats: statsRes.results ?? [],
    },
    { headers: { "cache-control": "no-store" } },
  );
};

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "links");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  // All chapters for Core Admins and the I-GYM-wide coordinator.
  const admin = hasAllChapterScope(user);

  const body = (await request.json().catch(() => ({}))) as LinkPayload;
  const title = String(body.title ?? "").trim();
  if (title.length < 2 || title.length > 160) {
    return Response.json({ error: "Title must be 2–160 characters." }, { status: 400 });
  }

  const targetUrl = sanitizeLinkTargetUrl(body.url);
  if (!targetUrl) {
    return Response.json(
      { error: "URL must be a valid http(s):// URL or site-relative /path." },
      { status: 400 },
    );
  }

  const requestedChapter = normalizeChapterCode(body.chapterCode);
  const chapterCode = admin ? requestedChapter : normalizeChapterCode(user.chapterCode);
  if (!admin && !chapterCode) {
    return Response.json({ error: "Coordinator account is missing a chapter assignment." }, { status: 403 });
  }
  if (!canManageLinkRow(user, chapterCode)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  const kind = normalizeLinkKind(body.kind);
  const profileHandle = normalizeProfileHandle(
    body.profileHandle || (admin ? "global" : chapterCode || "global"),
  );
  if (!admin && profileHandle !== chapterCode) {
    return Response.json(
      { error: "Coordinators can only file links under their own chapter profile." },
      { status: 403 },
    );
  }

  let shortSlugValue: string | null = null;
  let autoGeneratedSlug = false;
  if (body.autoShortSlug && !String(body.shortSlug ?? "").trim()) {
    shortSlugValue = generateRandomShortSlug(6);
    autoGeneratedSlug = true;
  } else {
    const shortCheck = normalizeShortSlug(body.shortSlug);
    if (!shortCheck.ok) {
      return Response.json({ error: shortCheck.error }, { status: 400 });
    }
    shortSlugValue = shortCheck.slug || null;
  }

  if (kind === "shortlink" && !shortSlugValue) {
    shortSlugValue = generateRandomShortSlug(6);
    autoGeneratedSlug = true;
  }

  const isoInvalid = (v: unknown) =>
    v !== undefined && v !== null && String(v).trim() !== "" && Number.isNaN(Date.parse(String(v)));
  if (isoInvalid(body.publishedAt) || isoInvalid(body.expiresAt)) {
    return Response.json({ error: "publishedAt/expiresAt must be valid ISO dates." }, { status: 400 });
  }

  const rawBlogSlug = body.slug ? normalizeBlogSlug(body.slug) : kind === "blog" ? normalizeBlogSlug(title) : "";
  const blogSlug = rawBlogSlug || null;
  const tags = parseLinkTags(body.tags);
  const id = `lnk_${crypto.randomUUID().replace(/-/g, "").slice(0, 14)}`;
  const publishedAt = parseIsoOptional(body.publishedAt) ?? new Date().toISOString();
  const expiresAt = parseIsoOptional(body.expiresAt);
  const sortOrder = Number.isFinite(Number(body.sortOrder)) ? Math.trunc(Number(body.sortOrder)) : 0;

  const insertLink = (slugValue: string | null) =>
    env.DB.prepare(
      `INSERT INTO links (
        id, profile_handle, kind, slug, short_slug, title, url, summary, body_md,
        category, tags_json, badge, author_name, chapter_code, is_pinned,
        published, published_at, expires_at, sort_order, created_by
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)`,
    )
      .bind(
        id,
        profileHandle,
        kind,
        blogSlug,
        slugValue,
        title,
        targetUrl,
        String(body.summary ?? "").trim().slice(0, 400),
        String(body.bodyMd ?? "").trim().slice(0, 8000),
        String(body.category ?? "Resources").trim().slice(0, 60) || "Resources",
        JSON.stringify(tags),
        String(body.badge ?? "").trim().slice(0, 32),
        String(body.authorName ?? user.displayName).trim().slice(0, 80) || user.displayName,
        chapterCode,
        body.isPinned ? 1 : 0,
        body.published === false ? 0 : 1,
        publishedAt,
        expiresAt,
        sortOrder,
        user.id,
      )
      .run();

  for (let attempt = 0; ; attempt++) {
    try {
      await insertLink(shortSlugValue);
      break;
    } catch (err) {
      if (!isUniqueError(err)) throw err;
      // Auto-generated slugs retry with a fresh roll on collision.
      if (autoGeneratedSlug && attempt < 2) {
        shortSlugValue = generateRandomShortSlug(6);
        continue;
      }
      return Response.json(
        { error: "Shortlink slug or blog permalink slug is already in use." },
        { status: 409 },
      );
    }
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "links.create",
    targetType: "link",
    targetId: id,
    metadata: { kind, shortSlug: shortSlugValue, profileHandle, chapterCode },
  });

  const created = await env.DB.prepare("SELECT * FROM links WHERE id = ?1").bind(id).first<GeoLinkRecord>();
  return Response.json({ link: created }, { status: 201 });
};

export const PATCH: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "links");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  // All chapters for Core Admins and the I-GYM-wide coordinator.
  const admin = hasAllChapterScope(user);

  const body = (await request.json().catch(() => ({}))) as LinkPayload;
  const id = String(body.id ?? "").trim();
  if (!id) return Response.json({ error: "Link id is required." }, { status: 400 });

  const existing = await env.DB.prepare("SELECT * FROM links WHERE id = ?1").bind(id).first<GeoLinkRecord>();
  if (!existing) return Response.json({ error: "Link not found." }, { status: 404 });

  if (!canManageLinkRow(user, existing.chapter_code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  const title = body.title !== undefined ? String(body.title).trim() : existing.title;
  if (title.length < 2 || title.length > 160) {
    return Response.json({ error: "Title must be 2–160 characters." }, { status: 400 });
  }

  const url = body.url !== undefined ? sanitizeLinkTargetUrl(body.url) : existing.url;
  if (!url) {
    return Response.json({ error: "Invalid URL." }, { status: 400 });
  }

  let shortSlug = existing.short_slug;
  if (body.shortSlug !== undefined) {
    const check = normalizeShortSlug(body.shortSlug);
    if (!check.ok) return Response.json({ error: check.error }, { status: 400 });
    shortSlug = check.slug || null;
  }

  const blogSlug =
    body.slug !== undefined ? normalizeBlogSlug(body.slug) || null : existing.slug;
  const kind = body.kind !== undefined ? normalizeLinkKind(body.kind) : existing.kind;
  const profileHandle =
    body.profileHandle !== undefined
      ? normalizeProfileHandle(body.profileHandle)
      : existing.profile_handle;
  const chapterCode = admin
    ? body.chapterCode !== undefined
      ? normalizeChapterCode(body.chapterCode)
      : existing.chapter_code
    : existing.chapter_code;
  if (!admin && body.profileHandle !== undefined && profileHandle !== chapterCode) {
    return Response.json(
      { error: "Coordinators can only file links under their own chapter profile." },
      { status: 403 },
    );
  }
  if (
    body.expiresAt !== undefined &&
    body.expiresAt !== null &&
    String(body.expiresAt).trim() !== "" &&
    Number.isNaN(Date.parse(String(body.expiresAt)))
  ) {
    return Response.json({ error: "expiresAt must be a valid ISO date." }, { status: 400 });
  }
  const tagsJson =
    body.tags !== undefined ? JSON.stringify(parseLinkTags(body.tags)) : existing.tags_json;
  const expiresAt =
    body.expiresAt !== undefined ? parseIsoOptional(body.expiresAt) : existing.expires_at;

  try {
    await env.DB.prepare(
      `UPDATE links
       SET profile_handle = ?1,
           kind = ?2,
           slug = ?3,
           short_slug = ?4,
           title = ?5,
           url = ?6,
           summary = ?7,
           body_md = ?8,
           category = ?9,
           tags_json = ?10,
           badge = ?11,
           author_name = ?12,
           chapter_code = ?13,
           is_pinned = ?14,
           published = ?15,
           expires_at = ?16,
           sort_order = ?17,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?18`,
    )
      .bind(
        profileHandle,
        kind,
        blogSlug,
        shortSlug,
        title,
        url,
        body.summary !== undefined ? String(body.summary).trim().slice(0, 400) : existing.summary,
        body.bodyMd !== undefined ? String(body.bodyMd).trim().slice(0, 8000) : existing.body_md,
        body.category !== undefined ? String(body.category).trim().slice(0, 60) || "Resources" : existing.category,
        tagsJson,
        body.badge !== undefined ? String(body.badge).trim().slice(0, 32) : existing.badge,
        body.authorName !== undefined ? String(body.authorName).trim().slice(0, 80) : existing.author_name,
        chapterCode,
        body.isPinned !== undefined ? (body.isPinned ? 1 : 0) : existing.is_pinned,
        body.published !== undefined ? (body.published ? 1 : 0) : existing.published,
        expiresAt,
        body.sortOrder !== undefined ? Math.trunc(Number(body.sortOrder) || 0) : existing.sort_order,
        id,
      )
      .run();
  } catch (err) {
    if (isUniqueError(err)) {
      return Response.json(
        { error: "Shortlink slug or blog permalink slug is already in use." },
        { status: 409 },
      );
    }
    throw err;
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "links.update",
    targetType: "link",
    targetId: id,
    metadata: { shortSlug, kind, profileHandle },
  });

  const updated = await env.DB.prepare("SELECT * FROM links WHERE id = ?1").bind(id).first<GeoLinkRecord>();
  return Response.json({ link: updated });
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "links");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const id = url.searchParams.get("id")?.trim() || "";
  if (!id) return Response.json({ error: "Link id is required." }, { status: 400 });

  const existing = await env.DB.prepare("SELECT * FROM links WHERE id = ?1").bind(id).first<GeoLinkRecord>();
  if (!existing) return Response.json({ error: "Link not found." }, { status: 404 });

  if (!canManageLinkRow(user, existing.chapter_code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  await env.DB.prepare("DELETE FROM links WHERE id = ?1").bind(id).run();
  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "links.delete",
    targetType: "link",
    targetId: id,
    metadata: { shortSlug: existing.short_slug, title: existing.title },
  });

  return Response.json({ deleted: true, id });
};
