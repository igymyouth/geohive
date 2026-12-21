import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../../lib/features-server";
import { canManageEvent } from "../../../../../lib/rbac";
import { isValidEmail, normalizeChapterCode } from "../../../../../lib/validation";
import { sendEmail } from "../../../../../lib/email";
import { buildInviteEmail } from "../../../../../lib/invite-email";
import { writeAuditLog } from "../../../../../lib/audit";
import { syncUserDisplayNameFromMember } from "../../../../../lib/members";
import type { ChapterMemberRecord, DbUser } from "../../../../../lib/types";

export const prerender = false;

/**
 * Link a youth leader record to a GeoHive login so they can edit their own
 * page and plan outreach. If no account exists for the email, one is created
 * with the basic `member` role in this chapter (status "invited") and an
 * invite email is sent. Coordinators may do this for their own chapter only;
 * the lowest role is the only one this route ever grants.
 */
export const POST: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const actor = gate.user;

  const code = normalizeChapterCode(params.code);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });
  if (!canManageEvent(actor, code)) return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as { memberId?: string; email?: string; sendInvite?: boolean };
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!isValidEmail(email)) return Response.json({ error: "Valid email is required." }, { status: 400 });

  const member = await env.DB.prepare("SELECT * FROM chapter_members WHERE id = ?1 AND chapter_code = ?2")
    .bind(String(body.memberId ?? ""), code)
    .first<ChapterMemberRecord>();
  if (!member) return Response.json({ error: "Member not found in this chapter." }, { status: 404 });

  let target = await env.DB.prepare("SELECT * FROM users WHERE lower(email) = ?1 LIMIT 1").bind(email).first<DbUser>();
  let created = false;
  if (target) {
    if (target.status === "suspended") {
      return Response.json({ error: "That account is suspended. Ask a core admin." }, { status: 409 });
    }
    const other = await env.DB.prepare("SELECT id, full_name FROM chapter_members WHERE user_id = ?1 AND id != ?2 LIMIT 1")
      .bind(target.id, member.id)
      .first<{ id: string; full_name: string }>();
    if (other) {
      return Response.json({ error: `That account is already linked to ${other.full_name}.` }, { status: 409 });
    }
  } else {
    const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO users (id, email, display_name, role, chapter_code, status, feature_overrides_json)
       VALUES (?1, ?2, ?3, 'member', ?4, 'invited', '{}')`,
    )
      .bind(id, email, member.full_name, code)
      .run();
    target = await env.DB.prepare("SELECT * FROM users WHERE id = ?1").bind(id).first<DbUser>();
    created = true;
  }
  if (!target) return Response.json({ error: "Failed to create the account." }, { status: 500 });

  await env.DB.prepare(
    `UPDATE chapter_members SET user_id = ?1, contact = CASE WHEN trim(contact) = '' THEN ?2 ELSE contact END,
       updated_by = ?3, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?4`,
  )
    .bind(target.id, email, actor.id, member.id)
    .run();
  // Linking an existing login aligns its display name to the directory name.
  await syncUserDisplayNameFromMember(env.DB, member.id);

  let emailSent = false;
  if (created && body.sendInvite !== false) {
    const rendered = buildInviteEmail({
      origin: url.origin,
      kind: "invite",
      recipientName: member.full_name,
      recipientEmail: email,
      roleLabel: "Member",
      roleSlug: "member",
      chapterCode: code,
    });
    const res = await sendEmail(
      env,
      { to: email, toName: member.full_name, category: "invites", subject: rendered.subject, text: rendered.text, html: rendered.html },
      "transactional",
      { requestedById: actor.id, requestedByEmail: actor.email, requestedByName: actor.displayName, relatedType: "user", relatedId: target.id },
    ).catch(() => null);
    emailSent = Boolean(res?.ok);
  }

  await writeAuditLog(env, {
    actorId: actor.id,
    actorEmail: actor.email,
    action: created ? "chapter_member.invited" : "chapter_member.linked",
    targetType: "chapter_member",
    targetId: member.id,
    metadata: { chapterCode: code, userId: target.id, email, emailSent },
  });
  return Response.json({ ok: true, userId: target.id, created, emailSent }, { status: created ? 201 : 200 });
};
