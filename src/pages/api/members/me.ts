import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { normalizeSlug } from "../../../lib/validation";
import {
  correlateUserWithChapterMembers,
  sanitizePublicUrl,
  validateMemberLinks,
} from "../../../lib/members";
import { writeAuditLog } from "../../../lib/audit";
import type { ChapterMemberRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "profile");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  await correlateUserWithChapterMembers(env.DB, user).catch(() => null);
  const profile = await env.DB.prepare("SELECT * FROM chapter_members WHERE user_id = ?1 LIMIT 1")
    .bind(user.id)
    .first<ChapterMemberRecord>();

  return Response.json(
    { profile: profile ?? null },
    { headers: { "cache-control": "no-store" } },
  );
};

export const PUT: APIRoute = async ({ request }) => {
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

  const body = (await request.json().catch(() => ({}))) as {
    slug?: string;
    institution?: string;
    photoUrl?: string;
    bio?: string;
    bioMd?: string;
    researchInterests?: string;
    linksJson?: unknown;
    consentAccepted?: unknown;
  };

  if (body.consentAccepted !== true) {
    return Response.json(
      { error: "Please confirm the public profile and under-16 guardian notice before saving your page." },
      { status: 400 },
    );
  }

  let nextSlug = existing.slug;
  if (body.slug !== undefined) {
    const normalized = normalizeSlug(body.slug);
    if (!normalized || normalized.length < 2) {
      return Response.json({ error: "Profile slug must be at least 2 characters." }, { status: 400 });
    }
    const dupe = await env.DB.prepare("SELECT id FROM chapter_members WHERE slug = ?1 AND id != ?2")
      .bind(normalized, existing.id)
      .first<{ id: string }>();
    if (dupe) {
      return Response.json({ error: `Slug "${normalized}" is already in use.` }, { status: 409 });
    }
    nextSlug = normalized;
  }

  let nextLinksJson = existing.links_json;
  if (body.linksJson !== undefined) {
    const check = validateMemberLinks(body.linksJson);
    if (!check.ok) return Response.json({ error: check.error }, { status: 400 });
    nextLinksJson = check.json;
  }

  await env.DB.prepare(
    `UPDATE chapter_members
     SET slug = ?1,
         institution = ?2,
         photo_url = ?3,
         bio = ?4,
         bio_md = ?5,
         research_interests = ?6,
         links_json = ?7,
         updated_by = ?8,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?9`,
  )
    .bind(
      nextSlug,
      body.institution !== undefined ? body.institution.trim().slice(0, 160) : existing.institution,
      body.photoUrl !== undefined ? sanitizePublicUrl(body.photoUrl, true) : existing.photo_url,
      body.bio !== undefined ? body.bio.trim().slice(0, 1000) : existing.bio,
      body.bioMd !== undefined ? body.bioMd.trim().slice(0, 12000) : existing.bio_md,
      body.researchInterests !== undefined
        ? body.researchInterests.trim().slice(0, 300)
        : existing.research_interests,
      nextLinksJson,
      user.id,
      existing.id,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "member_profile.updated",
    targetType: "chapter_member",
    targetId: existing.id,
    metadata: { slug: nextSlug, consentAccepted: true },
  });

  const updated = await env.DB.prepare("SELECT * FROM chapter_members WHERE id = ?1")
    .bind(existing.id)
    .first<ChapterMemberRecord>();
  return Response.json({ profile: updated });
};
