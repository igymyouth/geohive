import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { normalizeChapterCode } from "../../../lib/validation";
import type { EventRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  const chapter = normalizeChapterCode(url.searchParams.get("chapter"));
  const upcomingOnly = url.searchParams.get("upcoming") === "1";
  const nowIso = new Date().toISOString();

  const conditions = ["published = 1"];
  const params: string[] = [];

  if (chapter) {
    params.push(chapter);
    conditions.push(`chapter_code = ?${params.length}`);
  }
  if (upcomingOnly) {
    params.push(nowIso);
    conditions.push(`starts_at >= ?${params.length}`);
  }

  const sql = `
    SELECT id, slug, title, summary, description_md, event_type, chapter_code,
           location_text, is_virtual, starts_at, ends_at, timezone,
           registration_required, registration_mode, external_url, capacity, registered_count, updated_at
    FROM events
    WHERE ${conditions.join(" AND ")}
    ORDER BY starts_at ASC
    LIMIT 100
  `;

  const stmt = env.DB.prepare(sql);
  const res = params.length > 0 ? await stmt.bind(...params).all<EventRecord>() : await stmt.all<EventRecord>();

  return Response.json(
    {
      events: res.results ?? [],
      generatedAt: nowIso,
    },
    {
      headers: {
        "cache-control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300",
        "access-control-allow-origin": "*",
      },
    },
  );
};
