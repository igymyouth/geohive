import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../../lib/cf-env";
import { parseStoredChapterGeoJson } from "../../../../../lib/geo-maps";
import { normalizeChapterCode } from "../../../../../lib/validation";
import type { ChapterGeoMapRecord } from "../../../../../lib/types";

export const prerender = false;

/**
 * Full published GeoJSON for one chapter's geo map. The directory feed
 * (/api/public/chapters) carries only a lightweight `geo_map` summary; the
 * geometry itself is served here so directory payloads stay small.
 */
export const GET: APIRoute = async ({ params }) => {
  const env = await getRuntimeEnv();
  const code = normalizeChapterCode(params.code);
  if (!code) return Response.json({ error: "Invalid chapter code." }, { status: 400 });

  const row = await env.DB.prepare(
    `SELECT gm.* FROM chapter_geo_maps gm
     JOIN chapters c ON c.code = gm.chapter_code
     WHERE gm.chapter_code = ?1 AND gm.published = 1 AND c.published = 1`,
  )
    .bind(code)
    .first<ChapterGeoMapRecord>();
  const geojson = row ? parseStoredChapterGeoJson(row.geojson_text) : null;
  if (!row || !geojson) {
    return Response.json(
      { error: "Geo map not found." },
      {
        status: 404,
        headers: {
          "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
          "access-control-allow-origin": "*",
        },
      },
    );
  }

  return Response.json(
    {
      chapterCode: row.chapter_code,
      title: row.title,
      summary: row.summary,
      centerLat: row.center_lat,
      centerLng: row.center_lng,
      zoom: row.zoom,
      attribution: row.attribution,
      updatedAt: row.updated_at,
      geojson,
    },
    {
      headers: {
        "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
        "access-control-allow-origin": "*",
      },
    },
  );
};
