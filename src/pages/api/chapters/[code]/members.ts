import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { getSessionUser } from "../../../../lib/session";
import { canManageEvent } from "../../../../lib/rbac";
import { normalizeChapterCode } from "../../../../lib/validation";
import { writeAuditLog } from "../../../../lib/audit";
import type { ChapterMemberRecord } from "../../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const code = normalizeChapterCode(params.code);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });

  const res = await env.DB.prepare(
    "SELECT * FROM chapter_members WHERE chapter_code = ?1 ORDER BY is_lead DESC, sort_order ASC, full_name ASC",
  )
    .bind(code)
    .all<ChapterMemberRecord>();

  return Response.json({ members: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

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
    isLead?: boolean;
    published?: boolean;
    sortOrder?: number;
  };

  const fullName = (body.fullName || "").trim();
  if (fullName.length < 2 || fullName.length > 120) {
    return Response.json({ error: "Member full name must be 2–120 characters." }, { status: 400 });
  }

  const id = `mem_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await env.DB.prepare(
    `INSERT INTO chapter_members (id, chapter_code, full_name, role_title, bio, contact, is_lead, published, sort_order, updated_by)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`,
  )
    .bind(
      id,
      code,
      fullName,
      (body.roleTitle || "Youth Leader").trim().slice(0, 80),
      (body.bio || "").trim().slice(0, 1000),
      (body.contact || "").trim().slice(0, 160),
      body.isLead ? 1 : 0,
      body.published === false ? 0 : 1,
      typeof body.sortOrder === "number" ? Math.floor(body.sortOrder) : 0,
      user.id,
    )
    .run();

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
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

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
    isLead?: boolean;
    published?: boolean;
  };
  if (!body.id) return Response.json({ error: "Member id is required." }, { status: 400 });

  const existing = await env.DB.prepare(
    "SELECT * FROM chapter_members WHERE id = ?1 AND chapter_code = ?2",
  )
    .bind(body.id, code)
    .first<ChapterMemberRecord>();
  if (!existing) return Response.json({ error: "Member not found." }, { status: 404 });

  await env.DB.prepare(
    `UPDATE chapter_members
     SET full_name = ?1, role_title = ?2, bio = ?3, contact = ?4, is_lead = ?5, published = ?6,
         updated_by = ?7, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?8`,
  )
    .bind(
      body.fullName !== undefined ? body.fullName.trim() : existing.full_name,
      body.roleTitle !== undefined ? body.roleTitle.trim().slice(0, 80) : existing.role_title,
      body.bio !== undefined ? body.bio.trim().slice(0, 1000) : existing.bio,
      body.contact !== undefined ? body.contact.trim().slice(0, 160) : existing.contact,
      body.isLead !== undefined ? (body.isLead ? 1 : 0) : existing.is_lead,
      body.published !== undefined ? (body.published ? 1 : 0) : existing.published,
      user.id,
      existing.id,
    )
    .run();

  const updated = await env.DB.prepare("SELECT * FROM chapter_members WHERE id = ?1")
    .bind(existing.id)
    .first<ChapterMemberRecord>();
  return Response.json({ member: updated });
};

export const DELETE: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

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
