import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../lib/features-server";
import { validateChapterGeoJson } from "../../../../lib/geo-maps";
import { canManageEvent } from "../../../../lib/rbac";
import { normalizeChapterCode } from "../../../../lib/validation";
import { writeAuditLog } from "../../../../lib/audit";
import type { ChapterGeoMapRecord } from "../../../../lib/types";

export const prerender = false;

function toCamel(row: ChapterGeoMapRecord) {
  return {
    chapterCode: row.chapter_code,
    title: row.title,
    summary: row.summary,
    centerLat: row.center_lat,
    centerLng: row.center_lng,
    zoom: row.zoom,
    attribution: row.attribution,
    geojsonText: row.geojson_text,
    published: row.published === 1,
    updatedAt: row.updated_at,
  };
}

async function loadChapter(env: Awaited<ReturnType<typeof getRuntimeEnv>>, code: string) {
  return env.DB.prepare("SELECT code FROM chapters WHERE code = ?1").bind(code).first<{ code: string }>();
}

export const GET: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const code = normalizeChapterCode(params.code);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });
  if (!canManageEvent(user, code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  const row = await env.DB.prepare("SELECT * FROM chapter_geo_maps WHERE chapter_code = ?1")
    .bind(code)
    .first<ChapterGeoMapRecord>();
  return Response.json(
    { geoMap: row ? toCamel(row) : null },
    { headers: { "cache-control": "no-store" } },
  );
};

export const PUT: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const code = normalizeChapterCode(params.code);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });
  if (!canManageEvent(user, code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }
  const chapter = await loadChapter(env, code);
  if (!chapter) return Response.json({ error: "Chapter not found." }, { status: 404 });

  const body = (await request.json().catch(() => ({}))) as {
    title?: string;
    summary?: string;
    centerLat?: number | null;
    centerLng?: number | null;
    zoom?: number | null;
    attribution?: string;
    geojsonText?: string;
    geojson?: unknown;
    published?: boolean;
  };

  const centerLat = body.centerLat ?? null;
  const centerLng = body.centerLng ?? null;
  if (
    (centerLat !== null && (!Number.isFinite(centerLat) || centerLat < -90 || centerLat > 90)) ||
    (centerLng !== null && (!Number.isFinite(centerLng) || centerLng < -180 || centerLng > 180))
  ) {
    return Response.json({ error: "Center coordinates must be within lat [-90, 90] and lng [-180, 180]." }, { status: 400 });
  }
  const zoom = body.zoom ?? null;
  if (zoom !== null && (!Number.isFinite(zoom) || zoom < 0 || zoom > 18)) {
    return Response.json({ error: "Zoom must be between 0 and 18." }, { status: 400 });
  }

  // Geometry is stored only in normalized form (validated + property-sanitized).
  const rawGeojsonText =
    typeof body.geojsonText === "string"
      ? body.geojsonText
      : body.geojson !== undefined
        ? JSON.stringify(body.geojson)
        : "";
  let storedGeojsonText = "";
  let featureCount = 0;
  if (rawGeojsonText.trim()) {
    const validated = validateChapterGeoJson(rawGeojsonText);
    if (!validated.ok) return Response.json({ error: validated.error }, { status: 400 });
    storedGeojsonText = JSON.stringify(validated.value.geojson);
    featureCount = validated.value.featureCount;
  }
  const published = body.published === true;
  if (published && featureCount < 1) {
    return Response.json(
      { error: "A published geo map needs at least one valid GeoJSON feature. Save as draft first if you are still preparing the geometry." },
      { status: 400 },
    );
  }

  await env.DB.prepare(
    `INSERT INTO chapter_geo_maps (
       chapter_code, title, summary, center_lat, center_lng, zoom, attribution,
       geojson_text, published, updated_by
     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
     ON CONFLICT(chapter_code) DO UPDATE SET
       title = excluded.title,
       summary = excluded.summary,
       center_lat = excluded.center_lat,
       center_lng = excluded.center_lng,
       zoom = excluded.zoom,
       attribution = excluded.attribution,
       geojson_text = excluded.geojson_text,
       published = excluded.published,
       updated_by = excluded.updated_by,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(
      code,
      (body.title || "").trim().slice(0, 160),
      (body.summary || "").trim().slice(0, 1000),
      centerLat,
      centerLng,
      zoom,
      (body.attribution || "").trim().slice(0, 300),
      storedGeojsonText,
      published ? 1 : 0,
      user.id,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "chapter_geo_map.updated",
    targetType: "chapter_geo_map",
    targetId: code,
    metadata: { chapterCode: code, published, featureCount },
  });

  const saved = await env.DB.prepare("SELECT * FROM chapter_geo_maps WHERE chapter_code = ?1")
    .bind(code)
    .first<ChapterGeoMapRecord>();
  return Response.json({ geoMap: saved ? toCamel(saved) : null });
};

export const DELETE: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const code = normalizeChapterCode(params.code);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });
  if (!canManageEvent(user, code)) {
    return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  }

  await env.DB.prepare("DELETE FROM chapter_geo_maps WHERE chapter_code = ?1").bind(code).run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "chapter_geo_map.deleted",
    targetType: "chapter_geo_map",
    targetId: code,
    metadata: { chapterCode: code },
  });

  return Response.json({ ok: true });
};
