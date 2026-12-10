import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { getB2Object, isSafeObjectKey, parseB2Config } from "../../../../lib/b2";
import { buildB2ProxyResponse } from "../../../../lib/media-server";
import type { MediaAssetRecord } from "../../../../lib/types";

export const prerender = false;

function getDefaultEdgeCache(): Cache | null {
  try {
    const cacheStorage = caches as unknown as { default?: Cache };
    return cacheStorage.default ?? null;
  } catch {
    return null;
  }
}

export const GET: APIRoute = async ({ params, request }) => {
  let rawKey: string;
  try {
    rawKey = (params.key || "")
      .split("/")
      .map((seg) => decodeURIComponent(seg))
      .join("/");
  } catch {
    return Response.json({ error: "Invalid public media key." }, { status: 400 });
  }

  if (!isSafeObjectKey(rawKey, "public/")) {
    return Response.json({ error: "Invalid public media key." }, { status: 400 });
  }

  const rangeHeader = request.headers.get("range");
  const edgeCache = !rangeHeader ? getDefaultEdgeCache() : null;
  const cacheKey = new Request(request.url, { method: "GET" });

  if (edgeCache) {
    const cached = await edgeCache.match(cacheKey);
    if (cached) return cached;
  }

  const env = await getRuntimeEnv();
  if (!parseB2Config(env)) {
    return Response.json({ error: "Backblaze B2 is not configured." }, { status: 503 });
  }

  const asset = await env.DB.prepare(
    "SELECT filename, content_type, visibility FROM media_assets WHERE object_key = ?1",
  )
    .bind(rawKey)
    .first<Pick<MediaAssetRecord, "filename" | "content_type" | "visibility">>();

  // Only objects recorded as published public media assets are served.
  // There is deliberately no B2 fall-through for DB-less keys.
  if (!asset) {
    return Response.json({ error: "Media object not found." }, { status: 404 });
  }
  if (asset.visibility !== "public") {
    return Response.json({ error: "Forbidden." }, { status: 403 });
  }

  const upstream = await getB2Object(env, rawKey, rangeHeader);
  if (!upstream.ok && upstream.status !== 206) {
    return Response.json({ error: "Media object not found." }, { status: upstream.status === 404 ? 404 : 502 });
  }

  const filename = asset?.filename || rawKey.split("/").pop() || "media";
  const contentType = asset?.content_type || upstream.headers.get("content-type") || "application/octet-stream";
  const isPdf = contentType === "application/pdf";

  const response = buildB2ProxyResponse(upstream, {
    filename,
    contentType,
    cacheControl: "public, max-age=31536000, immutable",
    inline: !isPdf && (contentType.startsWith("image/") || contentType.startsWith("video/")),
  });

  if (edgeCache && response.status === 200) {
    await edgeCache.put(cacheKey, response.clone());
  }

  return response;
};
