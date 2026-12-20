import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../../lib/features-server";
import { canManageEvent } from "../../../../../lib/rbac";
import { normalizeChapterCode } from "../../../../../lib/validation";
import { writeAuditLog } from "../../../../../lib/audit";
import type { ChapterMemberRecord } from "../../../../../lib/types";

export const prerender = false;

/**
 * Detach a youth leader record from its GeoHive login (the inverse of
 * `POST .../members/link`). Only the link is removed: the account itself is
 * unchanged, and the public page stays published until edited in the sheet.
 * Coordinators may do this for their own chapter only, matching Link account.
 */
export const POST: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const actor = gate.user;

  const code = normalizeChapterCode(params.code);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });
  if (!canManageEvent(actor, code)) return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as { memberId?: string };
  const member = await env.DB.prepare("SELECT * FROM chapter_members WHERE id = ?1 AND chapter_code = ?2")
    .bind(String(body.memberId ?? ""), code)
    .first<ChapterMemberRecord>();
  if (!member) return Response.json({ error: "Member not found in this chapter." }, { status: 404 });
  if (!member.user_id) {
    return Response.json({ error: "This member record is not linked to an account." }, { status: 409 });
  }

  const unlinkedUserId = member.user_id;
  await env.DB.prepare(
    `UPDATE chapter_members SET user_id = NULL, updated_by = ?1,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?2`,
  )
    .bind(actor.id, member.id)
    .run();

  await writeAuditLog(env, {
    actorId: actor.id,
    actorEmail: actor.email,
    action: "chapter_member.unlinked",
    targetType: "chapter_member",
    targetId: member.id,
    metadata: { chapterCode: code, userId: unlinkedUserId },
  });
  return Response.json({ ok: true, memberId: member.id, unlinkedUserId });
};
