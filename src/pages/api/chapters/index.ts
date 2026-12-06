import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { canManageEvent, isCoreAdmin } from "../../../lib/rbac";
import { normalizeChapterCode } from "../../../lib/validation";
import { fetchFirestoreCollection } from "../../../lib/firestore";
import { writeAuditLog } from "../../../lib/audit";
import type { ChapterRecord } from "../../../lib/types";

export const prerender = false;

function flagToIso2(flag: string | undefined): string | null {
  if (!flag) return null;
  const chars = Array.from(flag.trim());
  if (chars.length < 2) return null;
  const c1 = chars[0].codePointAt(0) ?? 0;
  const c2 = chars[1].codePointAt(0) ?? 0;
  if (c1 >= 0x1f1e6 && c1 <= 0x1f1ff && c2 >= 0x1f1e6 && c2 <= 0x1f1ff) {
    return (
      String.fromCharCode(65 + (c1 - 0x1f1e6)) + String.fromCharCode(65 + (c2 - 0x1f1e6))
    ).toLowerCase();
  }
  return null;
}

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
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isCoreAdmin(user)) {
    return Response.json({ error: "Forbidden: Core Admin required." }, { status: 403 });
  }

  // One-time import from igymweb Firestore Chapters collection
  if (url.searchParams.get("action") === "import_firestore") {
    const saRaw = env.FIREBASE_SERVICE_ACCOUNT?.trim();
    if (!saRaw) {
      return Response.json(
        { error: "FIREBASE_SERVICE_ACCOUNT is not configured in GeoHive secrets." },
        { status: 400 },
      );
    }

    const docs = await fetchFirestoreCollection(saRaw, "Chapters");
    let chaptersImported = 0;
    let membersImported = 0;

    for (const doc of docs) {
      const data = doc.data || {};
      const code =
        normalizeChapterCode(typeof data.code === "string" ? data.code : null) ||
        flagToIso2(typeof data.flag === "string" ? data.flag : undefined);
      const name = typeof data.name === "string" ? data.name.trim() : doc.id;
      if (!code || !name) continue;

      await env.DB.prepare(
        `INSERT INTO chapters (code, name, flag, lat, lng, published, updated_by)
         VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6)
         ON CONFLICT(code) DO UPDATE SET
           name = excluded.name,
           flag = excluded.flag,
           lat = excluded.lat,
           lng = excluded.lng,
           updated_by = excluded.updated_by,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
      )
        .bind(
          code,
          name,
          typeof data.flag === "string" ? data.flag : "",
          typeof data.lat === "number" ? data.lat : null,
          typeof data.lng === "number" ? data.lng : null,
          user.id,
        )
        .run();
      chaptersImported += 1;

      const rawMembers = Array.isArray(data.memberList) ? data.memberList : [];
      for (let i = 0; i < rawMembers.length; i++) {
        const m = rawMembers[i];
        const fullName =
          typeof m === "string"
            ? m.trim()
            : m && typeof m === "object" && "name" in m
              ? String((m as { name: unknown }).name || "").trim()
              : "";
        if (!fullName) continue;
        const bio =
          m && typeof m === "object" && "bio" in m
            ? String((m as { bio?: unknown }).bio || "").trim()
            : "";

        const existing = await env.DB.prepare(
          "SELECT id FROM chapter_members WHERE chapter_code = ?1 AND full_name = ?2",
        )
          .bind(code, fullName)
          .first<{ id: string }>();

        if (!existing) {
          const mid = `mem_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
          await env.DB.prepare(
            `INSERT INTO chapter_members (id, chapter_code, full_name, role_title, bio, sort_order, published, updated_by)
             VALUES (?1, ?2, ?3, 'Youth Leader', ?4, ?5, 1, ?6)`,
          )
            .bind(mid, code, fullName, bio, i, user.id)
            .run();
          membersImported += 1;
        }
      }
    }

    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "chapters.imported_firestore",
      targetType: "chapter",
      targetId: "bulk",
      metadata: { chaptersImported, membersImported },
    });

    return Response.json({ ok: true, chaptersImported, membersImported });
  }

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
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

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
