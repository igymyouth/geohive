import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { validateChapterGeoJson } from "../../../lib/geo-maps";
import { normalizeChapterCode } from "../../../lib/validation";
import type { ChapterGeoMapRecord, ChapterRecord } from "../../../lib/types";

export const prerender = false;

/**
 * Global published geo map: every chapter's published geometry merged into
 * one FeatureCollection (features carry chapterCode/chapterName properties),
 * plus the chapter metadata list the homepage selector/filter UI needs.
 * Optional ?chapter=<code> restricts the merge to one chapter.
 */
export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  const chapterParam = url.searchParams.get("chapter");
  const onlyCode = chapterParam ? normalizeChapterCode(chapterParam) : null;
  if (chapterParam && !onlyCode) {
    return Response.json({ error: "Invalid chapter code." }, { status: 400 });
  }

  const [mapsRes, chaptersRes] = await Promise.all([
    env.DB.prepare(
      `SELECT gm.* FROM chapter_geo_maps gm
       JOIN chapters c ON c.code = gm.chapter_code
       WHERE gm.published = 1 AND c.published = 1
       ORDER BY c.name ASC LIMIT 200`,
    ).all<ChapterGeoMapRecord>(),
    env.DB.prepare("SELECT code, name FROM chapters WHERE published = 1 ORDER BY name ASC").all<
      Pick<ChapterRecord, "code" | "name">
    >(),
  ]);

  const chapterNameByCode = new Map((chaptersRes.results ?? []).map((c) => [c.code, c.name]));
  const features: Array<{
    type: "Feature";
    geometry: { type: string; coordinates: unknown };
    properties: Record<string, unknown>;
  }> = [];
  const chapters: Array<{
    code: string;
    name: string;
    title: string;
    summary: string;
    centerLat: number | null;
    centerLng: number | null;
    zoom: number | null;
    attribution: string;
    featureCount: number;
    updatedAt: string;
  }> = [];

  for (const row of mapsRes.results ?? []) {
    if (onlyCode && row.chapter_code !== onlyCode) continue;
    if (!row.geojson_text?.trim()) continue;
    // Re-validate at read: rows written before write-time normalization (or
    // by hand) are cleaned before they reach any public consumer.
    const validated = validateChapterGeoJson(row.geojson_text);
    if (!validated.ok) continue;
    const chapterName = chapterNameByCode.get(row.chapter_code) || row.chapter_code.toUpperCase();
    chapters.push({
      code: row.chapter_code,
      name: chapterName,
      title: row.title,
      summary: row.summary,
      centerLat: row.center_lat,
      centerLng: row.center_lng,
      zoom: row.zoom,
      attribution: row.attribution,
      featureCount: validated.value.featureCount,
      updatedAt: row.updated_at,
    });
    for (const feature of validated.value.geojson.features) {
      features.push({
        type: "Feature",
        geometry: feature.geometry,
        properties: {
          ...feature.properties,
          chapterCode: row.chapter_code,
          chapterName,
        },
      });
    }
  }

  return Response.json(
    {
      chapters,
      geojson: { type: "FeatureCollection", features },
      generatedAt: new Date().toISOString(),
    },
    {
      headers: {
        "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
        "access-control-allow-origin": "*",
      },
    },
  );
};
