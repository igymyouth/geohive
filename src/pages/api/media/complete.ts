import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { isSafeObjectKey, parseB2Config } from "../../../lib/b2";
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

  const asset = await recordMediaAsset(env, user, {
    objectKey,
    filename: check.filename,
    contentType: check.contentType,
    bytes: typeof body.bytes === "number" ? body.bytes : 0,
    visibility: check.visibility,
    chapterCode: check.chapterCode,
    tlmItemId: body.tlmItemId,
  });

  return Response.json({ asset: serializeMediaAsset(asset) }, { status: 201 });
};
