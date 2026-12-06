import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { buildCalendarIcs } from "../../../../lib/ics";
import type { EventRecord } from "../../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ params, url }) => {
  const slug = params.slug?.trim() || "";
  const env = await getRuntimeEnv();
  const event = await env.DB.prepare("SELECT * FROM events WHERE slug = ?1 AND published = 1")
    .bind(slug)
    .first<EventRecord>();

  if (!event) {
    return new Response("Event not found", { status: 404 });
  }

  const ics = buildCalendarIcs([event], url.origin, event.title);
  return new Response(ics, {
    status: 200,
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="${event.slug}.ics"`,
      "cache-control": "public, max-age=60, s-maxage=120",
    },
  });
};
