import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { hasAllChapterScope } from "../../../lib/rbac";
import { writeAuditLog } from "../../../lib/audit";
import { igymwebChapterPurgeUrls, purgeWaitUntil, queueCachePurge } from "../../../lib/cf-purge";
import {
  applyProfileEdit,
  canReviewChapter,
  isMemberSlugTaken,
  memberPagePurgeUrls,
  parsePendingProfile,
  profileEditFromMember,
} from "../../../lib/leaders";
import type { ChapterMemberRecord } from "../../../lib/types";

export const prerender = false;

/** Personal page edits awaiting review, scoped like the members sheet. */
export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const admin = hasAllChapterScope(user);
  if (!admin && !user.chapterCode) return Response.json({ reviews: [] }, { headers: { "cache-control": "no-store" } });
  const sql = `SELECT * FROM chapter_members WHERE pending_json IS NOT NULL AND pending_submitted_at IS NOT NULL ${admin ? "" : "AND chapter_code = ?1"}
               ORDER BY pending_submitted_at ASC LIMIT 200`;
  const stmt = admin ? env.DB.prepare(sql) : env.DB.prepare(sql).bind(user.chapterCode);
  const rows = (await stmt.all<ChapterMemberRecord>()).results ?? [];
  const reviews = rows
    .filter((m) => canReviewChapter(user, m.chapter_code))
    .map((m) => ({
      memberId: m.id,
      chapterCode: m.chapter_code,
      fullName: m.full_name,
      roleTitle: m.role_title,
      submittedAt: m.pending_submitted_at ?? null,
      current: profileEditFromMember(m),
      proposed: parsePendingProfile(m.pending_json, m.full_name),
    }));
  return Response.json({ reviews }, { headers: { "cache-control": "no-store" } });
};

/** Approve (publish) or return a pending personal page edit with a note. */
export const POST: APIRoute = async ({ request, locals }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as { memberId?: string; action?: string; note?: string };
  const member = body.memberId
    ? await env.DB.prepare("SELECT * FROM chapter_members WHERE id = ?1").bind(body.memberId).first<ChapterMemberRecord>()
    : null;
  if (!member) return Response.json({ error: "Member not found." }, { status: 404 });
  if (!canReviewChapter(user, member.chapter_code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }
  const proposed = parsePendingProfile(member.pending_json, member.full_name);
  if (!proposed) return Response.json({ error: "Nothing is waiting for review." }, { status: 409 });
  const note = String(body.note ?? "").trim().slice(0, 1000);

  if (body.action === "approve") {
    if (proposed.slug !== member.slug && (await isMemberSlugTaken(env.DB, proposed.slug, member.id))) {
      return Response.json({ error: `Slug "${proposed.slug}" is now in use; return the edit so it can be changed.` }, { status: 409 });
    }
    await applyProfileEdit(env.DB, member.id, proposed, user.id);
    queueCachePurge(
      env,
      "igymweb",
      [...memberPagePurgeUrls(member.slug, proposed.slug), ...igymwebChapterPurgeUrls(member.chapter_code)],
      purgeWaitUntil(locals),
    );
  } else if (body.action === "return") {
    if (!note) return Response.json({ error: "Add a note saying what to change." }, { status: 400 });
    // The proposal stays as the member's draft so they can fix and resubmit.
    await env.DB.prepare(
      "UPDATE chapter_members SET review_note = ?1, pending_submitted_at = NULL WHERE id = ?2",
    )
      .bind(note, member.id)
      .run();
  } else {
    return Response.json({ error: 'action must be "approve" or "return".' }, { status: 400 });
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: body.action === "approve" ? "member_profile.approved" : "member_profile.returned",
    targetType: "chapter_member",
    targetId: member.id,
    metadata: { chapterCode: member.chapter_code, note, fullName: proposed.fullName },
  });
  return Response.json({ ok: true });
};
