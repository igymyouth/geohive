import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { DEMO_SAMPLE_PHOTOS, isDemoMode } from "../../../../lib/demo";

export const prerender = false;

/**
 * Demo only: serve images for the demo copy of GeoHive.
 *  - /api/demo/media/u/<key>        photos uploaded in the demo (its own KV store)
 *  - /api/demo/media/sample/<code>  sample landscape photos, fetched from the live
 *                                   site's public media (same images i-gymyouth.org uses)
 * 404 unless demo mode is on (see src/lib/demo.ts).
 */
export const GET: APIRoute = async ({ params, url }) => {
  const env = await getRuntimeEnv();
  if (!isDemoMode(env, url)) return new Response("Not found", { status: 404 });
  const path = String(params.path || "");

  const sample = /^sample\/([a-z]{2})$/.exec(path);
  if (sample) {
    const photo = DEMO_SAMPLE_PHOTOS.find((p) => p.code === sample[1]);
    if (!photo) return new Response("Not found", { status: 404 });
    const upstream = await fetch(`https://geohive.i-gymyouth.org${photo.src}`, { cf: { cacheTtl: 86400 } } as RequestInit);
    if (!upstream.ok || !upstream.body) return new Response("Not found", { status: 404 });
    return new Response(upstream.body, {
      headers: { "content-type": upstream.headers.get("content-type") || "image/webp", "cache-control": "public, max-age=86400" },
    });
  }

  const upload = /^u\/([a-f0-9]{32}\.(?:jpg|png|webp))$/.exec(path);
  if (upload) {
    const kv = (env as unknown as { SESSION?: KVNamespace }).SESSION;
    const hit = kv ? await kv.getWithMetadata<{ contentType?: string }>(`demo-media/${upload[1]}`, "arrayBuffer") : null;
    if (!hit?.value) return new Response("Not found", { status: 404 });
    return new Response(hit.value, {
      headers: { "content-type": hit.metadata?.contentType || "image/jpeg", "cache-control": "public, max-age=86400" },
    });
  }
  return new Response("Not found", { status: 404 });
};
