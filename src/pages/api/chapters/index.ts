import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { getEffectiveCapabilities, requireFeatureAccess } from "../../../lib/features-server";
import { canManageEvent, hasAllChapterScope, isCoreAdmin } from "../../../lib/rbac";
import { normalizeChapterCode } from "../../../lib/validation";
import { sanitizeCustomHtml } from "../../../lib/html-sanitize";
import { verifyRunnerSecret } from "../../../lib/github";
import { syncChaptersFromFirestore } from "../../../lib/chapters-sync";
import { writeAuditLog } from "../../../lib/audit";
import type { ChapterMemberRecord, ChapterRecord } from "../../../lib/types";

export const prerender = false;

function parseLatLng(raw: unknown, min: number, max: number, label: string): { ok: true; val: number | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === "") return { ok: true, val: null };
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) {
    return { ok: false, error: `${label} must be between ${min} and ${max}.` };
  }
  return { ok: true, val: num };
}

export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;

  const includeMembers = url.searchParams.get("include") === "members";
  const [res, membersRes] = await Promise.all([
    env.DB.prepare(
      `SELECT c.*,
         (SELECT COUNT(*) FROM chapter_members m WHERE m.chapter_code = c.code) AS member_count
       FROM chapters c
       ORDER BY c.name ASC`,
    ).all<ChapterRecord & { member_count: number }>(),
    includeMembers
      ? // Member rows carry contact PII: only all-chapter users (Core Admins, the
        // I-GYM-wide coordinator) see every chapter; others get their own.
        hasAllChapterScope(gate.user)
        ? env.DB.prepare(
            "SELECT * FROM chapter_members ORDER BY chapter_code ASC, is_lead DESC, sort_order ASC, full_name ASC LIMIT 2000",
          ).all<ChapterMemberRecord>()
        : env.DB.prepare(
            "SELECT * FROM chapter_members WHERE chapter_code = ?1 ORDER BY chapter_code ASC, is_lead DESC, sort_order ASC, full_name ASC LIMIT 2000",
          )
            .bind(gate.user.chapterCode ?? "")
            .all<ChapterMemberRecord>()
      : Promise.resolve({ results: [] as ChapterMemberRecord[] }),
  ]);

  const visibleChapters = hasAllChapterScope(gate.user)
    ? (res.results ?? [])
    : (res.results ?? []).filter((c) => c.published === 1 || c.code === gate.user.chapterCode);
  const chapters = visibleChapters.map((chapter) => ({
    ...chapter,
    custom_html: sanitizeCustomHtml(chapter.custom_html ?? "", { chapterCode: chapter.code }),
  }));

  return Response.json(
    {
      chapters,
      ...(includeMembers ? { members: membersRes.results ?? [] } : {}),
    },
    { headers: { "cache-control": "no-store" } },
  );
};

export const POST: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const isImportAction = url.searchParams.get("action") === "import_firestore";
  const isRunner = isImportAction
    ? await verifyRunnerSecret(request, env, "CHAPTER_IMPORT_TOKEN")
    : false;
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
    lat?: number | string | null;
    lng?: number | string | null;
    customHtml?: string;
    published?: boolean;
  };

  const code = normalizeChapterCode(body.code);
  const name = (body.name || "").trim();
  if (!code) return Response.json({ error: "Valid 2-letter ISO chapter code is required." }, { status: 400 });
  if (name.length < 2 || name.length > 100) {
    return Response.json({ error: "Chapter name must be 2–100 characters." }, { status: 400 });
  }
  const latRes = parseLatLng(body.lat, -90, 90, "Latitude");
  if (!latRes.ok) return Response.json({ error: latRes.error }, { status: 400 });
  const lngRes = parseLatLng(body.lng, -180, 180, "Longitude");
  if (!lngRes.ok) return Response.json({ error: lngRes.error }, { status: 400 });

  // Omitted customHtml preserves the existing (re-sanitized) showcase;
  // an explicitly empty customHtml clears it.
  const existingChapter = await env.DB.prepare("SELECT custom_html FROM chapters WHERE code = ?1")
    .bind(code)
    .first<{ custom_html: string }>();
  const nextCustomHtml =
    body.customHtml === undefined
      ? sanitizeCustomHtml(existingChapter?.custom_html ?? "", { chapterCode: code })
      : sanitizeCustomHtml(body.customHtml.slice(0, 20000), { chapterCode: code });

  await env.DB.prepare(
    `INSERT INTO chapters (code, name, flag, lat, lng, custom_html, published, updated_by)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
     ON CONFLICT(code) DO UPDATE SET
       name = excluded.name,
       flag = excluded.flag,
       lat = COALESCE(excluded.lat, chapters.lat),
       lng = COALESCE(excluded.lng, chapters.lng),
       custom_html = excluded.custom_html,
       published = excluded.published,
       updated_by = excluded.updated_by,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(
      code,
      name,
      (body.flag || "").trim(),
      latRes.val,
      lngRes.val,
      nextCustomHtml,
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
    lat?: number | string | null;
    lng?: number | string | null;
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

  if (body.name !== undefined) {
    const patchName = String(body.name).trim();
    if (patchName.length < 2 || patchName.length > 100) {
      return Response.json({ error: "Chapter name must be 2–100 characters." }, { status: 400 });
    }
  }

  let nextLat = existing.lat;
  if (body.lat !== undefined) {
    const latRes = parseLatLng(body.lat, -90, 90, "Latitude");
    if (!latRes.ok) return Response.json({ error: latRes.error }, { status: 400 });
    nextLat = latRes.val;
  }
  let nextLng = existing.lng;
  if (body.lng !== undefined) {
    const lngRes = parseLatLng(body.lng, -180, 180, "Longitude");
    if (!lngRes.ok) return Response.json({ error: lngRes.error }, { status: 400 });
    nextLng = lngRes.val;
  }

  await env.DB.prepare(
    `UPDATE chapters
     SET name = ?1,
         flag = ?2,
         lat = ?3,
         lng = ?4,
         custom_html = ?5,
         published = ?6,
         updated_by = ?7,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE code = ?8`,
  )
    .bind(
      body.name !== undefined ? String(body.name).trim() : existing.name,
      body.flag !== undefined ? String(body.flag).trim() : existing.flag,
      nextLat,
      nextLng,
      body.customHtml !== undefined
        ? sanitizeCustomHtml(String(body.customHtml).slice(0, 20000), { chapterCode: code })
        : sanitizeCustomHtml(existing.custom_html, { chapterCode: code }),
      isCoreAdmin(user) && body.published !== undefined ? (body.published ? 1 : 0) : existing.published,
      user.id,
      code,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "chapter.updated",
    targetType: "chapter",
    targetId: code,
    metadata: { name: body.name ?? existing.name },
  });

  const updated = await env.DB.prepare("SELECT * FROM chapters WHERE code = ?1").bind(code).first<ChapterRecord>();
  return Response.json({ chapter: updated });
};
