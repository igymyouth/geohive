import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { correlateUserWithChapterMembers } from "../../../lib/members";
import { writeAuditLog } from "../../../lib/audit";
import { purgeWaitUntil, queueCachePurge } from "../../../lib/cf-purge";
import {
  applyProfileEdit,
  buildProfileEdit,
  canReviewChapter,
  isMemberSlugTaken,
  memberPagePurgeUrls,
  parsePendingProfile,
  profileEditFromMember,
  type ProfileEditBody,
} from "../../../lib/leaders";
import type { ChapterMemberRecord, SessionUser } from "../../../lib/types";

export const prerender = false;

function serializeSelf(profile: ChapterMemberRecord | null, user: SessionUser) {
  if (!profile) return { profile: null, pending: null, reviewNote: "", canSelfPublish: false };
  const { pending_json, pending_submitted_at, review_note, ...live } = profile;
  return {
    profile: live,
    pending: parsePendingProfile(pending_json, profile.full_name),
    pendingSubmittedAt: pending_submitted_at ?? null,
    reviewNote: review_note ?? "",
    canSelfPublish: canReviewChapter(user, profile.chapter_code),
  };
}

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "profile");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  await correlateUserWithChapterMembers(env.DB, user).catch(() => null);
  const profile = await env.DB.prepare("SELECT * FROM chapter_members WHERE user_id = ?1 LIMIT 1")
    .bind(user.id)
    .first<ChapterMemberRecord>();

  return Response.json(serializeSelf(profile ?? null, user), { headers: { "cache-control": "no-store" } });
};

/**
 * Members edit their own public page. Chapter coordinators and core admins
 * (who could approve it anyway) publish directly; everyone else's edit is
 * stored as pending and stays off the public site until a coordinator
 * approves it in the Reviews tab. The live version stays up meanwhile.
 */
export const PUT: APIRoute = async ({ request, locals }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "profile");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const existing = await env.DB.prepare("SELECT * FROM chapter_members WHERE user_id = ?1 LIMIT 1")
    .bind(user.id)
    .first<ChapterMemberRecord>();
  if (!existing) {
    return Response.json(
      { error: "No linked chapter member profile found for your account. Ask a coordinator to correlate your profile." },
      { status: 404 },
    );
  }

  const body = (await request.json().catch(() => ({}))) as ProfileEditBody & { consentAccepted?: unknown };
  if (body.consentAccepted !== true) {
    return Response.json(
      { error: "Please confirm the public profile and under-16 guardian notice before saving your page." },
      { status: 400 },
    );
  }

  const selfPublish = canReviewChapter(user, existing.chapter_code);
  // Successive edits build on the pending version so nothing typed is lost.
  const base =
    (!selfPublish && parsePendingProfile(existing.pending_json, existing.full_name)) ||
    profileEditFromMember(existing);
  const built = buildProfileEdit(base, body);
  if (!built.ok) return Response.json({ error: built.error }, { status: 400 });
  const edit = built.edit;
  if (edit.slug !== existing.slug && (await isMemberSlugTaken(env.DB, edit.slug, existing.id))) {
    return Response.json({ error: `Slug "${edit.slug}" is already in use.` }, { status: 409 });
  }

  if (selfPublish) {
    await applyProfileEdit(env.DB, existing.id, edit, user.id);
    queueCachePurge(env, "igymweb", memberPagePurgeUrls(existing.slug, edit.slug), purgeWaitUntil(locals));
  } else {
    await env.DB.prepare(
      `UPDATE chapter_members
       SET pending_json = ?1, pending_submitted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), review_note = ''
       WHERE id = ?2`,
    )
      .bind(JSON.stringify(edit), existing.id)
      .run();
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: selfPublish ? "member_profile.updated" : "member_profile.submitted",
    targetType: "chapter_member",
    targetId: existing.id,
    metadata: { slug: edit.slug, fullName: edit.fullName, consentAccepted: true, awaitingReview: !selfPublish },
  });

  const updated = await env.DB.prepare("SELECT * FROM chapter_members WHERE id = ?1")
    .bind(existing.id)
    .first<ChapterMemberRecord>();
  return Response.json({ ...serializeSelf(updated ?? null, user), awaitingReview: !selfPublish });
};
