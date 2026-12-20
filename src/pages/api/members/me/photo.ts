import type { APIRoute } from "astro";
import { isDemoMode } from "../../../../lib/demo";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../lib/features-server";
import { writeAuditLog } from "../../../../lib/audit";
import { getLinkedMember, readSelfServiceImage, storeSelfServiceImage } from "../../../../lib/leaders";

export const prerender = false;

/**
 * Upload a portrait for the caller's own personal page (no Media Library
 * access needed). The browser resizes it first. Returns the public URL; the
 * page only shows it once the profile edit that references it is saved (and,
 * for non-coordinators, approved).
 */
export const POST: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "profile");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const member = await getLinkedMember(env.DB, user.id);
  if (!member) {
    return Response.json({ error: "No linked chapter member profile found for your account." }, { status: 404 });
  }

  const img = await readSelfServiceImage(request);
  if (!img.ok) return Response.json({ error: img.error }, { status: img.status });

  const stored = await storeSelfServiceImage(env, user, {
    chapterCode: member.chapter_code,
    filename: `portrait-${member.slug || member.id}`,
    contentType: img.contentType,
    bytes: img.bytes,
    demo: isDemoMode(env, url),
  });
  if (!stored.ok) return Response.json({ error: stored.error }, { status: stored.status });

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "member_profile.photo_uploaded",
    targetType: "chapter_member",
    targetId: member.id,
    metadata: { url: stored.url, bytes: img.bytes.byteLength },
  });
  return Response.json({ url: stored.url }, { status: 201 });
};
