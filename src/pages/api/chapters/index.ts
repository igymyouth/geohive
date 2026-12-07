import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { getEffectiveCapabilities, requireFeatureAccess } from "../../../lib/features-server";
import { canManageEvent, isCoreAdmin } from "../../../lib/rbac";
import { normalizeChapterCode } from "../../../lib/validation";
import { verifyRunnerSecret } from "../../../lib/github";
import { syncChaptersFromFirestore } from "../../../lib/chapters-sync";
import { writeAuditLog } from "../../../lib/audit";
import type { ChapterRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const res = await env.DB.prepare(
    `SELECT c.*,
       (SELECT COUNT(*) FROM chapter_members m WHERE m.chapter_code = c.code) AS member_count
     FROM chapters c
     ORDER BY c.name ASC`,
  ).all<ChapterRecord & { member_count: number }>();

  return Response.json({ chapters: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const isImportAction = url.searchParams.get("action") === "import_firestore";
  const isRunner = isImportAction ? await verifyRunnerSecret(request, env) : false;
  const user = isRunner ? null : await getSessionUser(request, env);

  if (!isRunner && !user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isRunner && user) {
    const { capabilities } = await getEffectiveCapabilities(env, user);
    if (!capabilities.cms) {
      return Response.json({ error: 'Forbidden: "cms" access is disabled for your account.' }, { status: 403 });
    }
  }
  if (!isRunner && !isCoreAdmin(user)) {
    return Response.json({ error: "Forbidden: Core Admin required." }, { status: 403 });
  }

  // Sync from igymweb Firestore Chapters collection into GeoHive D1
  if (isImportAction) {
    const saRaw = env.FIREBASE_SERVICE_ACCOUNT?.trim();
    if (!saRaw) {
      return Response.json(
        { error: "FIREBASE_SERVICE_ACCOUNT is not configured in GeoHive secrets." },
        { status: 400 },
      );
    }

    const summary = await syncChaptersFromFirestore({
      db: env.DB,
      serviceAccountJson: saRaw,
      actorUserId: user?.id ?? null,
    });

    await writeAuditLog(env, {
      actorId: user?.id ?? null,
      actorEmail: user?.email ?? "runner@geohive",
      action: "chapters.imported_firestore",
      targetType: "chapter",
      targetId: "bulk",
      metadata: summary,
    });

    return Response.json({
      ok: true,
      ...summary,
      // Backward-compatible summary key
      membersImported: summary.membersCreated,
    });
  }

  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as {
    code?: string;
    name?: string;
    flag?: string;
    lat?: number | null;
    lng?: number | null;
    customHtml?: string;
    published?: boolean;
  };

  const code = normalizeChapterCode(body.code);
  const name = (body.name || "").trim();
  if (!code) return Response.json({ error: "Valid 2-letter ISO chapter code is required." }, { status: 400 });
  if (name.length < 2 || name.length > 100) {
    return Response.json({ error: "Chapter name must be 2–100 characters." }, { status: 400 });
  }

  await env.DB.prepare(
    `INSERT INTO chapters (code, name, flag, lat, lng, custom_html, published, updated_by)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
     ON CONFLICT(code) DO UPDATE SET
       name = excluded.name,
       flag = excluded.flag,
       lat = excluded.lat,
       lng = excluded.lng,
       custom_html = excluded.custom_html,
       published = excluded.published,
       updated_by = excluded.updated_by,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(
      code,
      name,
      (body.flag || "").trim(),
      typeof body.lat === "number" ? body.lat : null,
      typeof body.lng === "number" ? body.lng : null,
      (body.customHtml || "").slice(0, 20000),
      body.published === false ? 0 : 1,
      user.id,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "chapter.upserted",
    targetType: "chapter",
    targetId: code,
    metadata: { name },
  });

  const saved = await env.DB.prepare("SELECT * FROM chapters WHERE code = ?1").bind(code).first<ChapterRecord>();
  return Response.json({ chapter: saved }, { status: 201 });
};

export const PATCH: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as {
    code?: string;
    name?: string;
    flag?: string;
    customHtml?: string;
    published?: boolean;
  };
  const code = normalizeChapterCode(body.code);
  if (!code) return Response.json({ error: "Valid chapter code is required." }, { status: 400 });

  if (!canManageEvent(user, code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  const existing = await env.DB.prepare("SELECT * FROM chapters WHERE code = ?1")
    .bind(code)
    .first<ChapterRecord>();
  if (!existing) return Response.json({ error: "Chapter not found." }, { status: 404 });

  await env.DB.prepare(
    `UPDATE chapters
     SET name = ?1,
         flag = ?2,
         custom_html = ?3,
         published = ?4,
         updated_by = ?5,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE code = ?6`,
  )
    .bind(
      body.name !== undefined ? body.name.trim() : existing.name,
      body.flag !== undefined ? body.flag.trim() : existing.flag,
      body.customHtml !== undefined ? body.customHtml.slice(0, 20000) : existing.custom_html,
      isCoreAdmin(user) && body.published !== undefined ? (body.published ? 1 : 0) : existing.published,
      user.id,
      code,
    )
    .run();

  const updated = await env.DB.prepare("SELECT * FROM chapters WHERE code = ?1").bind(code).first<ChapterRecord>();
  return Response.json({ chapter: updated });
};
