import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { normalizeShortSlug } from "../../../../lib/links";

export const prerender = false;

// In-isolate per-IP token bucket. This is a best-effort abuse throttle for
// the unauthenticated click endpoint (isolates are not shared), not a
// durable rate limiter. Requests without a client IP fail open.
const BUCKET_CAPACITY = 30;
const REFILL_INTERVAL_MS = 2000; // 1 token per 2s per IP
const buckets = new Map<string, { tokens: number; updatedAt: number }>();

function consumeToken(ip: string): boolean {
  const now = Date.now();
  let bucket = buckets.get(ip);
  if (!bucket) {
    // Evict oldest buckets past the cap instead of clearing everything
    // (a 10k-source flood must not reset throttling for everyone).
    while (buckets.size >= 10000) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
    bucket = { tokens: BUCKET_CAPACITY, updatedAt: now };
    buckets.set(ip, bucket);
  }
  const elapsed = Math.max(0, now - bucket.updatedAt);
  bucket.tokens = Math.min(BUCKET_CAPACITY, bucket.tokens + elapsed / REFILL_INTERVAL_MS);
  bucket.updatedAt = now;
  if (bucket.tokens < 1) return false;
  bucket.tokens -= 1;
  return true;
}

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();

  // Rate-limit first so invalid-slug floods are throttled too.
  const ip = request.headers.get("cf-connecting-ip")?.trim();
  if (ip && !consumeToken(ip)) {
    return Response.json(
      { ok: false, error: "Too many requests" },
      { status: 429, headers: { "cache-control": "no-store" } },
    );
  }

  const body = (await request.json().catch(() => ({}))) as { slug?: string };
  const check = normalizeShortSlug(body.slug);
  if (!check.ok || !check.slug) {
    return Response.json({ ok: false }, { status: 400, headers: { "cache-control": "no-store" } });
  }

  const dayUtc = new Date().toISOString().slice(0, 10);

  const res = await env.DB.prepare(
    `UPDATE links
     SET click_count = click_count + 1
     WHERE short_slug = ?1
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
