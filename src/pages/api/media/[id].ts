import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { deleteB2Object } from "../../../lib/b2";
import { buildMediaPublicUrl, canUserAccessAssetDelete } from "../../../lib/media-server";
import { writeAuditLog } from "../../../lib/audit";
import type { MediaAssetRecord } from "../../../lib/types";

export const prerender = false;

export const DELETE: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "media");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const id = (params.id || "").trim();
  if (!id) return Response.json({ error: "Asset id is required." }, { status: 400 });

  const asset = await env.DB.prepare("SELECT * FROM media_assets WHERE id = ?1")
    .bind(id)
    .first<MediaAssetRecord>();
  if (!asset) return Response.json({ error: "Media asset not found." }, { status: 404 });

  if (!(await canUserAccessAssetDelete(env, user, asset))) {
    return Response.json({ error: "Forbidden." }, { status: 403 });
  }

  const b2Del = await deleteB2Object(env, asset.object_key);
  if (!b2Del.ok) {
    return Response.json({ error: "Failed to delete object from storage." }, { status: 502 });
  }

  await env.DB.prepare("DELETE FROM media_assets WHERE id = ?1").bind(id).run();

  // Best-effort eviction of the edge-cached public copy, if any.
  try {
    const cacheStorage = caches as unknown as { default?: Cache };
    const edgeCache = cacheStorage.default;
    if (edgeCache) {
      const publicPath = buildMediaPublicUrl(asset.object_key);
      await edgeCache.delete(new Request(new URL(publicPath, url.origin).toString(), { method: "GET" }));
    }
  } catch {
    // Cache purge is best-effort only.
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "media.deleted",
    targetType: "media_asset",
    targetId: id,
    metadata: { objectKey: asset.object_key, filename: asset.filename },
  });

  return Response.json({ ok: true });
};
