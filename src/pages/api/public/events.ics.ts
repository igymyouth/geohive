import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { buildCalendarIcs } from "../../../lib/ics";
import { normalizeChapterCode } from "../../../lib/validation";
import type { EventRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  const chapter = normalizeChapterCode(url.searchParams.get("chapter"));

  const stmt = chapter
    ? env.DB.prepare("SELECT * FROM events WHERE published = 1 AND chapter_code = ?1 ORDER BY starts_at ASC LIMIT 200").bind(
        chapter,
      )
    : env.DB.prepare("SELECT * FROM events WHERE published = 1 ORDER BY starts_at ASC LIMIT 200");

  const res = await stmt.all<EventRecord>();
  const events = res.results ?? [];
  const calName = chapter ? `I-GYM ${chapter.toUpperCase()} Events` : "I-GYM GeoHive Events";
  const ics = buildCalendarIcs(events, url.origin, calName);

  return new Response(ics, {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `inline; filename="${chapter ? `igym-${chapter}-events` : "igym-events"}.ics"`,
      "cache-control": "public, max-age=60, s-maxage=120, stale-while-revalidate=300",
    },
  });
};
