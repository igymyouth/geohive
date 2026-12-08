import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { normalizeShortSlug } from "../../../../lib/links";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const body = (await request.json().catch(() => ({}))) as { slug?: string };
  const check = normalizeShortSlug(body.slug);
  if (!check.ok || !check.slug) {
    return Response.json({ ok: false }, { status: 400, headers: { "cache-control": "no-store" } });
  }

  const dayUtc = new Date().toISOString().slice(0, 10);

  const res = await env.DB.prepare(
    `UPDATE links
     SET click_count = click_count + 1
     WHERE LOWER(short_slug) = LOWER(?1)
       AND published = 1
       AND (expires_at IS NULL OR expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
  )
    .bind(check.slug)
    .run();

  if ((res.meta?.changes ?? 0) > 0) {
    await env.DB.prepare(
      `INSERT INTO shortlink_daily_stats (short_slug, day_utc, clicks)
       VALUES (?1, ?2, 1)
       ON CONFLICT(short_slug, day_utc) DO UPDATE SET clicks = clicks + 1`,
    )
      .bind(check.slug, dayUtc)
      .run();
  }

  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
};
