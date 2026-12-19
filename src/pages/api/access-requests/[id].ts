import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { sendEmail } from "../../../lib/email";
import { buildInviteEmail } from "../../../lib/invite-email";
import { writeAuditLog } from "../../../lib/audit";
import { approveAccessRequest, type AccessRequestRecord } from "../../../lib/access-requests";
import { canReviewChapter } from "../../../lib/leaders";

export const prerender = false;

const NO_STORE = { "cache-control": "no-store" };

/**
 * Review an access request (chapter coordinator of that chapter, or core
 * admin). approve: { memberId?: string | "new", roleTitle? } creates a basic
 * member account linked to that record (or a new unpublished record) and
 * emails the sign-in link. decline: { note? }.
 */
export const POST: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const actor = gate.user;

  const req = await env.DB.prepare("SELECT * FROM access_requests WHERE id = ?1")
    .bind(params.id || "")
    .first<AccessRequestRecord>();
  if (!req) return Response.json({ error: "Request not found." }, { status: 404, headers: NO_STORE });
  if (!canReviewChapter(actor, req.chapter_code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403, headers: NO_STORE });
  }
  if (req.status !== "pending") {
    return Response.json({ error: "This request was already handled." }, { status: 409, headers: NO_STORE });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    memberId?: string | null;
    roleTitle?: string;
    note?: string;
  };

  if (body.action === "decline") {
    const note = String(body.note ?? "").trim().slice(0, 500);
    await env.DB.prepare(
      `UPDATE access_requests SET status = 'declined', review_note = ?1, reviewed_by = ?2,
         reviewed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?3`,
    )
      .bind(note, actor.id, req.id)
      .run();
    await writeAuditLog(env, {
      actorId: actor.id,
      actorEmail: actor.email,
      action: "access_request.declined",
      targetType: "access_request",
      targetId: req.id,
      metadata: { chapterCode: req.chapter_code, email: req.email },
    });
    return Response.json({ ok: true, status: "declined" }, { headers: NO_STORE });
  }

  if (body.action !== "approve") {
    return Response.json({ error: 'action must be "approve" or "decline".' }, { status: 400, headers: NO_STORE });
  }

  const requested = body.memberId === undefined ? req.member_id : body.memberId;
  const memberId = requested && requested !== "new" ? String(requested) : null;
  const roleTitle = String(body.roleTitle ?? "").trim().slice(0, 80) || "Youth Leader";
  const result = await approveAccessRequest(env, req, actor, { memberId, roleTitle });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status, headers: NO_STORE });

  const rendered = buildInviteEmail({
    origin: url.origin,
    kind: "invite",
    recipientName: req.full_name,
    recipientEmail: req.email,
    roleLabel: "Member",
    roleSlug: "member",
    chapterCode: req.chapter_code,
  });
  const sent = await sendEmail(
    env,
    { to: req.email, toName: req.full_name, category: "invites", subject: rendered.subject, text: rendered.text, html: rendered.html },
    "transactional",
    { requestedById: actor.id, requestedByEmail: actor.email, requestedByName: actor.displayName, relatedType: "user", relatedId: result.userId },
  ).catch(() => null);

  await writeAuditLog(env, {
    actorId: actor.id,
    actorEmail: actor.email,
    action: "access_request.approved",
    targetType: "access_request",
    targetId: req.id,
    metadata: {
      chapterCode: req.chapter_code,
      email: req.email,
      userId: result.userId,
      memberId: result.memberId,
      createdUser: result.createdUser,
      createdMember: result.createdMember,
      emailSent: Boolean(sent?.ok),
    },
  });
  return Response.json(
    { ok: true, status: "approved", userId: result.userId, memberId: result.memberId, createdMember: result.createdMember, emailSent: Boolean(sent?.ok) },
    { headers: NO_STORE },
  );
};
