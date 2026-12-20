import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { writeAuditLog } from "../../../lib/audit";
import { hasAllChapterScope, isCoreAdmin } from "../../../lib/rbac";
import { normalizeChapterCode } from "../../../lib/validation";
import { canManageLinkRow, normalizeProfileHandle, sanitizeLinkTargetUrl } from "../../../lib/links";
import type { LinkProfileRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "links");
  if (!gate.ok) return gate.response;

  const res = await env.DB.prepare("SELECT * FROM link_profiles ORDER BY handle ASC LIMIT 100").all<LinkProfileRecord>();
  return Response.json({ profiles: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "links");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  const admin = isCoreAdmin(user);

  const body = (await request.json().catch(() => ({}))) as {
    handle?: string;
    displayName?: string;
    eyebrow?: string;
    bio?: string;
    locationLabel?: string;
    chapterCode?: string | null;
    websiteUrl?: string;
    published?: boolean;
  };

  const handle = normalizeProfileHandle(body.handle);
  if (!admin && handle === "global") {
    return Response.json({ error: "Only Core Admins can edit the global profile." }, { status: 403 });
  }

  // The global profile stays Core-Admin-only; the I-GYM-wide coordinator may edit any chapter's.
  const anyChapter = hasAllChapterScope(user);
  const chapterCode = anyChapter
    ? normalizeChapterCode(body.chapterCode)
    : normalizeChapterCode(user.chapterCode);

  if (!admin && !anyChapter && (!chapterCode || !canManageLinkRow(user, chapterCode) || handle !== chapterCode)) {
    return Response.json(
      { error: "Coordinators can only manage their own chapter handle profile." },
      { status: 403 },
    );
  }

  const displayName = String(body.displayName ?? "").trim();
  if (displayName.length < 2 || displayName.length > 100) {
    return Response.json({ error: "Display name must be 2–100 characters." }, { status: 400 });
  }

  const websiteUrl = sanitizeLinkTargetUrl(body.websiteUrl || "https://i-gymyouth.org");
  if (!websiteUrl) {
    return Response.json({ error: "Invalid website URL." }, { status: 400 });
  }

  const id = `prof_${handle}`;
  await env.DB.prepare(
    `INSERT INTO link_profiles (
      id, handle, display_name, eyebrow, bio, location_label, chapter_code, website_url, published, updated_by
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
    ON CONFLICT(handle) DO UPDATE SET
      display_name = excluded.display_name,
      eyebrow = excluded.eyebrow,
      bio = excluded.bio,
      location_label = excluded.location_label,
      chapter_code = excluded.chapter_code,
      website_url = excluded.website_url,
      published = excluded.published,
      updated_by = excluded.updated_by,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(
      id,
      handle,
      displayName,
      String(body.eyebrow ?? "I-GYM Field Links").trim().slice(0, 120),
      String(body.bio ?? "").trim().slice(0, 500),
      String(body.locationLabel ?? "I-GYM Chapter").trim().slice(0, 100),
      chapterCode,
      websiteUrl,
      body.published === false ? 0 : 1,
      user.id,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "links.profile.upsert",
    targetType: "link_profile",
    targetId: handle,
    metadata: { chapterCode },
  });

  const saved = await env.DB.prepare("SELECT * FROM link_profiles WHERE handle = ?1")
    .bind(handle)
    .first<LinkProfileRecord>();
  return Response.json({ profile: saved });
};
