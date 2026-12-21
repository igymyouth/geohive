import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../lib/features-server";
import { canManageEvent, hasAllChapterScope, isCoreAdmin } from "../../../../lib/rbac";
import { normalizeChapterCode, normalizeSlug } from "../../../../lib/validation";
import {
  buildDeterministicMemberId,
  buildUniqueMemberSlug,
  findMatchingUserIdForMember,
  sanitizePublicUrl,
  syncUserDisplayName,
  validateMemberLinks,
} from "../../../../lib/members";
import { writeAuditLog } from "../../../../lib/audit";
import type { ChapterMemberRecord } from "../../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;

  const user = gate.user;
  const rawCode = (params.code || "").trim().toLowerCase();
  if (rawCode === "all") {
    // Chapter-scoped reads: non-admins only ever see their own chapter's
    // sheet (which includes contact PII), matching POST/PATCH/DELETE scoping.
    if (!hasAllChapterScope(user)) {
      if (!user.chapterCode) {
        return Response.json({ error: "Forbidden: no chapter scope for this account." }, { status: 403 });
      }
      const res = await env.DB.prepare(
        "SELECT * FROM chapter_members WHERE chapter_code = ?1 ORDER BY chapter_code ASC, is_lead DESC, sort_order ASC, full_name ASC LIMIT 2000",
      )
        .bind(user.chapterCode)
        .all<ChapterMemberRecord>();
      return Response.json({ members: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
    }
    const res = await env.DB.prepare(
      "SELECT * FROM chapter_members ORDER BY chapter_code ASC, is_lead DESC, sort_order ASC, full_name ASC LIMIT 2000",
    ).all<ChapterMemberRecord>();
    return Response.json({ members: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
  }

  const code = normalizeChapterCode(rawCode);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });
  if (!canManageEvent(user, code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  const res = await env.DB.prepare(
    "SELECT * FROM chapter_members WHERE chapter_code = ?1 ORDER BY is_lead DESC, sort_order ASC, full_name ASC LIMIT 2000",
  )
    .bind(code)
    .all<ChapterMemberRecord>();

  return Response.json({ members: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const code = normalizeChapterCode(params.code);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });
  if (!canManageEvent(user, code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    fullName?: string;
    roleTitle?: string;
    bio?: string;
    contact?: string;
    slug?: string;
    userId?: string | null;
    institution?: string;
    photoUrl?: string;
    bioMd?: string;
    researchInterests?: string;
    linksJson?: unknown;
    isLead?: boolean;
    published?: boolean;
    sortOrder?: number;
  };

  const fullName = (body.fullName || "").trim();
  if (fullName.length < 2 || fullName.length > 120) {
    return Response.json({ error: "Member full name must be 2–120 characters." }, { status: 400 });
  }

  const linksCheck = validateMemberLinks(body.linksJson ?? "{}");
  if (!linksCheck.ok) {
    return Response.json({ error: linksCheck.error }, { status: 400 });
  }

  const existingRows = await env.DB.prepare("SELECT id, slug FROM chapter_members").all<{
    id: string;
    slug: string | null;
  }>();
  const takenIds = new Set((existingRows.results ?? []).map((r) => r.id));
  const takenSlugs = new Set((existingRows.results ?? []).map((r) => (r.slug || "").trim()).filter(Boolean));

  const slug = body.slug?.trim()
    ? normalizeSlug(body.slug)
    : buildUniqueMemberSlug(code, fullName, takenSlugs);
  if (!slug || slug.length < 2) {
    return Response.json({ error: "Valid profile slug required." }, { status: 400 });
  }
  if (body.slug?.trim() && takenSlugs.has(slug)) {
    return Response.json({ error: `Member slug "${slug}" is already taken.` }, { status: 409 });
  }

  let correlatedUserId =
    body.userId && isCoreAdmin(user)
      ? body.userId.trim() || null
      : await findMatchingUserIdForMember(env.DB, {
          contact: body.contact,
          fullName,
          chapterCode: code,
        });
  if (correlatedUserId) {
    const validUser = await env.DB.prepare("SELECT id FROM users WHERE id = ?1")
      .bind(correlatedUserId)
      .first<{ id: string }>();
    if (!validUser) correlatedUserId = null;
  }

  const id = buildDeterministicMemberId(slug, takenIds);
  await env.DB.prepare(
    `INSERT INTO chapter_members (
       id, chapter_code, full_name, role_title, bio, contact, slug, user_id,
       institution, photo_url, bio_md, research_interests, links_json,
       is_lead, published, sort_order, updated_by
     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)`,
  )
    .bind(
      id,
      code,
      fullName,
      (body.roleTitle || "Youth Leader").trim().slice(0, 80),
      (body.bio || "").trim().slice(0, 1000),
      (body.contact || "").trim().slice(0, 160),
      slug,
      correlatedUserId,
      (body.institution || "").trim().slice(0, 160),
      sanitizePublicUrl(body.photoUrl, true),
      (body.bioMd || "").trim().slice(0, 12000),
      (body.researchInterests || "").trim().slice(0, 300),
      linksCheck.json,
      body.isLead ? 1 : 0,
      body.published === true ? 1 : 0,
      typeof body.sortOrder === "number" ? Math.floor(body.sortOrder) : 0,
      user.id,
    )
    .run();
  // A member created already-linked to a login shares that login's name.
  if (correlatedUserId) await syncUserDisplayName(env.DB, correlatedUserId, fullName);

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "chapter_member.added",
    targetType: "chapter_member",
    targetId: id,
    metadata: { chapterCode: code, fullName },
  });

  const saved = await env.DB.prepare("SELECT * FROM chapter_members WHERE id = ?1")
    .bind(id)
    .first<ChapterMemberRecord>();
  return Response.json({ member: saved }, { status: 201 });
};

export const PATCH: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const code = normalizeChapterCode(params.code);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });
  if (!canManageEvent(user, code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    id?: string;
    fullName?: string;
    roleTitle?: string;
    bio?: string;
    contact?: string;
    slug?: string;
    userId?: string | null;
    institution?: string;
    photoUrl?: string;
    bioMd?: string;
    researchInterests?: string;
    linksJson?: unknown;
    isLead?: boolean;
    published?: boolean;
    sortOrder?: number;
  };
  if (!body.id) return Response.json({ error: "Member id is required." }, { status: 400 });

  const existing = await env.DB.prepare(
    "SELECT * FROM chapter_members WHERE id = ?1 AND chapter_code = ?2",
  )
    .bind(body.id, code)
    .first<ChapterMemberRecord>();
  if (!existing) return Response.json({ error: "Member not found." }, { status: 404 });

  let nextSlug = existing.slug;
  if (body.slug !== undefined) {
    const normalized = normalizeSlug(body.slug);
    if (!normalized || normalized.length < 2) {
      return Response.json({ error: "Valid slug must be at least 2 characters." }, { status: 400 });
    }
    const dupe = await env.DB.prepare("SELECT id FROM chapter_members WHERE slug = ?1 AND id != ?2")
      .bind(normalized, existing.id)
      .first<{ id: string }>();
    if (dupe) return Response.json({ error: `Member slug "${normalized}" already exists.` }, { status: 409 });
    nextSlug = normalized;
  }

  let nextLinksJson = existing.links_json;
  if (body.linksJson !== undefined) {
    const check = validateMemberLinks(body.linksJson);
    if (!check.ok) return Response.json({ error: check.error }, { status: 400 });
    nextLinksJson = check.json;
  }

  let nextUserId = existing.user_id;
  if (body.userId !== undefined && isCoreAdmin(user)) {
    const candidate = body.userId ? body.userId.trim() : null;
    if (candidate) {
      const existsUser = await env.DB.prepare("SELECT id FROM users WHERE id = ?1")
        .bind(candidate)
        .first<{ id: string }>();
      if (!existsUser) return Response.json({ error: "Referenced GeoHive user does not exist." }, { status: 400 });
    }
    nextUserId = candidate;
  }

  const nextFullName = body.fullName !== undefined ? body.fullName.trim() : existing.full_name;

  await env.DB.prepare(
    `UPDATE chapter_members
     SET full_name = ?1, role_title = ?2, bio = ?3, contact = ?4,
         slug = ?5, user_id = ?6, institution = ?7, photo_url = ?8,
         bio_md = ?9, research_interests = ?10, links_json = ?11,
         is_lead = ?12, published = ?13, sort_order = ?14,
         updated_by = ?15, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?16`,
  )
    .bind(
      nextFullName,
      body.roleTitle !== undefined ? body.roleTitle.trim().slice(0, 80) : existing.role_title,
      body.bio !== undefined ? body.bio.trim().slice(0, 1000) : existing.bio,
      body.contact !== undefined ? body.contact.trim().slice(0, 160) : existing.contact,
      nextSlug,
      nextUserId,
      body.institution !== undefined ? body.institution.trim().slice(0, 160) : existing.institution,
      body.photoUrl !== undefined ? sanitizePublicUrl(body.photoUrl, true) : existing.photo_url,
      body.bioMd !== undefined ? body.bioMd.trim().slice(0, 12000) : existing.bio_md,
      body.researchInterests !== undefined ? body.researchInterests.trim().slice(0, 300) : existing.research_interests,
      nextLinksJson,
      body.isLead !== undefined ? (body.isLead ? 1 : 0) : existing.is_lead,
      body.published !== undefined ? (body.published ? 1 : 0) : existing.published,
      typeof body.sortOrder === "number" && Number.isFinite(body.sortOrder)
        ? Math.floor(body.sortOrder)
        : existing.sort_order,
      user.id,
      existing.id,
    )
    .run();
  // Keep the linked login name identical to the directory name.
  if (nextUserId) await syncUserDisplayName(env.DB, nextUserId, nextFullName);

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "chapter_member.updated",
    targetType: "chapter_member",
    targetId: existing.id,
    metadata: { chapterCode: code, fullName: body.fullName ?? existing.full_name },
  });

  const updated = await env.DB.prepare("SELECT * FROM chapter_members WHERE id = ?1")
    .bind(existing.id)
    .first<ChapterMemberRecord>();
  return Response.json({ member: updated });
};

export const DELETE: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const code = normalizeChapterCode(params.code);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });
  if (!canManageEvent(user, code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  const memberId = url.searchParams.get("id")?.trim() || "";
  if (!memberId) return Response.json({ error: "Member id query param is required." }, { status: 400 });

  await env.DB.prepare("DELETE FROM chapter_members WHERE id = ?1 AND chapter_code = ?2")
    .bind(memberId, code)
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "chapter_member.deleted",
    targetType: "chapter_member",
    targetId: memberId,
    metadata: { chapterCode: code },
  });

  return Response.json({ ok: true });
};
