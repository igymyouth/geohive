import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { getB2Object, isAllowedMediaMime, isSafeObjectKey, parseB2Config } from "../../../lib/b2";
import { canManageEvent, isGlobalMediaAdmin } from "../../../lib/rbac";
import {
  MAX_PRESIGNED_UPLOAD_BYTES,
  recordMediaAsset,
  serializeMediaAsset,
  validateUploadParams,
} from "../../../lib/media-server";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "media");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  if (!parseB2Config(env)) {
    return Response.json({ error: "Backblaze B2 is not configured." }, { status: 503 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    objectKey?: string;
    filename?: string;
    contentType?: string;
    visibility?: string;
    chapterCode?: string | null;
    bytes?: number;
    tlmItemId?: string | null;
  };

  const objectKey = (body.objectKey || "").trim();
  const visibility = body.visibility === "tlm" ? "tlm" : "public";
  const prefix = `${visibility}/`;
  if (!isSafeObjectKey(objectKey, prefix)) {
    return Response.json({ error: "Invalid objectKey." }, { status: 400 });
  }

  const check = validateUploadParams(user, {
    filename: body.filename,
    contentType: body.contentType,
    visibility,
    chapterCode: body.chapterCode,
    bytes: typeof body.bytes === "number" ? body.bytes : 0,
    maxBytes: MAX_PRESIGNED_UPLOAD_BYTES,
  });
  if (!check.ok) {
    return Response.json({ error: check.error }, { status: check.status });
  }

  // Key/chapter consistency: a public asset recorded for a chapter must live
  // under that chapter's prefix (or the global prefix for admins).
  if (check.visibility === "public") {
    const expectedPrefix = `public/${check.chapterCode || "global"}/`;
    if (!objectKey.startsWith(expectedPrefix)) {
      return Response.json(
        { error: `Object key must start with "${expectedPrefix}" for this chapter.` },
        { status: 400 },
      );
    }
  }

  // TLM linkage must point at an item in a collection the caller manages.
  if (body.tlmItemId) {
    const tlmItem = await env.DB.prepare(
      `SELECT c.chapter_code FROM tlm_items i
       JOIN tlm_collections c ON c.id = i.collection_id
       WHERE i.id = ?1`,
    )
      .bind(body.tlmItemId)
      .first<{ chapter_code: string | null }>();
    if (!tlmItem) return Response.json({ error: "Referenced TLM item not found." }, { status: 400 });
    if (!canManageEvent(user, tlmItem.chapter_code) && !isGlobalMediaAdmin(user)) {
      return Response.json({ error: "Forbidden for this TLM item's chapter." }, { status: 403 });
    }
  }

  // Never fabricate an asset row for an object that does not exist in B2.
  const upstream = await getB2Object(env, objectKey, "bytes=0-0");
  if (!upstream.ok) {
    return Response.json(
      { error: "Uploaded object not found in Backblaze B2. Upload it first, then complete." },
      { status: 404 },
    );
  }

  // Verify the actual stored Content-Type against the caller-declared one:
  // an allowed upstream type wins; a disallowed/mismatched type is rejected.
  const upstreamType = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  let effectiveContentType = check.contentType;
  if (upstreamType) {
    if (!isAllowedMediaMime(upstreamType, check.visibility)) {
      return Response.json({ error: "Stored object Content-Type is not allowed." }, { status: 400 });
    }
    effectiveContentType = upstreamType;
  }

  // Prefer the upstream total from Content-Range ("bytes 0-0/<total>") over
  // caller-asserted bytes when B2 reports it.
  let recordedBytes = typeof body.bytes === "number" ? body.bytes : 0;
  const contentRange = upstream.headers.get("content-range") || "";
  const totalMatch = /\/(\d+)\s*$/.exec(contentRange);
  if (totalMatch) {
    const upstreamTotal = Number(totalMatch[1]);
    if (Number.isFinite(upstreamTotal) && upstreamTotal >= 0) recordedBytes = upstreamTotal;
  }

  const asset = await recordMediaAsset(env, user, {
    objectKey,
    filename: check.filename,
    contentType: effectiveContentType,
    bytes: recordedBytes,
    visibility: check.visibility,
    chapterCode: check.chapterCode,
    tlmItemId: body.tlmItemId,
  });

  return Response.json({ asset: serializeMediaAsset(asset) }, { status: 201 });
};
